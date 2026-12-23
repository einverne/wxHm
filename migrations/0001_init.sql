CREATE TABLE groups (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE qr_codes (
  id INTEGER PRIMARY KEY,
  group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  r2_key TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_qr_codes_group ON qr_codes (group_id, created_at);

CREATE TABLE visit_logs (
  id INTEGER PRIMARY KEY,
  group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  ip TEXT NOT NULL,
  platform TEXT NOT NULL
);
CREATE INDEX idx_visit_logs_group_date ON visit_logs (group_id, date);
CREATE INDEX idx_visit_logs_date ON visit_logs (date);
