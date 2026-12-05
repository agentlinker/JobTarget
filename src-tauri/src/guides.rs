use super::*;
use rusqlite::Transaction;
use uuid::Uuid;

#[tauri::command]
pub fn guide_history(app: State<App>, goal_id: String) -> Result<Vec<Value>> {
    projects::scoped_rows(&app.lock()?.workspace,"SELECT g.payload FROM study_guides g JOIN plans p ON p.id=g.plan_id WHERE p.goal_id=? ORDER BY g.rowid DESC",&goal_id)
}
fn read(tx: &Transaction, goal: &str, id: &Value) -> Result<Value> {
    let text:String=tx.query_row("SELECT g.payload FROM study_guides g JOIN plans p ON p.id=g.plan_id WHERE p.goal_id=? AND g.id=?",params![goal,id.as_str()],|r|r.get(0)).map_err(|_|"导学不属于当前目标")?;
    serde_json::from_str(&text).map_err(err)
}
fn latest(tx: &Transaction, g: &Value) -> Result<String> {
    tx.query_row("SELECT id FROM study_guides WHERE plan_id=? AND json_extract(payload,'$.taskId')=? ORDER BY rowid DESC LIMIT 1",params![g["planId"].as_str(),g["taskId"].as_str()],|r|r.get(0)).map_err(err)
}
fn sources(tx: &Transaction, goal: &str, g: &Value) -> Result<()> {
    let sources = g["sources"]
        .as_array()
        .filter(|a| !a.is_empty())
        .ok_or("导学需要引用来源")?;
    for source in sources {
        let quote = source["quote"]
            .as_str()
            .filter(|s| !s.trim().is_empty())
            .ok_or("缺少原文")?;
        let valid:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM materials m WHERE m.goal_id=? AND m.id=? AND m.version=? AND m.version=(SELECT max(version) FROM materials WHERE id=m.id) AND instr(m.content,?)>0)",params![goal,source["materialId"].as_str(),source["version"].as_i64(),quote],|r|r.get(0)).map_err(err)?;
        if !valid {
            return Err("请逐字引用本目标最新版本的材料".into());
        }
    }
    for key in ["outline", "tradeoffs"] {
        for row in g[key].as_array().ok_or("导学结构无效")? {
            if !row["sourceIndexes"].as_array().is_some_and(|refs| {
                !refs.is_empty()
                    && refs
                        .iter()
                        .all(|i| i.as_u64().is_some_and(|n| n < sources.len() as u64))
            }) {
                return Err("导学引用序号无效".into());
            }
        }
    }
    Ok(())
}
fn insert(tx: &Transaction, goal: &str, mut g: Value, model: &Value) -> Result<Value> {
    let valid:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM plans p JOIN tasks t ON t.plan_id=p.id WHERE p.goal_id=? AND p.status='active' AND p.id=? AND p.version=? AND t.id=?)",params![goal,g["planId"].as_str(),g["planVersion"].as_i64(),g["taskId"].as_str()],|r|r.get(0)).map_err(err)?;
    if !valid {
        return Err("请重新读取启用计划和任务版本".into());
    }
    sources(tx, goal, &g)?;
    let id = Uuid::new_v4().to_string();
    g["id"] = json!(id);
    g["goalId"] = json!(goal);
    g["createdAt"] = json!(workspace::now(tx)?);
    g["modelRun"] = model.clone();
    tx.execute(
        "INSERT INTO study_guides VALUES(?,?,?,?)",
        params![
            id,
            g["planId"].as_str(),
            model["runId"].as_str(),
            g.to_string()
        ],
    )
    .map_err(err)?;
    Ok(g)
}
pub fn revise(tx: &Transaction, v: &Value) -> Result<String> {
    let goal = v["goalId"].as_str().ok_or("缺少目标")?;
    let old = read(tx, goal, &v["sourceGuideId"])?;
    if old["id"] != latest(tx, &old)? {
        return Err("已有更新导学，请从最新修订".into());
    }
    let mut g = v["content"].clone();
    g["planId"] = old["planId"].clone();
    g["taskId"] = old["taskId"].clone();
    g["planVersion"] = v["expectedPlanVersion"].clone();
    g["manualRevision"] = json!({"sourceGuideId":old["id"],"reason":v["reason"]});
    let result = insert(tx, goal, g, &old["modelRun"])?;
    tx.execute("UPDATE goals SET version=version+1 WHERE id=?", [goal])
        .map_err(err)?;
    Ok(result["id"].as_str().unwrap().to_string())
}
pub fn tool(tx: &Transaction, goal: &str, run: &str, name: &str, input: Value) -> Result<Value> {
    if name == "save_study_guide" {
        let g = insert(tx, goal, input, &projects::model_run(tx, goal, run)?)?;
        return Ok(
            json!({"id":g["id"],"title":g["title"],"taskId":g["taskId"],"status":"saved_for_study"}),
        );
    }
    let g = read(tx, goal, &input["id"])?;
    let raw = g.to_string();
    let offset = input["offset"].as_u64().unwrap_or(0) as usize;
    let mut chars = raw.chars().skip(offset);
    let text: String = chars.by_ref().take(12000).collect();
    Ok(
        json!({"latestGuideId":latest(tx,&g)?,"content":text,"nextOffset":chars.next().map(|_|offset+12000)}),
    )
}
pub fn record(tx: &Transaction, v: &Value) -> Result<String> {
    let goal = v["goalId"].as_str().ok_or("缺少目标")?;
    let topic:String=tx.query_row("SELECT t.topic_id FROM plans p JOIN tasks t ON t.plan_id=p.id WHERE p.goal_id=? AND p.id=? AND t.id=? AND p.status='active'",params![goal,v["planId"].as_str(),v["taskId"].as_str()],|r|r.get(0)).map_err(|_|"请选择本目标启用计划中的任务")?;
    if !v["guideId"].is_null() {
        let guide = read(tx, goal, &v["guideId"])?;
        if guide["planId"] != v["planId"]
            || guide["taskId"] != v["taskId"]
            || guide["question"] != v["question"]
        {
            return Err("题目或任务与导学不一致".into());
        }
        sources(tx, goal, &guide)?;
    }
    let question = v["question"]
        .as_str()
        .filter(|s| !s.trim().is_empty() && s.chars().count() <= 10000)
        .ok_or("练习题目无效")?;
    let answer = v["answer"]
        .as_str()
        .filter(|s| !s.trim().is_empty() && s.chars().count() <= 50000)
        .ok_or("练习回答无效")?;
    let id = Uuid::new_v4().to_string();
    tx.execute("INSERT INTO attempts(id,goal_id,plan_id,task_id,topic_id,question,answer,hinted,variant,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",params![id,goal,v["planId"].as_str(),v["taskId"].as_str(),topic,question,answer,v["hinted"].as_bool().ok_or("缺少提示标记")?,v["variant"].as_bool().ok_or("缺少变式标记")?,workspace::now(tx)?]).map_err(err)?;
    if let Some(g) = v["guideId"].as_str() {
        tx.execute(
            "INSERT INTO study_guide_attempts VALUES(?,?)",
            params![id, g],
        )
        .map_err(err)?;
    }
    tx.execute("UPDATE goals SET version=version+1 WHERE id=?", [goal])
        .map_err(err)?;
    Ok(id)
}
