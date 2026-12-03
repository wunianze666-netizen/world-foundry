-- World Foundry D1 schema: projects, version history, stage timeline, and bounded public quotas

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  prompt TEXT NOT NULL,
  active_prompt TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('running', 'ready', 'failed')),
  next_stage TEXT CHECK (next_stage IN ('plan', 'build', 'verify', 'repair', 'save') OR next_stage IS NULL),
  active_version_id TEXT,
  pending_version_id TEXT,
  plan_json TEXT,
  draft_spec_json TEXT,
  draft_model TEXT,
  pending_repair_reason TEXT,
  last_failed_checks_json TEXT,
  repair_attempts INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  stage_lock_token TEXT,
  stage_lock_until INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_projects_owner_updated
  ON projects (owner_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS world_versions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  number INTEGER NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  spec_json TEXT NOT NULL,
  html TEXT NOT NULL,
  checks_json TEXT NOT NULL,
  passed INTEGER NOT NULL CHECK (passed IN (0, 1)),
  model TEXT,
  repair_reason TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (project_id, number)
);

CREATE INDEX IF NOT EXISTS idx_versions_project_number
  ON world_versions (project_id, number ASC);

CREATE TABLE IF NOT EXISTS project_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  stage TEXT NOT NULL CHECK (stage IN ('plan', 'build', 'verify', 'repair', 'save')),
  label TEXT NOT NULL,
  at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_events_project_id
  ON project_events (project_id, id ASC);

CREATE TABLE IF NOT EXISTS usage_quota (
  bucket_key TEXT PRIMARY KEY,
  model_calls INTEGER NOT NULL DEFAULT 0,
  step_calls INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
