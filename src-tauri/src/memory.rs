use super::*;
use rusqlite::Transaction;

fn run_scope(db: &Connection, n: i64) -> Result<(String, String, String, i64)> {
    db.query_row("SELECT id,conversation_id,model_id,model_version FROM chat_runs WHERE rowid=? AND status='running'",[n],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?))).map_err(|_|"本轮已经结束".into())
}
fn latest(db: &Connection, cid: &str) -> Result<Option<Value>> {
    db.query_row("SELECT payload FROM conversation_summaries WHERE conversation_id=? ORDER BY version DESC LIMIT 1",[cid],|r|r.get::<_,String>(0)).optional().map_err(err)?.map(|s|serde_json::from_str(&s).map_err(err)).transpose()
}
#[tauri::command]
pub fn chat_context(app: State<App>, id: i64) -> Result<Value> {
    let s = app.lock()?;
    let db = &s.workspace;
    let (_, cid, _, _) = run_scope(db, id)?;
    let goal = conversations::visible(db, &cid)?;
    let summary = latest(db, &cid)?;
    let cutoff = summary.as_ref().and_then(|s| s["throughRunId"].as_str());
    let mut q=db.prepare("SELECT r.id,r.model_id,r.model_version,r.status,m.id,m.role,m.text,m.usage FROM chat_runs r JOIN chat_messages m ON m.run_id=r.id WHERE r.conversation_id=? AND r.rowid<? AND r.rowid>coalesce((SELECT rowid FROM chat_runs WHERE id=?),0) AND m.role IN ('user','assistant') ORDER BY r.rowid,m.rowid").map_err(err)?;
    let mut rows = q.query(params![cid, id, cutoff]).map_err(err)?;
    let mut runs = Vec::<Value>::new();
    let mut messages = Vec::new();
    while let Some(row) = rows.next().map_err(err)? {
        let rid: String = row.get(0).map_err(err)?;
        if !runs.last().is_some_and(|v| v["id"] == rid) {
            runs.push(json!({"id":rid,"modelId":row.get::<_,String>(1).map_err(err)?,"modelVersion":row.get::<_,i64>(2).map_err(err)?,"status":row.get::<_,String>(3).map_err(err)?}));
        }
        let usage: Option<String> = row.get(7).map_err(err)?;
        messages.push(json!({"id":row.get::<_,String>(4).map_err(err)?,"runId":rid,"role":row.get::<_,String>(5).map_err(err)?,"text":row.get::<_,String>(6).map_err(err)?,"usage":usage.map(|s|serde_json::from_str::<Value>(&s)).transpose().map_err(err)?}));
    }
    let unique:Option<String>=db.query_row("SELECT CASE WHEN count(*)=1 THEN min(a.id) END FROM attempts a JOIN conversations c ON c.id=? WHERE a.goal_id=c.goal_id AND a.plan_id IS c.plan_id AND a.task_id IS c.task_id",[&cid],|r|r.get(0)).map_err(err)?;
    Ok(
        json!({"conversation":{"id":cid,"goalId":goal},"runs":runs,"messages":messages,"uniqueAttemptId":unique,"summary":summary}),
    )
}
#[tauri::command]
pub fn save_digest(app: State<App>, id: i64, input: Value, usage: Value) -> Result<Value> {
    let mut s = app.lock()?;
    if !s
        .active
        .as_ref()
        .is_some_and(|a| a.id == id && !a.stop.is_cancelled() && a.probe.is_none())
    {
        return Err("运行已结束或已取消".into());
    }
    let tx = s.workspace.transaction().map_err(err)?;
    let (run, cid, model, model_version) = run_scope(&tx, id)?;
    let prev = latest(&tx, &cid)?;
    let version = prev
        .as_ref()
        .and_then(|p| p["version"].as_i64())
        .unwrap_or(0);
    if input["conversationId"] != cid || input["expectedVersion"] != version {
        return Err("会话或摘要版本已变化".into());
    }
    let through = input["throughRunId"].as_str().ok_or("缺少摘要边界")?;
    let covered:i64=tx.query_row("SELECT rowid FROM chat_runs WHERE id=? AND conversation_id=? AND status!='running' AND rowid<?",params![through,cid,id],|r|r.get(0)).map_err(|_|"摘要边界不属于本会话历史")?;
    let prior = prev.as_ref().and_then(|s| s["throughRunId"].as_str());
    let valid:bool=tx.query_row("SELECT ?1>coalesce((SELECT rowid FROM chat_runs WHERE id=?2),0) AND (SELECT count(*) FROM chat_runs WHERE conversation_id=?3 AND rowid>?1 AND rowid<?4)>=2",params![covered,prior,cid,id],|r|r.get(0)).map_err(err)?;
    if !valid {
        return Err("摘要必须向前推进并保留最近两轮原文".into());
    }
    let sources = input["sources"]
        .as_array()
        .filter(|refs| !refs.is_empty() && refs.len() <= 20)
        .ok_or("缺少摘要证据")?;
    for source in sources {
        let quote = source["quote"]
            .as_str()
            .filter(|s| !s.trim().is_empty())
            .ok_or("摘要引文为空")?;
        let ok:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM chat_messages m JOIN chat_runs r ON r.id=m.run_id WHERE m.id=? AND m.role IN ('user','assistant') AND r.conversation_id=? AND r.rowid<=? AND instr(m.text,?)>0)",params![source["messageId"].as_str(),cid,covered,quote],|r|r.get(0)).map_err(err)?;
        if !ok {
            return Err("摘要引用必须来自所覆盖的原文".into());
        }
    }
    let gv:Option<i64>=tx.query_row("SELECT g.version FROM conversations c LEFT JOIN goals g ON g.id=c.goal_id WHERE c.id=?",[&cid],|r|r.get(0)).map_err(err)?;
    let entry = json!({"conversationId":cid,"version":version+1,"throughRunId":through,"summary":input["summary"],"openQuestions":input["openQuestions"],"sources":sources,"source":"automatic","createdAt":workspace::now(&tx)?,"goalVersion":gv,"compactionUsage":usage,"modelRun":{"runId":run,"modelId":model,"modelVersion":model_version}});
    tx.execute(
        "INSERT INTO conversation_summaries VALUES(?,?,?)",
        params![cid, version + 1, entry.to_string()],
    )
    .map_err(err)?;
    tx.commit().map_err(err)?;
    Ok(entry)
}
pub fn composer(db: &Connection, cid: &str) -> Result<Value> {
    conversations::visible(db, cid)?;
    let row = db
        .query_row(
            "SELECT version,payload FROM chat_composers WHERE conversation_id=?",
            [cid],
            |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)),
        )
        .optional()
        .map_err(err)?;
    match row {
        Some((n, p)) => {
            let mut c: Value = serde_json::from_str(&p).map_err(err)?;
            c["version"] = json!(n);
            Ok(c)
        }
        None => Ok(json!({"conversationId":cid,"version":0,"text":"","attachments":[]})),
    }
}
#[tauri::command]
pub fn get_composer(app: State<App>, conversation_id: String) -> Result<Value> {
    composer(&app.lock()?.workspace, &conversation_id)
}
#[tauri::command]
pub fn save_composer(app: State<App>, input: Value) -> Result<Value> {
    let cid = input["conversationId"].as_str().ok_or("缺少会话")?;
    let mut s = app.lock()?;
    let tx = s.workspace.transaction().map_err(err)?;
    let before = composer(&tx, cid)?;
    if input["expectedVersion"] != before["version"] {
        return Err("聊天草稿版本已变化，请重新载入".into());
    }
    let text = input["text"]
        .as_str()
        .filter(|s| s.chars().count() <= 20000)
        .ok_or("消息最多 20000 字")?;
    let files = input["attachments"]
        .as_array()
        .filter(|v| v.len() <= 3)
        .ok_or("附件最多三个")?;
    for f in files {
        if !f["content"]
            .as_str()
            .is_some_and(|s| !s.trim().is_empty() && s.chars().count() <= 200000)
            || !f["reviewed"].is_boolean()
        {
            return Err("附件内容无效".into());
        }
        workspace::chat_file_bytes(&f["originalFile"])?;
    }
    let n = before["version"].as_i64().unwrap() + 1;
    let mut data = json!({"conversationId":cid,"text":text,"attachments":files});
    tx.execute("INSERT INTO chat_composers VALUES(?,?,?) ON CONFLICT(conversation_id) DO UPDATE SET version=excluded.version,payload=excluded.payload",params![cid,n,data.to_string()]).map_err(err)?;
    tx.commit().map_err(err)?;
    data["version"] = json!(n);
    Ok(data)
}
pub fn clear_sent(tx: &Transaction, cid: &str, text: &str, files: &[Value]) -> Result<()> {
    let before = composer(tx, cid)?;
    if before["version"] != 0
        && before["text"]
            .as_str()
            .is_some_and(|s| s.trim() == text.trim())
        && before["attachments"].as_array().is_some_and(|a| a == files)
    {
        tx.execute(
            "UPDATE chat_composers SET version=version+1,payload=? WHERE conversation_id=?",
            params![
                json!({"conversationId":cid,"text":"","attachments":[]}).to_string(),
                cid
            ],
        )
        .map_err(err)?;
    }
    Ok(())
}

