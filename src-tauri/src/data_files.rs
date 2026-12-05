use super::*;
use rusqlite::{backup::Backup, types::ValueRef, OpenFlags, TransactionBehavior};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{BufWriter, Read, Write},
    path::{Path, PathBuf},
    time::Duration,
};
use tauri_plugin_dialog::DialogExt;
use tempfile::NamedTempFile;
use uuid::Uuid;

pub struct Staged {
    file: NamedTempFile,
    hash: Vec<u8>,
    revision: (i64, i64),
    token: String,
}
#[derive(Default)]
pub struct Files {
    staged: Option<Staged>,
}

fn rows(db: &Connection, sql: &str) -> Result<Vec<String>> {
    let mut q = db.prepare(sql).map_err(err)?;
    let rows = q.query_map([], |r| r.get::<_, String>(0)).map_err(err)?;
    rows.collect::<rusqlite::Result<_>>().map_err(err)
}
fn tables(db: &Connection) -> Result<Vec<String>> {
    rows(db,"SELECT name FROM sqlite_schema WHERE type='table' AND name NOT GLOB 'sqlite_*' ORDER BY name")
}
fn version(db: &Connection) -> Result<i64> {
    db.query_row("PRAGMA user_version", [], |r| r.get(0))
        .map_err(err)
}
fn revision(db: &Connection) -> Result<(i64, i64)> {
    Ok((
        db.query_row("SELECT total_changes()", [], |r| r.get(0))
            .map_err(err)?,
        db.query_row("PRAGMA data_version", [], |r| r.get(0))
            .map_err(err)?,
    ))
}
fn counts(db: &Connection) -> Result<Value> {
    let mut data = json!({});
    for (field, table) in [
        ("goals", "goals"),
        ("plans", "plans"),
        ("jobs", "jobs"),
        ("materials", "materials"),
        ("tailoredResumes", "tailored_resumes"),
        ("attempts", "attempts"),
        ("messages", "chat_messages"),
        ("conversations", "conversations"),
    ] {
        data[field] = json!(db
            .query_row(&format!("SELECT count(*) FROM {table}"), [], |r| r
                .get::<_, i64>(0))
            .map_err(err)?)
    }
    Ok(data)
}
fn read_only(path: &Path) -> Result<Connection> {
    let db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(err)?;
    db.execute_batch("PRAGMA trusted_schema=OFF; PRAGMA query_only=ON;")
        .map_err(err)?;
    Ok(db)
}
fn check_integrity(db: &Connection) -> Result<()> {
    if rows(db, "PRAGMA integrity_check")? != ["ok"]
        || db
            .prepare("PRAGMA foreign_key_check")
            .map_err(err)?
            .exists([])
            .map_err(err)?
    {
        return Err("备份完整性或外键校验失败".into());
    }
    Ok(())
}
fn copy_db(source: &Connection, path: &Path) -> Result<()> {
    let mut dest = Connection::open(path).map_err(err)?;
    Backup::new(source, &mut dest)
        .map_err(err)?
        .run_to_completion(256, Duration::from_millis(2), None)
        .map_err(err)?;
    dest.execute_batch("PRAGMA journal_mode=DELETE")
        .map_err(err)?;
    check_integrity(&dest)
}
fn schema(db: &Connection) -> Result<Vec<String>> {
    rows(db,"SELECT json_array(type,name,tbl_name,sql) FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*' ORDER BY type,name")
}
fn validate(db: &Connection) -> Result<()> {
    let expected = workspace::open(Path::new(":memory:")).map_err(err)?;
    if version(db)? != version(&expected)? || schema(db)? != schema(&expected)? {
        return Err("只支持与当前业务库结构一致的 SQLite 备份".into());
    }
    check_integrity(db)?;
    super::restore_checks::check(db)
}
fn digest(path: &Path) -> Result<Vec<u8>> {
    let mut file = fs::File::open(path).map_err(err)?;
    let mut h = Sha256::new();
    let mut buf = [0u8; 65536];
    loop {
        let n = file.read(&mut buf).map_err(err)?;
        if n == 0 {
            break;
        }
        h.update(&buf[..n]);
    }
    Ok(h.finalize().to_vec())
}
fn directory(root: &Path, name: &str) -> Result<PathBuf> {
    let dir = root.join(name);
    fs::create_dir_all(&dir).map_err(err)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&dir, fs::Permissions::from_mode(0o700)).map_err(err)?;
    }
    Ok(dir)
}
fn export_json(db: &Connection, dest: &mut fs::File) -> Result<()> {
    let tx = db.unchecked_transaction().map_err(err)?;
    let mut out = BufWriter::new(dest);
    let time = workspace::now(&tx)?;
    write!(out,"{{\"format\":\"interview-helper-data\",\"formatVersion\":1,\"schemaVersion\":{},\"exportedAt\":{},\"tables\":{{",version(&tx)?,json!(time)).map_err(err)?;
    for (idx, table) in tables(&tx)?.iter().enumerate() {
        if idx > 0 {
            out.write_all(b",").map_err(err)?
        }
        write!(out, "{}:[", json!(table)).map_err(err)?;
        let mut stmt = tx
            .prepare(&format!(
                "SELECT rowid,* FROM \"{}\" ORDER BY rowid",
                table.replace('"', "\"\"")
            ))
            .map_err(err)?;
        let names: Vec<String> = stmt.column_names().into_iter().map(String::from).collect();
        let mut data = stmt.query([]).map_err(err)?;
        let mut first = true;
        while let Some(row) = data.next().map_err(err)? {
            let mut item = serde_json::Map::new();
            for (i, name) in names.iter().enumerate() {
                let value = match row.get_ref(i).map_err(err)? {
                    ValueRef::Null => Value::Null,
                    ValueRef::Integer(n) => json!(n),
                    ValueRef::Real(n) => json!(n),
                    ValueRef::Text(s) => json!(std::str::from_utf8(s).map_err(err)?),
                    ValueRef::Blob(_) => return Err("未知业务二进制字段".into()),
                };
                item.insert(name.clone(), value);
            }
            if !first {
                out.write_all(b",").map_err(err)?
            }
            first = false;
            serde_json::to_writer(&mut out, &item).map_err(err)?;
        }
        out.write_all(b"]").map_err(err)?;
    }
    out.write_all(b"}}\n").map_err(err)?;
    out.flush().map_err(err)?;
    tx.commit().map_err(err)
}
pub fn publish(
    root: &Path,
    dest: &Path,
    write: impl FnOnce(&mut NamedTempFile) -> Result<()>,
) -> Result<()> {
    let parent = dest
        .parent()
        .ok_or("请选择文件")?
        .canonicalize()
        .map_err(err)?;
    if parent.starts_with(root.canonicalize().map_err(err)?) {
        return Err("请选择应用数据目录外的位置".into());
    }
    let path = parent.join(dest.file_name().ok_or("缺少文件名")?);
    let mut temp = NamedTempFile::new_in(parent).map_err(err)?;
    write(&mut temp)?;
    temp.as_file().sync_all().map_err(err)?;
    temp.persist_noclobber(path).map_err(|e| {
        if e.error.kind() == std::io::ErrorKind::AlreadyExists {
            "文件已存在，请选择新的文件名".to_string()
        } else {
            err(e)
        }
    })?;
    Ok(())
}
fn stage(live: &Connection, root: &Path, path: &Path) -> Result<(Staged, Value)> {
    let source = read_only(path)?;
    source.execute_batch("BEGIN").map_err(err)?;
    let expected = workspace::open(Path::new(":memory:")).map_err(err)?;
    if version(&source)? != version(&expected)? || schema(&source)? != schema(&expected)? {
        return Err("备份版本或表结构不匹配".into());
    }
    let file = NamedTempFile::new_in(directory(root, "restore-staging")?).map_err(err)?;
    copy_db(&source, file.path())?;
    let db = read_only(file.path())?;
    validate(&db)?;
    let token = Uuid::new_v4().to_string();
    let preview = json!({"token":token,"schemaVersion":version(&db)?,"filename":path.file_name().unwrap_or_default().to_string_lossy(),"goalNames":rows(&db,"SELECT name FROM goals ORDER BY rowid")?,"backup":counts(&db)?,"current":counts(live)?,"runningRuns":db.query_row("SELECT count(*) FROM chat_runs WHERE status='running'",[],|r|r.get::<_,i64>(0)).map_err(err)?});
    Ok((
        Staged {
            hash: digest(file.path())?,
            file,
            token,
            revision: revision(live)?,
        },
        preview,
    ))
}
fn idle(live: &Connection, expect: (i64, i64)) -> Result<()> {
    if revision(live)? != expect {
        return Err("当前数据已变化，请重新预览".into());
    }
    if live
        .prepare("SELECT id FROM chat_runs WHERE status='running' LIMIT 1")
        .map_err(err)?
        .exists([])
        .map_err(err)?
    {
        return Err("请先停止运行中的对话".into());
    }
    Ok(())
}
fn replace(live: &mut Connection, root: &Path, staged: &Staged) -> Result<PathBuf> {
    idle(live, staged.revision)?;
    if digest(staged.file.path())? != staged.hash {
        return Err("备份副本已变化，请重新预览".into());
    }
    let safety_dir = directory(root, "safety-backups")?;
    let safety = safety_dir.join(format!("before-restore-{}.sqlite", Uuid::new_v4()));
    let tmp = NamedTempFile::new_in(&safety_dir).map_err(err)?;
    copy_db(live, tmp.path())?;
    tmp.as_file().sync_all().map_err(err)?;
    tmp.persist_noclobber(&safety).map_err(err)?;
    let table_names = tables(live)?;
    live.execute(
        "ATTACH DATABASE ? AS restore_input",
        [staged.file.path().to_str().ok_or("备份路径无效")?],
    )
    .map_err(err)?;
    let result = (|| -> Result<()> {
        let tx = live
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(err)?;
        idle(&tx, staged.revision)?;
        if digest(staged.file.path())? != staged.hash {
            return Err("恢复前的副本校验失败".into());
        }
        tx.execute_batch("PRAGMA defer_foreign_keys=ON")
            .map_err(err)?;
        for t in &table_names {
            tx.execute(&format!("DELETE FROM main.\"{t}\""), [])
                .map_err(err)?;
        }
        for t in &table_names {
            let cols = rows(
                &tx,
                &format!("SELECT name FROM pragma_table_info('{t}') ORDER BY cid"),
            )?;
            let fields = std::iter::once("rowid".to_owned())
                .chain(cols.into_iter().map(|s| format!("\"{s}\"")))
                .collect::<Vec<_>>()
                .join(",");
            tx.execute(
                &format!(
                    "INSERT INTO main.\"{t}\"({fields}) SELECT {fields} FROM restore_input.\"{t}\""
                ),
                [],
            )
            .map_err(err)?;
        }
        tx.execute("UPDATE chat_runs SET status='interrupted',finished_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE status='running'",[]).map_err(err)?;
        if tx
            .prepare("PRAGMA main.foreign_key_check")
            .map_err(err)?
            .exists([])
            .map_err(err)?
        {
            return Err("恢复后的记录关联不完整".into());
        }
        tx.commit().map_err(err)
    })();
    let detach = live
        .execute_batch("DETACH DATABASE restore_input")
        .map_err(err);
    result?;
    detach?;
    Ok(safety)
}

