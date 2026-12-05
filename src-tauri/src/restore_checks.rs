use super::*;
use sha2::{Digest, Sha256};

fn reject(db: &Connection, sql: &str, reason: &str) -> Result<()> {
    if db.prepare(sql).map_err(err)?.exists([]).map_err(err)? {
        return Err(reason.into());
    }
    Ok(())
}
pub fn check(db: &Connection) -> Result<()> {
    for (t, cols) in [
        ("goals", "weekly_minutes exceptions"),
        ("plans", "uncovered milestones replan"),
        ("changes", "before_value after_value"),
        ("chat_runs", "authorization"),
        ("chat_messages", "usage native"),
        ("operations", "result"),
    ] {
        for c in cols.split_whitespace() {
            reject(
                db,
                &format!("SELECT 1 FROM {t} WHERE {c} IS NOT NULL AND NOT json_valid({c}) LIMIT 1"),
                "备份含无效的 JSON 字段",
            )?;
        }
    }
    for t in [
        "projects",
        "project_briefs",
        "interviews",
        "diagnostics",
        "diagnostic_proposals",
        "corrections",
        "study_guides",
        "jobs",
        "tailored_resumes",
        "daily_reviews",
        "assessment_revisions",
        "conversation_summaries",
        "chat_composers",
        "chat_attachments",
        "intake_proposals",
    ] {
        reject(
            db,
            &format!("SELECT 1 FROM {t} WHERE json_type(payload) IS NOT 'object' LIMIT 1"),
            "无效的业务记录",
        )?;
        let mut q = db
            .prepare(&format!("SELECT name FROM pragma_table_info('{t}')"))
            .map_err(err)?;
        let cols = q
            .query_map([], |r| r.get::<_, String>(0))
            .map_err(err)?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(err)?;
        for (col, key) in [
            ("id", "id"),
            ("version", "version"),
            ("goal_id", "goalId"),
            ("revision", "revision"),
            ("project_id", "projectId"),
            ("project_version", "projectVersion"),
            ("plan_id", "planId"),
            ("conversation_id", "conversationId"),
            ("date", "date"),
        ] {
            if !cols.iter().any(|c| c == col)
                || t == "chat_attachments"
                || t == "chat_composers" && col == "version"
            {
                continue;
            }
            reject(
                db,
                &format!(
                    "SELECT 1 FROM {t} WHERE {col} IS NOT json_extract(payload,'$.{key}') LIMIT 1"
                ),
                "业务记录标识与表字段不一致",
            )?;
        }
        if cols.iter().any(|c| c == "run_id")
            && !matches!(t, "intake_proposals" | "chat_attachments")
        {
            reject(db,&format!("SELECT 1 FROM {t} o JOIN chat_runs r ON r.id=o.run_id JOIN conversations c ON c.id=r.conversation_id WHERE o.run_id IS NOT json_extract(o.payload,'$.modelRun.runId') OR r.model_id IS NOT json_extract(o.payload,'$.modelRun.modelId') OR r.model_version IS NOT json_extract(o.payload,'$.modelRun.modelVersion') OR c.goal_id IS NOT json_extract(o.payload,'$.goalId') LIMIT 1"),"模型来源不属于该记录")?;
        }
    }
    for sql in [
      "SELECT 1 FROM materials WHERE kind NOT IN ('jd','resume','background','project','reference') OR trim(title)='' OR trim(content)='' OR length(content)>200000 OR instr(content,char(0))>0 OR trim(source)=''",
      "SELECT 1 FROM chat_runs WHERE status NOT IN ('running','completed','cancelled','failed','interrupted') OR model_version<=0 OR trim(model_id)=''",
      "SELECT 1 FROM chat_messages WHERE role NOT IN ('user','assistant','tool') OR (usage IS NOT NULL AND json_type(usage)!='object')",
      "SELECT 1 FROM attempts WHERE hinted NOT IN (0,1) OR variant NOT IN (0,1) OR length(trim(question)) NOT BETWEEN 1 AND 10000 OR length(trim(answer)) NOT BETWEEN 1 AND 50000 OR (plan_id IS NULL)!=(task_id IS NULL)",
      "SELECT 1 FROM conversations WHERE length(trim(title)) NOT BETWEEN 1 AND 200 OR (plan_id IS NULL)!=(task_id IS NULL)",
      "SELECT 1 FROM intake_proposals i JOIN conversations c ON c.id=i.conversation_id WHERE json_extract(i.payload,'$.status') NOT IN ('pending','confirmed','cancelled') OR (json_extract(i.payload,'$.status')='confirmed')!=(json_extract(i.payload,'$.resultId') IS NOT NULL) OR (json_extract(i.payload,'$.input.kind')!='goal' AND c.goal_id IS NOT json_extract(i.payload,'$.goalId'))",
      "SELECT 1 FROM conversation_groups g JOIN conversations c ON c.id=g.conversation_id WHERE NOT EXISTS(SELECT 1 FROM conversation_folders f WHERE f.goal_id IS c.goal_id AND f.name=g.name)",
      "SELECT 1 FROM plan_attempt_links l JOIN attempts a ON a.id=l.attempt_id JOIN plans p ON p.id=l.plan_id LEFT JOIN tasks t ON t.plan_id=p.id AND t.id=a.task_id WHERE a.goal_id IS NOT p.goal_id OR a.topic_id IS NOT t.topic_id",
      "SELECT 1 FROM attempts a LEFT JOIN tasks t ON t.plan_id=a.plan_id AND t.id=a.task_id LEFT JOIN plans p ON p.id=a.plan_id WHERE trim(a.topic_id)='' OR (a.plan_id IS NOT NULL AND (t.topic_id IS NOT a.topic_id OR p.goal_id IS NOT a.goal_id))",
      "SELECT 1 FROM conversations c LEFT JOIN plans p ON p.id=c.plan_id WHERE c.plan_id IS NOT NULL AND c.goal_id IS NOT p.goal_id",
      "SELECT 1 FROM changes c LEFT JOIN tasks t ON t.plan_id=c.plan_id AND t.id=c.task_id WHERE t.id IS NULL OR json_extract(c.before_value,'$.id') IS NOT t.id OR json_extract(c.after_value,'$.id') IS NOT t.id",
      "SELECT 1 FROM jobs j WHERE NOT EXISTS(SELECT 1 FROM materials m WHERE m.id=json_extract(j.payload,'$.jdMaterialId') AND m.goal_id=j.goal_id AND m.kind='jd')",
      "SELECT 1 FROM conversation_subjects s JOIN conversations c ON c.id=s.conversation_id WHERE (s.kind='interview' AND NOT EXISTS(SELECT 1 FROM interviews i WHERE i.goal_id=c.goal_id AND i.id=s.object_id)) OR (s.kind='project' AND NOT EXISTS(SELECT 1 FROM projects p WHERE p.goal_id=c.goal_id AND p.id=s.object_id))",
      "SELECT 1 FROM study_guides g JOIN plans p ON p.id=g.plan_id WHERE p.goal_id IS NOT json_extract(g.payload,'$.goalId') OR NOT EXISTS(SELECT 1 FROM tasks t WHERE t.plan_id=p.id AND t.id=json_extract(g.payload,'$.taskId'))",
      "SELECT 1 FROM study_guide_attempts l JOIN attempts a ON a.id=l.attempt_id JOIN study_guides g ON g.id=l.guide_id WHERE a.plan_id IS NOT g.plan_id OR a.task_id IS NOT json_extract(g.payload,'$.taskId') OR a.question IS NOT json_extract(g.payload,'$.question')",
      "SELECT 1 FROM daily_reviews d WHERE json_extract(d.payload,'$.planId') IS NOT NULL AND NOT EXISTS(SELECT 1 FROM plans p WHERE p.goal_id=d.goal_id AND p.id=json_extract(d.payload,'$.planId'))",
      "SELECT 1 FROM assessment_revisions f JOIN attempts a ON a.id=f.attempt_id WHERE nullif(trim(json_extract(f.payload,'$.evidence')),'') IS NULL OR instr(a.answer,json_extract(f.payload,'$.evidence'))=0",
      "SELECT 1 FROM chat_attachments a JOIN chat_runs r ON r.id=a.run_id WHERE r.conversation_id IS NOT a.conversation_id",
      "SELECT 1 FROM intake_proposals a JOIN chat_runs r ON r.id=a.run_id WHERE r.conversation_id IS NOT a.conversation_id OR a.run_id IS NOT json_extract(a.payload,'$.runId')",
      "SELECT 1 FROM conversation_summaries s WHERE NOT EXISTS(SELECT 1 FROM chat_runs r WHERE r.conversation_id=s.conversation_id AND r.id=json_extract(s.payload,'$.throughRunId') AND r.status!='running')",
      "SELECT 1 FROM conversation_summaries s JOIN json_each(s.payload,'$.sources') ref JOIN chat_runs cutoff ON cutoff.id=json_extract(s.payload,'$.throughRunId') WHERE NOT EXISTS(SELECT 1 FROM chat_messages m JOIN chat_runs r ON r.id=m.run_id WHERE r.conversation_id=s.conversation_id AND r.rowid<=cutoff.rowid AND m.id=json_extract(ref.value,'$.messageId') AND instr(m.text,json_extract(ref.value,'$.quote'))>0)",
      "SELECT 1 FROM tailored_resumes r WHERE NOT EXISTS(SELECT 1 FROM jobs j WHERE j.id=json_extract(r.payload,'$.target.jobId') AND j.version=json_extract(r.payload,'$.target.jobVersion') AND j.goal_id=r.goal_id AND json_extract(j.payload,'$.jdMaterialId')=json_extract(r.payload,'$.jdMaterialId')) OR NOT EXISTS(SELECT 1 FROM materials b WHERE b.goal_id=r.goal_id AND b.kind='resume' AND b.id=json_extract(r.payload,'$.target.baseMaterialId') AND b.version=json_extract(r.payload,'$.target.baseMaterialVersion'))",
      "SELECT 1 FROM study_guides g JOIN json_each(g.payload,'$.sources') s WHERE NOT EXISTS(SELECT 1 FROM materials m WHERE m.id=json_extract(s.value,'$.materialId') AND m.version=json_extract(s.value,'$.version') AND m.goal_id=json_extract(g.payload,'$.goalId') AND instr(m.content,json_extract(s.value,'$.quote'))>0)",
      "SELECT 1 FROM tailored_resumes r JOIN json_each(r.payload,'$.sources') s WHERE NOT EXISTS(SELECT 1 FROM materials m WHERE m.id=json_extract(s.value,'$.materialId') AND m.version=json_extract(s.value,'$.version') AND m.goal_id=r.goal_id AND instr(m.content,json_extract(s.value,'$.quote'))>0)"
    ]{reject(db,&format!("{sql} LIMIT 1"),"备份中的业务记录或证据关联不一致")?}
    let mut q = db
        .prepare("SELECT name,base64,byte_length,sha256 FROM material_files")
        .map_err(err)?;
    let mut rows = q.query([]).map_err(err)?;
    while let Some(r) = rows.next().map_err(err)? {
        let file = json!({"name":r.get::<_,String>(0).map_err(err)?,"base64":r.get::<_,String>(1).map_err(err)?});
        let bytes = workspace::file_bytes(&file)?;
        if bytes.len() != r.get::<_, usize>(2).map_err(err)?
            || format!("{:x}", Sha256::digest(&bytes)) != r.get::<_, String>(3).map_err(err)?
        {
            return Err("备份材料原件校验失败".into());
        }
    }
    for (query, reviewed) in [
        ("SELECT payload FROM chat_attachments", true),
        (
            "SELECT f.value FROM chat_composers c JOIN json_each(c.payload,'$.attachments') f",
            false,
        ),
    ] {
        let mut q = db.prepare(query).map_err(err)?;
        let mut rows = q.query([]).map_err(err)?;
        while let Some(r) = rows.next().map_err(err)? {
            let file: Value =
                serde_json::from_str(&r.get::<_, String>(0).map_err(err)?).map_err(err)?;
            if !file["content"]
                .as_str()
                .is_some_and(|s| !s.trim().is_empty() && s.chars().count() <= 200000)
                || reviewed && file["reviewed"] != true
            {
                return Err("聊天附件无效".into());
            }
            workspace::chat_file_bytes(&file["originalFile"])?;
        }
    }
    Ok(())
}

