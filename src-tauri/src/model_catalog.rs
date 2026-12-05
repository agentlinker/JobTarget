use crate::{err, models, App, Profile, Result};
use rusqlite::{params, Connection, OptionalExtension, Transaction};
use serde::{Deserialize,Serialize};
use serde_json::Value;
use tauri::State;

// This optional cache is additive so a v6 model database can still be opened by an older build.
pub fn init(db: &Connection) -> rusqlite::Result<()> {
    db.execute_batch("CREATE TABLE IF NOT EXISTS openai_catalogs (
        profile_id TEXT PRIMARY KEY REFERENCES model_profiles(id) ON DELETE CASCADE,
        model_ids TEXT NOT NULL
    ) STRICT;
    CREATE TRIGGER IF NOT EXISTS invalidate_openai_catalog AFTER UPDATE OF credential,base_url,protocol ON model_profiles
    WHEN OLD.credential != NEW.credential OR OLD.base_url != NEW.base_url OR OLD.protocol != NEW.protocol
    BEGIN DELETE FROM openai_catalogs WHERE profile_id = NEW.id; END;")
}

fn cached(db: &Connection, id: &str) -> Result<Option<Vec<String>>> {
    let raw: Option<String> = db
        .query_row(
            "SELECT model_ids FROM openai_catalogs WHERE profile_id=?",
            [id],
            |row| row.get(0),
        )
        .optional()
        .map_err(err)?;
    raw.map(|data| serde_json::from_str(&data).map_err(err))
        .transpose()
}

fn supported(profile: &Profile) -> bool {
    matches!(
        profile.protocol.as_str(),
        "openai-chat" | "openai-responses" | "anthropic-messages"
    )
}