#[tauri::command]
pub async fn workspace_files(
    handle: tauri::AppHandle,
    action: String,
    input: Option<Value>,
) -> Result<Value> {
    tauri::async_runtime::spawn_blocking(move || {
        let app = handle.state::<App>();
        let mut files = app.files.try_lock().map_err(|_| "正在处理其他数据文件")?;
        let root = &app.root;
        let input = input.unwrap_or(Value::Null);
        if action == "fields" {
            let staged = files
                .staged
                .as_ref()
                .filter(|s| input["token"] == s.token)
                .ok_or("恢复预览已失效")?;
            return super::restore_checks::fields(
                &read_only(staged.file.path())?,
                input["table"].as_str().ok_or("缺少表")?,
                input["after"].as_i64().unwrap_or(0),
            );
        }
        if action == "cancel" || action == "confirm" {
            let staged = files
                .staged
                .as_ref()
                .filter(|s| input["token"] == s.token)
                .ok_or("恢复预览已失效")?;
            if action == "cancel" {
                files.staged = None;
                return Ok(Value::Null);
            }
            let mut store = app.lock()?;
            if store.active.is_some() {
                return Err("请先停止运行中的模型请求".into());
            }
            let path = replace(&mut store.workspace, root, staged)?;
            files.staged = None;
            return Ok(json!({"safetyBackup":path}));
        }
        let request = match action.as_str() {
            "backup" => ("JobTarget-backup.sqlite", "sqlite"),
            "export" => ("JobTarget-data.json", "json"),
            "report" => ("JobTarget-report.md", "md"),
            "preview" => ("", "sqlite"),
            _ => return Err("未知数据操作".into()),
        };
        if action == "preview" {
            files.staged = None
        }
        let selected = pick(&handle, &action, request)?;
        let Some(path) = selected else {
            return Ok(Value::Null);
        };
        if action == "preview" {
            let (staged, preview) = stage(&app.lock()?.workspace, root, &path)?;
            files.staged = Some(staged);
            return Ok(preview);
        }
        let store = app.lock()?;
        publish(root, &path, |file| match action.as_str() {
            "backup" => copy_db(&store.workspace, file.path()),
            "export" => export_json(&store.workspace, file.as_file_mut()),
            _ => file
                .write_all(input["text"].as_str().ok_or("缺少报告内容")?.as_bytes())
                .map_err(err),
        })?;
        Ok(json!(path))
    })
    .await
    .map_err(err)?
}
fn pick(handle: &tauri::AppHandle, action: &str, request: (&str, &str)) -> Result<Option<PathBuf>> {
    #[cfg(feature = "smoke")]
    if smoke_mode().starts_with("data-") {
        let root = PathBuf::from(std::env::var("JT_TEST_DIR").map_err(err)?);
        return Ok(Some(root.with_extension("exports").join(
            if action == "preview" {
                "JobTarget-backup.sqlite"
            } else {
                request.0
            },
        )));
    }
    let dialog = handle.dialog().file().add_filter(request.1, &[request.1]);
    let result = if action == "preview" {
        dialog.blocking_pick_file()
    } else {
        dialog.set_file_name(request.0).blocking_save_file()
    };
    result.map(|p| p.into_path().map_err(err)).transpose()
}

