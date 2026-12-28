-- Journalink D1 initial schema
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  family_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  device_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  replaced_by_id TEXT,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_family ON refresh_tokens(family_id);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user ON refresh_tokens(user_id);

CREATE TABLE IF NOT EXISTS auth_rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_counters (
  user_id TEXT PRIMARY KEY,
  last_seq INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS processed_mutations (
  mutation_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_processed_mutations_user ON processed_mutations(user_id, created_at);

CREATE TABLE IF NOT EXISTS journal_entries (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  local_date TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  title_hlc TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  body_hlc TEXT NOT NULL DEFAULT '',
  mood TEXT,
  mood_hlc TEXT NOT NULL DEFAULT '',
  tags_json TEXT NOT NULL DEFAULT '[]',
  tags_hlc TEXT NOT NULL DEFAULT '',
  deleted_at INTEGER,
  deleted_hlc TEXT NOT NULL DEFAULT '',
  updated_hlc TEXT NOT NULL,
  server_seq INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_journal_user_seq ON journal_entries(user_id, server_seq);
CREATE INDEX IF NOT EXISTS idx_journal_user_date ON journal_entries(user_id, local_date);

CREATE TABLE IF NOT EXISTS reminders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  local_date TEXT NOT NULL,
  local_date_hlc TEXT NOT NULL DEFAULT '',
  due_time TEXT NOT NULL,
  due_time_hlc TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  title_hlc TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  notes_hlc TEXT NOT NULL DEFAULT '',
  completed_at INTEGER,
  completed_hlc TEXT NOT NULL DEFAULT '',
  deleted_at INTEGER,
  deleted_hlc TEXT NOT NULL DEFAULT '',
  updated_hlc TEXT NOT NULL,
  server_seq INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_reminders_user_seq ON reminders(user_id, server_seq);
CREATE INDEX IF NOT EXISTS idx_reminders_user_date ON reminders(user_id, local_date);

CREATE TABLE IF NOT EXISTS conflict_snapshots (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  local_date TEXT NOT NULL,
  losing_title TEXT NOT NULL DEFAULT '',
  losing_body TEXT NOT NULL DEFAULT '',
  losing_hlc TEXT NOT NULL,
  winning_hlc TEXT NOT NULL,
  resolved_at INTEGER,
  server_seq INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_conflicts_user_seq ON conflict_snapshots(user_id, server_seq);
CREATE INDEX IF NOT EXISTS idx_conflicts_entity ON conflict_snapshots(user_id, entity_id);
