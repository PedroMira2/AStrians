-- Esquema Unificado AStrians Nexus (SQLite WAL)
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS hosted_projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  path TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL,
  type_name TEXT NOT NULL,
  port INTEGER NOT NULL,
  backend_port INTEGER NOT NULL,
  build_required INTEGER NOT NULL DEFAULT 0,
  build_command TEXT,
  has_backend INTEGER NOT NULL DEFAULT 0,
  backend_entry TEXT,
  package_scripts_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  module_id TEXT NOT NULL,
  action TEXT NOT NULL,
  severity TEXT NOT NULL,
  details TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_module ON audit_logs(module_id);

CREATE TABLE IF NOT EXISTS quarantine_items (
  id TEXT PRIMARY KEY,
  file_name TEXT NOT NULL,
  original_path TEXT NOT NULL,
  vault_file_name TEXT NOT NULL,
  threat_name TEXT NOT NULL,
  severity TEXT NOT NULL,
  description TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  file_size INTEGER NOT NULL,
  quarantined_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  module_id TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL,
  progress INTEGER NOT NULL DEFAULT 0,
  message TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS backups (
  id TEXT PRIMARY KEY,
  project_name TEXT NOT NULL,
  file_name TEXT NOT NULL,
  file_path TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS voice_generations (
  id TEXT PRIMARY KEY,
  engine TEXT NOT NULL,
  voice_name TEXT NOT NULL,
  text_preview TEXT NOT NULL,
  file_name TEXT NOT NULL,
  file_path TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS invest_runs (
  id TEXT PRIMARY KEY,
  timestamp_label TEXT NOT NULL,
  provider_used TEXT NOT NULL,
  report_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS scheduled_jobs (
  id TEXT PRIMARY KEY,
  module_id TEXT NOT NULL,
  name TEXT NOT NULL,
  interval_minutes INTEGER NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  last_run_at TEXT,
  last_status TEXT
);

CREATE TABLE IF NOT EXISTS media_captures (
  id TEXT PRIMARY KEY,
  source_url TEXT NOT NULL,
  author TEXT NOT NULL,
  destination_dir TEXT NOT NULL,
  image_count INTEGER NOT NULL DEFAULT 0,
  video_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_state (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  remote_url TEXT NOT NULL,
  last_sync_at TEXT,
  last_result TEXT
);

