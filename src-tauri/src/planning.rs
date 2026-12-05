use super::*;
use rusqlite::Transaction;
use uuid::Uuid;

pub fn list(db: &Connection, goal: &str) -> Result<Vec<Value>> {
    let mut q = db.prepare(include_str!("plan-query.sql")).map_err(err)?;
    let rows = q
        .query_map([goal], |r| r.get::<_, String>(0))
        .map_err(err)?;
    rows.map(|r| serde_json::from_str(&r.map_err(err)?).map_err(err))
        .collect()
}
#[tauri::command]
pub fn goal_plans(app: State<App>, goal_id: String) -> Result<Vec<Value>> {
    list(&app.lock()?.workspace, &goal_id)
}

fn string<'a>(v: &'a Value, key: &str) -> Result<&'a str> {
    v[key].as_str().ok_or_else(|| format!("缺少字段 {key}"))
}

pub fn draft(tx: &Transaction, goal: &str, v: &Value) -> Result<String> {
    if v["goalId"] != goal {
        return Err("计划不属于当前目标".into());
    }
    let version = v["baseGoalVersion"].as_i64().ok_or("目标版本无效")?;
    let ready:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM goals g WHERE id=? AND version=? AND start_date IS NOT NULL AND EXISTS(SELECT 1 FROM jobs WHERE goal_id=g.id) AND EXISTS(SELECT 1 FROM materials WHERE goal_id=g.id AND kind IN('resume','background','project')))",params![goal,version],|r|r.get(0)).map_err(err)?;
    if !ready {
        return Err("请检查目标版本、岗位、本人经历和时间预算".into());
    }
    if let Some(brief) = v["projectBriefId"].as_str() {
        let valid:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM project_briefs b JOIN projects p ON p.id=b.project_id AND p.version=b.project_version WHERE b.id=? AND p.goal_id=? AND p.version=(SELECT max(version) FROM projects WHERE id=p.id))",params![brief,goal],|r|r.get(0)).map_err(err)?;
        if !valid {
            return Err("表达草稿所用项目事实已变化".into());
        }
    }
    if let Some(reference) = v.get("interviewSource") {
        let current: Option<i64> = tx
            .query_row(
                "SELECT max(version) FROM interviews WHERE goal_id=? AND id=?",
                params![goal, reference["id"].as_str()],
                |r| r.get(0),
            )
            .map_err(err)?;
        if current.is_none() || current != reference["version"].as_i64() {
            return Err("复盘版本已变化".into());
        }
    }
    if let Some(reference) = v.get("reviewSource") {
        let (assessment,correction):(Option<i64>,i64)=tx.query_row("SELECT (SELECT max(revision) FROM assessment_revisions WHERE attempt_id=a.id),(SELECT coalesce(max(revision),0) FROM corrections WHERE attempt_id=a.id) FROM attempts a WHERE goal_id=? AND id=?",params![goal,reference["id"].as_str()],|r|Ok((r.get(0)?,r.get(1)?))).map_err(|_|"作答已变化")?;
        if assessment.is_none()
            || assessment != reference["revision"].as_i64()
            || reference["correction"] != correction
        {
            return Err("评估或纠错版本已变化".into());
        }
    }
    let source = &v["replan"];
    let active: Option<(String, i64)> = tx
        .query_row(
            "SELECT id,version FROM plans WHERE goal_id=? AND status='active'",
            [goal],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(err)?;
    if let Some((id, ver)) = &active {
        if source["sourcePlanId"] != *id || source["sourceVersion"] != *ver {
            return Err("请基于当前启用计划调整".into());
        }
    } else if !source.is_null() {
        return Err("计划来源已变化".into());
    }
    if let Some(dv) = v["diagnosticVersion"].as_i64() {
        let raw: String = tx
            .query_row(
                "SELECT payload FROM diagnostics WHERE goal_id=? AND version=?",
                params![goal, dv],
                |r| r.get(0),
            )
            .map_err(|_| "诊断版本不存在")?;
        let mut d: Value = serde_json::from_str(&raw).map_err(err)?;
        d["expectedVersion"] = json!(dv);
        diagnostics::validate(tx, goal, &d, false)?;
    }
    if let Some(replace) = v["replace"].as_object() {
        let count=tx.execute("UPDATE plans SET status='archived',version=version+1 WHERE goal_id=? AND id=? AND version=? AND status='draft'",params![goal,replace.get("id").and_then(Value::as_str),replace.get("version").and_then(Value::as_i64)]).map_err(err)?;
        if count != 1 {
            return Err("待修订草稿已变化".into());
        }
    }
    let tasks = v["tasks"]
        .as_array()
        .filter(|t| !t.is_empty() && t.len() <= 500)
        .ok_or("计划任务无效")?;
    let id = Uuid::new_v4().to_string();
    tx.execute("INSERT INTO plans(id,goal_id,title,status,base_goal_version,uncovered,milestones,replan) VALUES(?,?,?,'draft',?,?,?,?)",params![id,goal,string(v,"title")?,version,v["uncovered"].to_string(),v["milestones"].to_string(),(!source.is_null()).then(||source.to_string())]).map_err(err)?;
    for t in tasks {
        tx.execute(
            "INSERT INTO tasks VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            params![
                id,
                string(t, "id")?,
                string(t, "title")?,
                string(t, "topicId")?,
                string(t, "kind")?,
                t["minutes"].as_i64(),
                t["priority"].as_i64(),
                string(t, "acceptance")?,
                string(t, "rationale")?,
                string(t, "stage")?,
                string(t, "status")?,
                t["actualMinutes"].as_i64(),
                string(t, "startDate")?,
                string(t, "endDate")?
            ],
        )
        .map_err(err)?;
    }
    for t in tasks {
        let tid = string(t, "id")?;
        for d in t["dependencies"].as_array().ok_or("缺少依赖列表")? {
            tx.execute(
                "INSERT INTO task_dependencies VALUES(?,?,?)",
                params![id, tid, d.as_str()],
            )
            .map_err(err)?;
        }
        for a in t["allocations"].as_array().ok_or("缺少日期分配")? {
            tx.execute(
                "INSERT INTO allocations VALUES(?,?,?,?)",
                params![id, tid, string(a, "date")?, a["minutes"].as_i64()],
            )
            .map_err(err)?;
        }
    }
    if let Some((old, _)) = active {
        tx.execute("INSERT INTO plan_attempt_links SELECT ?,id FROM attempts WHERE plan_id=? UNION SELECT ?,attempt_id FROM plan_attempt_links WHERE plan_id=?",params![id,old,id,old]).map_err(err)?;
    }
    Ok(id)
}

