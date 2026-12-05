use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::Mutex;
use tauri::{ipc::Channel, Manager, State};
use tokio_util::sync::CancellationToken;

mod conversations;
mod diagnostics;
mod data_files;
mod restore_checks;
mod reminders;
mod exports;
mod intake;
mod interviews;
mod learning;
mod models;
mod model_catalog;
mod planning;
mod guides;
mod outcome;
mod practice_recovery;
mod memory;
mod projects;
mod resumes;
mod reviews;
mod workspace;
type Result<T> = std::result::Result<T, String>;
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

#[derive(Clone, Deserialize, Serialize)]
struct Profile {
    #[serde(default,skip_serializing)]
    runtime: Value,
    protocol: String,
    base: String,
    model: String,
    #[serde(skip_serializing)]
    key: String,
}
mod pi_transport;
struct Active {
    socket:pi_transport::SocketCache,
    practice_recovery: Option<practice_recovery::Recovery>,
    connection_id:Option<String>,
    requests:std::collections::HashMap<String,CancellationToken>,
    resume_target: Option<Value>,
    probe: Option<((String, i64), String)>,
    id: i64,
    stop: CancellationToken,
    profile: Profile,
}
struct Store {
    workspace: Connection,
    models: Connection,
    db: Connection,
    active: Option<Active>,
}
struct App {
    reminders:Mutex<()>,
    files:Mutex<data_files::Files>,
    root:std::path::PathBuf,
    _instance: std::fs::File,
    store: Mutex<Store>,
    http: reqwest::Client,
}
impl App {
    fn lock(&self) -> Result<std::sync::MutexGuard<'_, Store>> {
        self.store.lock().map_err(err)
    }
}
fn profile(db: &Connection) -> Result<Option<Profile>> {
    db.query_row("SELECT base,model,key FROM profile WHERE id=1", [], |r| {
        Ok(Profile {
            runtime: serde_json::Value::Null,
            protocol: "openai-responses".into(),
            base: r.get(0)?,
            model: r.get(1)?,
            key: r.get(2)?,
        })
    })
    .optional()
    .map_err(err)
}
fn endpoint(base: &str, protocol: &str) -> Result<reqwest::Url> {
    let u = reqwest::Url::parse(base).map_err(|_| "无效的服务地址")?;
    let local = matches!(u.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    if !(u.scheme() == "https" || (local && u.scheme() == "http"))
        || !u.username().is_empty()
        || u.password().is_some()
        || u.query().is_some()
        || u.fragment().is_some()
    {
        return Err("请填写 HTTPS API 根地址，本机回环可使用 HTTP".into());
    }
    let base = u.as_str().trim_end_matches('/');
    let route = match protocol {
        "openai-responses" => "responses",
        "openai-chat" => "chat/completions",
        "anthropic-messages" if u.path().trim_end_matches('/').ends_with("/v1") => "messages",
        "anthropic-messages" => "v1/messages",
        _ => return Err("未知模型协议".into()),
    };
    reqwest::Url::parse(&format!("{base}/{route}")).map_err(err)
}
#[tauri::command]
fn settings(app: State<App>) -> Result<Option<Profile>> {
    profile(&app.lock()?.db)
}
#[tauri::command]
fn configure(app: State<App>, base: String, model: String, key: String) -> Result<()> {
    let mut p = Profile {
        runtime: serde_json::Value::Null,
        protocol: "openai-responses".into(),
        base: base.trim().trim_end_matches('/').into(),
        model: model.trim().into(),
        key: key.trim().into(),
    };
    endpoint(&p.base, &p.protocol)?;
    let s = app.lock()?;
    if s.active.is_some() {
        return Err("请先结束当前对话请求".into());
    }
    if p.key.is_empty() {
        p.key = profile(&s.db)?
            .filter(|old| old.base == p.base)
            .ok_or("请输入密钥")?
            .key;
    }
    if p.model.is_empty() {
        return Err("请输入模型".into());
    }
    s.db.execute(
        "INSERT OR REPLACE INTO profile VALUES(1,?,?,?)",
        params![p.base, p.model, p.key],
    )
    .map_err(err)?;
    Ok(())
}
#[tauri::command]
fn begin(
    app: State<App>,
    message: String,
    conversation_id: Option<String>,
    model_id: Option<String>,
    version: Option<i64>,
    probe: Option<String>,
    attachments: Option<Vec<Value>>,
    resume_target: Option<Value>,
    practice_recovery: Option<practice_recovery::Recovery>,
) -> Result<i64> {
    if message.trim().is_empty() {
        return Err("请输入消息".into());
    }
    let mut s = app.lock()?;
    if s.active.is_some() {
        return Err("已有请求运行中".into());
    }
    #[cfg(feature = "smoke")]
    let testing = smoke::profile_for_test()?;
    #[cfg(not(feature = "smoke"))]
    let testing: Option<Profile> = None;
    let (p,connection_id) = if let Some(ref mid) = model_id {
        let (profile,selected)=models::lookup(&s.models, mid, version.unwrap_or(-1))?;
        if probe.is_none() && selected["capabilitiesTestedAt"].is_null(){return Err("请先在聊天模型选项中通过流式与工具测试".into())}
        (profile,selected["connectionId"].as_str().map(str::to_owned))
    } else {
        (testing.or(profile(&s.db)?).ok_or("请先配置模型")?,None)
    };
    if let Some(ref kind) = probe {
        if !matches!(kind.as_str(), "text" | "tools") {
            return Err("未知测试类型".into());
        }
        models::tested(
            &s.models,
            model_id.as_deref().ok_or("未指定模型")?,
            version.unwrap_or(-1),
            kind,
            false,
        )?;
    }
    if let Some(recovery) = &practice_recovery {
        if probe.is_some() || resume_target.is_some() { return Err("恢复范围冲突".into()); }
        recovery.validate(&s.workspace, conversation_id.as_deref().ok_or("请选择原会话")?)?;
    }
    if probe.is_some() {
        s.active = Some(Active {
        socket:Default::default(),
        requests:Default::default(),
        connection_id,
            id: -1,
            resume_target: None,
            practice_recovery: None,
            stop: CancellationToken::new(),
            profile: p,
            probe: model_id.zip(version).zip(probe),
        });
        return Ok(-1);
    }
    if let Some(t) = &resume_target {
        let cid = conversation_id.as_deref().ok_or("请选择对话")?;
        let goal = conversations::visible(&s.workspace, cid)?.ok_or("请先保存目标")?;
        resumes::target(&s.workspace, &goal, t)?;
    }
    let id = conversations::begin(
        &mut s.workspace,
        conversation_id.as_deref(),
        &message,
        model_id.as_deref().unwrap_or("trial"),
        version.unwrap_or(1),
        attachments.as_deref().unwrap_or(&[]),
        practice_recovery.is_none(),
    )?;
    s.active = Some(Active {
        socket:Default::default(),
        requests:Default::default(),
        connection_id,
        id,
        probe: None,
        resume_target,
        practice_recovery,
        stop: CancellationToken::new(),
        profile: p,
    });
    Ok(id)
}
#[tauri::command]
fn cancel(app: State<App>, id: i64) -> Result<()> {
    let s = app.lock()?;
    if let Some(a) = s.active.as_ref().filter(|a| a.id == id) {
        a.stop.cancel();
    }
    Ok(())
}
#[tauri::command]
fn finish(app: State<App>, id: i64, answer: String, status: String, usage: Option<Value>) -> Result<()> {
    let mut s = app.lock()?;
    let a = s
        .active
        .as_ref()
        .filter(|a| a.id == id)
        .ok_or("运行已结束")?;
    let status = if a.stop.is_cancelled() {
        "cancelled"
    } else {
        status.as_str()
    };
    if !matches!(status, "completed" | "cancelled" | "failed") {
        return Err("状态无效".into());
    }
    if let Some(((mid, ver), kind)) = a.probe.clone() {
        s.active = None;
        models::tested(&s.models, &mid, ver, &kind, status == "completed")?;
        return Ok(());
    }
    conversations::finish(&mut s.workspace, id, &answer, status, usage.as_ref())?;
    s.active = None;
    Ok(())
}
#[tauri::command]
fn history(app: State<App>, conversation_id: Option<String>) -> Result<Vec<Value>> {
    conversations::history(&app.lock()?.workspace, conversation_id.as_deref())
}
#[tauri::command]
fn practice_summary(app: State<App>, id: i64, call_id: String) -> Result<String> {
    let mut s = app.lock()?;
    if !s
        .active
        .as_ref()
        .is_some_and(|a| a.id == id && !a.stop.is_cancelled())
    {
        return Err("运行已终止".into());
    }
    conversations::summary(&mut s.workspace, id, &call_id)
}
#[tauri::command]
fn cancel_transport(app: State<App>, id:i64, request_id:String) -> Result<()> {
    let mut store=app.lock()?;
    if let Some(run)=store.active.as_mut().filter(|a|a.id==id) {
        // An abort can reach the host before the request itself.
        run.requests.entry(request_id).or_insert_with(||run.stop.child_token()).cancel();
    }
    Ok(())
}
#[tauri::command]
async fn responses(
    app: State<'_, App>,
    id: i64,
    request_id:String,
    mut body: Value,
    sdk_beta:Option<String>,
    events: Channel<Value>,
) -> Result<()> {
    let (p, stop, socket) = {
        let mut s = app.lock()?;
        let a = s.active.as_mut().filter(|a| a.id == id && !a.stop.is_cancelled()).ok_or("运行已结束")?;
        if let Some(existing)=a.requests.get(&request_id){
            // WebKit can replay the same IPC call and channel while navigating.
            // Only the original invocation delivers bytes and a terminal event.
            return if existing.is_cancelled(){Err("已取消".into())}else{Ok(())};
        }
        let stop=a.stop.child_token();
        a.requests.insert(request_id,stop.clone());
        (a.profile.clone(), stop,a.socket.clone())
    };
    body["model"] = json!(p.model);
    let url = endpoint(&p.base, &p.protocol)?;
    #[cfg(feature = "smoke")]
    let url = smoke::preset_fixture_url(url, &p)?;
    if body["stream"]==true && p.protocol=="openai-responses" && matches!(p.runtime["transport"].as_str(),Some("websocket"|"websocket-cached")){
        return tokio::select!{biased; _=stop.cancelled()=>Err("已取消".into()),r=pi_transport::websocket(&p,url,body,&events,socket)=>r};
    }
    let mut request = app.http.post(url).headers(pi_transport::headers(&p)?).timeout(pi_transport::duration(&p,"timeoutMs",90_000));
    if p.protocol == "anthropic-messages" {
        request = request
            .header("x-api-key", &p.key)
            .header("anthropic-version", "2023-06-01");
        let mut beta:Vec<&str>=sdk_beta.as_deref().unwrap_or("").split(',').map(str::trim)
            .filter(|s|!s.is_empty() && s.len()<100 && s.bytes().all(|c|c.is_ascii_alphanumeric()||c==b'-')).take(16).collect();
        if body["speed"]=="fast" && !beta.contains(&"fast-mode-2026-02-01"){beta.push("fast-mode-2026-02-01");}
        if !beta.is_empty(){request=request.header("anthropic-beta",beta.join(","));}
    } else {
        request = request.bearer_auth(&p.key);
    }
    let request = request.json(&body);
    let stream = async {
        let mut r = request.send().await.map_err(|e| {
            if e.is_timeout() {
                "模型请求超时"
            } else {
                "无法连接模型服务"
            }
        })?;
        events.send(json!({"kind":"headers","status":r.status().as_u16(),"retryAfter":r.headers().get("retry-after").and_then(|v|v.to_str().ok()),"type":r.headers().get("content-type").and_then(|v|v.to_str().ok()).unwrap_or("text/event-stream")})).map_err(err)?;
        while let Some(bytes) = tokio::time::timeout(pi_transport::duration(&p,"streamIdleTimeoutMs",90_000),r.chunk()).await.map_err(|_|"模型流空闲超时")?.map_err(|_| "响应流中断")? {
            events
                .send(json!({"kind":"bytes","bytes":bytes.as_ref()}))
                .map_err(err)?;
        }
        events.send(json!({"kind":"end"})).map_err(err)?;
        Ok(())
    };
    tokio::select! { biased; _=stop.cancelled()=>Err("已取消".into()), result=stream=>result }
}
#[cfg(feature = "smoke")]
mod smoke;
#[tauri::command]
fn smoke_mode() -> String {
    #[cfg(feature = "smoke")]
    {
        return std::env::var("JT_TEST_MODE").unwrap_or_default();
    }
    #[cfg(not(feature = "smoke"))]
    {
        String::new()
    }
}
#[tauri::command]
fn smoke_done(app: tauri::AppHandle, result: Value) {
    #[cfg(not(feature = "smoke"))]
    let _ = (app, result);
    #[cfg(feature = "smoke")]
    if !smoke_mode().is_empty() {
        println!("JT_SMOKE {}", result);
        app.exit(if result["ok"] == true { 0 } else { 1 });
    }
}
fn interrupt_unloaded_runner(app:&App) -> Result<()> {
    let mut store=app.lock()?;
    let Some(active)=store.active.as_ref() else { return Ok(()) };
    active.stop.cancel();
    if active.probe.is_none() {
        let id=active.id;
        conversations::finish(&mut store.workspace,id,"","interrupted",None)?;
    }
    store.active=None;
    Ok(())
}
fn main() {
    let context = tauri::generate_context!();
    #[cfg(feature = "smoke")]
    let context = {
        let mut context = context;
        if !smoke_mode().is_empty() {
            for window in &mut context.config_mut().app.windows {
                window.focus = false;
                window.background_throttling = Some(tauri::utils::config::BackgroundThrottlingPolicy::Disabled);
            }
        }
        context
    };
    tauri::Builder::default().on_page_load(|view,event|{
        if view.label()=="main" && matches!(event.event(),tauri::webview::PageLoadEvent::Started) {
            if let Some(app)=view.try_state::<App>() {
                if let Err(error)=interrupt_unloaded_runner(&app){ eprintln!("记录页面中断失败：{error}"); }
            }
        }
    }).plugin(tauri_plugin_dialog::init()).setup(|app|{
        #[cfg(feature = "smoke")]
        if smoke_mode().starts_with("protocol-") {
            use tauri::Listener;
            app.listen("protocol-stream-visible", |_| println!("JT_PROTOCOL_STREAM_VISIBLE"));
        }
        let dir=app.path().app_data_dir()?;
        #[cfg(feature="smoke")]
        let dir=if !smoke_mode().is_empty(){std::env::var("JT_TEST_DIR")?.into()}else{dir};
        std::fs::create_dir_all(&dir)?;
        #[cfg(unix)] {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o700))?;
        }
        let lock=std::fs::File::options().read(true).write(true).create(true).truncate(false).open(dir.join("instance.lock"))?;
        lock.try_lock().map_err(|_| std::io::Error::other("该工作区已有 JobTarget 实例"))?;
        let db=Connection::open(dir.join("trial.sqlite"))?;
        db.execute_batch("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
        CREATE TABLE IF NOT EXISTS profile(id INTEGER PRIMARY KEY,base TEXT NOT NULL,model TEXT NOT NULL,key TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS runs(id INTEGER PRIMARY KEY,message TEXT NOT NULL,answer TEXT NOT NULL DEFAULT '',status TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS receipts(run INTEGER REFERENCES runs(id),call_id TEXT NOT NULL,result TEXT NOT NULL,PRIMARY KEY(run,call_id));
        UPDATE runs SET status='interrupted' WHERE status='running';")?;
        let mut workspace=workspace::open(&dir.join("workspace.sqlite"))?;
        conversations::initialize(&mut workspace,&db)?;
        app.manage(App{reminders:Mutex::new(()),root:dir.clone(),files:Mutex::default(),_instance:lock,store:Mutex::new(Store{workspace,models:models::open(&dir.join("models.sqlite"))?,db,active:None}),http:reqwest::Client::builder().redirect(reqwest::redirect::Policy::none()).timeout(std::time::Duration::from_secs(90)).build()?});
        Ok(())
    }).invoke_handler(tauri::generate_handler![data_files::history_records,reminders::reminder_settings,data_files::report_data,data_files::workspace_files,outcome::verify_chat_outcome,memory::get_composer,memory::save_composer,memory::chat_context,memory::save_digest,guides::guide_history,projects::project_history,exports::export_version,resumes::resume_history,interviews::interview_history,reviews::daily_reviews,planning::plan_changes,planning::goal_plans,planning::plan_evidence_tasks,diagnostics::diagnosis_history,learning::practice_records,intake::coach_tool,intake::intake_cards,intake::settle_card,conversations::save_assistant_turn,conversations::conversation_library,workspace::preparation,workspace::save_preparation,models::model_command,model_catalog::openai_model_catalog,model_catalog::preview_model_catalog,settings,configure,begin,history,responses,cancel_transport,practice_summary,cancel,finish,smoke_mode,smoke_done]).run(context).expect("Tauri startup failed");
}
