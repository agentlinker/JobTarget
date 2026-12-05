use super::*;
use rusqlite::Transaction;
use std::collections::HashSet;
use uuid::Uuid;

fn version(db: &Connection, goal: &str) -> Result<i64> {
    db.query_row(
        "SELECT coalesce(max(version),0) FROM diagnostics WHERE goal_id=?",
        [goal],
        |r| r.get(0),
    )
    .map_err(err)
}

pub(super) fn validate(tx: &Transaction, goal: &str, input: &Value, proposing: bool) -> Result<()> {
    if input["expectedVersion"].as_i64() != Some(version(tx, goal)?) {
        return Err("诊断版本已变化，请重新载入".into());
    }
    let ready:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM jobs WHERE goal_id=?1) AND EXISTS(SELECT 1 FROM materials WHERE goal_id=?1 AND kind IN('resume','background','project'))",[goal],|r|r.get(0)).map_err(err)?;
    if !ready {
        return Err("请先保存岗位 JD 和本人经历".into());
    }
    let items = input["items"]
        .as_array()
        .filter(|x| !x.is_empty() && x.len() <= 20)
        .ok_or("请保存 1 至 20 个诊断主题")?;
    let mut ids = HashSet::new();
    let mut topics = HashSet::new();
    for item in items {
        let id = item["id"]
            .as_str()
            .filter(|s| !s.trim().is_empty())
            .ok_or("缺少诊断标识")?;
        let topic = item["topicId"]
            .as_str()
            .filter(|s| !s.trim().is_empty())
            .ok_or("缺少能力主题")?;
        if !ids.insert(id) || !topics.insert(topic) {
            return Err("诊断项与能力主题不能重复".into());
        }
        let src = &item["source"];
        if src.is_null() && !proposing {
            continue;
        }
        let quote = src["quote"]
            .as_str()
            .filter(|q| !q.trim().is_empty())
            .ok_or("诊断草案需要引用材料原文")?;
        let valid:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM materials m WHERE goal_id=? AND id=? AND version=? AND version=(SELECT max(version) FROM materials WHERE id=m.id) AND instr(content,?)>0)",params![goal,src["materialId"].as_str(),src["version"].as_i64(),quote],|r|r.get(0)).map_err(err)?;
        if !valid {
            return Err("请引用本目标最新材料中的原文".into());
        }
    }
    Ok(())
}

pub fn tool(
    tx: &Transaction,
    goal: &str,
    run: &str,
    name: &str,
    mut input: Value,
) -> Result<Value> {
    if name == "read_diagnostic" {
        let raw: String = tx
            .query_row(
                "SELECT payload FROM diagnostics WHERE goal_id=? AND version=?",
                params![goal, input["version"].as_i64()],
                |r| r.get(0),
            )
            .map_err(|_| "当前目标没有这个诊断版本")?;
        let offset = usize::try_from(input["offset"].as_u64().unwrap_or(0)).map_err(err)?;
        let mut chars = raw.chars().skip(offset);
        let content: String = chars.by_ref().take(12_000).collect();
        let next = chars.next().and_then(|_| offset.checked_add(12_000));
        return Ok(json!({"content":content,"nextOffset":next}));
    }
    validate(tx, goal, &input, true)?;
    let id = Uuid::new_v4().to_string();
    let goal_version: i64 = tx
        .query_row("SELECT version FROM goals WHERE id=?", [goal], |r| r.get(0))
        .map_err(err)?;
    let (model, rev): (String, i64) = tx
        .query_row(
            "SELECT model_id,model_version FROM chat_runs WHERE id=?",
            [run],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(err)?;
    for item in input["items"].as_array_mut().unwrap() {
        item["selfReport"] = json!("unknown");
        item["selfEvidence"] = json!("")
    }
    let receipt = json!({"id":id,"expectedVersion":input["expectedVersion"],"itemCount":input["items"].as_array().unwrap().len(),"status":"awaiting_user_review"});
    input["id"] = json!(id);
    input["goalId"] = json!(goal);
    input["baseGoalVersion"] = json!(goal_version);
    input["createdAt"] = json!(workspace::now(tx)?);
    input["modelRun"] = json!({"runId":run,"modelId":model,"modelVersion":rev});
    tx.execute(
        "INSERT INTO diagnostic_proposals VALUES(?,?,?,?)",
        params![id, goal, run, input.to_string()],
    )
    .map_err(err)?;
    Ok(receipt)
}

pub fn save(tx: &Transaction, input: &Value) -> Result<String> {
    let goal = input["goalId"].as_str().ok_or("缺少目标")?;
    validate(tx, goal, input, false)?;
    let prior = version(tx, goal)?;
    let mut content = input.clone();
    let obj = content.as_object_mut().ok_or("诊断无效")?;
    obj.remove("expectedVersion");
    obj.remove("proposalId");
    let provenance: Option<String> = if let Some(id) = input["proposalId"].as_str() {
        let source:String=tx.query_row("SELECT json_set(json_extract(p.payload,'$.modelRun'),'$.id',p.id) FROM diagnostic_proposals p JOIN goals g ON g.id=p.goal_id WHERE p.id=? AND g.id=? AND json_extract(p.payload,'$.baseGoalVersion')=g.version AND json_extract(p.payload,'$.expectedVersion')=?",params![id,goal,prior],|r|r.get(0)).map_err(|_|"草案依据已变化或不属于当前目标，请重新生成")?;
        Some(source)
    } else {
        tx.query_row("SELECT json_extract(payload,'$.modelProposal') FROM diagnostics WHERE goal_id=? AND version=?",params![goal,prior],|r|r.get::<_,Option<String>>(0)).optional().map_err(err)?.flatten()
    };
    if let Some(s) = provenance {
        content["modelProposal"] = serde_json::from_str(&s).map_err(err)?
    }
    let next = prior + 1;
    content["version"] = json!(next);
    content["createdAt"] = json!(workspace::now(tx)?);
    tx.execute(
        "INSERT INTO diagnostics VALUES(?,?,?)",
        params![goal, next, content.to_string()],
    )
    .map_err(err)?;
    tx.execute("UPDATE goals SET version=version+1 WHERE id=?", [goal])
        .map_err(err)?;
    Ok(next.to_string())
}

#[tauri::command]
pub fn diagnosis_history(app: State<App>, goal_id: String) -> Result<Value> {
    let s = app.lock()?;
    let rows = |sql: &str| -> Result<Vec<Value>> {
        let mut st = s.workspace.prepare(sql).map_err(err)?;
        let items = st
            .query_map([&goal_id], |r| r.get::<_, String>(0))
            .map_err(err)?;
        items
            .map(|item| serde_json::from_str(&item.map_err(err)?).map_err(err))
            .collect()
    };
    Ok(
        json!({"diagnostics":rows("SELECT payload FROM diagnostics WHERE goal_id=? ORDER BY version DESC")?,"proposals":rows("SELECT payload FROM diagnostic_proposals WHERE goal_id=? ORDER BY rowid DESC")?}),
    )
}
