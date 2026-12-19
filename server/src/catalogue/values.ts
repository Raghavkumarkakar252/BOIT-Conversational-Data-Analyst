import type { DatabaseSync } from 'node:sqlite';
import { DATASETS, type DatasetId, type DimensionId } from '@analyst/shared';
import { CATALOGUE, fromClause } from './catalogue.ts';

export type DimensionValues = Record<DatasetId, Partial<Record<DimensionId, string[]>>>;

/** Reads the values a filter may use. Time periods and customer identities are never filterable. */
export function loadDimensionValues(db: DatabaseSync): DimensionValues {
  const values: DimensionValues = { applications: {}, transactions: {}, customers: {}, loans: {}, complaints: {} };
  for (const dataset of DATASETS) {
    const { dimensions } = CATALOGUE[dataset];
    for (const [id, dimension] of Object.entries(dimensions)) {
      if (dimension.isTime || dimension.maskedSql) continue;
      const rows = db
        .prepare(`SELECT ${dimension.sql} AS v, COUNT(*) AS n FROM ${fromClause(CATALOGUE[dataset], [dimension])} WHERE v IS NOT NULL GROUP BY v ORDER BY n DESC, v`)
        .all();
      values[dataset][id as DimensionId] = rows.map((row) => String(row.v));
    }
  }
  return values;
}
