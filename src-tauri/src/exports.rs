use super::*;
use base64::{engine::general_purpose::STANDARD, Engine};
use sha2::{Digest, Sha256};
use std::{io::Write, path::Path};
use tauri_plugin_dialog::DialogExt;

pub(super) fn content(
    db: &Connection,
    goal: &str,
    kind: &str,
    id: &str,
    version: i64,
) -> Result<(String, Vec<u8>)> {
    match kind {
        "resume" => {
            let text:String=db.query_row("SELECT json_extract(payload,'$.content') FROM tailored_resumes WHERE goal_id=? AND id=? AND version=?",params![goal,id,version],|r|r.get(0)).map_err(|_|"简历版本不存在")?;
            Ok((
                format!("JobTarget-简历-v{version}.md"),
                format!("{text}\n").into_bytes(),
            ))
        }
        "material" => {
            let (name,b64,len,hash):(String,String,usize,String)=db.query_row("SELECT f.name,f.base64,f.byte_length,f.sha256 FROM material_files f JOIN materials m ON m.id=f.material_id AND m.version=? AND m.goal_id=? WHERE f.material_id=? AND f.version<=m.version ORDER BY f.version DESC LIMIT 1",params![version,goal,id],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?))).map_err(|_|"该材料版本没有归档原件")?;
            let bytes = STANDARD.decode(b64).map_err(err)?;
            if bytes.len() != len || format!("{:x}", Sha256::digest(&bytes)) != hash {
                return Err("原件校验失败".into());
            }
            Ok((name, bytes))
        }
        _ => Err("未知导出类型".into()),
    }
}

pub(super) fn write_outside(root: &Path, dest: &Path, bytes: &[u8]) -> Result<()> {
    data_files::publish(root, dest, |file| file.write_all(bytes).map_err(err))
}
#[tauri::command]
pub async fn export_version(
    handle: tauri::AppHandle,
    app: State<'_, App>,
    goal_id: String,
    kind: String,
    id: String,
    version: i64,
) -> Result<bool> {
    let (name, bytes) = content(&app.lock()?.workspace, &goal_id, &kind, &id, version)?;
    let root = handle.path().app_data_dir().map_err(err)?;
    tauri::async_runtime::spawn_blocking(move || {
        let picked = handle
            .dialog()
            .file()
            .set_file_name(name)
            .blocking_save_file();
        let Some(path) = picked else { return Ok(false) };
        write_outside(&root, &path.into_path().map_err(err)?, &bytes)?;
        Ok(true)
    })
    .await
    .map_err(err)?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use uuid::Uuid;
    #[test]
    fn only_export_the_selected_version_and_verify_original_bytes() {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch("CREATE TABLE tailored_resumes(goal_id,id,version,payload); CREATE TABLE materials(goal_id,id,version); CREATE TABLE material_files(material_id,version,name,base64,byte_length,sha256); INSERT INTO tailored_resumes VALUES('goal','r',1,'{\"content\":\"first\"}'),('goal','r',2,'{\"content\":\"edited\"}'); INSERT INTO materials VALUES('goal','m',1),('goal','m',2);").unwrap();
        db.execute(
            "INSERT INTO material_files VALUES('m',1,'resume.txt','YWJj',3,?)",
            [format!("{:x}", Sha256::digest(b"abc"))],
        )
        .unwrap();
        assert_eq!(
            content(&db, "goal", "resume", "r", 1).unwrap().1,
            b"first\n"
        );
        assert_eq!(
            content(&db, "goal", "resume", "r", 2).unwrap().1,
            b"edited\n"
        );
        assert_eq!(content(&db, "goal", "material", "m", 2).unwrap().1, b"abc");
        assert!(content(&db, "other", "material", "m", 2).is_err());
        db.execute("UPDATE material_files SET sha256='broken'", [])
            .unwrap();
        assert!(content(&db, "goal", "material", "m", 1).is_err());
    }
    #[test]
    fn save_outside_private_data_without_overwriting() {
        let temp = std::env::temp_dir().join(Uuid::new_v4().to_string());
        let private = temp.join("app");
        fs::create_dir_all(&private).unwrap();
        assert!(write_outside(&private, &private.join("models.sqlite"), b"bad").is_err());
        let destination = temp.join("resume.md");
        fs::write(&destination, b"old").unwrap();
        assert!(write_outside(&private, &destination, b"updated").is_err());
        assert_eq!(fs::read(&destination).unwrap(), b"old");
        let new_file = temp.join("new.md");
        write_outside(&private, &new_file, b"new").unwrap();
        assert_eq!(fs::read(new_file).unwrap(), b"new");
        fs::remove_dir_all(&temp).unwrap();
    }
}
