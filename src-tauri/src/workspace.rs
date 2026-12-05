use super::*;
use base64::{engine::general_purpose::STANDARD, Engine};
use rusqlite::Transaction;
use sha2::{Digest, Sha256};
use std::path::Path;
use uuid::Uuid;

pub fn open(path: &Path) -> rusqlite::Result<Connection> {
    let db = Connection::open(path)?;
    db.execute_batch("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000;")?;
    match db.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))? {
        0 => db.execute_batch(include_str!("workspace-schema.sql"))?,
        29 => {}
        _ => return Err(rusqlite::Error::InvalidQuery),
    }
    Ok(db)
}
pub(super) fn query_json(db: &Connection, sql: &str, args: impl rusqlite::Params) -> Result<Vec<Value>> {
    let mut stmt = db.prepare(sql).map_err(err)?;
    let rows = stmt.query_map(args, |r| r.get::<_, String>(0)).map_err(err)?;
    rows.map(|v| serde_json::from_str(&v.map_err(err)?).map_err(err))
        .collect()
}
pub fn goals(db: &Connection, id: Option<&str>) -> Result<Vec<Value>> {
    query_json(db,"SELECT json_object('id',id,'version',version,'name',name,'description',description,'timezone',timezone,'calendar',CASE WHEN start_date IS NULL THEN NULL ELSE json_object('startDate',start_date,'endDate',end_date,'weeklyMinutes',json(weekly_minutes),'exceptions',json(exceptions)) END) FROM goals WHERE (?1 IS NULL OR id=?1) ORDER BY rowid DESC",[id])
}
#[tauri::command]
pub fn preparation(app: State<App>) -> Result<Value> {
    let s = app.lock()?;
    let db = &s.workspace;
    let goals = goals(db, None)?;
    let materials=query_json(db,"SELECT json_object('id',id,'goalId',goal_id,'kind',kind,'title',title,'content',content,'source',source,'createdAt',created_at,'version',version,'originalFile',(SELECT json_object('name',name,'byteLength',byte_length,'sha256',sha256,'importedVersion',f.version) FROM material_files f WHERE f.material_id=m.id AND f.version<=m.version ORDER BY f.version DESC LIMIT 1)) FROM materials m ORDER BY rowid DESC",[])?;
    Ok(
        json!({"goals":goals,"materials":materials,"jobs":query_json(db,"SELECT payload FROM jobs ORDER BY rowid DESC",[])?}),
    )
}
fn required<'a>(v: &'a Value, field: &str, max: usize) -> Result<&'a str> {
    v[field]
        .as_str()
        .filter(|s| !s.trim().is_empty() && s.chars().count() <= max)
        .ok_or_else(|| format!("字段 {field} 无效"))
}
pub(super) fn now(tx: &Transaction) -> Result<String> {
    tx.query_row("SELECT strftime('%Y-%m-%dT%H:%M:%fZ','now')", [], |r| {
        r.get(0)
    })
    .map_err(err)
}
pub(super) fn chat_file_bytes(file:&Value)->Result<Vec<u8>> {
    let name=required(file,"name",200)?;
    let extension=name.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    if !matches!(extension.as_str(),"jpg"|"jpeg"|"png"){return file_bytes(file)}
    if name.contains(['/',char::from(92)])||name.chars().any(char::is_control){return Err("图片文件名无效".into())}
    let data=STANDARD.decode(required(file,"base64",5_333_336)?).map_err(|_|"图片编码无效")?;
    let valid=if extension=="png"{data.starts_with(b"\x89PNG\r\n\x1a\n")}else{data.starts_with(&[0xff,0xd8,0xff])};
    if data.len()>4_000_000 || !valid{return Err("图片格式或大小无效".into())}
    Ok(data)
}
pub(super) fn file_bytes(file: &Value) -> Result<Vec<u8>> {
    let name = required(file, "name", 200)?;
    let ext = name.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    if name.contains(['/', char::from(92)])
        || name.chars().any(char::is_control)
        || !matches!(ext.as_str(), "pdf" | "md" | "txt")
    {
        return Err("原件文件名无效".into());
    }
    let raw = required(file, "base64", 13_333_336)?;
    let bytes = STANDARD.decode(raw).map_err(|_| "原件编码无效")?;
    if bytes.is_empty() || bytes.len() > if ext == "pdf" { 10_000_000 } else { 800_000 } {
        return Err("原件大小无效".into());
    }
    if ext == "pdf" {
        if !bytes.starts_with(b"%PDF-")
            || !bytes[bytes.len().saturating_sub(1024)..]
                .windows(5)
                .any(|s| s == b"%%EOF")
        {
            return Err("PDF 结构无效".into());
        }
    } else if std::str::from_utf8(&bytes).is_err() || bytes.contains(&0) {
        return Err("文本原件无效".into());
    }
    Ok(bytes)
}
fn archive(tx: &Transaction, id: &str, version: i64, file: &Value) -> Result<()> {
    let bytes = file_bytes(file)?;
    let name = required(file, "name", 200)?;
    let raw = file["base64"].as_str().unwrap();
    tx.execute(
        "INSERT INTO material_files VALUES(?,?,?,?,?,?)",
        params![
            id,
            version,
            name,
            raw,
            bytes.len(),
            format!("{:x}", Sha256::digest(&bytes))
        ],
    )
    .map_err(err)?;
    Ok(())
}
fn material(tx: &Transaction, v: &Value) -> Result<String> {
    let goal = required(v, "goalId", 200)?;
    let kind = required(v, "kind", 20)?;
    if !matches!(
        kind,
        "jd" | "resume" | "background" | "project" | "reference"
    ) {
        return Err("材料类型无效".into());
    }
    let old = v["materialId"].as_str();
    let id = old
        .map(str::to_owned)
        .unwrap_or_else(|| Uuid::new_v4().to_string());
    let version = v["expectedVersion"].as_i64().ok_or("材料版本无效")?;
    let current: Option<(String, i64, String)> = tx
        .query_row(
            "SELECT goal_id,version,kind FROM materials WHERE id=? ORDER BY version DESC LIMIT 1",
            [&id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()
        .map_err(err)?;
    if current != old.map(|_| (goal.into(), version, kind.into())) || old.is_none() && version != 0
    {
        return Err("材料归属或版本已变化".into());
    }
    tx.execute(
        "INSERT INTO materials VALUES(?,?,?,?,?,?,?,?)",
        params![
            id,
            version + 1,
            goal,
            kind,
            required(v, "title", 200)?,
            required(v, "content", 200_000)?,
            required(v, "source", 2000)?,
            now(tx)?
        ],
    )
    .map_err(err)?;
    if !v["originalFile"].is_null() {
        archive(tx, &id, version + 1, &v["originalFile"])?;
    }
    Ok(id)
}
pub(super) fn write(tx: &Transaction, action: &str, v: &Value) -> Result<String> {
    if matches!(
        action,
        "savePlanDraft"
            | "approvePlan"
            | "discardDraft"
            | "completeTask"
            | "changeTask"
            | "undoChange"
            | "setPlanStatus"
    ) {
        return planning::change(tx, action, v);
    }
    if action == "saveDailyReview" {
        return reviews::daily(tx, v);
    }
    if action == "reviseTailoredResume" {
        return resumes::revise(tx, v);
    }
    if action == "recordAttempt" {
        return guides::record(tx, v);
    }
    if action == "reviseStudyGuide" {
        return guides::revise(tx, v);
    }
    if action == "saveProject" {
        return projects::save(tx, v);
    }
    if action == "reviseProjectBrief" {
        return projects::revise(tx, v);
    }
    if action == "saveInterview" {
        return interviews::save(tx, v);
    }
    if action == "saveCorrection" {
        return reviews::correct(tx, v);
    }
    if action == "saveAssessment" {
        let goal = required(v, "goalId", 200)?;
        let saved = reviews::assess(tx, goal, v.clone(), None)?;
        return Ok(saved["revision"].to_string());
    }
    if action == "saveDiagnostic" {
        return diagnostics::save(tx, v);
    }
    if action == "createGoal" || action == "updateGoal" {
        let name = required(v, "name", 200)?;
        let desc = v["description"].as_str().ok_or("缺少目标描述")?;
        let tz = required(v, "timezone", 100)?;
        let c = &v["calendar"];
        let start = c["startDate"].as_str();
        let end = c["endDate"].as_str();
        let weekly = start.map(|_| c["weeklyMinutes"].to_string());
        let ex = start.map(|_| c["exceptions"].to_string());
        if action == "createGoal" {
            let id = Uuid::new_v4().to_string();
            tx.execute("INSERT INTO goals(id,name,description,timezone,start_date,end_date,weekly_minutes,exceptions) VALUES(?,?,?,?,?,?,?,?)",params![id,name,desc,tz,start,end,weekly,ex]).map_err(err)?;
            return Ok(id);
        }
        let id = required(v, "id", 200)?;
        let active: Option<(String, i64)> = tx
            .query_row(
                "SELECT id,version FROM plans WHERE goal_id=? AND status='active'",
                [id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(err)?;
        if let Some((pid, pv)) = active.as_ref() {
            if v["expectedPlan"]["id"] != *pid || v["expectedPlan"]["version"] != *pv || c.is_null()
            {
                return Err("请先重新检查启用计划与预算".into());
            }
            let previous:String=tx.query_row("SELECT json_object('startDate',start_date,'endDate',end_date,'weeklyMinutes',json(weekly_minutes),'exceptions',json(exceptions)) FROM goals WHERE id=?",[id],|r|r.get(0)).map_err(err)?;
            let calendar: Value = serde_json::from_str(&previous).map_err(err)?;
            if (calendar != *c) == v["scheduled"].is_null() {
                return Err("时间预算与重排预览不一致".into());
            }
        } else if !v["expectedPlan"].is_null() || !v["scheduled"].is_null() {
            return Err("启用计划已变化".into());
        }
        if tx.execute("UPDATE goals SET name=?,description=?,timezone=?,start_date=?,end_date=?,weekly_minutes=?,exceptions=?,version=version+1 WHERE id=? AND version=?",params![name,desc,tz,start,end,weekly,ex,id,v["expectedVersion"].as_i64()]).map_err(err)?!=1{return Err("目标版本已变化".into())}
        if !v["scheduled"].is_null() {
            let next = planning::draft(tx, id, &v["scheduled"])?;
            let (old, _) = active.ok_or("缺少启用计划")?;
            tx.execute(
                "UPDATE plans SET status='archived',version=version+1 WHERE id=?",
                [old],
            )
            .map_err(err)?;
            tx.execute(
                "UPDATE plans SET status='active',version=version+1 WHERE id=?",
                [next],
            )
            .map_err(err)?;
        }
        return Ok(id.into());
    }
    let goal = required(v, "goalId", 200)?;
    let id = match action {
        "saveMaterial" => material(tx, v)?,
        "saveJob" => {
            let old = v["jobId"].as_str();
            let id = old
                .map(str::to_owned)
                .unwrap_or_else(|| Uuid::new_v4().to_string());
            let version = v["expectedVersion"].as_i64().ok_or("岗位版本无效")?;
            let old_row=tx.query_row("SELECT goal_id,version,json_extract(payload,'$.jdMaterialId') FROM jobs WHERE id=? ORDER BY version DESC LIMIT 1",[&id],|r|Ok((r.get::<_,String>(0)?,r.get::<_,i64>(1)?,r.get::<_,String>(2)?))).optional().map_err(err)?;
            let mut jd = v["jd"].clone();
            let title = required(v, "title", 200)?;
            if old.is_some() {
                let jd_id = required(&jd, "materialId", 200)?;
                if old_row != Some((goal.into(), version, jd_id.into())) {
                    return Err("岗位或 JD 版本已变化".into());
                }
            } else if version != 0 || !jd["materialId"].is_null() {
                return Err("新岗位版本无效".into());
            }
            jd["title"] = json!(title);
            jd["kind"] = json!("jd");
            jd["goalId"] = json!(goal);
            let same = if let Some(mid) = jd["materialId"].as_str() {
                tx.query_row("SELECT version=? AND content=? AND source=? FROM materials WHERE id=? ORDER BY version DESC LIMIT 1",params![jd["expectedVersion"].as_i64(),jd["content"].as_str(),jd["source"].as_str(),mid],|r|r.get::<_,bool>(0)).optional().map_err(err)?.unwrap_or(false)&&jd["originalFile"].is_null()
            } else {
                false
            };
            let mid = if same {
                jd["materialId"].as_str().unwrap().to_owned()
            } else {
                material(tx, &jd)?
            };
            let payload = json!({"id":id,"version":version+1,"goalId":goal,"company":v["company"],"title":title,"jdMaterialId":mid,"createdAt":now(tx)?});
            tx.execute(
                "INSERT INTO jobs VALUES(?,?,?,?)",
                params![id, version + 1, goal, payload.to_string()],
            )
            .map_err(err)?;
            id
        }
        _ => return Err("未知准备操作".into()),
    };
    tx.execute("UPDATE goals SET version=version+1 WHERE id=?", [goal])
        .map_err(err)?;
    Ok(id)
}
pub fn commit(
    db: &mut Connection,
    action: &str,
    input: &Value,
    operation_id: &str,
) -> Result<String> {
    let hash = format!("{:x}", Sha256::digest(input.to_string().as_bytes()));
    let tx = db.transaction().map_err(err)?;
    let prev = tx
        .query_row(
            "SELECT name,request_hash,result FROM operations WHERE id=?",
            [operation_id],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                ))
            },
        )
        .optional()
        .map_err(err)?;
    if let Some((name, h, r)) = prev {
        if h != hash || name != action {
            return Err("操作标识已被其他输入使用".into());
        }
        return serde_json::from_str(&r).map_err(err);
    }
    let result = write(&tx, action, input)?;
    tx.execute(
        "INSERT INTO operations VALUES(?,?,?,?,?)",
        params![
            operation_id,
            action,
            hash,
            json!(result).to_string(),
            now(&tx)?
        ],
    )
    .map_err(err)?;
    tx.commit().map_err(err)?;
    Ok(result)
}
#[tauri::command]
pub fn save_preparation(
    app: State<App>,
    action: String,
    input: Value,
    operation_id: String,
) -> Result<String> {
    commit(&mut app.lock()?.workspace, &action, &input, &operation_id)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn job_and_jd_are_atomic_and_replayed_together() {
        let mut db = open(Path::new(":memory:")).unwrap();
        let goal_input = json!({"name":"运营校招","description":"测试目标","timezone":"Asia/Shanghai","calendar":null});
        let g = commit(&mut db, "createGoal", &goal_input, "goal").unwrap();
        assert_eq!(
            commit(&mut db, "createGoal", &goal_input, "goal").unwrap(),
            g
        );
        let mut j = json!({"goalId":g,"jobId":null,"expectedVersion":0,"company":"示例公司","title":"运营","jd":{"materialId":null,"expectedVersion":0,"content":"活动复盘","source":"jd.txt","originalFile":{"name":"jd.txt","base64":"YWJj"}}});
        let job = commit(&mut db, "saveJob", &j, "job").unwrap();
        assert_eq!(commit(&mut db, "saveJob", &j, "job").unwrap(), job);
        assert_eq!(
            db.query_row("SELECT COUNT(*) FROM material_files", [], |r| r
                .get::<_, i64>(0))
                .unwrap(),
            1
        );
        let mid: String = db
            .query_row("SELECT id FROM materials", [], |r| r.get(0))
            .unwrap();
        j["jobId"] = json!(job);
        j["expectedVersion"] = json!(1);
        j["jd"]["materialId"] = json!(mid);
        j["jd"]["expectedVersion"] = json!(1);
        j["jd"]["originalFile"]["base64"] = json!("invalid!");
        assert!(commit(&mut db, "saveJob", &j, "revision").is_err());
        assert_eq!(
            db.query_row("SELECT COUNT(*) FROM jobs", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            1
        );
        assert_eq!(
            db.query_row("SELECT COUNT(*) FROM materials", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            1
        );
        j["jd"]["originalFile"] = Value::Null;
        j["jd"]["content"] = json!("活动复盘与用户分析");
        commit(&mut db, "saveJob", &j, "revision").unwrap();
        assert!(commit(&mut db, "saveJob", &j, "stale").is_err());
        assert_eq!(
            db.query_row("SELECT COUNT(*) FROM materials", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            2
        );
    }
}
