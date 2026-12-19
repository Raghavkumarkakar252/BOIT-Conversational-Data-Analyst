import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { ChartType, QueryPlan } from '@analyst/shared';
import { AppError } from '../http/errors.ts';

const MAX_PINS = 12;

export interface SavedPin {
  id: string;
  title: string;
  chart: ChartType;
  plan: QueryPlan;
}

/** Answers a user keeps on their board. Like messages, pins hold the plan and not the result. */
export class PinStore {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  list(userId: string): SavedPin[] {
    return this.db.prepare('SELECT id, title, chart, plan FROM pins WHERE user_id = ? ORDER BY seq').all(userId).map((row) => ({
      id: String(row.id), title: String(row.title), chart: row.chart as ChartType, plan: JSON.parse(String(row.plan)) as QueryPlan,
    }));
  }

  /** The limit is part of the insert, so two requests at once cannot both slip past it. */
  add(userId: string, pin: Omit<SavedPin, 'id'>): string {
    const id = randomUUID();
    const { changes } = this.db
      .prepare('INSERT INTO pins (id, user_id, title, chart, plan) SELECT ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM pins WHERE user_id = ?) < ?')
      .run(id, userId, pin.title, pin.chart, JSON.stringify(pin.plan), userId, MAX_PINS);
    if (changes === 0) throw new AppError('CONFLICT', `A board holds up to ${MAX_PINS} answers. Remove one first.`, 409);
    return id;
  }

  remove(userId: string, id: string): void {
    if (this.db.prepare('DELETE FROM pins WHERE id = ? AND user_id = ?').run(id, userId).changes === 0) {
      throw new AppError('NOT_FOUND', 'That pinned answer does not exist.', 404);
    }
  }
}
