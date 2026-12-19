import type { DatabaseSync } from 'node:sqlite';

/** Applied in order, once each. Never edit an entry that has shipped; add a new one. */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE users (
    id            TEXT PRIMARY KEY,
    name          TEXT NOT NULL,
    email         TEXT UNIQUE,
    password_hash TEXT,
    role          TEXT NOT NULL CHECK (role IN ('analyst', 'manager')),
    created_at    TEXT NOT NULL,
    CHECK ((email IS NULL) = (password_hash IS NULL))
  ) STRICT;

  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX idx_sessions_user ON sessions (user_id);

  CREATE TABLE conversations (
    id         TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    title      TEXT NOT NULL,
    updated_at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX idx_conversations_recent ON conversations (user_id, updated_at DESC);

  -- Stores the plan, never the result: reopening a conversation re-runs it with the reader's current permissions.
  CREATE TABLE messages (
    seq             INTEGER PRIMARY KEY,
    id              TEXT NOT NULL UNIQUE,
    conversation_id TEXT NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
    question        TEXT NOT NULL,
    plan            TEXT CHECK (plan IS NULL OR json_valid(plan)),
    reply           TEXT NOT NULL CHECK (json_valid(reply))
  ) STRICT;
  CREATE INDEX idx_messages_conversation ON messages (conversation_id, seq);

  -- Full-text search over questions, kept in step by triggers.
  CREATE VIRTUAL TABLE messages_fts USING fts5 (question, content = 'messages', content_rowid = 'seq', tokenize = 'porter unicode61');
  CREATE TRIGGER messages_fts_insert AFTER INSERT ON messages BEGIN
    INSERT INTO messages_fts (rowid, question) VALUES (new.seq, new.question);
  END;
  CREATE TRIGGER messages_fts_delete AFTER DELETE ON messages BEGIN
    INSERT INTO messages_fts (messages_fts, rowid, question) VALUES ('delete', old.seq, old.question);
  END;

  CREATE TABLE pins (
    seq     INTEGER PRIMARY KEY,
    id      TEXT NOT NULL UNIQUE,
    user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    title   TEXT NOT NULL,
    chart   TEXT NOT NULL,
    plan    TEXT NOT NULL CHECK (json_valid(plan))
  ) STRICT;
  CREATE INDEX idx_pins_user ON pins (user_id, seq);

  -- No foreign key: the record must outlive the user it describes.
  CREATE TABLE audit_log (
    seq        INTEGER PRIMARY KEY,
    at         TEXT NOT NULL,
    request_id TEXT NOT NULL,
    user_id    TEXT NOT NULL,
    role       TEXT NOT NULL,
    action     TEXT NOT NULL,
    outcome    TEXT NOT NULL,
    sql        TEXT,
    row_count  INTEGER,
    hash       TEXT NOT NULL
  ) STRICT;
  CREATE INDEX idx_audit_user ON audit_log (user_id, seq DESC);
  CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON audit_log BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
  CREATE TRIGGER audit_log_no_delete BEFORE DELETE ON audit_log BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
  `,
];

export function migrate(db: DatabaseSync): void {
  const current = Number(db.prepare('PRAGMA user_version').get()!.user_version);
  for (const [index, sql] of MIGRATIONS.entries()) {
    if (index < current) continue;
    transaction(db, () => {
      db.exec(sql);
      db.exec(`PRAGMA user_version = ${index + 1}`);
    });
  }
}

/** Runs all of the work or none of it. */
export function transaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
