CREATE TABLE IF NOT EXISTS scenes (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL,
  snapshot TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS scene_usage (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  bytes INTEGER NOT NULL DEFAULT 0,
  records INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO scene_usage (id) VALUES (1);
CREATE TRIGGER IF NOT EXISTS scene_insert_usage AFTER INSERT ON scenes BEGIN
  UPDATE scene_usage SET bytes = bytes + NEW.bytes, records = records + 1 WHERE id = 1;
END;
CREATE TRIGGER IF NOT EXISTS scene_update_usage AFTER UPDATE ON scenes BEGIN
  UPDATE scene_usage SET bytes = bytes + NEW.bytes - OLD.bytes WHERE id = 1;
END;
