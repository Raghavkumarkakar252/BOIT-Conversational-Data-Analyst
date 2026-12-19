import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { constants, DatabaseSync } from 'node:sqlite';
import type { Briefing, CatalogueView } from '@analyst/shared';
import { buildBriefing } from '../answer/briefing.ts';
import { loadDimensionValues, type DimensionValues } from '../catalogue/values.ts';
import { seedDatabase } from './seed.ts';

/** Raise this when the schema, seed data or briefing rules change, so existing copies are rebuilt. */
const DATA_VERSION = 2;

const TABLES = {
  branches: 'Branches',
  customers: 'Customers',
  onboarding_applications: 'Onboarding applications',
  transactions: 'Transactions',
  loans: 'Loans',
  complaints: 'Complaints',
} as const;

/**
 * Last line of defence: SQLite asks this before every statement runs. Only reads of the
 * banking tables are allowed, so even a bug in the SQL builder could not write or reach other tables.
 */
export function restrictToReads(db: DatabaseSync): void {
  db.setAuthorizer((action, table) => {
    if (action === constants.SQLITE_SELECT || action === constants.SQLITE_FUNCTION) return constants.SQLITE_OK;
    if (action === constants.SQLITE_READ && table !== null && table in TABLES) return constants.SQLITE_OK;
    return constants.SQLITE_DENY;
  });
}

/** Facts about the data that never change while it is loaded, so they are worked out once. */
export interface DataProfile {
  values: DimensionValues;
  rowCounts: CatalogueView['rowCounts'];
  briefing: Briefing;
}

export function profileData(db: DatabaseSync): DataProfile {
  return {
    values: loadDimensionValues(db),
    rowCounts: Object.entries(TABLES).map(([table, label]) => ({ label, rows: Number(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()!.n) })),
    briefing: buildBriefing(db),
  };
}

/** Opens the sample data read-only, creating it first when this version and size do not exist yet. */
export function openBankDatabase(dataDir: string, scale: number): { db: DatabaseSync; profile: DataProfile } {
  const path = join(dataDir, `bank-v${DATA_VERSION}-x${scale}.db`);
  const profilePath = `${path}.json`;
  if (!existsSync(profilePath)) {
    mkdirSync(dataDir, { recursive: true });
    const draft = `${path}.draft`;
    rmSync(draft, { force: true });
    const writer = new DatabaseSync(draft);
    seedDatabase(writer, scale);
    const profile = profileData(writer);
    writer.close();
    renameSync(draft, path);
    writeFileSync(profilePath, JSON.stringify(profile)); // Written last: its presence means the build finished.
  }
  const db = new DatabaseSync(path, { readOnly: true });
  restrictToReads(db);
  return { db, profile: JSON.parse(readFileSync(profilePath, 'utf8')) as DataProfile };
}