#[derive(Deserialize)]
struct Catalog {
    object: Option<String>,
    data: Vec<Value>,
    #[serde(default)]
    has_more: bool,
    last_id: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub struct Entry {
    id:String,
    context_window:Option<u64>,
    max_tokens:Option<u64>,
}

fn token_limit(values:&[&Value])->Option<u64>{
    values.iter().find_map(|v|v.as_u64().filter(|n|(1..=16_777_216).contains(n)))
}

fn entry(row:&Value)->Result<Entry>{
    let id=row["id"].as_str().filter(|id|!id.is_empty() && id.trim()==*id && id.len()<=300 && !id.chars().any(char::is_control)).ok_or("模型 ID 无效")?;
    Ok(Entry{id:id.into(),
        context_window:token_limit(&[&row["context_window"],&row["context_length"],&row["max_model_len"],&row["top_provider"]["context_length"],&row["max_input_tokens"]]),
        max_tokens:token_limit(&[&row["max_output_tokens"],&row["max_tokens"],&row["top_provider"]["max_completion_tokens"]])})
}

#[tauri::command]
pub async fn openai_model_catalog(
    app: State<'_, App>,
    id: String,
    version: i64,
    refresh: bool,
    details: Option<bool>,
) -> Result<Value> {
    let profile = {
        let store = app.lock()?;
        let (profile, row) = models::lookup(&store.models, &id, version)?;
        if row["connectionId"] != id || !supported(&profile) {
            return Err("请选择 OpenAI 兼容协议的连接".into());
        }
        if !refresh && details!=Some(true) {
            if let Some(ids) = cached(&store.models, &id)? {
                return Ok(serde_json::json!(ids));
            }
        }
        profile
    };
    let entries = fetch(&app, profile).await?;
    let ids:Vec<_>=entries.iter().map(|e|&e.id).collect();
    let store = app.lock()?;
    let updated = store
        .models
        .execute(
            "INSERT INTO openai_catalogs(profile_id,model_ids)
        SELECT id,? FROM model_profiles WHERE id=? AND version=?
        ON CONFLICT(profile_id) DO UPDATE SET model_ids=excluded.model_ids",
            params![serde_json::to_string(&ids).map_err(err)?, id, version],
        )
        .map_err(err)?;
    if updated != 1 {
        return Err("连接已改变，请重新获取模型列表".into());
    }
    Ok(if details==Some(true){serde_json::json!(entries)}else{serde_json::json!(ids)})
}

pub fn select(tx: &Transaction, id: &str, version: i64, model: &str) -> Result<Value> {
    let (profile, row) = models::lookup(tx, id, version)?;
    if row["connectionId"] != id
        || !supported(&profile)
        || !cached(tx, id)?.is_some_and(|ids| ids.iter().any(|name| name == model))
    {
        return Err("请从当前服务连接的模型列表中选择".into());
    }
    let find = |rows: Vec<Value>| {
        rows.into_iter()
            .find(|p| p["connectionId"] == id && p["model"] == model)
    };
    if let Some(existing) = find(models::list(tx)?) {
        return Ok(existing);
    }
    tx.execute(
        "INSERT INTO model_variants(id,profile_id,model,inference)
        VALUES(lower(hex(randomblob(16))),?,?, '{\"efforts\":[],\"fast\":false}')",
        params![id, model],
    )
    .map_err(err)?;
    tx.execute(
        "UPDATE model_profiles SET version=version+1 WHERE id=?",
        [id],
    )
    .map_err(err)?;
    find(models::list(tx)?).ok_or("无法读回所选模型".into())
}

// Preview uses only the explicitly supplied form key. Saved keys are bound to the stored endpoint.
#[tauri::command]
pub async fn preview_model_catalog(
    app: State<'_, App>,
    base_url: String,
    protocol: String,
    key: String,
) -> Result<Vec<Entry>> {
    let profile = Profile {
        runtime: serde_json::Value::Null,
        base: base_url,
        protocol,
        key,
        model: String::new(),
    };
    if !supported(&profile) || profile.key.trim().is_empty() {
        return Err("请填写 OpenAI 兼容服务的地址和密钥".into());
    }
    fetch(&app, profile).await
}

async fn fetch(app:&App,profile:Profile)->Result<Vec<Entry>> {
    let mut url=crate::endpoint(&profile.base,&profile.protocol)?;
    let suffix=match profile.protocol.as_str(){"openai-chat"=>"/chat/completions","anthropic-messages"=>"/messages",_=>"/responses"};
    let path=format!("{}/models",url.path().strip_suffix(suffix).ok_or("模型服务地址无效")?);
    url.set_path(&path);
    #[cfg(feature="smoke")]
    let mut url=crate::smoke::preset_fixture_url(url,&profile)?;
    let anthropic=profile.protocol=="anthropic-messages";
    let mut entries=std::collections::BTreeMap::new();
    let mut cursors=std::collections::HashSet::new();
    let mut size=0;
    loop {
        let request=app.http.get(url.clone()).headers(crate::pi_transport::headers(&profile)?);
        let request=if anthropic{request.header("x-api-key",&profile.key).header("anthropic-version","2023-06-01")}else{request.bearer_auth(&profile.key)};
        let mut response=request.timeout(std::time::Duration::from_secs(12)).send().await.map_err(|_|"无法连接模型目录，请检查网络后重试")?;
        if !response.status().is_success(){return Err(format!("获取模型列表失败（HTTP {}），请检查密钥的模型列表读取权限",response.status().as_u16()))}
        let mut body=Vec::new();
        while let Some(chunk)=response.chunk().await.map_err(|_|"服务模型列表接收中断")?{
            size+=chunk.len();
            if size>16*1024*1024{return Err("模型列表过大".into())}
            body.extend_from_slice(&chunk);
        }
        let page:Catalog=serde_json::from_slice(&body).map_err(|_|"服务返回的模型列表格式无效")?;
        if page.object.as_deref().is_some_and(|s|s!="list"){return Err("服务返回的模型列表格式无效".into())}
        for row in page.data {let item=entry(&row)?; entries.insert(item.id.clone(),item);}
        if entries.len()>8192{return Err("模型目录超过 8192 项".into())}
        if !page.has_more {break}
        let next=page.last_id.filter(|id|!id.is_empty() && cursors.insert(id.clone())).ok_or("模型目录分页游标无效")?;
        url.query_pairs_mut().clear().append_pair(if anthropic{"after_id"}else{"after"},&next);
    }
    Ok(entries.into_values().collect())
}