pub fn change(tx: &Transaction, action: &str, v: &Value) -> Result<String> {
    let goal = string(v, "goalId")?;
    if action == "savePlanDraft" {
        return draft(tx, goal, v);
    }
    let id = string(v, "planId")?;
    let plan_version = v["expectedVersion"].as_i64().ok_or("版本无效")?;
    let plan = list(tx, goal)?
        .into_iter()
        .find(|p| p["id"] == id && p["version"] == plan_version)
        .ok_or("计划版本已变化，请重新加载")?;
    if action == "discardDraft" {
        if plan["status"] != "draft" {
            return Err("只有草稿可以舍弃".into());
        }
        tx.execute(
            "UPDATE plans SET status='archived',version=version+1 WHERE id=?",
            [id],
        )
        .map_err(err)?;
        return Ok(id.into());
    }
    if action == "approvePlan" {
        let version: i64 = tx
            .query_row("SELECT version FROM goals WHERE id=?", [goal], |r| r.get(0))
            .map_err(err)?;
        if plan["status"] != "draft" || plan["baseGoalVersion"] != version {
            return Err("草稿或依据已变化，请重新制定".into());
        }
        tx.execute("UPDATE plans SET status='archived',version=version+1 WHERE goal_id=? AND status='active'",[goal]).map_err(err)?;
        tx.execute(
            "UPDATE plans SET status='active',version=version+1 WHERE id=?",
            [id],
        )
        .map_err(err)?;
    } else if action == "setPlanStatus" {
        let status = string(v, "status")?;
        let ok = match (plan["status"].as_str(), status) {
            (Some("completed"), "active") => !tx
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM plans WHERE goal_id=? AND status='active')",
                    [goal],
                    |r| r.get::<_, bool>(0),
                )
                .map_err(err)?,
            (Some("active"), "completed") => plan["tasks"].as_array().is_some_and(|tasks| {
                !tasks.is_empty()
                    && tasks.iter().all(|t| {
                        matches!(t["status"].as_str(), Some("skipped" | "cancelled" | "done"))
                    })
            }),
            _ => false,
        };
        if !ok {
            return Err("当前计划状态或任务进度不允许此操作".into());
        }
        tx.execute(
            "UPDATE plans SET status=?,version=version+1 WHERE id=?",
            params![status, id],
        )
        .map_err(err)?;
    } else if matches!(action, "changeTask" | "undoChange") {
        if plan["status"] != "active" {
            return Err("请先启用计划".into());
        }
        let task = string(v, "taskId")?;
        let before = plan["tasks"]
            .as_array()
            .and_then(|items| items.iter().find(|t| t["id"] == task))
            .ok_or("任务不存在")?;
        let after = if action == "undoChange" {
            let cid = string(v, "changeId")?;
            let raw:String=tx.query_row("SELECT before_value FROM changes WHERE operation_id=? AND plan_id=? AND task_id=? AND undone=0 AND after_version=?",params![cid,id,task,plan_version],|r|r.get(0)).map_err(|_|"已有后续修改，不能直接撤销")?;
            tx.execute("UPDATE changes SET undone=1 WHERE operation_id=?", [cid])
                .map_err(err)?;
            serde_json::from_str(&raw).map_err(err)?
        } else {
            let mut updated = before.clone();
            for k in ["status", "startDate", "endDate", "allocations"] {
                updated[k] = v["updated"][k].clone()
            }
            if before["status"] == "done"
                || !matches!(
                    updated["status"].as_str(),
                    Some("pending" | "in_progress" | "cancelled" | "skipped")
                )
            {
                return Err("任务状态不允许更改".into());
            }
            updated
        };
        store_task_change(tx, &plan, before, &after, string(v, "operationId")?)?;
    } else if action == "completeTask" {
        let task = string(v, "taskId")?;
        let minutes = v["actualMinutes"]
            .as_i64()
            .filter(|v| (0..=100000).contains(v))
            .ok_or("实际分钟数无效")?;
        let before = plan["tasks"]
            .as_array()
            .and_then(|tasks| tasks.iter().find(|t| t["id"] == task))
            .ok_or("任务不存在")?;
        if plan["status"] != "active"
            || !matches!(before["status"].as_str(), Some("pending" | "in_progress"))
        {
            return Err("当前任务不能完成".into());
        }
        let blocked:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM task_dependencies d JOIN tasks t ON t.plan_id=d.plan_id AND t.id=d.dependency_id WHERE d.plan_id=? AND d.task_id=? AND t.status!='done')",params![id,task],|r|r.get(0)).map_err(err)?;
        if blocked {
            return Err("请先完成前置任务".into());
        }
        if before["kind"] == "verification" {
            let answered:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM attempts a WHERE task_id=? AND (plan_id=? OR EXISTS(SELECT 1 FROM plan_attempt_links WHERE plan_id=? AND attempt_id=a.id)))",params![task,id,id],|r|r.get(0)).map_err(err)?;
            if !answered {
                return Err("请先保存该任务的独立作答".into());
            }
        }
        let mut after = before.clone();
        after["status"] = json!("done");
        after["actualMinutes"] = json!(minutes);
        store_task_change(tx, &plan, before, &after, string(v, "operationId")?)?;
    } else {
        return Err("未知计划操作".into());
    }
    tx.execute("UPDATE goals SET version=version+1 WHERE id=?", [goal])
        .map_err(err)?;
    Ok(id.into())
}
#[tauri::command]
pub fn plan_evidence_tasks(
    app: State<App>,
    goal_id: String,
    plan_id: String,
) -> Result<Vec<String>> {
    let s = app.lock()?;
    let mut q=s.workspace.prepare("SELECT DISTINCT a.task_id FROM attempts a JOIN plans p ON p.id=? AND p.goal_id=a.goal_id WHERE a.goal_id=? AND a.task_id IS NOT NULL AND (a.plan_id=p.id OR EXISTS(SELECT 1 FROM plan_attempt_links WHERE plan_id=p.id AND attempt_id=a.id))").map_err(err)?;
    let rows = q
        .query_map(params![plan_id, goal_id], |r| r.get(0))
        .map_err(err)?;
    rows.collect::<rusqlite::Result<Vec<_>>>().map_err(err)
}

