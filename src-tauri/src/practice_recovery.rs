use super::*;

// The successful tool receipt and the answer are committed together. This also
// finds attempts restored from older workspaces without deriving IDs from text.
fn entries(db: &Connection, conversation: &str, attempt: Option<&str>) -> Result<Vec<Value>> {
    workspace::query_json(db, "
        SELECT json_object('runId', r.id, 'attemptId', a.id, 'assessment', json((
            SELECT f.payload FROM assessment_revisions f
            WHERE f.attempt_id=a.id ORDER BY f.revision DESC LIMIT 1
        )))
        FROM chat_runs r
        JOIN conversations c ON c.id=r.conversation_id
        JOIN chat_messages m ON m.run_id=r.id AND m.role='tool' AND m.tool_name='save_chat_attempt'
        JOIN attempts a ON a.id=CASE WHEN json_valid(m.text) THEN json_extract(m.text,'$.result.id') END AND a.goal_id=c.goal_id
        WHERE c.id=?1 AND r.status IN ('interrupted','failed')
          AND CASE WHEN json_valid(m.text) THEN json_extract(m.text,'$.ok') END=1 AND (?2 IS NULL OR a.id=?2)
        GROUP BY r.id,a.id", params![conversation,attempt])
}

pub fn history(db: &Connection, conversation: &str) -> Result<Vec<Value>> {
    entries(db, conversation, None)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Recovery {
    attempt_id: String,
    action: Action,
}
#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Action { Assess, Practice }

impl Recovery {
    pub fn validate(&self, db: &Connection, conversation: &str) -> Result<()> {
        let saved = entries(db, conversation, Some(&self.attempt_id))?
            .pop().ok_or("本会话没有这条可恢复的作答")?;
        match (&self.action, saved["assessment"].is_null()) {
            (Action::Assess, false) => Err("评估已保存，请查看评估".into()),
            (Action::Practice, true) => Err("请先继续评估这份作答".into()),
            _ => Ok(()),
        }
    }

    pub fn allows(&self, tool: &str, args: &Value) -> bool {
        match tool {
            "read_attempt" => args["id"].as_str() == Some(self.attempt_id.as_str()),
            "save_model_assessment" => matches!(self.action, Action::Assess)
                && args["attemptId"].as_str() == Some(self.attempt_id.as_str())
                && args["expectedRevision"].as_i64() == Some(0),
            _ => false,
        }
    }
}
