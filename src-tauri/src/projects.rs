use super::*;
use rusqlite::Transaction;
use uuid::Uuid;

pub fn scoped_rows(db: &Connection, sql: &str, goal: &str) -> Result<Vec<Value>> {
    let mut q = db.prepare(sql).map_err(err)?;
    let rows = q
        .query_map([goal], |r| r.get::<_, String>(0))
        .map_err(err)?;
    rows.map(|row| serde_json::from_str(&row.map_err(err)?).map_err(err))
        .collect()
}

#[tauri::command]
pub fn project_history(app: State<App>, goal_id: String) -> Result<Value> {
    let s = app.lock()?;
    Ok(
        json!({"projects":scoped_rows(&s.workspace,"SELECT payload FROM projects WHERE goal_id=? ORDER BY rowid DESC",&goal_id)?,
       "projectBriefs":scoped_rows(&s.workspace,"SELECT b.payload FROM project_briefs b JOIN projects p ON p.id=b.project_id AND p.version=b.project_version WHERE p.goal_id=? ORDER BY b.rowid DESC",&goal_id)?}),
    )
}

pub fn save(tx: &Transaction, v: &Value) -> Result<String> {
    let old = v["projectId"].as_str();
    let id = old
        .map(str::to_owned)
        .unwrap_or_else(|| Uuid::new_v4().to_string());
    let goal = v["goalId"].as_str().ok_or("请选择准备目标")?;
    let ver = v["expectedVersion"].as_i64().ok_or("缺少项目版本")?;
    let current: Option<(i64, String)> = tx
        .query_row(
            "SELECT version,goal_id FROM projects WHERE id=? ORDER BY version DESC LIMIT 1",
            [&id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(err)?;
    if current != old.map(|_| (ver, goal.to_owned())) || old.is_none() && ver != 0 {
        return Err("项目目标或版本已变化".into());
    }
    let facts = v["facts"]
        .as_array()
        .filter(|a| !a.is_empty() && a.len() <= 50)
        .ok_or("项目事实无效")?;
    let mut ids = std::collections::HashSet::new();
    for fact in facts {
        let id = fact["id"]
            .as_str()
            .filter(|id| !id.is_empty())
            .ok_or("缺少事实标识")?;
        if !ids.insert(id)
            || !matches!(
                fact["status"].as_str(),
                Some("unknown" | "stated" | "evidenced")
            )
            || fact["status"] == "evidenced"
                && fact["evidence"].as_str().unwrap_or("").trim().is_empty()
        {
            return Err("请核对事实标识、状态及依据".into());
        }
    }
    let value = json!({"id":id,"goalId":goal,"version":ver+1,"title":v["title"],"facts":facts,"changeReason":v["changeReason"],"createdAt":workspace::now(tx)?});
    tx.execute(
        "INSERT INTO projects VALUES(?,?,?,?)",
        params![id, ver + 1, goal, value.to_string()],
    )
    .map_err(err)?;
    tx.execute("UPDATE goals SET version=version+1 WHERE id=?", [goal])
        .map_err(err)?;
    Ok(id)
}

pub fn model_run(tx: &Transaction, goal: &str, run: &str) -> Result<Value> {
    tx.query_row("SELECT r.model_id,r.model_version FROM chat_runs r JOIN conversations c ON c.id=r.conversation_id WHERE c.goal_id=? AND r.id=? AND r.status='running'",params![goal,run],|r|Ok(json!({"runId":run,"modelId":r.get::<_,String>(0)?,"modelVersion":r.get::<_,i64>(1)?}))).map_err(|_|"本轮对话已结束或目标已变化".into())
}
fn insert_brief(
    tx: &Transaction,
    goal: &str,
    project: &str,
    model: &Value,
    input: &Value,
    revision: Option<Value>,
) -> Result<Value> {
    let raw: String = tx
        .query_row(
            "SELECT payload FROM projects WHERE goal_id=? AND id=? ORDER BY version DESC LIMIT 1",
            params![goal, project],
            |r| r.get(0),
        )
        .map_err(|_| "本目标没有该项目")?;
    let latest: Value = serde_json::from_str(&raw).map_err(err)?;
    if latest["version"] != input["projectVersion"] {
        return Err("项目事实已更新，请核对最新版本".into());
    }
    let facts = latest["facts"].as_array().ok_or("事实缺失")?;
    for key in ["sections", "followups"] {
        let rows = input[key].as_array().ok_or("表达草稿缺少段落或追问")?;
        if key == "sections" && rows.is_empty() {
            return Err("缺少表达段落".into());
        }
        for row in rows {
            for id in row["factIds"]
                .as_array()
                .filter(|refs| !refs.is_empty())
                .ok_or("需要引用事实")?
            {
                let fact = facts
                    .iter()
                    .find(|f| &f["id"] == id)
                    .ok_or("引用的项目事实不存在")?;
                if key == "sections" && fact["status"] == "unknown" {
                    return Err("待核实信息只能用于追问".into());
                }
            }
        }
    }
    let id = Uuid::new_v4().to_string();
    let mut brief = json!({"id":id,"goalId":goal,"projectId":project,"projectVersion":latest["version"],"sections":input["sections"],"followups":input["followups"],"modelRun":model,"createdAt":workspace::now(tx)?});
    if let Some(v) = revision {
        brief["manualRevision"] = v
    }
    tx.execute(
        "INSERT INTO project_briefs VALUES(?,?,?,?,?)",
        params![
            id,
            project,
            latest["version"].as_i64(),
            model["runId"].as_str(),
            brief.to_string()
        ],
    )
    .map_err(err)?;
    Ok(brief)
}
pub fn revise(tx: &Transaction, v: &Value) -> Result<String> {
    let goal = v["goalId"].as_str().ok_or("缺少目标")?;
    let raw: String = tx
        .query_row(
            "SELECT payload FROM project_briefs WHERE id=? AND json_extract(payload,'$.goalId')=?",
            params![v["sourceBriefId"].as_str(), goal],
            |r| r.get(0),
        )
        .map_err(|_| "本目标没有该表达草稿")?;
    let old: Value = serde_json::from_str(&raw).map_err(err)?;
    if old["projectVersion"] != v["projectVersion"] {
        return Err("表达草稿来源版本不一致".into());
    }
    let entry = insert_brief(
        tx,
        goal,
        old["projectId"].as_str().ok_or("项目无效")?,
        &old["modelRun"],
        v,
        Some(json!({"sourceBriefId":old["id"],"reason":v["reason"]})),
    )?;
    tx.execute("UPDATE goals SET version=version+1 WHERE id=?", [goal])
        .map_err(err)?;
    Ok(entry["id"].as_str().unwrap().to_owned())
}
pub fn tool(tx: &Transaction, goal: &str, run: &str, name: &str, input: &Value) -> Result<Value> {
    if name == "save_project_brief" {
        return insert_brief(
            tx,
            goal,
            input["projectId"].as_str().ok_or("缺少项目")?,
            &model_run(tx, goal, run)?,
            input,
            None,
        );
    }
    let offset = input["offset"].as_u64().unwrap_or(0) as usize;
    if name == "list_projects" {
        let mut q=tx.prepare("SELECT id,version,json_extract(payload,'$.title'),json_array_length(payload,'$.facts') FROM projects p WHERE goal_id=? AND version=(SELECT max(version) FROM projects WHERE id=p.id) ORDER BY rowid DESC LIMIT 21 OFFSET ?").map_err(err)?;
        let mut items=q.query_map(params![goal,offset],|r|Ok(json!({"id":r.get::<_,String>(0)?,"version":r.get::<_,i64>(1)?,"title":r.get::<_,String>(2)?,"facts":r.get::<_,i64>(3)?}))).map_err(err)?.collect::<rusqlite::Result<Vec<_>>>().map_err(err)?;
        let next = (items.len() > 20).then(|| offset + 20);
        items.truncate(20);
        return Ok(json!({"items":items,"nextOffset":next}));
    }
    let raw: String = tx
        .query_row(
            "SELECT payload FROM projects WHERE id=? AND version=? AND goal_id=?",
            params![input["id"].as_str(), input["version"].as_i64(), goal],
            |r| r.get(0),
        )
        .map_err(|_| "项目版本不属于本目标")?;
    let mut value: Value = serde_json::from_str(&raw).map_err(err)?;
    let facts = value["facts"].as_array().ok_or("缺少事实")?;
    let next = (facts.len() > offset.saturating_add(3)).then(|| offset + 3);
    value["facts"] = json!(facts.iter().skip(offset).take(3).collect::<Vec<_>>());
    value["nextOffset"] = json!(next);
    Ok(value)
}
