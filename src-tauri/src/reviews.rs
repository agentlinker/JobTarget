use super::*;
use rusqlite::Transaction;

fn goal_version_bump(tx: &Transaction, goal: &str) -> Result<()> {
    tx.execute("UPDATE goals SET version=version+1 WHERE id=?", [goal])
        .map_err(err)?;
    Ok(())
}

pub fn daily(tx: &Transaction, input: &Value) -> Result<String> {
    let goal = input["goalId"].as_str().ok_or("缺少目标")?;
    let day = input["date"].as_str().ok_or("缺少日期")?;
    let date: jiff::civil::Date = day.parse().map_err(|_| "记录日期无效")?;
    let (zone, start, end): (String, String, String) = tx
        .query_row(
            "SELECT timezone,start_date,end_date FROM goals WHERE id=? AND start_date IS NOT NULL",
            [goal],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .map_err(|_| "请先确认目标时间预算")?;
    let today = jiff::Timestamp::now().in_tz(&zone).map_err(err)?.date();
    if date.to_string() != day || day < start.as_str() || day > end.as_str() || date > today {
        return Err("记录日期超出目标范围或在未来".into());
    }
    let minutes = input["actualMinutes"]
        .as_i64()
        .filter(|n| (0..=1440).contains(n))
        .ok_or("实际分钟数无效")?;
    let unfinished = input["hasUnfinished"]
        .as_bool()
        .ok_or("请选择是否有未完成安排")?;
    let reason = input["reason"]
        .as_str()
        .filter(|t| t.chars().count() <= 2000 && (!unfinished || !t.trim().is_empty()))
        .ok_or("请检查未完成原因")?;
    let prev=tx.query_row("SELECT revision,json_extract(payload,'$.plannedMinutes'),json_extract(payload,'$.planId') FROM daily_reviews WHERE goal_id=? AND date=? ORDER BY revision DESC LIMIT 1",params![goal,day],|r|Ok((r.get::<_,i64>(0)?,r.get::<_,i64>(1)?,r.get::<_,Option<String>>(2)?))).optional().map_err(err)?;
    let (version, planned, plan) = match prev {
        Some(row) => row,
        None => {
            let plan: Option<String> = tx
                .query_row(
                    "SELECT id FROM plans WHERE goal_id=? AND status='active'",
                    [goal],
                    |r| r.get(0),
                )
                .optional()
                .map_err(err)?;
            let total:i64=tx.query_row("SELECT coalesce(sum(a.minutes),0) FROM allocations a JOIN tasks t ON a.plan_id=t.plan_id AND a.task_id=t.id WHERE a.plan_id=? AND a.date=? AND t.status NOT IN('cancelled','skipped')",params![plan,day],|r|r.get(0)).map_err(err)?;
            (0, total, plan)
        }
    };
    if input["expectedRevision"] != version {
        return Err("每日记录版本已变化".into());
    }
    let next = version + 1;
    let content = json!({"goalId":goal,"date":day,"actualMinutes":minutes,"hasUnfinished":unfinished,"reason":reason,"revision":next,"plannedMinutes":planned,"planId":plan,"createdAt":workspace::now(tx)?});
    tx.execute(
        "INSERT INTO daily_reviews VALUES(?,?,?,?)",
        params![goal, day, next, content.to_string()],
    )
    .map_err(err)?;
    goal_version_bump(tx, goal)?;
    Ok(next.to_string())
}

#[tauri::command]
pub fn daily_reviews(app: State<App>, goal_id: String) -> Result<Vec<Value>> {
    let s = app.lock()?;
    let mut q = s
        .workspace
        .prepare(
            "SELECT payload FROM daily_reviews WHERE goal_id=? ORDER BY date DESC,revision DESC",
        )
        .map_err(err)?;
    let rows = q
        .query_map([goal_id], |r| r.get::<_, String>(0))
        .map_err(err)?;
    rows.map(|r| serde_json::from_str(&r.map_err(err)?).map_err(err))
        .collect()
}

pub fn assess(
    tx: &Transaction,
    goal: &str,
    mut input: Value,
    model_run: Option<Value>,
) -> Result<Value> {
    let id = input["attemptId"].as_str().ok_or("缺少作答")?.to_owned();
    let answer: String = tx
        .query_row(
            "SELECT answer FROM attempts WHERE id=? AND goal_id=?",
            params![id, goal],
            |r| r.get(0),
        )
        .map_err(|_| "作答不属于目标")?;
    let quote = input["evidence"]
        .as_str()
        .filter(|v| !v.trim().is_empty())
        .ok_or("缺少原文依据")?;
    if !answer.contains(quote) {
        return Err("依据必须逐字引用原答".into());
    }
    if let Some(run) = model_run {
        input["source"] = json!("model");
        input["sourceDetail"] = json!(format!(
            "模型配置 {} · 版本 {}",
            run["modelId"].as_str().ok_or("缺少模型")?,
            run["modelVersion"]
        ));
        input["modelRun"] = run;
    } else if !matches!(input["source"].as_str(), Some("manual" | "self"))
        || input.get("modelRun").is_some()
    {
        return Err("人工评估来源无效".into());
    }
    let ver: i64 = tx
        .query_row(
            "SELECT coalesce(max(revision),0) FROM assessment_revisions WHERE attempt_id=?",
            [&id],
            |r| r.get(0),
        )
        .map_err(err)?;
    if input["expectedRevision"] != ver {
        return Err("评估版本已变化".into());
    }
    let fields = input.as_object_mut().ok_or("评估无效")?;
    for key in ["attemptId", "expectedRevision", "operationId", "goalId"] {
        fields.remove(key);
    }
    input["revision"] = json!(ver + 1);
    input["createdAt"] = json!(workspace::now(tx)?);
    tx.execute(
        "INSERT INTO assessment_revisions VALUES(?,?,?)",
        params![id, ver + 1, input.to_string()],
    )
    .map_err(err)?;
    goal_version_bump(tx, goal)?;
    Ok(input)
}

pub fn correct(tx: &Transaction, input: &Value) -> Result<String> {
    let goal = input["goalId"].as_str().ok_or("缺少目标")?;
    let id = input["attemptId"].as_str().ok_or("缺少作答")?;
    let (question,assessment,ver):(String,Option<i64>,i64)=tx.query_row("SELECT question,(SELECT max(revision) FROM assessment_revisions WHERE attempt_id=a.id),(SELECT coalesce(max(revision),0) FROM corrections WHERE attempt_id=a.id) FROM attempts a WHERE a.id=? AND a.goal_id=?",params![id,goal],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?))).map_err(|_|"作答不属于本目标")?;
    if assessment.is_none()
        || input["assessmentRevision"].as_i64() != assessment
        || input["expectedRevision"] != ver
    {
        return Err("评估或工作单版本已变化".into());
    }
    let condensed = |text: &str| text.split_whitespace().collect::<String>();
    if condensed(&question) == condensed(input["nextQuestion"].as_str().ok_or("缺少变式题")?) {
        return Err("变式题需改变原问题的条件".into());
    }
    for source in input["sources"].as_array().ok_or("缺少来源清单")? {
        let quote = source["quote"]
            .as_str()
            .filter(|q| !q.trim().is_empty())
            .ok_or("缺少原文引用")?;
        let ok:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM materials m WHERE goal_id=? AND id=? AND version=? AND version=(SELECT max(version) FROM materials WHERE id=m.id) AND instr(content,?)>0)",params![goal,source["materialId"].as_str(),source["version"].as_i64(),quote],|r|r.get(0)).map_err(err)?;
        if !ok {
            return Err("请引用当前目标最新材料的原文".into());
        }
    }
    let mut value = input.clone();
    let obj = value.as_object_mut().ok_or("工作单无效")?;
    obj.remove("expectedRevision");
    obj.remove("operationId");
    value["revision"] = json!(ver + 1);
    value["createdAt"] = json!(workspace::now(tx)?);
    tx.execute(
        "INSERT INTO corrections VALUES(?,?,?)",
        params![id, ver + 1, value.to_string()],
    )
    .map_err(err)?;
    goal_version_bump(tx, goal)?;
    Ok(id.to_string())
}
