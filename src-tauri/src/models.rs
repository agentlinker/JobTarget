use super::*;
use serde::Deserialize;
use sha2::{Digest,Sha256};
use std::{collections::HashMap, path::Path};

pub fn open(path: &Path) -> rusqlite::Result<Connection> {
    let db = Connection::open(path)?;
    db.execute_batch("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000;")?;
    let version: i64 = db.query_row("pragma user_version", [], |r| r.get(0))?;
    if version == 0 {
        db.execute_batch(include_str!("model-schema.sql"))?;
    } else if version != 6 {
        return Err(rusqlite::Error::InvalidQuery);
    }
    model_catalog::init(&db)?;
    db.execute_batch("CREATE TABLE IF NOT EXISTS pi_profiles(
        profile_id TEXT PRIMARY KEY REFERENCES model_profiles(id) ON DELETE CASCADE,
        runtime TEXT NOT NULL, models TEXT NOT NULL) STRICT;")?;
    db.execute_batch("CREATE TABLE IF NOT EXISTS context_defaults (
        id INTEGER PRIMARY KEY CHECK(id=1), window_tokens INTEGER NOT NULL CHECK(window_tokens>0)
    ) STRICT; INSERT OR IGNORE INTO context_defaults VALUES (1,272000);
        UPDATE pi_profiles SET runtime=json_set(runtime,'$.defaultContextWindow',272000)
          WHERE json_extract(runtime,'$.defaultContextWindow')=68000
            AND EXISTS(SELECT 1 FROM context_defaults WHERE id=1 AND window_tokens=68000);
        UPDATE context_defaults SET window_tokens=272000
          WHERE window_tokens=68000 OR (window_tokens=32768 AND EXISTS(SELECT 1 FROM context_settings WHERE version=1));
        UPDATE context_settings SET threshold_percent=95 WHERE threshold_percent=90 AND version=1;
        CREATE TABLE IF NOT EXISTS model_catalog_limits (
          profile_id TEXT NOT NULL REFERENCES model_profiles(id) ON DELETE CASCADE, model TEXT NOT NULL,
          context_window INTEGER, max_tokens INTEGER, PRIMARY KEY(profile_id,model)
        ) STRICT;")?;
    // Copy the legacy policy only into missing connection fields. Existing overrides
    // and model verification records survive subsequent opens and older imports.
    db.execute_batch("INSERT INTO pi_profiles(profile_id,runtime,models)
        SELECT p.id, json_set(COALESCE(q.runtime,'{}'),
            '$.defaultContextWindow', COALESCE(json_extract(q.runtime,'$.defaultContextWindow'),d.window_tokens),
            '$.thresholdPercent', COALESCE(json_extract(q.runtime,'$.thresholdPercent'),s.threshold_percent)),
            COALESCE(q.models,'{}')
        FROM model_profiles p LEFT JOIN pi_profiles q ON q.profile_id=p.id
        CROSS JOIN context_defaults d CROSS JOIN context_settings s
        WHERE json_extract(q.runtime,'$.defaultContextWindow') IS NULL OR json_extract(q.runtime,'$.thresholdPercent') IS NULL
        ON CONFLICT(profile_id) DO UPDATE SET runtime=excluded.runtime;")?;
    Ok(db)
}
const MODELS:&str="WITH choices AS (
 SELECT id,id AS pid,model,inference,text_tested_at,capabilities_tested_at,0 AS variant FROM model_profiles
 UNION ALL SELECT id,profile_id,model,inference,text_tested_at,capabilities_tested_at,1 FROM model_variants)
 SELECT c.id,p.id,p.name,p.protocol,p.base_url,c.model,p.version,(length(p.credential)>0 OR json_extract(q.runtime,'$.apiKeyEnv') IS NOT NULL),c.inference,
 c.text_tested_at,c.capabilities_tested_at,m.window_tokens,COALESCE(m.window_tokens,l.context_window,json_extract(q.runtime,'$.defaultContextWindow'),272000),q.runtime,q.models,l.context_window,l.max_tokens FROM choices c JOIN model_profiles p ON p.id=c.pid
 LEFT JOIN model_catalog_limits l ON l.profile_id=p.id AND l.model=c.model LEFT JOIN pi_profiles q ON q.profile_id=p.id LEFT JOIN model_contexts m ON m.profile_id=p.id AND m.model=c.model ORDER BY p.rowid,c.variant,c.id";
