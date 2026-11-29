CREATE TABLE IF NOT EXISTS catalog_sets (
  id TEXT PRIMARY KEY,
  draft TEXT NOT NULL,
  published TEXT,
  revision INTEGER NOT NULL DEFAULT 1,
  archived INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS catalog_assets (
  id TEXT PRIMARY KEY, mime TEXT NOT NULL, animated INTEGER NOT NULL,
  bytes INTEGER NOT NULL, actor_id TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS catalog_revisions (
  set_id TEXT NOT NULL, revision INTEGER NOT NULL, body TEXT NOT NULL,
  actor_id TEXT NOT NULL, action TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY(set_id,revision)
);
CREATE TABLE IF NOT EXISTS catalog_deleted (id TEXT PRIMARY KEY, deleted_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS catalog_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT, actor_id TEXT NOT NULL,
  action TEXT NOT NULL, set_id TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS catalog_nonces (nonce TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS catalog_guard (id INTEGER PRIMARY KEY CHECK(id=1), flag INTEGER NOT NULL CHECK(flag=1));