#[tauri::command]
pub fn report_data(app: State<App>, goal_id: String) -> Result<Value> {
    let store = app.lock()?;
    let tx = store.workspace.unchecked_transaction().map_err(err)?;
    let goals = workspace::goals(&tx, Some(&goal_id))?;
    if goals.is_empty() {
        return Err("目标不存在".into());
    }
    let mut attempts = learning::records(&tx, &goal_id)?;
    for a in &mut attempts {
        a["assessment"] = a["assessments"].get(0).cloned().unwrap_or(Value::Null);
    }
    let scoped = |sql| projects::scoped_rows(&tx, sql, &goal_id);
    let value = json!({"goals":goals,"jobs":scoped("SELECT payload FROM jobs WHERE goal_id=? ORDER BY rowid DESC")?,"plans":planning::list(&tx,&goal_id)?,"attempts":attempts,"interviews":scoped("SELECT payload FROM interviews WHERE goal_id=? ORDER BY rowid DESC")?,"daily":scoped("SELECT payload FROM daily_reviews WHERE goal_id=? ORDER BY date DESC,revision DESC")?});
    tx.commit().map_err(err)?;
    Ok(value)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn staging_rejects_wrong_schema_changed_bytes_and_active_runs() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        let mut live = workspace::open(&root.join("work.sqlite")).unwrap();
        let path = root.join("input.sqlite");
        let input = Connection::open(&path).unwrap();
        input
            .execute_batch("CREATE TABLE model_profiles(id TEXT)")
            .unwrap();
        assert!(stage(&live, root, &path).is_err());
        drop(input);
        let path = root.join("valid.sqlite");
        copy_db(&live, &path).unwrap();
        let (staged, _) = stage(&live, root, &path).unwrap();
        std::fs::OpenOptions::new()
            .append(true)
            .open(staged.file.path())
            .unwrap()
            .write_all(b"changed")
            .unwrap();
        assert!(replace(&mut live, root, &staged)
            .unwrap_err()
            .contains("副本已变化"));
        let db = Connection::open(&path).unwrap();
        db.execute_batch("INSERT INTO conversations(id,goal_id,plan_id,title,created_at) VALUES('c',NULL,NULL,'hello','now');INSERT INTO chat_runs(id,conversation_id,model_id,model_version,status,created_at) VALUES('r','c','m',1,'running','now')").unwrap();
        let (staged, preview) = stage(&live, root, &path).unwrap();
        assert_eq!(preview["runningRuns"], 1);
        let safety = replace(&mut live, root, &staged).unwrap();
        assert!(safety.is_file());
        assert_eq!(
            rows(&live, "SELECT status FROM chat_runs").unwrap(),
            ["interrupted"]
        );
        live.execute_batch("UPDATE chat_runs SET status='running'")
            .unwrap();
        let (again, _) = stage(&live, root, &path).unwrap();
        assert!(replace(&mut live, root, &again)
            .unwrap_err()
            .contains("停止"));
    }
}