pub fn list(db: &Connection) -> Result<Vec<Value>> {
    let mut stmt = db.prepare(MODELS).map_err(err)?;
    let rows=stmt.query_map([],|r|{let options=|col|->rusqlite::Result<Value>{Ok(r.get::<_,Option<String>>(col)?.and_then(|s|serde_json::from_str(&s).ok()).unwrap_or(json!({})))};
    let model=r.get::<_,String>(5)?;
    Ok(json!({"catalogLimits":{"contextWindow":r.get::<_,Option<i64>>(15)?,"maxTokens":r.get::<_,Option<i64>>(16)?},"runtime":options(13)?,"modelOptions":options(14)?.get(&model).cloned().unwrap_or(json!({})),"id":r.get::<_,String>(0)?,"connectionId":r.get::<_,String>(1)?,"name":r.get::<_,String>(2)?,"protocol":r.get::<_,String>(3)?,"baseURL":r.get::<_,String>(4)?,"model":r.get::<_,String>(5)?,"version":r.get::<_,i64>(6)?,"hasKey":r.get::<_,bool>(7)?,"inferenceCapabilities":serde_json::from_str::<Value>(&r.get::<_,String>(8)?).unwrap_or(Value::Null),"textTestedAt":r.get::<_,Option<String>>(9)?,"capabilitiesTestedAt":r.get::<_,Option<String>>(10)?,"context":{"windowTokens":r.get::<_,i64>(12)?,"configuredWindowTokens":r.get::<_,Option<i64>>(11)?}}))}).map_err(err)?;
    rows.collect::<rusqlite::Result<_>>().map_err(err)
}
pub fn lookup(db: &Connection, id: &str, version: i64) -> Result<(Profile, Value)> {
    let v = list(db)?
        .into_iter()
        .find(|p| p["id"] == id && p["version"] == version)
        .ok_or("模型配置已改变，请重新选择")?;
    let key: Vec<u8> = db
        .query_row(
            "SELECT credential FROM model_profiles WHERE id=?",
            [v["connectionId"].as_str()],
            |r| r.get(0),
        )
        .map_err(err)?;
    let p = Profile {
        base: v["baseURL"].as_str().unwrap().into(),
        model: v["model"].as_str().unwrap().into(),
        protocol: v["protocol"].as_str().unwrap().into(),
        runtime: v["runtime"].clone(),
        key: match v["runtime"]["apiKeyEnv"].as_str() {
            Some(name) => std::env::var(name).ok().filter(|v|!v.trim().is_empty()).ok_or("当前进程缺少配置的凭据环境变量")?,
            None => String::from_utf8(key).map_err(|_| "密钥无效")?,
        },
    };
    Ok((p, v))
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Input {
    id: String,
    name: String,
    protocol: String,
    #[serde(rename="baseURL")]
    base_url: String,
    model: String,
    models: Vec<String>,
    model_capabilities: HashMap<String, Value>,
    model_windows: Option<HashMap<String, Option<i64>>>,
    catalog_ids: Option<Vec<String>>,
    catalog_limits:Option<HashMap<String,Value>>,
    runtime: Option<Value>,
    model_options: Option<Value>,
    api_key: Option<String>,
    expected_version: i64,
}
fn save(tx: &rusqlite::Transaction, data: Value) -> Result<Value> {
    let p: Input = serde_json::from_value(data).map_err(err)?;
    endpoint(&p.base_url, &p.protocol)?;
    if p.models.first() != Some(&p.model)
        || p.models.len() > 8192
        || p.models.iter().any(|v| v.trim().is_empty())
        || p.name.trim().is_empty()
    {
        return Err("模型列表无效".into());
    }
    let old = tx
        .query_row(
            "SELECT version,base_url,protocol,credential FROM model_profiles WHERE id=?",
            [&p.id],
            |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, Vec<u8>>(3)?,
                ))
            },
        )
        .optional()
        .map_err(err)?;
    if old.as_ref().map_or(0, |v| v.0) != p.expected_version {
        return Err("配置版本已改变".into());
    }
    let old_options:Option<(String,String)>=tx.query_row("SELECT runtime,models FROM pi_profiles WHERE profile_id=?",[&p.id],|r|Ok((r.get(0)?,r.get(1)?))).optional().map_err(err)?;
    let previous=|i:usize|old_options.as_ref().and_then(|v|serde_json::from_str::<Value>(if i==0{&v.0}else{&v.1}).ok()).unwrap_or(json!({}));
    let previous_runtime=previous(0);
    let mut runtime=p.runtime.clone().unwrap_or_else(||previous_runtime.clone());
    let settings=runtime.as_object_mut().ok_or("服务配置无效")?;
    for (field,default,max) in [("defaultContextWindow",272000,9_007_199_254_740_991_i64),("thresholdPercent",95,100)] {
        let value=settings.entry(field).or_insert_with(||previous_runtime.get(field).cloned().unwrap_or(json!(default)));
        if !value.as_i64().is_some_and(|n|(1..=max).contains(&n)) {return Err(format!("服务配置 {field} 超出范围"));}
    }
    let options=p.model_options.clone().unwrap_or_else(||previous(1));
    if runtime["transport"].as_str().is_some_and(|t|t.starts_with("websocket")) && p.protocol!="openai-responses" {
        return Err("WebSocket 仅适用于 Responses".into());
    }
    if let Some(name)=runtime["apiKeyEnv"].as_str(){
        if name.is_empty() || name.len()>128 || !name.bytes().all(|c|c.is_ascii_alphanumeric()||c==b'_'){return Err("凭据变量名无效".into())}
    }
    let key = p
        .api_key
        .filter(|v| !v.trim().is_empty())
        .map(String::into_bytes)
        .or_else(|| {
            old.as_ref().filter(|v| v.1 == p.base_url && v.2 == p.protocol)
                .map(|v| v.3.clone())
        })
        .or_else(||runtime["apiKeyEnv"].is_string().then(Vec::new))
        .filter(|k|!k.is_empty()||runtime["apiKeyEnv"].is_string()).ok_or("请输入密钥或凭据环境变量名")?;
    // Local context budgeting does not change the connection or its probe results.
    let probe_settings=|mut value:Value|{
        if let Some(fields)=value.as_object_mut(){fields.remove("thresholdPercent");fields.remove("defaultContextWindow");}
        value
    };
    let same_service = probe_settings(runtime.clone())==probe_settings(previous_runtime) && old.as_ref().is_some_and(|v| v.1 == p.base_url && v.2 == p.protocol && v.3 == key);
    if !same_service {
        tx.execute("UPDATE model_variants SET text_tested_at=NULL,capabilities_tested_at=NULL WHERE profile_id=?", [&p.id]).map_err(err)?;
    }
    let previous_models=previous(1);
    let settings_match=|name:&str|previous_models.get(name).filter(|v|v.as_object().is_some_and(|o|!o.is_empty()))==
        options.get(name).filter(|v|v.as_object().is_some_and(|o|!o.is_empty()));
    let default_tested=same_service && settings_match(&p.model);
    let cap = |name: &str| {
        p.model_capabilities
            .get(name)
            .cloned()
            .unwrap_or(json!({"efforts":[],"fast":false}))
            .to_string()
    };
    tx.execute("INSERT INTO model_profiles(id,name,protocol,base_url,model,version,credential,inference) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,protocol=excluded.protocol,base_url=excluded.base_url,model=excluded.model,version=excluded.version,credential=excluded.credential,inference=excluded.inference,text_tested_at=CASE WHEN ? AND model_profiles.model=excluded.model THEN model_profiles.text_tested_at END,capabilities_tested_at=CASE WHEN ? AND model_profiles.model=excluded.model THEN model_profiles.capabilities_tested_at END",params![p.id,p.name,p.protocol,p.base_url,p.model,p.expected_version+1,key,cap(&p.model),default_tested,default_tested]).map_err(err)?;
    tx.execute("INSERT INTO pi_profiles VALUES(?,?,?) ON CONFLICT(profile_id) DO UPDATE SET runtime=excluded.runtime,models=excluded.models",params![p.id,runtime.to_string(),options.to_string()]).map_err(err)?;
    if runtime["apiKeyEnv"]!=previous(0)["apiKeyEnv"] {tx.execute("DELETE FROM openai_catalogs WHERE profile_id=?",[&p.id]).map_err(err)?;}
    tx.execute("DELETE FROM model_contexts WHERE profile_id=? AND model NOT IN(SELECT value FROM json_each(?))",params![p.id,json!(p.models).to_string()]).map_err(err)?;
    tx.execute("DELETE FROM model_variants WHERE profile_id=? AND model NOT IN(SELECT value FROM json_each(?))",params![p.id,json!(p.models[1..]).to_string()]).map_err(err)?;
    for m in &p.models[1..] {
        if !settings_match(m){tx.execute("UPDATE model_variants SET text_tested_at=NULL,capabilities_tested_at=NULL WHERE profile_id=? AND model=?",params![p.id,m]).map_err(err)?;}
        tx.execute("INSERT INTO model_variants(id,profile_id,model,inference) VALUES(lower(hex(randomblob(16))),?,?,?) ON CONFLICT(profile_id,model) DO UPDATE SET inference=excluded.inference",params![p.id,m,cap(m)]).map_err(err)?;
    }
    if let Some(windows) = &p.model_windows {
        for name in &p.models {
            tx.execute("INSERT INTO model_contexts(profile_id,model,window_tokens) VALUES(?,?,?)
                ON CONFLICT(profile_id,model) DO UPDATE SET window_tokens=excluded.window_tokens",
                params![p.id,name,windows.get(name).copied().flatten()]).map_err(err)?;
        }
    }
    if let Some(limits)=&p.catalog_limits {
        tx.execute("DELETE FROM model_catalog_limits WHERE profile_id=?",[&p.id]).map_err(err)?;
        let mut insert=tx.prepare("INSERT INTO model_catalog_limits VALUES(?,?,?,?)").map_err(err)?;
        for model in &p.models {
            if let Some(v)=limits.get(model){
                insert.execute(params![p.id,model,v["contextWindow"].as_i64(),v["maxTokens"].as_i64()]).map_err(err)?;
            }
        }
    }
    if let Some(ids) = &p.catalog_ids {
        tx.execute("INSERT INTO openai_catalogs VALUES(?,?) ON CONFLICT(profile_id) DO UPDATE SET model_ids=excluded.model_ids",
            params![p.id,json!(ids).to_string()]).map_err(err)?;
    }
    list(tx)?.into_iter().find(|v|v["id"]==p.id).ok_or("无法读回已保存模型".into())
}
#[tauri::command]
pub fn model_command(app:State<App>,action:String,input:Value,operation_id:Option<String>)->Result<Value>{
    let mut store=app.lock()?;
    match action.as_str(){
        "list"=>Ok(json!(list(&store.models)?)),
        "save"|"remove"|"saveContext"|"selectCatalogModel"=>{
            let active=store.active.as_ref().and_then(|run|run.connection_id.clone());
            change(&mut store.models,&action,input,operation_id.as_deref().unwrap_or(""),active.as_deref())
        }
        _=>Err("未知模型设置操作".into()),
    }
}
fn change(db:&mut Connection, action:&str, input:Value, operation_id:&str, active_connection:Option<&str>)->Result<Value>{
    if operation_id.trim().is_empty()||operation_id.chars().count()>200{return Err("操作标识无效".into())}
    let tx=db.transaction().map_err(err)?;
    let hash=format!("{:x}",Sha256::digest(input.to_string().as_bytes()));
    let prior=tx.query_row("SELECT name,request_hash,result FROM operations WHERE id=?",[operation_id],
        |r|Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?,r.get::<_,String>(2)?))).optional().map_err(err)?;
    if let Some((name,previous,result))=prior{
        if name!=action||previous!=hash{return Err("操作标识已用于不同的模型设置".into())}
        return serde_json::from_str(&result).map_err(err);
    }
    let version = input["expectedVersion"].as_i64().unwrap_or(-1);
    let id = input["id"].as_str().unwrap_or("");
    if matches!(action,"remove"|"save"|"saveContext"|"selectCatalogModel") {
        if let Some(active)=active_connection {
            let connection:Option<String>=tx.query_row("SELECT profile_id FROM model_variants WHERE id=?",[id],|r|r.get(0)).optional().map_err(err)?;
            if connection.as_deref().unwrap_or(id)==active{return Err("此服务连接正在使用中，请先结束当前运行".into());}
        }
    }
    let result=match action {
        "selectCatalogModel" => model_catalog::select(&tx, id, version, input["model"].as_str().unwrap_or(""))?,
        "save" => save(&tx, input)?,
        "remove" => {
            if tx
                .execute(
                    "DELETE FROM model_profiles WHERE id=? AND version=?",
                    params![id, version],
                )
                .map_err(err)?
                != 1
            {
                return Err("配置版本已改变".into());
            }
            Value::Null
        }
        "saveContext" => {
            let (_, p) = lookup(&tx, id, version)?;
            tx.execute("INSERT INTO model_contexts(profile_id,model,window_tokens) VALUES(?,?,?) ON CONFLICT(profile_id,model) DO UPDATE SET window_tokens=excluded.window_tokens",params![p["connectionId"].as_str(),p["model"].as_str(),input["windowTokens"].as_i64()]).map_err(err)?;
            tx.execute(
                "UPDATE model_profiles SET version=version+1 WHERE id=?",
                [p["connectionId"].as_str()],
            )
            .map_err(err)?;
            Value::Null
        }
        _ => return Err("未知模型设置操作".into()),
    };
    tx.execute("INSERT INTO operations(id,name,request_hash,result,created_at) VALUES(?,?,?,?,?)",
        params![operation_id,action,hash,result.to_string(),workspace::now(&tx)?]).map_err(err)?;
    tx.commit().map_err(err)?;
    Ok(result)
}
pub fn tested(db: &Connection, id: &str, version: i64, kind: &str, passed: bool) -> Result<()> {
    let (_, p) = lookup(db, id, version)?;
    let table = if p["id"] == p["connectionId"] {
        "model_profiles"
    } else {
        "model_variants"
    };
    let col = if kind == "text" {
        "text_tested_at"
    } else {
        "capabilities_tested_at"
    };
    db.execute(&format!("UPDATE {table} SET {col}=CASE WHEN ? THEN strftime('%Y-%m-%dT%H:%M:%fZ','now') END WHERE id=?"),params![passed,id]).map_err(err)?;
    Ok(())
}

