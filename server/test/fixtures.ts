import { DatabaseSync } from 'node:sqlite';
import type { QueryPlan } from '@analyst/shared';
import { profileData, restrictToReads } from '../src/db/connection.ts';
import { seedDatabase } from '../src/db/seed.ts';

export const db = new DatabaseSync(':memory:');
seedDatabase(db);
export const profile = profileData(db);
export const { values } = profile;
restrictToReads(db);

export const plan = (changes: Partial<QueryPlan> = {}): QueryPlan => ({
  dataset: 'applications', measure: 'application_count', dimensions: [], filters: [],
  dateRange: 'last_12_months', order: 'desc', limit: null, ...changes,
});
