BEGIN;
CREATE TABLE model_profiles (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, protocol TEXT NOT NULL, base_url TEXT NOT NULL,
      model TEXT NOT NULL, version INTEGER NOT NULL, credential BLOB NOT NULL, text_tested_at TEXT
    , capabilities_tested_at TEXT, inference TEXT NOT NULL DEFAULT '{"efforts":[],"fast":false}') STRICT;
CREATE TABLE operations (id TEXT PRIMARY KEY, name TEXT NOT NULL, request_hash TEXT NOT NULL,
      result TEXT NOT NULL, created_at TEXT NOT NULL) STRICT;
CREATE TABLE model_variants (id TEXT PRIMARY KEY, profile_id TEXT NOT NULL REFERENCES model_profiles(id) ON DELETE CASCADE,
      model TEXT NOT NULL, text_tested_at TEXT, capabilities_tested_at TEXT, inference TEXT NOT NULL,
      UNIQUE(profile_id,model)) STRICT;
CREATE TABLE model_contexts (
      profile_id TEXT NOT NULL REFERENCES model_profiles(id) ON DELETE CASCADE, model TEXT NOT NULL,
      window_tokens INTEGER CHECK(window_tokens>0),
      PRIMARY KEY(profile_id,model)
    ) STRICT;
CREATE TABLE context_settings (
      id INTEGER PRIMARY KEY CHECK(id=1), threshold_percent INTEGER NOT NULL CHECK(threshold_percent BETWEEN 1 AND 100),
      version INTEGER NOT NULL CHECK(version>0)
    ) STRICT;
INSERT INTO context_settings VALUES (1,95,1);
PRAGMA user_version=6;
COMMIT;