#[cfg(test)]
mod pi_profile_tests {
    use super::*;
    #[test]
    fn env_credential_and_runtime_survive_reopen_without_storing_secret(){
        let dir=tempfile::tempdir().unwrap();
        let file=dir.path().join("models.sqlite");
        let var=format!("JT_PI_TEST_{}",uuid::Uuid::new_v4().simple());
        std::env::set_var(&var,"synthetic-fixture-secret");
        {
            let mut db=open(&file).unwrap();
            let input=json!({"id":"p","expectedVersion":0,"name":"fixture","protocol":"openai-responses","baseURL":"http://localhost/v1","model":"a","models":["a","b"],
                "modelCapabilities":{},"runtime":{"apiKeyEnv":var,"defaultContextWindow":64000},"modelOptions":{"b":{"maxTokens":8000}},"modelWindows":{"b":50000},"apiKey":null});
            let row=change(&mut db,"save",input,"save-fixture",None).unwrap();
            assert_eq!(row["context"]["windowTokens"],64000);
            assert_eq!(row["hasKey"],true);
            let stored:usize=db.query_row("SELECT length(credential) FROM model_profiles",[],|r|r.get(0)).unwrap();
            assert_eq!(stored,0);
        }
        let db=open(&file).unwrap();
        let rows=list(&db).unwrap();
        let b=rows.iter().find(|v|v["model"]=="b").unwrap();
        assert_eq!(b["modelOptions"]["maxTokens"],8000);assert_eq!(b["context"]["windowTokens"],50000);
        assert!(!json!(rows).to_string().contains("synthetic-fixture-secret"));
        assert_eq!(lookup(&db,b["id"].as_str().unwrap(),1).unwrap().0.key,"synthetic-fixture-secret");
        std::env::remove_var(&var);
        assert!(lookup(&db,"p",1).is_err());
    }
}

