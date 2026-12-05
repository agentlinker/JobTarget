use super::*;

#[tauri::command]
pub fn verify_chat_outcome(app: State<App>, id: i64, outcome: Option<Value>) -> Result<()> {
    let s = app.lock()?;
    let db = &s.workspace;
    let (rid,goal):(String,Option<String>)=db.query_row("SELECT r.id,c.goal_id FROM chat_runs r JOIN conversations c ON c.id=r.conversation_id WHERE r.rowid=? AND r.status='running'",[id],|r|Ok((r.get(0)?,r.get(1)?))).map_err(|_|"本轮已结束")?;
    let assessed = |aid: &str| -> Result<bool> {
        db.query_row("SELECT EXISTS(SELECT 1 FROM attempts a JOIN assessment_revisions f ON f.attempt_id=a.id WHERE a.goal_id=? AND a.id=? AND f.revision=(SELECT max(revision) FROM assessment_revisions WHERE attempt_id=a.id) AND json_extract(f.payload,'$.modelRun.runId')=? AND length(trim(json_extract(f.payload,'$.evidence')))>0 AND instr(a.answer,json_extract(f.payload,'$.evidence'))>0)",params![goal,aid,rid],|r|r.get(0)).map_err(err)
    };
    let mut saved=db.prepare("SELECT json_extract(text,'$.result.id') FROM chat_messages WHERE run_id=? AND role='tool' AND tool_name='save_chat_attempt' AND json_extract(text,'$.ok')=1").map_err(err)?;
    let attempts = saved
        .query_map([&rid], |r| r.get::<_, String>(0))
        .map_err(err)?;
    for aid in attempts {
        if !assessed(&aid.map_err(err)?)? {
            return Err("原答已保存，本轮评估尚未保存；可继续评估该作答".into());
        }
    }
    let Some(v) = outcome else { return Ok(()) };
    match v["kind"].as_str() {
        Some("practice") => Ok(()),
        Some("plan") => {
            let ok:bool=db.query_row("SELECT EXISTS(SELECT 1 FROM chat_messages m JOIN plans p ON p.id=json_extract(m.text,'$.result.id') WHERE m.run_id=? AND m.role='tool' AND m.tool_name IN ('propose_task_moves','propose_plan_draft','propose_diagnostic_plan','propose_review','propose_interview_followup') AND json_extract(m.text,'$.ok')=1 AND p.goal_id=? AND p.status='draft')",params![rid,goal],|r|r.get(0)).map_err(err)?;
            if ok {
                Ok(())
            } else {
                Err("本轮尚未保存计划草稿。可补充信息继续，或切换为讨论与建议".into())
            }
        }
        Some("assessment") if assessed(v["attemptId"].as_str().ok_or("缺少作答标识")?)? => {
            Ok(())
        }
        Some("assessment") => Err("本轮尚未保存指定作答的评估及原文依据".into()),
        _ => Err("未知成果要求".into()),
    }
}
