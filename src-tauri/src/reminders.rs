use super::*;
use jiff::{
    civil::{Date, Time},
    tz::TimeZone,
    Timestamp, ToSpan,
};
use std::collections::BTreeMap;

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Settings {
    enabled: bool,
    time: String,
    timezone: String,
}

impl Settings {
    fn zone_time(&self) -> Result<(TimeZone, Time)> {
        if self.time.len() != 5 || !self.time.is_ascii() || self.time.as_bytes()[2] != b':' {
            return Err("提醒时间请使用 HH:mm".into());
        }
        let time: Time = format!("{}:00", self.time)
            .parse()
            .map_err(|_| "提醒时间无效")?;
        Ok((
            TimeZone::get(&self.timezone).map_err(|_| "提醒时区无效")?,
            time,
        ))
    }
}

type Pending = BTreeMap<String, i64>;
type Native = dyn FnMut(Value) -> Result<Value>;

#[cfg(target_os = "macos")]
fn notify(input: Value) -> Result<Value> {
    use std::ffi::{c_char, CStr, CString};
    extern "C" {
        fn jt_notification(input: *const c_char) -> *mut c_char;
        fn jt_notification_free(value: *mut c_char);
    }
    let input = CString::new(input.to_string()).map_err(err)?;
    // The bridge returns a malloc-owned copy on success. Deserialization owns its result.
    unsafe {
        let result = jt_notification(input.as_ptr());
        if result.is_null() {
            return Err("macOS 通知中心未响应，请检查系统权限后重试".into());
        }
        let value = serde_json::from_slice(CStr::from_ptr(result).to_bytes()).map_err(err);
        jt_notification_free(result);
        value
    }
}
#[cfg(not(target_os = "macos"))]
fn notify(_: Value) -> Result<Value> {
    Err("当前平台尚未接入系统提醒".into())
}

fn dates(db: &Connection) -> Result<Vec<String>> {
    let mut q=db.prepare("SELECT DISTINCT t.end_date FROM tasks t JOIN plans p ON p.id=t.plan_id WHERE p.status='active' AND t.status IN ('pending','in_progress') AND t.kind IN ('review','verification') ORDER BY t.end_date").map_err(err)?;
    let rows = q.query_map([], |r| r.get(0)).map_err(err)?;
    rows.collect::<rusqlite::Result<_>>().map_err(err)
}
fn desired(
    dates: &[String],
    settings: &Settings,
    now: Timestamp,
    prefix: &str,
) -> Result<(Pending, String, Vec<String>)> {
    let (zone, time) = settings.zone_time()?;
    let today = now.to_zoned(zone.clone()).date();
    let end = today.checked_add(29.days()).map_err(err)?;
    let mut wanted = Pending::new();
    let mut skipped = vec![];
    for label in dates {
        let day: Date = label.parse().map_err(|_| "计划到期日无效")?;
        if day < today || day > end {
            continue;
        }
        let local = day.to_datetime(time);
        let instant = zone.to_ambiguous_zoned(local).earlier().map_err(err)?;
        if instant.datetime() != local {
            skipped.push(label.clone());
            continue;
        }
        if instant.timestamp() > now {
            wanted.insert(
                format!("{prefix}{label}"),
                instant.timestamp().as_millisecond(),
            );
        }
    }
    Ok((wanted, end.to_string(), skipped))
}
fn status(settings: &Settings) -> Value {
    json!({"settings":settings,"permission":null,"through":null,"scheduled":0,"skippedDates":[],"error":null})
}
fn sync(
    db: &Connection,
    due: &[String],
    settings: &Settings,
    ask: bool,
    now: Timestamp,
    prefix: &str,
    native: &mut Native,
    state: &mut Value,
) -> Result<()> {
    let mut permission = native(json!({"action":"status"}))?
        .as_i64()
        .ok_or("无法读取通知权限")?;
    if ask && settings.enabled && permission == 0 {
        native(json!({"action":"authorize"}))?;
        permission = native(json!({"action":"status"}))?
            .as_i64()
            .ok_or("无法读取通知权限")?;
    }
    state["permission"] = json!(permission);
    let enabled = settings.enabled && matches!(permission, 2..=4);
    let (mut wanted, through, skipped) =
        desired(if enabled { due } else { &[] }, settings, now, prefix)?;
    let mut sent = db
        .prepare("SELECT id FROM submitted WHERE at<=?")
        .map_err(err)?;
    for id in sent
        .query_map([now.as_millisecond()], |r| r.get::<_, String>(0))
        .map_err(err)?
    {
        wanted.remove(&id.map_err(err)?);
    }
    let list = |native: &mut Native| -> Result<Pending> {
        let mut pending: Pending =
            serde_json::from_value(native(json!({"action":"list"}))?).map_err(err)?;
        pending.retain(|id, _| id.starts_with(prefix));
        Ok(pending)
    };
    let pending = list(native)?;
    for id in pending.keys().filter(|id| !wanted.contains_key(*id)) {
        native(json!({"action":"remove","id":id}))?;
    }
    for (id, at) in &wanted {
        if pending.get(id) != Some(at) {
            native(json!({"action":"add","id":id,"at":at}))?;
        }
        db.execute(
            "INSERT OR REPLACE INTO submitted(id,at) VALUES(?,?)",
            params![id, at],
        )
        .map_err(err)?;
    }
    if list(native)? != wanted {
        return Err("系统排期未确认，请刷新重试".into());
    }
    db.execute(
        "DELETE FROM submitted WHERE at<?",
        [now.as_millisecond() - 60 * 86400000i64],
    )
    .map_err(err)?;
    if enabled {
        state["through"] = json!(through);
    } else if settings.enabled {
        state["error"] = json!("通知未获系统允许，请在系统通知设置中检查权限。");
    }
    state["scheduled"] = json!(wanted.len());
    state["skippedDates"] = json!(skipped);
    Ok(())
}