#[cfg(test)]
mod context_default_tests {
    use super::*;
    #[test]
    fn old_policy_seeds_existing_connections_once_and_new_connections_are_independent() {
        let dir=tempfile::tempdir().unwrap();
        let path=dir.path().join("models.sqlite");
        let db=open(&path).unwrap();
        db.execute("UPDATE context_settings SET threshold_percent=72,version=3",[]).unwrap();
        db.execute("UPDATE context_defaults SET window_tokens=24000",[]).unwrap();
        for id in ["a","b"] {
            db.execute("INSERT INTO model_profiles(id,name,protocol,base_url,model,version,credential,capabilities_tested_at)
                VALUES(?1,?1,'openai-responses','http://localhost/v1','m',1,x'01','ok')",[id]).unwrap();
        }
        db.execute(r#"INSERT INTO pi_profiles VALUES('b','{"defaultContextWindow":32000}','{}')"#,[]).unwrap();
        drop(db);
        let mut db=open(&path).unwrap();
        let get=|db:&Connection,id:&str|list(db).unwrap().into_iter().find(|v|v["id"]==id).unwrap();
        assert_eq!(get(&db,"a")["context"]["windowTokens"],24000);
        assert_eq!(get(&db,"b")["context"]["windowTokens"],32000);
        assert_eq!(get(&db,"b")["runtime"]["thresholdPercent"],72);
        let mut input=json!({"id":"a","expectedVersion":1,"name":"A","protocol":"openai-responses","baseURL":"http://localhost/v1","model":"m","models":["m"],"modelCapabilities":{},"runtime":{"defaultContextWindow":8000,"thresholdPercent":40},"apiKey":null});
        let saved=change(&mut db,"save",input.clone(),"edit",None).unwrap();
        assert_eq!(saved["capabilitiesTestedAt"],"ok");
        assert_eq!(change(&mut db,"save",input.clone(),"edit",None).unwrap(),saved);
        input["runtime"]["thresholdPercent"]=json!(0);
        assert!(change(&mut db,"save",input.clone(),"edit",None).is_err());
        input["expectedVersion"]=json!(2);
        assert!(change(&mut db,"save",input.clone(),"invalid-threshold",None).is_err());
        input["id"]=json!("c");input["expectedVersion"]=json!(0);input["apiKey"]=json!("fixture");
        input.as_object_mut().unwrap().remove("runtime");
        let new=change(&mut db,"save",input,"new",None).unwrap();
        assert_eq!(new["context"]["windowTokens"],272000);
        assert_eq!(new["runtime"]["thresholdPercent"],95);
        drop(db);
        let db=open(&path).unwrap();
        assert_eq!(get(&db,"a")["runtime"]["thresholdPercent"],40);
        assert_eq!(get(&db,"a")["context"]["windowTokens"],8000);
        assert_eq!(get(&db,"b")["runtime"]["thresholdPercent"],72);
    }
    #[test]
    fn legacy_68000_default_upgrades_once_to_272000() {
        let dir=tempfile::tempdir().unwrap();
        let path=dir.path().join("models.sqlite");
        let db=open(&path).unwrap();
        db.execute("UPDATE context_defaults SET window_tokens=68000",[]).unwrap();
        db.execute("INSERT INTO model_profiles(id,name,protocol,base_url,model,version,credential) VALUES('p','P','openai-responses','http://localhost/v1','m',1,x'01')",[]).unwrap();
        db.execute(r#"INSERT INTO pi_profiles VALUES('p','{"defaultContextWindow":68000,"thresholdPercent":95}','{}')"#,[]).unwrap();
        drop(db);
        let mut db=open(&path).unwrap();
        assert_eq!(list(&db).unwrap()[0]["context"]["windowTokens"],272000);
        let input=json!({"id":"p","expectedVersion":1,"name":"P","protocol":"openai-responses","baseURL":"http://localhost/v1","model":"m","models":["m"],"modelCapabilities":{},"runtime":{"defaultContextWindow":68000,"thresholdPercent":95},"apiKey":null});
        change(&mut db,"save",input,"explicit-68k",None).unwrap();
        drop(db);
        let db=open(&path).unwrap();
        assert_eq!(list(&db).unwrap()[0]["context"]["windowTokens"],68000);
    }
}
