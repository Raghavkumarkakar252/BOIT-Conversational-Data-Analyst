import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { AuditView, Role } from '@analyst/shared';

export interface AuditRecord {
  requestId: string;
  userId: string;
  role: Role;
  action: string;
  outcome: string;
  sql: string | null;
  rowCount: number | null;
}

const GENESIS = '0'.repeat(64);
const digest = (previousHash: string, at: string, record: AuditRecord) =>
  createHash('sha256')
    .update(JSON.stringify([previousHash, at, record.requestId, record.userId, record.role, record.action, record.outcome, record.sql, record.rowCount]))
    .digest('hex');

/** Append-only in the database. Each entry also includes the hash of the one before it, so edits made around that rule are detectable. */
export class AuditLog {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  record(record: AuditRecord): void {
    const at = new Date().toISOString();
    const last = this.db.prepare('SELECT hash FROM audit_log ORDER BY seq DESC LIMIT 1').get();
    const hash = digest(last ? String(last.hash) : GENESIS, at, record);
    this.db
      .prepare('INSERT INTO audit_log (at, request_id, user_id, role, action, outcome, sql, row_count, hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(at, record.requestId, record.userId, record.role, record.action, record.outcome, record.sql, record.rowCount, hash);
  }

  /** Verifies the whole chain but returns only the caller's own entries. */
  view(userId: string): AuditView {
    let previousHash = GENESIS;
    let previousSeq = 0;
    let intact = true;
    const entries: AuditView['entries'] = [];
    for (const row of this.db.prepare('SELECT * FROM audit_log ORDER BY seq').iterate()) {
      const record: AuditRecord = {
        requestId: String(row.request_id), userId: String(row.user_id), role: row.role as Role, action: String(row.action),
        outcome: String(row.outcome), sql: row.sql as string | null, rowCount: row.row_count as number | null,
      };
      const seq = Number(row.seq);
      if (seq !== previousSeq + 1 || digest(previousHash, String(row.at), record) !== row.hash) intact = false;
      previousHash = String(row.hash);
      previousSeq = seq;
      if (record.userId === userId) {
        entries.push({ seq, at: String(row.at), role: record.role, action: record.action, outcome: record.outcome, rowCount: record.rowCount, hash: previousHash.slice(0, 12) });
      }
    }
    return { intact, entries: entries.reverse().slice(0, 50) };
  }
}
