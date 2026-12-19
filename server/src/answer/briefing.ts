import type { DatabaseSync } from 'node:sqlite';
import { formatLabel, formatValue, type Briefing, type BriefingItem, type DimensionId, type MeasureId, type QueryPlan } from '@analyst/shared';
import { CATALOGUE } from '../catalogue/catalogue.ts';
import { resolveRange } from '../catalogue/dateRanges.ts';
import { AS_OF } from '../db/schema.ts';
import { compileParts } from '../query/compile.ts';
import { fitLine } from './forecast.ts';

type Watch = [dataset: QueryPlan['dataset'], measure: MeasureId, dimensions: DimensionId[]];
// Average times are left out: in the latest month slow cases are still open, so they always look too fast.
const WATCHLIST: Watch[] = [
  ['applications', 'rejection_rate', ['branch', 'channel', 'segment']],
  ['applications', 'application_count', ['branch', 'segment']],
  ['transactions', 'failure_rate', ['channel', 'transaction_type', 'branch']],
  ['complaints', 'complaint_count', ['category', 'branch']],
  ['loans', 'overdue_rate', ['product']],
];

const MONTHS = 12;
const MIN_SCORE = 3.5;
const MIN_CHANGE = 0.15;
const MIN_SAMPLE = 50;
const MAX_ITEMS = 4;

/**
 * Scans the watchlist for groups whose latest month is far from their own trend.
 * The trend is fitted on the earlier months only, so steady growth is not reported as unusual.
 */
export function buildBriefing(db: DatabaseSync): Briefing {
  const month = AS_OF.slice(0, 7);
  const found: (BriefingItem & { size: number })[] = [];
  let seriesChecked = 0;

  for (const [dataset, measure, dimensions] of WATCHLIST) {
    const { calculation, label, format } = CATALOGUE[dataset].measures[measure]!;
    const scale = 'ratio' in calculation ? calculation.scale : 1;
    for (const dimension of dimensions) {
      for (const group of loadGroups(db, dataset, measure, dimension)) {
        const points = group.months;
        if (points.length < MONTHS || points.at(-1)!.denominator < MIN_SAMPLE) continue;
        seriesChecked += 1;
        const values = points.map((p) => ('total' in calculation ? p.numerator : p.denominator ? (scale * p.numerator) / p.denominator : 0));
        const latest = values.at(-1)!;
        const line = fitLine(values.slice(0, -1));
        const expected = line.at(MONTHS - 1);
        const error = Math.max(line.errorAt(MONTHS - 1), Math.abs(expected) * 0.02);
        const score = Math.abs(latest - expected) / error;
        if (score < MIN_SCORE || expected <= 0 || Math.abs(latest / expected - 1) < MIN_CHANGE) continue;
        found.push({
          size: Math.abs(latest / expected - 1),
          title: `${label}: ${group.label} is unusually ${latest > expected ? 'high' : 'low'}`,
          detail: `${formatValue(latest, format, true)} in ${formatLabel(month)}. Its own trend pointed to about ${formatValue(expected, format, true)}.`,
          trend: values,
          plan: { dataset, measure, dimensions: ['month'], filters: [{ dimension, values: [group.label] }], dateRange: 'last_12_months', order: 'desc', limit: null },
        });
      }
    }
  }

  // One entry per measure: the largest case says more than the same problem seen from three angles.
  found.sort((a, b) => b.size - a.size);
  const seen = new Set<string>();
  const items = found.filter((item) => !seen.has(item.plan.measure) && seen.add(item.plan.measure)).slice(0, MAX_ITEMS);
  return { month, seriesChecked, items: items.map(({ size: _, ...item }) => item) };
}

function loadGroups(db: DatabaseSync, dataset: QueryPlan['dataset'], measure: MeasureId, dimension: DimensionId) {
  const definition = CATALOGUE[dataset];
  const plan: QueryPlan = { dataset, measure, dimensions: [dimension], filters: [], dateRange: 'last_12_months', order: 'desc', limit: null };
  const query = compileParts(plan, resolveRange(plan.dateRange));
  const sql = query.sql
    .replace('SELECT ', `SELECT ${definition.dimensions.month!.sql} AS month, `)
    .replace('GROUP BY d0', 'GROUP BY d0, month ORDER BY d0, month');
  const rows = db.prepare(sql).all(...query.params).map((row) => ({
    label: String(row.d0), numerator: Number(row.numerator ?? 0), denominator: Number(row.denominator ?? 0),
  }));
  return [...Map.groupBy(rows, (row) => row.label)].map(([label, months]) => ({ label, months }));
}
