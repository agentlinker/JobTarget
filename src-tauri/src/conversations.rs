use super::*;
use rusqlite::{Transaction, TransactionBehavior};
use uuid::Uuid;

const CLOCK: &str = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";
const HOME: &str = "tauri-onboarding";
pub fn initialize(db: &mut Connection, legacy: &Connection) -> Result<()> {
    let tx = db.transaction().map_err(err)?;
    let migrated=legacy.query_row("PRAGMA user_version",[],|r|r.get::<_,i64>(0)).map_err(err)?!=0;
    if !migrated && tx
        .query_row(
            "SELECT count(*) FROM conversations WHERE id=?",
            [HOME],
            |r| r.get::<_, i64>(0),
        )
        .map_err(err)?
        == 0
    {
        tx.execute(
            &format!("INSERT INTO conversations(id,title,created_at) VALUES(?,'新对话',{CLOCK})"),
            [HOME],
        )
        .map_err(err)?;
        let mut st = legacy
            .prepare("SELECT id,message,answer,status FROM runs ORDER BY id")
            .map_err(err)?;
        let mut rows = st.query([]).map_err(err)?;
        while let Some(row) = rows.next().map_err(err)? {
            let n: i64 = row.get(0).map_err(err)?;
            let prompt: String = row.get(1).map_err(err)?;
            let answer: String = row.get(2).map_err(err)?;
            let status: String = row.get(3).map_err(err)?;
            let run = format!("trial-{n}");
            tx.execute(&format!("INSERT INTO chat_runs(rowid,id,conversation_id,model_id,model_version,status,created_at,finished_at) VALUES(?,?,?,'trial',1,?,{CLOCK},{CLOCK})"),params![n,run,HOME,status]).map_err(err)?;
            message(&tx, &run, "user", &prompt, None, None)?;
            let mut receipts = legacy
                .prepare("SELECT call_id,result FROM receipts WHERE run=? ORDER BY rowid")
                .map_err(err)?;
            let mut rs = receipts.query([n]).map_err(err)?;
            while let Some(r) = rs.next().map_err(err)? {
                message(
                    &tx,
                    &run,
                    "tool",
                    &r.get::<_, String>(1).map_err(err)?,
                    Some("read_practice_summary"),
                    Some(&r.get::<_, String>(0).map_err(err)?),
                )?;
            }
            if !answer.is_empty() {
                message(&tx, &run, "assistant", &answer, None, None)?;
            }
        }
    }
    tx.execute(
        &format!(
            "UPDATE chat_runs SET status='interrupted',finished_at={CLOCK} WHERE status='running'"
        ),
        [],
    )
    .map_err(err)?;
    tx.commit().map_err(err)?;
    if !migrated {legacy.execute_batch("PRAGMA user_version=1").map_err(err)?;}
    Ok(())
}
pub(super) fn message(
    tx: &Transaction,
    run: &str,
    role: &str,
    text: &str,
    tool: Option<&str>,
    call: Option<&str>,
) -> Result<()> {
    tx.execute(&format!("INSERT INTO chat_messages(id,run_id,role,text,tool_name,call_id,created_at) VALUES(?,?,?,?,?,?,{CLOCK})"),params![Uuid::new_v4().to_string(),run,role,text,tool,call]).map_err(err)?;
    Ok(())
}
pub(super) fn visible(db: &Connection, id: &str) -> Result<Option<String>> {
    db.query_row("SELECT goal_id FROM conversations WHERE id=? AND id NOT IN(SELECT conversation_id FROM deleted_conversations)",[id],|r|r.get(0)).map_err(|_|"对话不存在".into())
}
pub fn begin(
    db: &mut Connection,
    cid: Option<&str>,
    prompt: &str,
    model: &str,
    version: i64,
    attachments: &[Value],
    from_composer: bool,
) -> Result<i64> {
    let cid = cid.unwrap_or(HOME);
    let tx = db.transaction().map_err(err)?;
    visible(&tx, cid)?;
    let id = Uuid::new_v4().to_string();
    tx.execute(&format!("INSERT INTO chat_runs(id,conversation_id,model_id,model_version,status,created_at) VALUES(?,?,?,?,'running',{CLOCK})"),params![id,cid,model,version]).map_err(err)?;
    let n = tx.last_insert_rowid();
    if attachments.len() > 3 {
        return Err("每条消息最多添加三个附件".into());
    }
    for a in attachments {
        if a["reviewed"] != true
            || !a["content"]
                .as_str()
                .is_some_and(|s| !s.trim().is_empty() && s.chars().count() <= 200_000)
        {
            return Err("请核对附件正文".into());
        }
        workspace::chat_file_bytes(&a["originalFile"])?;
        tx.execute(
            "INSERT INTO chat_attachments VALUES(?,?,?,?)",
            params![Uuid::new_v4().to_string(), cid, id, a.to_string()],
        )
        .map_err(err)?;
    }
    message(&tx, &id, "user", prompt, None, None)?;
    if from_composer { memory::clear_sent(&tx, cid, prompt, attachments)?; }
    tx.commit().map_err(err)?;
    Ok(n)
}
pub fn finish(
    db: &mut Connection,
    n: i64,
    answer: &str,
    status: &str,
    usage: Option<&Value>,
) -> Result<()> {
    let tx = db.transaction().map_err(err)?;
    let id: String = tx
        .query_row(
            "SELECT id FROM chat_runs WHERE rowid=? AND status='running'",
            [n],
            |r| r.get(0),
        )
        .map_err(err)?;
    if !answer.is_empty() || usage.is_some() {
        message(&tx, &id, "assistant", answer, None, None)?;
        if let Some(u) = usage {
            tx.execute(
                "UPDATE chat_messages SET usage=? WHERE rowid=last_insert_rowid()",
                [u.to_string()],
            )
            .map_err(err)?;
        }
    }
    tx.execute(
        &format!("UPDATE chat_runs SET status=?,finished_at={CLOCK} WHERE id=?"),
        params![status, id],
    )
    .map_err(err)?;
    tx.commit().map_err(err)
}
pub fn summary(db: &mut Connection, n: i64, call: &str) -> Result<String> {
    let tx = db.transaction().map_err(err)?;
    let (id, cid): (String, String) = tx
        .query_row(
            "SELECT id,conversation_id FROM chat_runs WHERE rowid=? AND status='running'",
            [n],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(err)?;
    if let Some(old) = tx
        .query_row(
            "SELECT text FROM chat_messages WHERE run_id=? AND call_id=? AND role='tool'",
            params![id, call],
            |r| r.get(0),
        )
        .optional()
        .map_err(err)?
    {
        return Ok(old);
    }
    let goal = visible(&tx, &cid)?;
    let count:i64=tx.query_row("SELECT count(*) FROM chat_runs r JOIN conversations c ON r.conversation_id=c.id WHERE c.goal_id IS ? AND r.status='completed' AND c.id NOT IN(SELECT conversation_id FROM deleted_conversations)",[goal],|r|r.get(0)).map_err(err)?;
    let result = json!({"completed_sessions":count,"receipt":format!("JT-{n}")}).to_string();
    message(
        &tx,
        &id,
        "tool",
        &result,
        Some("read_practice_summary"),
        Some(call),
    )?;
    tx.commit().map_err(err)?;
    Ok(result)
}
#[tauri::command]
pub fn save_assistant_turn(app: State<App>, id: i64, message_id: String, text: String, native: Option<Value>, usage: Option<Value>) -> Result<()> {
    Uuid::parse_str(&message_id).map_err(|_| "回复标识无效")?;
    let s = app.lock()?;
    if !s.active.as_ref().is_some_and(|a| a.id == id && a.probe.is_none()) {
        return Err("运行已结束".into());
    }
    let changed = s.workspace.execute(
        &format!("INSERT INTO chat_messages(id,run_id,role,text,native,usage,created_at)
              SELECT ?1,r.id,'assistant',?3,?4,?5,{CLOCK} FROM chat_runs r WHERE r.rowid=?2 AND r.status='running'
              ON CONFLICT(id) DO UPDATE SET text=excluded.text,native=excluded.native,usage=excluded.usage
              WHERE chat_messages.run_id=excluded.run_id AND chat_messages.role='assistant' AND chat_messages.native IS NULL"),
        params![message_id,id,text,native.map(|v|v.to_string()),usage.map(|v|v.to_string())]
    ).map_err(err)?;
    if changed != 1 { return Err("该回复已结束或不属于本轮".into()); }
    Ok(())
}
pub fn history(db: &Connection, cid: Option<&str>) -> Result<Vec<Value>> {
    let cid = cid.unwrap_or(HOME);
    visible(db, cid)?;
    let mut st=db.prepare("SELECT r.rowid,r.status,m.role,m.text,r.id,r.model_id,r.model_version,m.usage,m.id,m.tool_name FROM chat_runs r JOIN chat_messages m ON m.run_id=r.id WHERE r.conversation_id=? ORDER BY r.rowid,m.rowid").map_err(err)?;
    let mut rows = st.query([cid]).map_err(err)?;
    let mut out = Vec::<Value>::new();
    while let Some(row) = rows.next().map_err(err)? {
        let n: i64 = row.get(0).map_err(err)?;
        if !out.last().is_some_and(|v| v["id"] == n) {
            out.push(json!({"id":n,"runId":row.get::<_,String>(4).map_err(err)?,"modelId":row.get::<_,String>(5).map_err(err)?,"modelVersion":row.get::<_,i64>(6).map_err(err)?,"status":row.get::<_,String>(1).map_err(err)?,"messages":[]}));
        }
        let usage = row.get::<_,Option<String>>(7).map_err(err)?
            .map(|s|serde_json::from_str::<Value>(&s)).transpose().map_err(err)?;
        let message = json!({"id":row.get::<_,String>(8).map_err(err)?,"role":row.get::<_,String>(2).map_err(err)?,
            "text":row.get::<_,String>(3).map_err(err)?,"toolName":row.get::<_,Option<String>>(9).map_err(err)?,"usage":usage});
        out.last_mut().unwrap()["messages"].as_array_mut().unwrap().push(message);
    }
    let mut attachments=db.prepare("SELECT run_id,json_extract(payload,'$.originalFile.name'),length(json_extract(payload,'$.content')) FROM chat_attachments WHERE conversation_id=? ORDER BY rowid").map_err(err)?;
    let mut files=attachments.query([cid]).map_err(err)?;
    let indices:std::collections::HashMap<String,usize>=out.iter().enumerate().filter_map(|(i,v)|Some((v["runId"].as_str()?.into(),i))).collect();
    for recovery in practice_recovery::history(db, cid)? {
        if let Some(i) = recovery["runId"].as_str().and_then(|id| indices.get(id)) {
            out[*i]["practiceRecovery"] = recovery;
        }
    }
    while let Some(file)=files.next().map_err(err)?{
        if let Some(i)=indices.get(&file.get::<_,String>(0).map_err(err)?){
            let item=json!({"name":file.get::<_,String>(1).map_err(err)?,"characters":file.get::<_,i64>(2).map_err(err)?});
            let row=&mut out[*i];if row["attachments"].is_null(){row["attachments"]=json!([]);}
            row["attachments"].as_array_mut().unwrap().push(item);
        }
    }
    Ok(out)
}
fn group(v: Option<&str>) -> Result<&str> {
    v.map(str::trim)
        .filter(|s| !s.is_empty() && s.chars().count() <= 60)
        .ok_or_else(|| "分组名称需为 1 至 60 个字符".into())
}
fn folder(db: &Connection, goal: Option<&str>, name: &str) -> Result<()> {
    if !db
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM conversation_folders WHERE goal_id IS ? AND name=?)",
            params![goal, name],
            |r| r.get::<_, bool>(0),
        )
        .map_err(err)?
    {
        return Err("分组不存在".into());
    }
    Ok(())
}
pub fn library(db: &mut Connection, action: &str, args: &Value) -> Result<Value> {
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(err)?;
    let goal = args["goalId"].as_str();
    let id = args["id"].as_str().unwrap_or("");
    let name = args["name"].as_str();
    let now = || Uuid::new_v4().to_string();
    let result = match action {
        "list" | "ensure" => {
            if action=="ensure" && !tx.query_row("SELECT EXISTS(SELECT 1 FROM conversations WHERE goal_id IS ? AND id NOT IN(SELECT conversation_id FROM deleted_conversations))",[goal],|r|r.get::<_,bool>(0)).map_err(err)?{
                tx.execute(&format!("INSERT INTO conversations(id,title,goal_id,created_at) VALUES(?,'新对话',?,{CLOCK})"),params![now(),goal]).map_err(err)?;
            }
            let mut folders = tx
                .prepare("SELECT name FROM conversation_folders WHERE goal_id IS ? ORDER BY name")
                .map_err(err)?;
            let f = folders
                .query_map([goal], |r| r.get::<_, String>(0))
                .map_err(err)?
                .collect::<rusqlite::Result<Vec<_>>>()
                .map_err(err)?;
            let mut q=tx.prepare("SELECT c.id,c.title,g.name,c.created_at,c.plan_id,c.task_id FROM conversations c LEFT JOIN conversation_groups g ON g.conversation_id=c.id WHERE c.goal_id IS ? AND c.id NOT IN(SELECT conversation_id FROM deleted_conversations) ORDER BY c.rowid DESC").map_err(err)?;
            let chats=q.query_map([goal],|r|Ok(json!({"id":r.get::<_,String>(0)?,"title":r.get::<_,String>(1)?,"groupName":r.get::<_,Option<String>>(2)?,"goalId":goal,"createdAt":r.get::<_,String>(3)?,"planId":r.get::<_,Option<String>>(4)?,"taskId":r.get::<_,Option<String>>(5)?}))).map_err(err)?.collect::<rusqlite::Result<Vec<_>>>().map_err(err)?;
            json!({"folders":f,"chats":chats})
        }
        "create" | "related" => {
            if action=="related" {
                if args["taskId"].is_null()&&args["subject"].is_null(){return Err("请选择关联的任务、项目或复盘".into());}
                let existing=tx.query_row("SELECT c.id FROM conversations c LEFT JOIN conversation_subjects s ON s.conversation_id=c.id WHERE c.goal_id=? AND c.plan_id IS ? AND c.task_id IS ? AND s.kind IS ? AND s.object_id IS ? AND c.id NOT IN (SELECT conversation_id FROM deleted_conversations) ORDER BY c.rowid DESC LIMIT 1",params![goal,args["planId"].as_str(),args["taskId"].as_str(),args["subject"]["kind"].as_str(),args["subject"]["id"].as_str()],|r|r.get::<_,String>(0)).optional().map_err(err)?;
                if let Some(id)=existing{return Ok(json!(id));}
            }
            let id = now();
            let plan=args["planId"].as_str();
            let task=args["taskId"].as_str();
            if plan.is_some()||task.is_some(){
                let valid=tx.query_row("SELECT EXISTS(SELECT 1 FROM plans p JOIN tasks t ON t.plan_id=p.id WHERE p.goal_id=? AND p.id=? AND t.id=?)",params![goal,plan,task],|r|r.get::<_,bool>(0)).map_err(err)?;
                if !valid||!args["subject"].is_null(){return Err("关联任务不属于当前目标或计划".into());}
            }
            tx.execute(&format!("INSERT INTO conversations(id,title,goal_id,plan_id,task_id,created_at) VALUES(?,'新对话',?,?,?,{CLOCK})"),params![id,goal,plan,task]).map_err(err)?;
            if !args["subject"].is_null() {
                let subject = &args["subject"];
                let object = subject["id"].as_str().ok_or("缺少关联记录标识")?;
                let (kind, query) = match subject["kind"].as_str() {
                    Some("project") => (
                        "project",
                        "SELECT EXISTS(SELECT 1 FROM projects WHERE goal_id=? AND id=?)",
                    ),
                    Some("interview") => (
                        "interview",
                        "SELECT EXISTS(SELECT 1 FROM interviews WHERE goal_id=? AND id=?)",
                    ),
                    _ => return Err("未知关联类型".into()),
                };
                if !tx
                    .query_row(query, params![goal, object], |r| r.get::<_, bool>(0))
                    .map_err(err)?
                {
                    return Err("关联记录不属于当前目标".into());
                }
                tx.execute(
                    "INSERT INTO conversation_subjects VALUES(?,?,?)",
                    params![id, kind, object],
                )
                .map_err(err)?;
            }
            if let Some(n) = name {
                folder(&tx, goal, n)?;
                tx.execute(
                    "INSERT INTO conversation_groups VALUES(?,?)",
                    params![id, n],
                )
                .map_err(err)?;
            }
            json!(id)
        }
        "newFolder" => {
            tx.execute(
                "INSERT INTO conversation_folders VALUES(?,?)",
                params![goal, group(name)?],
            )
            .map_err(err)?;
            Value::Null
        }
        "renameFolder" | "deleteFolder" => {
            let n = group(name)?;
            folder(&tx, goal, n)?;
            if action == "deleteFolder" {
                tx.execute("DELETE FROM conversation_groups WHERE name=? AND conversation_id IN(SELECT id FROM conversations WHERE goal_id IS ?)",params![n,goal]).map_err(err)?;
                tx.execute(
                    "DELETE FROM conversation_folders WHERE goal_id IS ? AND name=?",
                    params![goal, n],
                )
                .map_err(err)?;
            } else {
                let new = group(args["newName"].as_str())?;
                tx.execute(
                    "UPDATE conversation_folders SET name=? WHERE goal_id IS ? AND name=?",
                    params![new, goal, n],
                )
                .map_err(err)?;
                tx.execute("UPDATE conversation_groups SET name=? WHERE name=? AND conversation_id IN(SELECT id FROM conversations WHERE goal_id IS ?)",params![new,n,goal]).map_err(err)?;
            }
            Value::Null
        }
        "move" | "delete" | "title" => {
            if visible(&tx, id)?.as_deref() != goal {
                return Err("对话不属于当前目标".into());
            }
            match action {
                "move" => {
                    if let Some(n) = name {
                        folder(&tx, goal, n)?;
                        tx.execute(
                            "INSERT OR REPLACE INTO conversation_groups VALUES(?,?)",
                            params![id, n],
                        )
                        .map_err(err)?;
                    } else {
                        tx.execute(
                            "DELETE FROM conversation_groups WHERE conversation_id=?",
                            [id],
                        )
                        .map_err(err)?;
                    }
                }
                "title" => {
                    let title = args["title"].as_str().unwrap_or("").trim();
                    if title.is_empty() || title.chars().count() > 60 {
                        return Err("会话标题无效".into());
                    }
                    tx.execute(
                        "UPDATE conversations SET title=? WHERE id=? AND title='新对话'",
                        params![title, id],
                    )
                    .map_err(err)?;
                }
                _ => {
                    if tx.query_row("SELECT EXISTS(SELECT 1 FROM chat_runs WHERE conversation_id=? AND status='running')",[id],|r|r.get::<_,bool>(0)).map_err(err)?{return Err("请先结束当前运行".into())}
                    tx.execute("INSERT INTO deleted_conversations VALUES(?)", [id])
                        .map_err(err)?;
                }
            }
            Value::Null
        }
        "search" => {
            let term = args["query"].as_str().unwrap_or("").trim();
            if term.is_empty() || goal.is_none() {
                json!({"items": [], "nextCursor":null})
            } else {
                memory::read_tool(&tx, goal.unwrap(), "search_conversations", &args)?
            }
        }
        _ => return Err("未知会话操作".into()),
    };
    tx.commit().map_err(err)?;
    Ok(result)
}
#[tauri::command]
pub fn conversation_library(app: State<App>, action: String, args: Value) -> Result<Value> {
    library(&mut app.lock()?.workspace, &action, &args)
}