pub fn read_tool(tx: &Transaction, goal: &str, name: &str, v: &Value) -> Result<Value> {
    let offset = v["offset"].as_u64().unwrap_or(0) as usize;
    if name == "list_conversations" {
        let mut q=tx.prepare("SELECT c.id,c.title,(SELECT payload FROM conversation_summaries WHERE conversation_id=c.id ORDER BY version DESC LIMIT 1),(SELECT id FROM chat_runs WHERE conversation_id=c.id AND status!='running' ORDER BY rowid DESC LIMIT 1) FROM conversations c WHERE c.goal_id=? AND c.id NOT IN (SELECT conversation_id FROM deleted_conversations) ORDER BY c.rowid DESC LIMIT 21 OFFSET ?").map_err(err)?;
        let mut rows = q.query(params![goal, offset]).map_err(err)?;
        let mut items = Vec::new();
        while let Some(row) = rows.next().map_err(err)? {
            let digest = row
                .get::<_, Option<String>>(2)
                .map_err(err)?
                .map(|s| serde_json::from_str::<Value>(&s))
                .transpose()
                .map_err(err)?;
            items.push(json!({"id":row.get::<_,String>(0).map_err(err)?,"title":row.get::<_,String>(1).map_err(err)?,"summaryVersion":digest.as_ref().and_then(|d|d["version"].as_i64()).unwrap_or(0),"summaryThroughRunId":digest.as_ref().map(|d|&d["throughRunId"]),"throughRunId":row.get::<_,Option<String>>(3).map_err(err)?}));
        }
        let next = (items.len() > 20).then(|| offset + 20);
        items.truncate(20);
        return Ok(json!({"items":items,"nextOffset":next}));
    }
    if name == "search_conversations" {
        let term = v["query"]
            .as_str()
            .filter(|s| !s.is_empty())
            .ok_or("缺少搜索词")?;
        let mut q=tx.prepare("SELECT m.rowid,c.id,c.title,m.id,r.id,m.role,m.created_at,substr(m.text,max(1,instr(lower(m.text),lower(?1))-60),400) FROM chat_messages m JOIN chat_runs r ON r.id=m.run_id JOIN conversations c ON c.id=r.conversation_id WHERE c.goal_id=?2 AND c.id NOT IN(SELECT conversation_id FROM deleted_conversations) AND r.status!='running' AND m.role IN('user','assistant') AND instr(lower(m.text),lower(?1))>0 AND m.rowid<?3 ORDER BY m.rowid DESC LIMIT 21").map_err(err)?;
        let mut rows = q
            .query(params![
                term,
                goal,
                v["beforeId"].as_i64().unwrap_or(i64::MAX)
            ])
            .map_err(err)?;
        let mut items = Vec::new();
        let mut cursor = None;
        while let Some(row) = rows.next().map_err(err)? {
            if items.len() == 20 {
                cursor = items.last().and_then(|i: &Value| i["sequence"].as_i64());
                break;
            }
            items.push(json!({"sequence":row.get::<_,i64>(0).map_err(err)?,"conversationId":row.get::<_,String>(1).map_err(err)?,"title":row.get::<_,String>(2).map_err(err)?,"messageId":row.get::<_,String>(3).map_err(err)?,"runId":row.get::<_,String>(4).map_err(err)?,"role":row.get::<_,String>(5).map_err(err)?,"createdAt":row.get::<_,String>(6).map_err(err)?,"excerpt":row.get::<_,String>(7).map_err(err)?}));
        }
        return Ok(json!({"items":items,"nextCursor":cursor}));
    }
    let cid = v["id"].as_str().ok_or("缺少会话")?;
    if conversations::visible(tx, cid)?.as_deref() != Some(goal) {
        return Err("会话不属于本目标".into());
    }
    let boundary = |rid: &Value| -> Result<i64> {
        tx.query_row(
            "SELECT rowid FROM chat_runs WHERE id=? AND conversation_id=? AND status!='running'",
            params![rid.as_str(), cid],
            |r| r.get(0),
        )
        .map_err(|_| "读取边界不属于已结束的会话历史".into())
    };
    let through = boundary(&v["throughRunId"])?;
    let after = if v["afterRunId"].is_null() {
        0
    } else {
        boundary(&v["afterRunId"])?
    };
    if after > through {
        return Err("读取起点超过终点".into());
    }
    let mut summary = Value::Null;
    if let Some(ver) = v["summaryVersion"].as_i64().filter(|n| *n > 0) {
        let raw: String = tx
            .query_row(
                "SELECT payload FROM conversation_summaries WHERE conversation_id=? AND version=?",
                params![cid, ver],
                |r| r.get(0),
            )
            .map_err(|_| "摘要版本不存在")?;
        summary = serde_json::from_str(&raw).map_err(err)?;
        if boundary(&summary["throughRunId"])? > through
            || after > 0 && summary["throughRunId"] != v["afterRunId"]
        {
            return Err("摘要未衔接指定的读取边界".into());
        }
    }
    let mut q=tx.prepare("SELECT json_object('id',m.id,'role',m.role,'runId',r.id,'status',r.status,'text',m.text,'createdAt',m.created_at) FROM chat_messages m JOIN chat_runs r ON r.id=m.run_id WHERE r.conversation_id=? AND r.rowid>? AND r.rowid<=? ORDER BY r.rowid,m.rowid").map_err(err)?;
    let rows = q
        .query_map(params![cid, after, through], |r| r.get::<_, String>(0))
        .map_err(err)?;
    let messages = rows
        .map(|r| serde_json::from_str::<Value>(&r.map_err(err)?).map_err(err))
        .collect::<Result<Vec<_>>>()?;
    let raw =
        json!({"conversation":{"id":cid,"goalId":goal},"summary":summary,"messages":messages})
            .to_string();
    let mut chars = raw.chars().skip(offset);
    let content: String = chars.by_ref().take(12000).collect();
    Ok(json!({"content":content,"nextOffset":chars.next().map(|_|offset+12000)}))
}