#[tauri::command]
pub fn history_records(app: State<App>) -> Result<Value> {
    let store = app.lock()?;
    let tx = store.workspace.unchecked_transaction().map_err(err)?;
    let goals = workspace::goals(&tx, None)?;
    let mut attempts = Vec::new();
    let mut plans = Vec::new();
    for goal in &goals {
        let id = goal["id"].as_str().ok_or("目标标识无效")?;
        plans.extend(planning::list(&tx, id)?);
        for mut answer in learning::records(&tx, id)? {
            if let Some(mut history) = answer.as_object_mut().and_then(|o| o.remove("assessments"))
            {
                answer["assessment"] = history.get(0).cloned().unwrap_or(Value::Null);
                if let Some(items) = history.as_array_mut() {
                    items.reverse();
                }
                answer["assessmentHistory"] = history;
            }
            answer.as_object_mut().unwrap().remove("corrections");
            attempts.push(answer);
        }
    }
    let read = |sql| workspace::query_json(&tx, sql, []);
    let value = json!({"goals":goals,"plans":plans,"attempts":attempts,"jobs":read("SELECT payload FROM jobs ORDER BY rowid DESC")?,
        "interviews":read("SELECT payload FROM interviews ORDER BY rowid DESC")?,
        "corrections":read("SELECT payload FROM corrections ORDER BY rowid DESC")?,
        "studyGuides":read("SELECT payload FROM study_guides ORDER BY rowid DESC")?,
        "materials":read("SELECT json_object('id',id,'goalId',goal_id,'version',version,'kind',kind,'title',title,'content',content,'source',source,'createdAt',created_at) FROM materials ORDER BY rowid DESC")?});
    tx.commit().map_err(err)?;
    Ok(value)
}
