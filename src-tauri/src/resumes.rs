use super::*;
use rusqlite::Transaction;
use uuid::Uuid;

pub fn target(db: &Connection, goal: &str, t: &Value) -> Result<String> {
    db.query_row("SELECT jd.id FROM jobs j JOIN materials jd ON jd.id=json_extract(j.payload,'$.jdMaterialId') AND jd.goal_id=j.goal_id AND jd.kind='jd' JOIN materials b ON b.goal_id=j.goal_id AND b.kind='resume' WHERE j.goal_id=? AND j.id=? AND j.version=? AND jd.version=? AND b.id=? AND b.version=? AND j.version=(SELECT max(version) FROM jobs WHERE id=j.id) AND jd.version=(SELECT max(version) FROM materials WHERE id=jd.id) AND b.version=(SELECT max(version) FROM materials WHERE id=b.id)",params![goal,t["jobId"].as_str(),t["jobVersion"].as_i64(),t["jdMaterialVersion"].as_i64(),t["baseMaterialId"].as_str(),t["baseMaterialVersion"].as_i64()],|r|r.get(0)).map_err(|_|"岗位、JD 或基础简历不属于当前目标，或版本已变化".into())
}
fn capabilities(db: &Connection, goal: &str) -> Result<Vec<Value>> {
    let mut st=db.prepare("WITH latest AS (SELECT a.topic_id,a.hinted,a.variant,a.answer,a.created_at,a.rowid AS seq,(SELECT payload FROM assessment_revisions WHERE attempt_id=a.id ORDER BY revision DESC LIMIT 1) AS feedback FROM attempts a WHERE goal_id=?1), evidence AS (SELECT *,row_number() OVER(PARTITION BY topic_id ORDER BY created_at DESC,seq DESC) AS n FROM latest WHERE json_extract(feedback,'$.source') IN('manual','model') AND length(trim(json_extract(feedback,'$.rationale')))>0 AND length(trim(json_extract(feedback,'$.evidence')))>0 AND instr(answer,json_extract(feedback,'$.evidence'))>0) SELECT topics.topic_id,CASE WHEN e.n IS NULL THEN 'unverified' WHEN e.hinted THEN 'needs_prompt' WHEN NOT e.variant AND json_extract(e.feedback,'$.level')='transfer' THEN 'independent' ELSE json_extract(e.feedback,'$.level') END FROM (SELECT DISTINCT topic_id FROM latest) topics LEFT JOIN evidence e ON e.topic_id=topics.topic_id AND e.n=1 ORDER BY topics.topic_id").map_err(err)?;
    let rows = st
        .query_map([goal], |r| {
            Ok(json!({"topicId":r.get::<_,String>(0)?,"level":r.get::<_,String>(1)?}))
        })
        .map_err(err)?;
    rows.collect::<rusqlite::Result<Vec<_>>>().map_err(err)
}
pub fn execute(tx: &Transaction, run: &str, t: &Value, name: &str, mut v: Value) -> Result<Value> {
    let (goal,model,ver):(String,String,i64)=tx.query_row("SELECT c.goal_id,r.model_id,r.model_version FROM chat_runs r JOIN conversations c ON c.id=r.conversation_id WHERE r.id=? AND r.status='running'",[run],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?))).map_err(err)?;
    let jd = target(tx, &goal, t)?;
    if name == "read_resume_target" {
        let raw: String = tx
            .query_row(
                "SELECT payload FROM jobs WHERE id=? AND version=?",
                params![t["jobId"].as_str(), t["jobVersion"].as_i64()],
                |r| r.get(0),
            )
            .map_err(err)?;
        let job: Value = serde_json::from_str(&raw).map_err(err)?;
        return Ok(
            json!({"target":t,"jdMaterialId":jd,"company":job["company"],"jobTitle":job["title"],"capabilities":capabilities(tx,&goal)?}),
        );
    }
    if let Some(prior) = tx
        .query_row(
            "SELECT id FROM tailored_resumes WHERE run_id=? AND version=1",
            [run],
            |r| r.get::<_, String>(0),
        )
        .optional()
        .map_err(err)?
    {
        return Ok(json!({"id":prior,"status":"draft"}));
    }
    let sources = v["sources"].as_array().ok_or("缺少本人材料证据")?;
    if !sources
        .iter()
        .any(|s| s["materialId"] == t["baseMaterialId"] && s["version"] == t["baseMaterialVersion"])
    {
        return Err("必须引用选定基础简历的原文".into());
    }
    for source in sources {
        let quote = source["quote"]
            .as_str()
            .filter(|q| !q.trim().is_empty())
            .ok_or("缺少引用")?;
        let ok:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM materials WHERE goal_id=? AND id=? AND version=? AND kind IN('resume','background','project') AND instr(content,?)>0)",params![goal,source["materialId"].as_str(),source["version"].as_i64(),quote],|r|r.get(0)).map_err(err)?;
        if !ok {
            return Err("引用必须是本目标本人材料中的原句".into());
        }
    }
    let id = Uuid::new_v4().to_string();
    v["id"] = json!(id);
    v["version"] = json!(1);
    v["target"] = t.clone();
    v["jdMaterialId"] = json!(jd);
    v["goalId"] = json!(goal);
    v["createdAt"] = json!(workspace::now(tx)?);
    v["editedByUser"] = json!(false);
    v["status"] = json!("draft");
    v["capabilities"] = json!(capabilities(tx, &goal)?);
    v["modelRun"] = json!({"runId":run,"modelId":model,"modelVersion":ver});
    tx.execute(
        "INSERT INTO tailored_resumes VALUES(?,1,?,?,?)",
        params![id, goal, run, v.to_string()],
    )
    .map_err(err)?;
    Ok(json!({"id":id,"version":1,"status":"draft"}))
}
pub fn revise(tx: &Transaction, input: &Value) -> Result<String> {
    let id = input["id"].as_str().ok_or("缺少定向简历标识")?;
    let raw:String=tx.query_row("SELECT payload FROM tailored_resumes WHERE id=? AND goal_id=? ORDER BY version DESC LIMIT 1",params![id,input["goalId"].as_str()],|r|r.get(0)).map_err(|_|"目标中没有这份定向简历")?;
    let mut v: Value = serde_json::from_str(&raw).map_err(err)?;
    if v["version"] != input["expectedVersion"] {
        return Err("简历版本已变化".into());
    }
    if !matches!(input["status"].as_str(), Some("draft" | "submitted")) {
        return Err("投递状态无效".into());
    }
    for k in ["title", "content", "status"] {
        v[k] = input[k].clone()
    }
    let next = v["version"].as_i64().ok_or("简历版本无效")? + 1;
    v["version"] = json!(next);
    v["editedByUser"] = json!(true);
    v["createdAt"] = json!(workspace::now(tx)?);
    tx.execute(
        "INSERT INTO tailored_resumes VALUES(?,?,?,?,?)",
        params![
            id,
            next,
            v["goalId"].as_str(),
            v["modelRun"]["runId"].as_str(),
            v.to_string()
        ],
    )
    .map_err(err)?;
    Ok(id.to_string())
}
#[tauri::command]
pub fn resume_history(app: State<App>, goal_id: String) -> Result<Vec<Value>> {
    let s = app.lock()?;
    let mut q = s
        .workspace
        .prepare("SELECT payload FROM tailored_resumes WHERE goal_id=? ORDER BY rowid DESC")
        .map_err(err)?;
    let rows = q
        .query_map([goal_id], |r| r.get::<_, String>(0))
        .map_err(err)?;
    rows.map(|r| serde_json::from_str(&r.map_err(err)?).map_err(err))
        .collect()
}
