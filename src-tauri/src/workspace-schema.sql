BEGIN;
CREATE TABLE plans (
  id TEXT PRIMARY KEY, goal_id TEXT NOT NULL REFERENCES goals(id), title TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('draft','active','archived','completed')),
  version INTEGER NOT NULL DEFAULT 1, base_goal_version INTEGER NOT NULL,
  uncovered TEXT NOT NULL
, milestones TEXT NOT NULL DEFAULT '[]', replan TEXT) STRICT;
CREATE UNIQUE INDEX one_active_plan ON plans(goal_id) WHERE status = 'active';
CREATE TABLE tasks (
  plan_id TEXT NOT NULL REFERENCES plans(id), id TEXT NOT NULL, title TEXT NOT NULL,
  topic_id TEXT NOT NULL, kind TEXT NOT NULL, minutes INTEGER NOT NULL CHECK(minutes > 0),
  priority INTEGER NOT NULL, acceptance TEXT NOT NULL, rationale TEXT NOT NULL, stage TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', actual_minutes INTEGER NOT NULL DEFAULT 0,
  start_date TEXT NOT NULL, end_date TEXT NOT NULL, PRIMARY KEY(plan_id, id)
) STRICT;
CREATE TABLE task_dependencies (
  plan_id TEXT NOT NULL, task_id TEXT NOT NULL, dependency_id TEXT NOT NULL,
  PRIMARY KEY(plan_id, task_id, dependency_id),
  FOREIGN KEY(plan_id, task_id) REFERENCES tasks(plan_id, id),
  FOREIGN KEY(plan_id, dependency_id) REFERENCES tasks(plan_id, id)
) STRICT;
CREATE TABLE allocations (
  plan_id TEXT NOT NULL, task_id TEXT NOT NULL, date TEXT NOT NULL,
  minutes INTEGER NOT NULL CHECK(minutes > 0), PRIMARY KEY(plan_id, task_id, date),
  FOREIGN KEY(plan_id, task_id) REFERENCES tasks(plan_id, id)
) STRICT;
CREATE TABLE operations (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, request_hash TEXT NOT NULL,
  result TEXT NOT NULL, created_at TEXT NOT NULL
) STRICT;
CREATE TABLE changes (
  operation_id TEXT PRIMARY KEY, plan_id TEXT NOT NULL REFERENCES plans(id), task_id TEXT NOT NULL,
  before_value TEXT NOT NULL, after_value TEXT NOT NULL, after_version INTEGER NOT NULL,
  undone INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
) STRICT;
CREATE TABLE materials (
      id TEXT NOT NULL, version INTEGER NOT NULL CHECK(version > 0),
      goal_id TEXT NOT NULL REFERENCES goals(id), kind TEXT NOT NULL,
      title TEXT NOT NULL, content TEXT NOT NULL, source TEXT NOT NULL, created_at TEXT NOT NULL,
      PRIMARY KEY(id,version)
    ) STRICT;
CREATE INDEX materials_goal ON materials(goal_id);
CREATE TABLE plan_attempt_links (
      plan_id TEXT NOT NULL REFERENCES plans(id), attempt_id TEXT NOT NULL REFERENCES attempts(id),
      PRIMARY KEY(plan_id,attempt_id)
    ) STRICT;
CREATE TABLE chat_runs (
  id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id),
  model_id TEXT NOT NULL, model_version INTEGER NOT NULL, status TEXT NOT NULL,
  error TEXT, created_at TEXT NOT NULL, finished_at TEXT
