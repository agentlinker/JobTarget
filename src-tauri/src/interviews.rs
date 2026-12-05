use super::*;
use rusqlite::Transaction;
use uuid::Uuid;

pub fn save(tx: &Transaction, input: &Value) -> Result<String> {
    let goal = input["goalId"].as_str().ok_or("缺少目标")?;
    let old = input["interviewId"].as_str();
    let ver = input["expectedVersion"].as_i64().ok_or("缺少版本")?;
    let id = old
        .map(String::from)
        .unwrap_or_else(|| Uuid::new_v4().to_string());
    let latest = tx
        .query_row(
            "SELECT goal_id,version FROM interviews WHERE id=? ORDER BY version DESC LIMIT 1",
            [&id],
            |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)),
        )
        .optional()
        .map_err(err)?;
    if latest != old.map(|_| (goal.to_string(), ver)) || old.is_none() && ver != 0 {
        return Err("复盘版本或所属目标已变化".into());
    }
    let mut value = input.clone();
    let fields = value.as_object_mut().ok_or("复盘无效")?;
    for key in ["interviewId", "expectedVersion", "operationId"] {
        fields.remove(key);
    }
    value["id"] = json!(id);
    value["version"] = json!(ver + 1);
    value["createdAt"] = json!(workspace::now(tx)?);
    tx.execute(
        "INSERT INTO interviews VALUES(?,?,?,?)",
        params![id, ver + 1, goal, value.to_string()],
    )
    .map_err(err)?;
    tx.execute("UPDATE goals SET version=version+1 WHERE id=?", [goal])
        .map_err(err)?;
    Ok(id)
}

#[tauri::command]
pub fn interview_history(app: State<App>, goal_id: String) -> Result<Vec<Value>> {
    let s = app.lock()?;
    let mut q = s
        .workspace
        .prepare("SELECT payload FROM interviews WHERE goal_id=? ORDER BY rowid DESC")
        .map_err(err)?;
    let rows = q
        .query_map([goal_id], |r| r.get::<_, String>(0))
        .map_err(err)?;
    rows.map(|r| serde_json::from_str(&r.map_err(err)?).map_err(err))
        .collect()
}
pub fn tool(tx: &Transaction, goal: &str, name: &str, input: &Value) -> Result<Value> {
    let offset = input["offset"].as_u64().unwrap_or(0);
    if name == "list_interviews" {
        let mut q=tx.prepare("SELECT id,version,json_extract(payload,'$.title'),json_extract(payload,'$.date'),json_array_length(payload,'$.questions') FROM interviews i WHERE goal_id=? AND version=(SELECT max(version) FROM interviews WHERE id=i.id) ORDER BY rowid DESC LIMIT 21 OFFSET ?").map_err(err)?;
        let mut items=q.query_map(params![goal,offset],|r|Ok(json!({"id":r.get::<_,String>(0)?,"version":r.get::<_,i64>(1)?,"title":r.get::<_,String>(2)?,"date":r.get::<_,String>(3)?,"questions":r.get::<_,i64>(4)?}))).map_err(err)?.collect::<rusqlite::Result<Vec<_>>>().map_err(err)?;
        let next = if items.len() > 20 {
            items.pop();
            Some(offset + 20)
        } else {
            None
        };
        return Ok(json!({"items":items,"nextOffset":next}));
    }
    let raw: String = tx
        .query_row(
            "SELECT payload FROM interviews WHERE id=? AND version=? AND goal_id=?",
            params![input["id"].as_str(), input["version"].as_i64(), goal],
            |r| r.get(0),
        )
        .map_err(|_| "这个复盘版本不属于本目标")?;
    let mut value: Value = serde_json::from_str(&raw).map_err(err)?;
    let text = value
        .as_object_mut()
        .and_then(|v| v.remove("questions"))
        .ok_or("缺少问题记录")?
        .to_string();
    let mut chars = text.chars().skip(offset as usize);
    let content: String = chars.by_ref().take(12000).collect();
    value["content"] = json!(content);
    value["nextOffset"] = json!(chars.next().and_then(|_| offset.checked_add(12000)));
    Ok(value)
}
