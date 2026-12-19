import type { DatabaseSync } from 'node:sqlite';
import { formatLabel, formatValue, type Answer, type Check, type PlannerName, type QueryPlan, type ResultRow, type Role } from '@analyst/shared';
import { CATALOGUE, isAdditive } from '../catalogue/catalogue.ts';
import { DATE_LABELS, previousRange, resolveRange } from '../catalogue/dateRanges.ts';
import { compileOverall, compileQuery, MAX_ROWS, type CompiledQuery } from '../query/compile.ts';
import { project } from './forecast.ts';
import { narrate } from './narrate.ts';

const MAX_SERIES = 8;
const MAX_BARS = 25;
/** Below this, one or two records can swing a rate or average noticeably. */
const MIN_CASES = 30;

export interface PlannerInfo {
  planner: PlannerName;
  plannerMs: number;
  notes: string[];
}

const CACHE_SIZE = 300;

/** The banking data does not change while the server runs, so a repeated plan can reuse its answer. */
export class AnswerService {
  private readonly db: DatabaseSync;
  private readonly cache = new Map<string, Answer>();

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  answer(plan: QueryPlan, role: Role, info: PlannerInfo): Answer {
    const key = JSON.stringify([role, plan]);
    const known = this.cache.get(key);
    const answer = known ?? answerPlan(this.db, plan, role);
    this.cache.delete(key); // Re-inserting moves it to the end, so the least recently used entry is first.
    this.cache.set(key, answer);
    if (this.cache.size > CACHE_SIZE) this.cache.delete(this.cache.keys().next().value!);
    return {
      ...answer,
      notes: [...info.notes, ...answer.notes],
      evidence: { ...answer.evidence, cached: known !== undefined, planner: info.planner, plannerMs: info.plannerMs },
    };
  }
}

/** Runs a validated plan and packages the result with the evidence behind it. */
export function answerPlan(db: DatabaseSync, plan: QueryPlan, role: Role): Answer {
  const dataset = CATALOGUE[plan.dataset];
  const measure = dataset.measures[plan.measure]!;
  const dimensions = plan.dimensions.map((id) => dataset.dimensions[id]!);
  const range = resolveRange(plan.dateRange);
  const single = (query: CompiledQuery) => {
    const value = db.prepare(query.sql).get(...query.params)?.value;
    return typeof value === 'number' ? value : null;
  };

  const query = compileQuery(plan, role, range);
  const started = performance.now();
  const raw = db.prepare(query.sql).all(...query.params);
  const queryMs = performance.now() - started;

  const truncated = raw.length > MAX_ROWS;
  const rows: ResultRow[] = raw.slice(0, MAX_ROWS).flatMap((row) =>
    typeof row.value === 'number'
      ? { label: String(row.d0 ?? measure.label), series: row.d1 == null ? null : String(row.d1), value: row.value, ...(typeof row.cases === 'number' && { cases: row.cases }) }
      : [],
  );

  const overall = single(compileOverall(plan, range));
  const before = dimensions.length === 0 ? previousRange(plan.dateRange) : null;
  const previous = before && single(compileOverall(plan, before));

  const checks: Check[] = [
    { name: 'Plan', status: 'pass', detail: 'Uses only approved datasets, measures and filters.' },
    { name: 'SQL', status: 'pass', detail: `Built by the server with ${query.params.length} bound parameters, on a read-only connection.` },
    reconcile(),
  ];
  if (plan.dimensions.includes('customer')) {
    checks.push(
      role === 'analyst'
        ? { name: 'Privacy', status: 'pass', detail: 'Customer names were masked inside the database query.' }
        : { name: 'Privacy', status: 'info', detail: 'Full customer names are visible to the manager role.' },
    );
  }

  function reconcile(): Check {
    const name = 'Totals';
    if (dimensions.length === 0) return { name, status: 'info', detail: 'A single figure, so there are no groups to add up.' };
    if (!isAdditive(measure)) return { name, status: 'info', detail: 'Rates and averages cannot be added up, so they are compared with the overall figure.' };
    if (plan.limit || truncated) return { name, status: 'info', detail: 'Only part of the list is shown, so it is compared with the full total.' };
    const sum = rows.reduce((total, row) => total + row.value, 0);
    return Math.abs(sum - (overall ?? 0)) < 0.5
      ? { name, status: 'pass', detail: `The groups add up to a separately queried total of ${formatValue(sum, measure.format)}.` }
      : { name, status: 'fail', detail: 'The groups do not add up to the separately queried total.' };
  }

  const seriesCount = new Set(rows.map((row) => row.series)).size;
  const visualization: Answer['visualization'] =
    rows.length === 0 ? 'table'
    : dimensions.length === 0 ? 'kpi'
    : seriesCount > MAX_SERIES ? 'table'
    : dimensions[0]!.isTime ? 'line'
    : new Set(rows.map((row) => row.label)).size > MAX_BARS ? 'table'
    : 'bar';

  return {
    plan,
    ...narrate({ plan, measure, rows, overall, previous }),
    notes: [...(truncated ? [`Showing the first ${MAX_ROWS} rows.`] : []), ...smallSampleNote(rows)],
    visualization,
    measureLabel: measure.label,
    format: measure.format,
    additive: isAdditive(measure),
    columns: [...dimensions.map((d) => d.label), measure.label],
    rows,
    overall,
    previous,
    forecast: plan.dimensions.length === 1 && plan.dimensions[0] === 'month' ? project(rows) : null,
    canExplain: previousRange(plan.dateRange) !== null && !plan.dimensions.includes('customer'),
    evidence: {
      dataset: dataset.label,
      definition: measure.definition,
      period: `${DATE_LABELS[plan.dateRange]}${range.start ? ` (from ${range.start}, before ${range.end})` : ''}`,
      ...query,
      access: describeAccess(db, query),
      rowCount: rows.length,
      queryMs,
      cached: false,
      planner: 'rules',
      plannerMs: 0,
      checks,
    },
  };
}

/** Warns when a rate or average rests on too few records to compare safely. */
function smallSampleNote(rows: ResultRow[]): string[] {
  const small = rows.filter((row) => row.cases !== undefined && row.cases < MIN_CASES);
  if (small.length === 0) return [];
  const named = small.slice(0, 3).map((row) => `${[formatLabel(row.label), row.series].filter(Boolean).join(', ')} (${row.cases})`);
  const more = small.length > 3 ? ` and ${small.length - 3} more` : '';
  return [`Read with care: based on fewer than ${MIN_CASES} cases for ${named.join('; ')}${more}.`];
}

/** SQLite's own account of how it finds the rows, e.g. whether an index answers the question. */
function describeAccess(db: DatabaseSync, query: CompiledQuery): string[] {
  return db.prepare(`EXPLAIN QUERY PLAN ${query.sql}`).all(...query.params).map((step) => String(step.detail));
}