, authorization TEXT) STRICT;
CREATE UNIQUE INDEX one_chat_run ON chat_runs(conversation_id) WHERE status='running';
CREATE TABLE chat_messages (
  id TEXT PRIMARY KEY, run_id TEXT NOT NULL REFERENCES chat_runs(id), role TEXT NOT NULL,
  text TEXT NOT NULL, tool_name TEXT, call_id TEXT, native TEXT, usage TEXT, created_at TEXT NOT NULL
) STRICT;
CREATE INDEX chat_messages_run ON chat_messages(run_id);
CREATE TABLE assessment_revisions (
  attempt_id TEXT NOT NULL REFERENCES attempts(id), revision INTEGER NOT NULL,
  payload TEXT NOT NULL, PRIMARY KEY(attempt_id,revision)
) STRICT;
CREATE TABLE projects (
  id TEXT NOT NULL, version INTEGER NOT NULL, goal_id TEXT NOT NULL REFERENCES goals(id),
  payload TEXT NOT NULL, PRIMARY KEY(id,version)
) STRICT;
CREATE TABLE project_briefs (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL, project_version INTEGER NOT NULL,
  run_id TEXT NOT NULL REFERENCES chat_runs(id), payload TEXT NOT NULL,
  FOREIGN KEY(project_id,project_version) REFERENCES projects(id,version)
) STRICT;
CREATE TABLE interviews (
  id TEXT NOT NULL, version INTEGER NOT NULL, goal_id TEXT NOT NULL REFERENCES goals(id),
  payload TEXT NOT NULL, PRIMARY KEY(id,version)
) STRICT;
CREATE TABLE diagnostics (
  goal_id TEXT NOT NULL REFERENCES goals(id), version INTEGER NOT NULL, payload TEXT NOT NULL,
  PRIMARY KEY(goal_id,version)
) STRICT;
CREATE TABLE diagnostic_proposals (
  id TEXT PRIMARY KEY, goal_id TEXT NOT NULL REFERENCES goals(id), run_id TEXT NOT NULL REFERENCES chat_runs(id), payload TEXT NOT NULL
) STRICT;
CREATE TABLE corrections (
  attempt_id TEXT NOT NULL REFERENCES attempts(id), revision INTEGER NOT NULL, payload TEXT NOT NULL,
  PRIMARY KEY(attempt_id,revision)
) STRICT;
CREATE TABLE study_guides (
  id TEXT PRIMARY KEY, plan_id TEXT NOT NULL REFERENCES plans(id), run_id TEXT NOT NULL REFERENCES chat_runs(id), payload TEXT NOT NULL
) STRICT;
CREATE TABLE study_guide_attempts (
  attempt_id TEXT PRIMARY KEY REFERENCES attempts(id), guide_id TEXT NOT NULL REFERENCES study_guides(id)
) STRICT;
CREATE TABLE conversation_summaries (
  conversation_id TEXT NOT NULL REFERENCES conversations(id), version INTEGER NOT NULL, payload TEXT NOT NULL,
  PRIMARY KEY(conversation_id,version)
) STRICT;
CREATE TABLE material_files (
  material_id TEXT NOT NULL, version INTEGER NOT NULL, name TEXT NOT NULL, base64 TEXT NOT NULL,
  byte_length INTEGER NOT NULL, sha256 TEXT NOT NULL, PRIMARY KEY(material_id,version),
  FOREIGN KEY(material_id,version) REFERENCES materials(id,version)
) STRICT;
CREATE TABLE daily_reviews (
  goal_id TEXT NOT NULL REFERENCES goals(id), date TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK(revision > 0), payload TEXT NOT NULL,
  PRIMARY KEY(goal_id,date,revision)
) STRICT;
CREATE TABLE conversation_subjects (
  conversation_id TEXT PRIMARY KEY REFERENCES conversations(id),
  kind TEXT NOT NULL CHECK(kind IN ('project','interview')), object_id TEXT NOT NULL
) STRICT;
CREATE TABLE jobs (
  id TEXT NOT NULL, version INTEGER NOT NULL CHECK(version > 0),
  goal_id TEXT NOT NULL REFERENCES goals(id), payload TEXT NOT NULL,
  PRIMARY KEY(id,version)
) STRICT;
CREATE INDEX jobs_goal ON jobs(goal_id);
CREATE TABLE tailored_resumes (
    id TEXT NOT NULL, version INTEGER NOT NULL CHECK(version > 0), goal_id TEXT NOT NULL REFERENCES goals(id),
    run_id TEXT NOT NULL REFERENCES chat_runs(id), payload TEXT NOT NULL, PRIMARY KEY(id,version)
  ) STRICT;
CREATE INDEX tailored_resumes_goal ON tailored_resumes(goal_id);
CREATE TABLE "conversations" (
      id TEXT PRIMARY KEY, goal_id TEXT REFERENCES goals(id), title TEXT NOT NULL,
      plan_id TEXT, task_id TEXT, created_at TEXT NOT NULL,
      CHECK(goal_id IS NOT NULL OR (plan_id IS NULL AND task_id IS NULL)),
      FOREIGN KEY(plan_id,task_id) REFERENCES tasks(plan_id,id)
    ) STRICT;
CREATE TABLE intake_proposals (
  id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id),
  run_id TEXT NOT NULL REFERENCES chat_runs(id), payload TEXT NOT NULL
) STRICT;
CREATE TABLE "goals" (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL, timezone TEXT NOT NULL,
      start_date TEXT, end_date TEXT, weekly_minutes TEXT, exceptions TEXT, version INTEGER NOT NULL DEFAULT 1,
      CHECK((start_date IS NULL AND end_date IS NULL AND weekly_minutes IS NULL AND exceptions IS NULL)
        OR (start_date IS NOT NULL AND end_date IS NOT NULL AND weekly_minutes IS NOT NULL AND exceptions IS NOT NULL))
    ) STRICT;
CREATE TABLE chat_composers (
  conversation_id TEXT PRIMARY KEY REFERENCES conversations(id), version INTEGER NOT NULL, payload TEXT NOT NULL
) STRICT;
CREATE TABLE chat_attachments (
  id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id),
  run_id TEXT NOT NULL REFERENCES chat_runs(id), payload TEXT NOT NULL
) STRICT;
CREATE TABLE "attempts" (
      id TEXT PRIMARY KEY, goal_id TEXT NOT NULL REFERENCES goals(id), plan_id TEXT, task_id TEXT,
      topic_id TEXT NOT NULL, question TEXT NOT NULL, answer TEXT NOT NULL,
      hinted INTEGER NOT NULL, variant INTEGER NOT NULL, created_at TEXT NOT NULL,
      CHECK((plan_id IS NULL)=(task_id IS NULL)),
      FOREIGN KEY(plan_id, task_id) REFERENCES tasks(plan_id,id)
    ) STRICT;
CREATE TABLE conversation_groups (
      conversation_id TEXT PRIMARY KEY REFERENCES conversations(id) ON DELETE CASCADE,
      name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 60)
    ) STRICT;
CREATE TABLE conversation_folders (
      goal_id TEXT REFERENCES goals(id), name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 60)
    ) STRICT;
CREATE UNIQUE INDEX goal_folder_name ON conversation_folders(goal_id,name) WHERE goal_id IS NOT NULL;
CREATE UNIQUE INDEX onboarding_folder_name ON conversation_folders(name) WHERE goal_id IS NULL;
CREATE TABLE deleted_conversations (conversation_id TEXT PRIMARY KEY REFERENCES conversations(id)) STRICT;
PRAGMA user_version=29;
COMMIT;
