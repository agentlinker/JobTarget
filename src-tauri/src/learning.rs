use super::*;
use rusqlite::Transaction;

fn field<'a>(value: &'a Value, key: &str) -> Result<&'a str> {
    value[key]
        .as_str()
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| format!("缺少 {key}"))
}

fn attempt(tx: &Transaction, goal: &str, id: &str) -> Result<Value> {
    let raw:String=tx.query_row("SELECT json_object('id',id,'goalId',goal_id,'planId',plan_id,'taskId',task_id,'topicId',topic_id,'question',question,'answer',answer,'hinted',json(CASE hinted WHEN 0 THEN 'false' ELSE 'true' END),'variant',json(CASE variant WHEN 0 THEN 'false' ELSE 'true' END),'corrections',json((SELECT json_group_array(json(payload)) FROM (SELECT payload FROM corrections WHERE attempt_id=a.id ORDER BY revision DESC LIMIT 1))),'assessment',(SELECT json(payload) FROM assessment_revisions WHERE attempt_id=a.id ORDER BY revision DESC LIMIT 1)) FROM attempts a WHERE goal_id=? AND id=?",params![goal,id],|r|r.get(0)).map_err(|_|"本目标没有该作答")?;
    serde_json::from_str(&raw).map_err(err)
}

fn record(tx: &Transaction, goal: &str, cid: &str, run: &str, input: &Value) -> Result<Value> {
    let ready:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM jobs WHERE goal_id=?1) AND EXISTS(SELECT 1 FROM materials WHERE goal_id=?1 AND kind IN('resume','background','project'))",[goal],|r|r.get(0)).map_err(err)?;
    if !ready {
        return Err("请先保存岗位 JD 与本人经历".into());
    }
    let question = field(input, "question")?;
    let (mid, answer): (String, String) = tx
        .query_row(
            "SELECT id,text FROM chat_messages WHERE run_id=? AND role='user'",
            [run],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(err)?;
    let valid:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM chat_messages m JOIN chat_runs r ON r.id=m.run_id WHERE m.id=? AND m.role='assistant' AND r.conversation_id=? AND r.status='completed' AND r.rowid<(SELECT rowid FROM chat_runs WHERE id=?) AND instr(m.text,?)>0)",params![field(input,"questionMessageId")?,cid,run,question],|r|r.get(0)).map_err(err)?;
    if !valid {
        return Err("请逐字引用本会话较早轮次的教练题目".into());
    }
    let plan = input["planId"].as_str();
    let task = input["taskId"].as_str();
    let topic=match(plan,task){
        (None,None)=>field(input,"topicId")?.to_owned(),
        (Some(p),Some(t))=>tx.query_row("SELECT t.topic_id FROM tasks t JOIN plans p ON p.id=t.plan_id WHERE p.id=? AND t.id=? AND p.goal_id=? AND p.status='active'",params![p,t,goal],|r|r.get(0)).map_err(|_|"任务不属于启用计划")?,
        _=>return Err("计划与任务必须同时指定".into())
    };
    let hinted = input["hinted"].as_bool().ok_or("缺少提示标记")?;
    let variant = input["variant"].as_bool().ok_or("缺少变式标记")?;
    // Each user message supplies at most one answer, even if the provider retries with a new call id.
    let id = format!("chat-attempt-{mid}");
    if let Ok(old) = attempt(tx, goal, &id) {
        if old["question"] != question
            || old["planId"] != input["planId"]
            || old["taskId"] != input["taskId"]
            || old["topicId"] != topic
            || old["hinted"] != hinted
            || old["variant"] != variant
        {
            return Err("该消息已用于另一份作答".into());
        }
        return Ok(old);
    }
    tx.execute("INSERT INTO attempts(id,goal_id,plan_id,task_id,topic_id,question,answer,hinted,variant,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",params![id,goal,plan,task,topic,question,answer,hinted,variant,workspace::now(tx)?]).map_err(err)?;
    tx.execute("UPDATE goals SET version=version+1 WHERE id=?", [goal])
        .map_err(err)?;
    attempt(tx, goal, &id)
}