#[tauri::command]
pub async fn reminder_settings(
    handle: tauri::AppHandle,
    input: Option<Settings>,
    background: Option<bool>,
) -> Result<Value> {
    tauri::async_runtime::spawn_blocking(move||{
        use sha2::{Digest,Sha256};
        let app=handle.state::<App>();
        let _guard=app.reminders.lock().map_err(err)?;
        let db=Connection::open(app.root.join("reminders.sqlite")).map_err(err)?;
        db.execute_batch("CREATE TABLE IF NOT EXISTS settings(id INTEGER PRIMARY KEY CHECK(id=1),payload TEXT NOT NULL);CREATE TABLE IF NOT EXISTS submitted(id TEXT PRIMARY KEY, at INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS sync_state(id INTEGER PRIMARY KEY CHECK(id=1), dirty INTEGER NOT NULL);").map_err(err)?;
        let ask=input.is_some();
        let settings=if let Some(new)=input{
            new.zone_time()?;
            let tx=db.unchecked_transaction().map_err(err)?;
            tx.execute("INSERT OR REPLACE INTO settings VALUES(1,?)",[serde_json::to_string(&new).map_err(err)?]).map_err(err)?;
            tx.execute("INSERT OR REPLACE INTO sync_state VALUES(1,1)",[]).map_err(err)?;
            tx.commit().map_err(err)?;
            new
        }else{
            match db.query_row("SELECT payload FROM settings WHERE id=1",[],|r|r.get::<_,String>(0)).optional().map_err(err)?{
                Some(s)=>serde_json::from_str(&s).map_err(err)?,
                None=>Settings{enabled:false,time:"19:00".into(),timezone:TimeZone::system().iana_name().unwrap_or("UTC").to_owned()}
            }
        };
        let mut state=status(&settings);
        if background==Some(true) && !settings.enabled && !db.query_row("SELECT EXISTS(SELECT 1 FROM sync_state WHERE dirty=1)",[],|r|r.get::<_,bool>(0)).map_err(err)?{return Ok(state);}
        let due=dates(&app.lock()?.workspace)?;
        let hash=format!("{:x}",Sha256::digest(app.root.to_string_lossy().as_bytes()));
        let prefix=format!("jobtarget.review.{}.",&hash[..16]);
        match sync(&db,&due,&settings,ask,Timestamp::now(),&prefix,&mut notify,&mut state){
            Ok(())=>{db.execute("INSERT OR REPLACE INTO sync_state VALUES(1,0)",[]).map_err(err)?;}
            Err(e)=>{state["error"]=json!(e);}
        }
        Ok(state)
    }).await.map_err(err)?
}

