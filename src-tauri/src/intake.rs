use super::*;
use rusqlite::Transaction;
use uuid::Uuid;
fn uid() -> String {
    Uuid::new_v4().to_string()
}
fn source(db: &Connection, cid: &str, v: &Value) -> Result<Value> {
    let text = v["content"].as_str().unwrap_or("");
    match (v["sourceMessageId"].as_str(), v["attachmentId"].as_str()) {
        (Some(mid), None) => {
            let full:String=db.query_row("SELECT m.text FROM chat_messages m JOIN chat_runs r ON r.id=m.run_id WHERE m.id=? AND r.conversation_id=? AND m.role='user'",params![mid,cid],|r|r.get(0)).map_err(|_|"请引用本会话的用户原文")?;
            let content = if text.is_empty() { full.as_str() } else { text };
            if content.trim().is_empty() || !full.contains(content) {
                return Err("引用与用户原文不一致".into());
            }
            Ok(json!({"content":content,"source":format!("聊天本人录入：{mid}")}))
        }
        (None, Some(aid)) => {
            let raw: String = db
                .query_row(
                    "SELECT payload FROM chat_attachments WHERE id=? AND conversation_id=?",
                    params![aid, cid],
                    |r| r.get(0),
                )
                .map_err(|_| "附件不属于本会话")?;
            let a: Value = serde_json::from_str(&raw).map_err(err)?;
            if !text.is_empty() && a["content"] != text {
                return Err("请引用附件原文".into());
            }
            Ok(
                json!({"content":a["content"],"source":a["originalFile"]["name"],"originalFile":a["originalFile"]}),
            )
        }
        _ => Err("请选择一种原文来源".into()),
    }
}
fn goal_version(db: &Connection, goal: &Option<String>) -> Result<Option<i64>> {
    goal.as_ref()
        .map(|g| {
            db.query_row("SELECT version FROM goals WHERE id=?", [g], |r| {
                r.get::<_, i64>(0)
            })
            .map_err(err)
        })
        .transpose()
}
pub fn list(db: &Connection, cid: &str) -> Result<Vec<Value>> {
    let mut st = db
        .prepare("SELECT payload FROM intake_proposals WHERE conversation_id=? ORDER BY rowid")
        .map_err(err)?;
    let rows = st
        .query_map([cid], |r| r.get::<_, String>(0))
        .map_err(err)?;
    rows.map(|s| serde_json::from_str(&s.map_err(err)?).map_err(err))
        .collect()
}
fn result_rows(db: &Connection, query: &str, bind: &str) -> Result<Vec<Value>> {
    let mut st = db.prepare(query).map_err(err)?;
    let rows = st
        .query_map([bind], |r| r.get::<_, String>(0))
        .map_err(err)?;
    rows.map(|s| serde_json::from_str(&s.map_err(err)?).map_err(err))
        .collect()
}
pub fn execute(tx: &Transaction, run_num: i64, tool: &str, mut args: Value) -> Result<Value> {
    let (run,cid,goal):(String,String,Option<String>)=tx.query_row("SELECT r.id,c.id,c.goal_id FROM chat_runs r JOIN conversations c ON c.id=r.conversation_id WHERE r.rowid=? AND r.status='running'",[run_num],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?))).map_err(err)?;
    if tool=="load_method" {
        let method=args["method"].as_str().ok_or("方法名无效")?;
        if goal.is_none()||!matches!(method,"planning"|"diagnostic"|"assessment"|"study"|"project"|"interview"|"memory"){return Err("未知教练方法".into());}
        return Ok(json!({"method":method}));
    }
    if matches!(
        tool,
        "search_conversations" | "list_conversations" | "read_conversation"
    ) {
        return memory::read_tool(tx, goal.as_deref().ok_or("请先保存目标")?, tool, &args);
    }
    if matches!(
        tool,
        "save_chat_attempt" | "list_attempts" | "read_attempt" | "save_model_assessment"
    ) {
        return learning::execute(
            tx,
            goal.as_deref().ok_or("请先保存目标")?,
            &cid,
            &run,
            tool,
            args,
        );
    }
    if matches!(tool, "read_study_guide" | "save_study_guide") {
        return guides::tool(tx, goal.as_deref().ok_or("请先保存目标")?, &run, tool, args);
    }
    if matches!(
        tool,
        "list_projects" | "read_project" | "save_project_brief"
    ) {
        return projects::tool(
            tx,
            goal.as_deref().ok_or("请先保存目标")?,
            &run,
            tool,
            &args,
        );
    }
    if matches!(tool, "list_interviews" | "read_interview") {
        return interviews::tool(tx, goal.as_deref().ok_or("请先确认目标")?, tool, &args);
    }
    if matches!(tool, "read_diagnostic" | "save_diagnostic_proposal") {
        return diagnostics::tool(tx, goal.as_deref().ok_or("请先保存目标")?, &run, tool, args);
    }
    if tool == "apply_progress_instruction" {
        let current = goal.as_deref().ok_or("缺少目标")?;
        let cmd = args["command"].as_str().ok_or("缺少操作")?;
        let mut input = args["input"].clone();
        if input["goalId"] != current
            || !matches!(cmd, "completeTask" | "changeTask" | "undoChange")
        {
            return Err("指令不属于当前目标".into());
        }
        let key = format!("agent-progress:{run}");
        if let Some(text)=tx.query_row("SELECT text FROM chat_messages WHERE run_id=? AND tool_name='apply_progress_instruction' AND json_extract(text,'$.ok')=1 LIMIT 1",[&run],|r|r.get::<_,String>(0)).optional().map_err(err)?{
            let old:Value=serde_json::from_str(&text).map_err(err)?;return Ok(old["result"].clone())
        }
        input["operationId"] = json!(key);
        let id = planning::change(tx, cmd, &input)?;
        let p = planning::list(tx, current)?
            .into_iter()
            .find(|p| p["id"] == id)
            .ok_or("计划不存在")?;
        let t = p["tasks"]
            .as_array()
            .and_then(|ts| ts.iter().find(|t| t["id"] == input["taskId"]))
            .ok_or("任务不存在")?;
        return Ok(
            json!({"planId":id,"version":p["version"],"taskTitle":t["title"],"actualMinutes":t["actualMinutes"],"status":t["status"],"startDate":t["startDate"],"endDate":t["endDate"]}),
        );
    }
    if matches!(
        tool,
        "propose_plan_draft" | "propose_task_moves"
            | "propose_diagnostic_plan"
            | "propose_review"
            | "propose_interview_followup"
    ) {
        let id = planning::draft(tx, goal.as_deref().ok_or("请先保存目标")?, &args)?;
        return Ok(json!({"id":id,"status":"draft","instruction":"请用户在复习计划页确认启用"}));
    }
    if tool == "read_plan_state" {
        let plans = planning::list(tx, goal.as_deref().ok_or("请先保存目标")?)?;
        return Ok(
            json!({"studyGuides":result_rows(tx,"SELECT json_object('id',g.id,'taskId',json_extract(g.payload,'$.taskId'),'planId',g.plan_id,'title',json_extract(g.payload,'$.title')) FROM study_guides g JOIN plans p ON p.id=g.plan_id WHERE p.goal_id=? AND p.status='active' ORDER BY g.rowid DESC LIMIT 40",goal.as_deref().ok_or("请选择目标")?)?,"active":plans.iter().find(|p|p["status"]=="active"),"drafts":plans.iter().filter(|p|p["status"]=="draft").map(|p|json!({"id":p["id"],"title":p["title"]})).collect::<Vec<_>>()}),
        );
    }
    if tool == "read_goal_material" {
        let goal = goal.as_deref().ok_or("请先保存目标")?;
        let offset = args["offset"]
            .as_u64()
            .filter(|v| *v <= 200_000)
            .ok_or("偏移量无效")?;
        let raw:String=tx.query_row("SELECT json_object('content',substr(content,?1+1,12000),'nextOffset',CASE WHEN length(content)>?1+12000 THEN ?1+12000 END,'title',title) FROM materials WHERE goal_id=?2 AND id=?3 AND version=?4",params![offset,goal,args["id"].as_str(),args["version"].as_i64()],|r|r.get(0)).map_err(|_|"当前目标没有这份材料或版本")?;
        return serde_json::from_str(&raw).map_err(err);
    }
    if tool == "read_intake_state" {
        let subject:Option<String>=tx.query_row("SELECT json_object('kind',kind,'id',object_id) FROM conversation_subjects WHERE conversation_id=?",[&cid],|r|r.get(0)).optional().map_err(err)?;
        let subject: Option<Value> = subject
            .map(|s| serde_json::from_str(&s).map_err(err))
            .transpose()?;
        let attachments=result_rows(tx,"SELECT json_object('id',id,'name',json_extract(payload,'$.originalFile.name'),'characters',length(json_extract(payload,'$.content'))) FROM chat_attachments WHERE conversation_id=? ORDER BY rowid DESC LIMIT 30",&cid)?;
        let messages=result_rows(tx,"SELECT json_object('id',m.id,'text',substr(m.text,1,4000)) FROM chat_messages m JOIN chat_runs r ON r.id=m.run_id WHERE r.conversation_id=? AND m.role='user' ORDER BY m.rowid DESC LIMIT 10",&cid)?;
        let facts=match goal.as_ref(){Some(g)=>tx.query_row("SELECT json_object('id',id,'diagnosticVersion',(SELECT coalesce(max(version),0) FROM diagnostics WHERE goal_id=g.id),'calendar',CASE WHEN start_date IS NULL THEN NULL ELSE json_object('startDate',start_date,'endDate',end_date,'weeklyMinutes',json(weekly_minutes),'exceptions',json(exceptions)) END,'name',name,'description',description,'timezone',timezone,'budgetConfirmed',start_date IS NOT NULL,'version',version,'hasJob',EXISTS(SELECT 1 FROM jobs WHERE goal_id=g.id),'hasExperience',EXISTS(SELECT 1 FROM materials WHERE goal_id=g.id AND kind IN('resume','background','project'))) FROM goals g WHERE id=?",[g],|r|r.get::<_,String>(0)).map_err(err).and_then(|s|serde_json::from_str(&s).map_err(err))?,None=>Value::Null};
        let catalog = if let Some(g) = goal.as_deref() {
            result_rows(tx,"SELECT json_object('id',id,'title',title,'version',version,'kind',kind) FROM materials m WHERE goal_id=? AND version=(SELECT MAX(version) FROM materials WHERE id=m.id) ORDER BY rowid DESC",g)?
        } else {
            vec![]
        };
        let jobs=if let Some(g)=goal.as_deref(){result_rows(tx,"SELECT payload FROM jobs j WHERE goal_id=? AND version=(SELECT MAX(version) FROM jobs WHERE id=j.id) ORDER BY rowid DESC",g)?}else{vec![]};
        let evidence=if let Some(g)=goal.as_deref(){result_rows(tx,"SELECT json_object('id',a.id,'topicId',a.topic_id,'hinted',json(iif(a.hinted,'true','false')),'variant',json(iif(a.variant,'true','false')),'revision',f.revision,'level',json_extract(f.payload,'$.level'),'source',json_extract(f.payload,'$.source'),'gaps',json_extract(f.payload,'$.gaps')) FROM attempts a LEFT JOIN assessment_revisions f ON f.attempt_id=a.id AND f.revision=(SELECT max(revision) FROM assessment_revisions WHERE attempt_id=a.id) WHERE a.goal_id=? ORDER BY a.rowid DESC LIMIT 20",g)?}else{vec![]};
        let task:Option<String>=tx.query_row("SELECT json_object('planId',t.plan_id,'taskId',t.id,'title',t.title,'topicId',t.topic_id,'acceptance',t.acceptance) FROM conversations c JOIN tasks t ON t.plan_id=c.plan_id AND t.id=c.task_id WHERE c.id=?",[&cid],|r|r.get(0)).optional().map_err(err)?;
        let task:Option<Value>=task.map(|s|serde_json::from_str(&s).map_err(err)).transpose()?;
        let questions=result_rows(tx,"SELECT json_object('id',m.id,'text',substr(m.text,1,10000)) FROM chat_messages m JOIN chat_runs r ON r.id=m.run_id WHERE r.conversation_id=? AND r.status='completed' AND m.role='assistant' ORDER BY m.rowid DESC LIMIT 3",&cid)?;
        return Ok(
            json!({"task":task,"subject":subject,"jobs":jobs,"practiceEvidence":evidence,"materials":catalog,"previousAssistantMessages":questions,"today":workspace::now(tx)?,"proposals":list(tx,&cid)?.iter().map(|p|json!({"id":p["id"],"kind":p["input"]["kind"],"status":p["status"]})).collect::<Vec<_>>(),"goalId":goal,"goal":facts,"messages":messages,"attachments":attachments}),
        );
    }
    if tool == "read_intake_attachment" {
        let id = args["id"].as_str().ok_or("缺少附件标识")?;
        let start = args["offset"].as_u64().ok_or("偏移量无效")?.min(200_000);
        return tx.query_row("SELECT json_object('content',substr(json_extract(payload,'$.content'),?+1,12000),'nextOffset',CASE WHEN length(json_extract(payload,'$.content'))>?+12000 THEN ?+12000 END) FROM chat_attachments WHERE id=? AND conversation_id=?",params![start,start,start,id,cid],|r|r.get::<_,String>(0)).map_err(|_|"本会话没有此附件".into()).and_then(|v|serde_json::from_str(&v).map_err(err));
    }
    let kind = tool.strip_prefix("propose_intake_").ok_or("工具未开放")?;
    if !matches!(kind, "goal" | "job" | "material" | "budget") || (kind == "goal") != goal.is_none()
    {
        return Err("请检查目标与当前会话的关联".into());
    }
    args["kind"] = json!(kind);
    if matches!(kind, "job" | "material") {
        args["content"] = source(tx, &cid, &args)?["content"].clone();
    }
    if kind == "budget" && args["update"]["id"] != json!(goal) {
        return Err("预算不属于当前目标".into());
    }
    for old in list(tx, &cid)? {
        if old["input"] == args && old["runId"] == run {
            return Ok(json!({"id":old["id"],"status":old["status"]}));
        }
    }
    let id = uid();
    let p = json!({"id":id,"conversationId":cid,"runId":run,"goalId":goal,"baseGoalVersion":goal_version(tx,&goal)?,"input":args,"status":"pending","resultId":null,"createdAt":super::workspace::now(tx)?});
    tx.execute(
        "INSERT INTO intake_proposals VALUES(?,?,?,?)",
        params![id, cid, run, p.to_string()],
    )
    .map_err(err)?;
    Ok(json!({"id":id,"status":"pending","instruction":"等待用户在对话中确认"}))
}
#[tauri::command]
pub fn coach_tool(
    app: State<App>,
    id: i64,
    call_id: String,
    name: String,
    args: Value,
) -> Result<String> {
    let mut s = app.lock()?;
    if !s
        .active
        .as_ref()
        .is_some_and(|a| a.id == id && a.probe.is_none() && !a.stop.is_cancelled())
    {
        return Err("当前运行已结束".into());
    }
    if let Some(recovery) = s.active.as_ref().and_then(|a| a.practice_recovery.as_ref()) {
        if !recovery.allows(&name, &args) { return Err("请只读取或首次评估指定的原答".into()); }
    }
    let resume_target = s.active.as_ref().and_then(|a| a.resume_target.clone());
    let resume_tool = matches!(name.as_str(), "read_resume_target" | "save_tailored_resume");
    if resume_tool && resume_target.is_none() {
        return Err("请在简历管理选择岗位和基础简历后手动生成".into());
    }
    if resume_target.is_some()
        && !resume_tool
        && !matches!(
            name.as_str(),
            "read_goal_material" | "read_intake_state" | "list_attempts" | "read_attempt" | "list_projects" | "read_project"
        )
    {
        return Err("定向简历生成只允许读取准备依据和保存草稿".into());
    }
    let tx = s.workspace.transaction().map_err(err)?;
    let rid: String = tx
        .query_row("SELECT id FROM chat_runs WHERE rowid=?", [id], |r| r.get(0))
        .map_err(err)?;
    if let Some((old, text)) = tx
        .query_row(
            "SELECT tool_name,text FROM chat_messages WHERE run_id=? AND call_id=?",
            params![rid, call_id],
            |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)),
        )
        .optional()
        .map_err(err)?
    {
        return if old == name {
            Ok(text)
        } else {
            Err("工具标识冲突".into())
        };
    }
    tx.execute_batch("SAVEPOINT coach_action").map_err(err)?;
    let executed = match resume_target.as_ref() {
        Some(t) if resume_tool => resumes::execute(&tx, &rid, t, &name, args),
        _ => execute(&tx, id, &name, args),
    };
    let result = match executed {
        Ok(v) => json!({"ok":true,"result":v}),
        Err(e) => {
            tx.execute_batch("ROLLBACK TO coach_action").map_err(err)?;
            json!({"ok":false,"error":e})
        }
    }
    .to_string();
    tx.execute_batch("RELEASE coach_action").map_err(err)?;
    super::conversations::message(&tx, &rid, "tool", &result, Some(&name), Some(&call_id))?;
    tx.commit().map_err(err)?;
    Ok(result)
}
#[tauri::command]
pub fn intake_cards(app: State<App>, conversation_id: String) -> Result<Vec<Value>> {
    list(&app.lock()?.workspace, &conversation_id)
}
#[tauri::command]
pub fn settle_card(
    app: State<App>,
    conversation_id: String,
    id: String,
    confirm: bool,
) -> Result<Value> {
    let mut s = app.lock()?;
    let tx = s.workspace.transaction().map_err(err)?;
    let raw: String = tx
        .query_row(
            "SELECT payload FROM intake_proposals WHERE id=? AND conversation_id=?",
            params![id, conversation_id],
            |r| r.get(0),
        )
        .map_err(err)?;
    let mut p: Value = serde_json::from_str(&raw).map_err(err)?;
    let status = if confirm { "confirmed" } else { "cancelled" };
    if p["status"] == status {
        return Ok(p);
    }
    if p["status"] != "pending" {
        return Err("该录入提案已处理".into());
    }
    if confirm {
        if tx.query_row("SELECT EXISTS(SELECT 1 FROM chat_runs WHERE conversation_id=? AND status='running')",[&conversation_id],|r|r.get::<_,bool>(0)).map_err(err)?{return Err("请等待本轮回复结束".into())}
        let goal = super::conversations::visible(&tx, &conversation_id)?;
        if p["goalId"] != json!(goal) || p["baseGoalVersion"] != json!(goal_version(&tx, &goal)?) {
            return Err("目标或材料已变化，请重新生成提案".into());
        }
        let input = &p["input"];
        let result = match input["kind"].as_str() {
            Some("goal") => {
                let g = super::workspace::write(&tx, "createGoal", &input["goal"])?;
                tx.execute(
                    "UPDATE conversations SET goal_id=? WHERE id=?",
                    params![g, conversation_id],
                )
                .map_err(err)?;
                tx.execute("INSERT OR IGNORE INTO conversation_folders SELECT ?,name FROM conversation_groups WHERE conversation_id=?",params![g,conversation_id]).map_err(err)?;
                g
            }
            Some("job" | "material") => {
                let mut v = source(&tx, &conversation_id, input)?;
                v["expectedVersion"] = json!(0);
                v["materialId"] = Value::Null;
                if input["kind"] == "job" {
                    super::workspace::write(
                        &tx,
                        "saveJob",
                        &json!({"goalId":goal,"title":input["title"],"company":input["company"],"expectedVersion":0,"jobId":null,"jd":v}),
                    )?
                } else {
                    v["goalId"] = json!(goal);
                    v["title"] = input["title"].clone();
                    v["kind"] = input["materialKind"].clone();
                    super::workspace::write(&tx, "saveMaterial", &v)?
                }
            }
            Some("budget") => {
                let u = &input["update"];
                let mut v = u["goal"].clone();
                v["id"] = json!(goal);
                v["expectedVersion"] = u["expectedVersion"].clone();
                v["expectedPlan"] = u["expectedPlan"].clone();
                v["scheduled"] = input["scheduled"].clone();
                super::workspace::write(&tx, "updateGoal", &v)?
            }
            _ => return Err("未知提案".into()),
        };
        p["resultId"] = json!(result);
    }
    p["status"] = json!(status);
    tx.execute(
        "UPDATE intake_proposals SET payload=? WHERE id=?",
        params![p.to_string(), id],
    )
    .map_err(err)?;
    tx.commit().map_err(err)?;
    Ok(p)
}
