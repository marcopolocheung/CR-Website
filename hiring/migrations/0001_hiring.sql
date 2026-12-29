-- New hire packets. Answers, SSNs and documents live only in R2; nothing here may hold them.
CREATE TABLE hires (
  id TEXT PRIMARY KEY,
  operation_id TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('waiting','ready','complete','deleted')),
  name TEXT NOT NULL,
  store TEXT NOT NULL CHECK (store IN ('CR2','CR3')),
  position TEXT NOT NULL,
  start_date TEXT NOT NULL,
  pay_rate TEXT NOT NULL,
  pages TEXT NOT NULL CHECK (json_valid(pages)),
  uniform TEXT NOT NULL CHECK (json_valid(uniform)),
  -- Only a hash of the one-time link. Kept after use so a retried submit can be recognised.
  token_hash TEXT UNIQUE,
  link_expires_at TEXT,
  submission_id TEXT,
  submitted_at TEXT,
  completed_at TEXT,
  completed_by TEXT,
  end_date TEXT,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL
);
CREATE INDEX hires_by_created ON hires (created_at DESC);

CREATE TABLE files (
  id TEXT PRIMARY KEY,
  hire_id TEXT NOT NULL REFERENCES hires(id),
  operation_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('packet','w4','id','other')),
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  size INTEGER NOT NULL CHECK (size > 0),
  sha256 TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  added_by TEXT NOT NULL,
  added_at TEXT NOT NULL,
  deleted_at TEXT,
  UNIQUE (hire_id, operation_id)
);

-- Who did what, and when. Never holds names, answers or link values.
CREATE TABLE events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  hire_id TEXT NOT NULL REFERENCES hires(id),
  file_id TEXT,
  at TEXT NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT ''
);
CREATE INDEX events_by_hire ON events (hire_id, seq);
CREATE TRIGGER events_no_update BEFORE UPDATE ON events BEGIN SELECT RAISE(ABORT, 'events are append-only'); END;
CREATE TRIGGER events_no_delete BEFORE DELETE ON events BEGIN SELECT RAISE(ABORT, 'events are append-only'); END;