pub fn fields(db: &Connection, table: &str, after: i64) -> Result<Value> {
    let select=match table {
        "goals"=>"json_object('id',id,'version',version,'name',name,'description',description,'timezone',timezone,'calendar',CASE WHEN start_date IS NULL THEN NULL ELSE json_object('startDate',start_date,'endDate',end_date,'weeklyMinutes',json(weekly_minutes),'exceptions',json(exceptions)) END)",
        "tasks"=>"json_object('id',id,'title',title,'topicId',topic_id,'kind',kind,'minutes',minutes,'priority',priority,'acceptance',acceptance,'rationale',rationale,'stage',stage,'status',status,'actualMinutes',actual_minutes,'startDate',start_date,'endDate',end_date,'dependencies',json('[]'))",
        "plans"=>"json_object('id',id,'title',title,'status',status,'version',version,'uncovered',json(uncovered),'milestones',json(milestones),'replan',json(replan))",
        "chat_composers"=>"json_set(payload,'$.expectedVersion',version)",
        "projects"|"project_briefs"|"interviews"|"diagnostics"|"diagnostic_proposals"|"assessment_revisions"|"corrections"|"study_guides"|"conversation_summaries"|"daily_reviews"|"tailored_resumes"|"jobs"=>"payload",
        _=>return Err("未知业务记录类型".into())
    };
    let mut q = db
        .prepare(&format!(
            "SELECT rowid,{select} FROM {table} WHERE rowid>? ORDER BY rowid LIMIT 25"
        ))
        .map_err(err)?;
    let mut found = q.query([after]).map_err(err)?;
    let mut values = vec![];
    let mut last = after;
    let mut next = None;
    let mut bytes = 0;
    while let Some(row) = found.next().map_err(err)? {
        if values.len() == 24 || bytes >= 512000 {
            next = Some(last);
            break;
        }
        last = row.get(0).map_err(err)?;
        let raw: String = row.get(1).map_err(err)?;
        bytes += raw.len();
        values.push(serde_json::from_str::<Value>(&raw).map_err(err)?)
    }
    Ok(json!({"values":values,"next":next}))
}