#[cfg(test)]
mod tests {
    use super::*;
    fn s(time: &str) -> Settings {
        Settings {
            enabled: true,
            time: time.into(),
            timezone: "America/New_York".into(),
        }
    }
    fn stamp(text: &str) -> Timestamp {
        text.parse().unwrap()
    }
    #[test]
    fn wall_clock_gaps_overlaps_and_thirty_day_window() {
        let (_, _, skipped) = desired(
            &["2026-03-08".into()],
            &s("02:30"),
            stamp("2026-03-01T00:00:00Z"),
            "p.",
        )
        .unwrap();
        assert_eq!(skipped, ["2026-03-08"]);
        let (req, end, _) = desired(
            &["2026-11-01".into(), "2026-11-30".into()],
            &s("01:30"),
            stamp("2026-11-01T04:15:00Z"),
            "p.",
        )
        .unwrap();
        assert_eq!(end, "2026-11-30");
        assert_eq!(
            req["p.2026-11-01"],
            stamp("2026-11-01T05:30:00Z").as_millisecond()
        );
        assert!(s("24:01").zone_time().is_err());
    }
    #[test]
    fn reconcile_permission_retry_restart_and_never_repeat_elapsed_day() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("reminders.sqlite");
        let db = Connection::open(&path).unwrap();
        db.execute_batch("CREATE TABLE submitted(id TEXT PRIMARY KEY,at INTEGER)")
            .unwrap();
        let due = vec![
            "2026-11-01".into(),
            "2026-11-01".into(),
            "2026-12-01".into(),
        ];
        let prefix = "p.";
        let now = stamp("2026-11-01T05:00:00Z");
        let mut pending = Pending::from([("other.scope".into(), 1)]);
        let mut permission = 0;
        let mut native = move |input: Value| -> Result<Value> {
            match input["action"].as_str().unwrap() {
                "status" => Ok(json!(permission)),
                "authorize" => {
                    permission = 2;
                    Ok(json!(true))
                }
                "list" => Ok(json!(pending)),
                "remove" => {
                    pending.remove(input["id"].as_str().unwrap());
                    Ok(json!(true))
                }
                "add" => {
                    pending.insert(
                        input["id"].as_str().unwrap().into(),
                        input["at"].as_i64().unwrap(),
                    );
                    Ok(json!(true))
                }
                _ => unreachable!(),
            }
        };
        let settings = s("09:00");
        let mut state = status(&settings);
        sync(
            &db,
            &due,
            &settings,
            false,
            now,
            prefix,
            &mut native,
            &mut state,
        )
        .unwrap();
        assert_eq!(state["scheduled"], 0);
        assert_eq!(state["permission"], 0);
        sync(
            &db,
            &due,
            &settings,
            true,
            now,
            prefix,
            &mut native,
            &mut state,
        )
        .unwrap();
        assert_eq!(state["scheduled"], 1);
        drop(db);
        let db = Connection::open(&path).unwrap();
        let moved = s("10:00");
        sync(
            &db,
            &due,
            &moved,
            false,
            now,
            prefix,
            &mut native,
            &mut state,
        )
        .unwrap();
        let accepted = native(json!({"action":"list"})).unwrap();
        assert_eq!(
            accepted["p.2026-11-01"],
            stamp("2026-11-01T15:00:00Z").as_millisecond()
        );
        sync(
            &db,
            &due,
            &s("13:00"),
            false,
            stamp("2026-11-01T16:00:00Z"),
            prefix,
            &mut native,
            &mut state,
        )
        .unwrap();
        assert_eq!(state["scheduled"], 0);
        assert_eq!(
            native(json!({"action":"list"})).unwrap(),
            json!({"other.scope":1})
        );
    }
    #[test]
    fn scheduling_only_collects_active_unfinished_review_and_verification_dates() {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch("CREATE TABLE plans(id,status);CREATE TABLE tasks(plan_id,status,kind,end_date);INSERT INTO plans VALUES(1,'active'),(2,'draft');INSERT INTO tasks VALUES(1,'pending','review','2026-11-29'),(1,'in_progress','verification','2026-11-29'),(2,'pending','verification','draft'),(1,'done','review','complete'),(1,'pending','learning','learning')").unwrap();
        assert_eq!(dates(&db).unwrap(), ["2026-11-29"]);
    }
}