pub fn execute(
    tx: &Transaction,
    goal: &str,
    cid: &str,
    run: &str,
    name: &str,
    mut input: Value,
) -> Result<Value> {
    match name {
        "save_chat_attempt" => record(tx, goal, cid, run, &input),
        "read_attempt" => attempt(tx, goal, field(&input, "id")?),
        "list_attempts" => {
            let offset = input["offset"].as_u64().unwrap_or(0);
            let mut st=tx.prepare("SELECT id,topic_id,substr(question,1,240) FROM attempts WHERE goal_id=? ORDER BY rowid DESC LIMIT 21 OFFSET ?").map_err(err)?;
            let mut items=st.query_map(params![goal,offset],|r|Ok(json!({"id":r.get::<_,String>(0)?,"topicId":r.get::<_,String>(1)?,"question":r.get::<_,String>(2)?}))).map_err(err)?.collect::<rusqlite::Result<Vec<_>>>().map_err(err)?;
            let next = if items.len() > 20 {
                items.pop();
                Some(offset + 20)
            } else {
                None
            };
            Ok(json!({"items":items,"nextOffset":next}))
        }
        "save_model_assessment" => {
            let id = field(&input, "attemptId")?.to_owned();
            let a = attempt(tx, goal, &id)?;
            let (model, mv): (String, i64) = tx
                .query_row(
                    "SELECT model_id,model_version FROM chat_runs WHERE id=?",
                    [run],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .map_err(err)?;
            // A provider retry may use a fresh call ID for the same assessment.
            let prior = &a["assessment"];
            input = if prior["modelRun"]["runId"].as_str() == Some(run) {
                prior.clone()
            } else {
                reviews::assess(tx, goal, input,
                    Some(json!({"modelId":model,"modelVersion":mv,"runId":run})))?
            };
            let active: bool = tx
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM plans WHERE goal_id=? AND status='active')",
                    [goal],
                    |r| r.get(0),
                )
                .map_err(err)?;
            input["followUp"] = json!({"focus":input["gaps"],"topicId":a["topicId"],"requiresUserChoice":true,"planAction":if active{"adjust"}else{"create"}});
            Ok(input)
        }
        _ => Err("未知训练操作".into()),
    }
}

#[tauri::command]
pub fn practice_records(app: State<App>, goal_id: String) -> Result<Vec<Value>> {
    records(&app.lock()?.workspace, &goal_id)
}
pub fn records(db: &Connection, goal_id: &str) -> Result<Vec<Value>> {
    let mut q=db.prepare("SELECT json_object('id',id,'goalId',goal_id,'planId',plan_id,'guideId',(SELECT guide_id FROM study_guide_attempts WHERE attempt_id=a.id),'linkedPlanIds',(SELECT json_group_array(plan_id) FROM plan_attempt_links WHERE attempt_id=a.id),'corrections',json((SELECT json_group_array(json(payload)) FROM (SELECT payload FROM corrections WHERE attempt_id=a.id ORDER BY revision DESC))),'taskId',task_id,'hinted',json(iif(hinted,'true','false')),'variant',json(iif(variant,'true','false')),'sequence',a.rowid,'topicId',topic_id,'question',question,'answer',answer,'createdAt',created_at,'assessments',json((SELECT json_group_array(json(payload)) FROM (SELECT payload FROM assessment_revisions WHERE attempt_id=a.id ORDER BY revision DESC)))) FROM attempts a WHERE goal_id=? ORDER BY rowid DESC").map_err(err)?;
    let rows = q
        .query_map([goal_id], |r| r.get::<_, String>(0))
        .map_err(err)?;
    rows.map(|r| serde_json::from_str(&r.map_err(err)?).map_err(err))
        .collect()
}