fn store_task_change(
    tx: &Transaction,
    plan: &Value,
    before: &Value,
    after: &Value,
    op: &str,
) -> Result<()> {
    let id = string(plan, "id")?;
    let task = string(before, "id")?;
    tx.execute("UPDATE tasks SET status=?,actual_minutes=?,start_date=?,end_date=? WHERE plan_id=? AND id=?",params![string(after,"status")?,after["actualMinutes"].as_i64(),string(after,"startDate")?,string(after,"endDate")?,id,task]).map_err(err)?;
    tx.execute(
        "DELETE FROM allocations WHERE plan_id=? AND task_id=?",
        params![id, task],
    )
    .map_err(err)?;
    for a in after["allocations"].as_array().ok_or("排期无效")? {
        tx.execute(
            "INSERT INTO allocations VALUES(?,?,?,?)",
            params![id, task, string(a, "date")?, a["minutes"].as_i64()],
        )
        .map_err(err)?;
    }
    tx.execute("UPDATE plans SET version=version+1 WHERE id=?", [id])
        .map_err(err)?;
    let revision = plan["version"].as_i64().ok_or("版本无效")? + 1;
    tx.execute("INSERT INTO changes(operation_id,plan_id,task_id,before_value,after_value,after_version,created_at) VALUES(?,?,?,?,?,?,?)",params![op,id,task,before.to_string(),after.to_string(),revision,workspace::now(tx)?]).map_err(err)?;
    Ok(())
}
#[tauri::command]
pub fn plan_changes(app: State<App>, goal_id: String) -> Result<Vec<Value>> {
    let s = app.lock()?;
    let mut q=s.workspace.prepare("SELECT c.operation_id,c.plan_id,c.task_id,c.after_version,c.undone FROM changes c JOIN plans p ON p.id=c.plan_id WHERE p.goal_id=? ORDER BY c.rowid DESC").map_err(err)?;
    let rows=q.query_map([goal_id],|r|Ok(json!({"operationId":r.get::<_,String>(0)?,"planId":r.get::<_,String>(1)?,"taskId":r.get::<_,String>(2)?,"version":r.get::<_,i64>(3)?,"undone":r.get::<_,bool>(4)?}))).map_err(err)?;
    rows.collect::<rusqlite::Result<Vec<_>>>().map_err(err)
}
