import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { ConversationSummary, PlannerName, QueryPlan } from '@analyst/shared';
import { AppError } from '../http/errors.ts';
import { transaction } from './migrations.ts';

/** What is kept for a question: how to answer it again, or what was said when it could not be answered. */
export type SavedReply =
  | { kind: 'answer'; planner: PlannerName; notes: string[] }
  | { kind: 'clarify' | 'unsupported'; message: string; options: string[] };

export interface SavedMessage {
  id: string;
  question: string;
  plan: QueryPlan | null;
  reply: SavedReply;
}

const notFound = () => new AppError('NOT_FOUND', 'That conversation does not exist.', 404);
const summary = (row: Record<string, unknown>): ConversationSummary => ({ id: String(row.id), title: String(row.title), updatedAt: String(row.updated_at) });

/** Every query includes the owner, so one user can never reach another's conversations by guessing an id. */
export class ConversationStore {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  list(userId: string, search = ''): ConversationSummary[] {
    const words = search.match(/[\p{L}\p{N}]+/gu);
    if (!words) {
      return this.db.prepare('SELECT id, title, updated_at FROM conversations WHERE user_id = ? ORDER BY updated_at DESC LIMIT 50').all(userId).map(summary);
    }
    const query = words.map((word) => `"${word}"*`).join(' ');
    return this.db
      .prepare(`SELECT c.id, c.title, c.updated_at FROM conversations c
        WHERE c.user_id = ? AND c.id IN (
          SELECT m.conversation_id FROM messages_fts f JOIN messages m ON m.seq = f.rowid WHERE messages_fts MATCH ?)
        ORDER BY c.updated_at DESC LIMIT 50`)
      .all(userId, query)
      .map(summary);
  }

  get(userId: string, id: string): ConversationSummary & { messages: SavedMessage[] } {
    const row = this.db.prepare('SELECT id, title, updated_at FROM conversations WHERE id = ? AND user_id = ?').get(id, userId);
    if (!row) throw notFound();
    const messages = this.db
      .prepare('SELECT * FROM (SELECT seq, id, question, plan, reply FROM messages WHERE conversation_id = ? ORDER BY seq DESC LIMIT 30) ORDER BY seq')
      .all(id)
      .map((m): SavedMessage => ({
        id: String(m.id), question: String(m.question),
        plan: m.plan === null ? null : (JSON.parse(String(m.plan)) as QueryPlan), reply: JSON.parse(String(m.reply)) as SavedReply,
      }));
    return { ...summary(row), messages };
  }

  /** The plan a follow-up question builds on. */
  latestPlan(userId: string, id: string): QueryPlan | null {
    if (!this.db.prepare('SELECT 1 FROM conversations WHERE id = ? AND user_id = ?').get(id, userId)) throw notFound();
    const row = this.db.prepare('SELECT plan FROM messages WHERE conversation_id = ? AND plan IS NOT NULL ORDER BY seq DESC LIMIT 1').get(id);
    return row ? (JSON.parse(String(row.plan)) as QueryPlan) : null;
  }

  /** Adds a message, creating the conversation when this is its first one. */
  append(userId: string, conversationId: string | null, message: Omit<SavedMessage, 'id'>): { conversationId: string; messageId: string } {
    return transaction(this.db, () => {
      const id = conversationId ?? randomUUID();
      const now = new Date().toISOString();
      if (conversationId === null) {
        this.db.prepare('INSERT INTO conversations (id, user_id, title, updated_at) VALUES (?, ?, ?, ?)').run(id, userId, message.question.slice(0, 120), now);
      } else if (this.db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ? AND user_id = ?').run(now, id, userId).changes === 0) {
        throw notFound();
      }
      const messageId = randomUUID();
      this.db
        .prepare('INSERT INTO messages (id, conversation_id, question, plan, reply) VALUES (?, ?, ?, ?, ?)')
        .run(messageId, id, message.question, message.plan && JSON.stringify(message.plan), JSON.stringify(message.reply));
      return { conversationId: id, messageId };
    });
  }

  updatePlan(userId: string, messageId: string, plan: QueryPlan): void {
    const reply: SavedReply = { kind: 'answer', planner: 'edited', notes: [] };
    const { changes } = this.db
      .prepare('UPDATE messages SET plan = ?, reply = ? WHERE id = ? AND conversation_id IN (SELECT id FROM conversations WHERE user_id = ?)')
      .run(JSON.stringify(plan), JSON.stringify(reply), messageId, userId);
    if (changes === 0) throw notFound();
  }

  rename(userId: string, id: string, title: string): void {
    if (this.db.prepare('UPDATE conversations SET title = ? WHERE id = ? AND user_id = ?').run(title, id, userId).changes === 0) throw notFound();
  }

  remove(userId: string, id: string): void {
    if (this.db.prepare('DELETE FROM conversations WHERE id = ? AND user_id = ?').run(id, userId).changes === 0) throw notFound();
  }
}
