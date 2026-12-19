import type { QueryPlan, Role } from '@analyst/shared';
import { CATALOGUE, fromClause, measureSql } from '../catalogue/catalogue.ts';
import type { DateRange } from '../catalogue/dateRanges.ts';

export const MAX_ROWS = 500;

export interface CompiledQuery {
  sql: string;
  params: (string | number)[];
}

/** FROM and WHERE, shared by every query that answers a plan. */
function scope(plan: QueryPlan, range: DateRange): CompiledQuery {
  const dataset = CATALOGUE[plan.dataset];
  const grouped = plan.dimensions.map((id) => dataset.dimensions[id]!);
  const filtered = plan.filters.map((filter) => dataset.dimensions[filter.dimension]!);
  const params: (string | number)[] = [];

  const where = grouped.flatMap((dimension) => dimension.requires ?? []);
  if (range.start) {
    where.push(`${dataset.dateColumn} >= ?`);
    params.push(range.start);
  }
  where.push(`${dataset.dateColumn} < ?`);
  params.push(range.end);
  plan.filters.forEach((filter, i) => {
    where.push(`${filtered[i]!.sql} IN (${filter.values.map(() => '?').join(', ')})`);
    params.push(...filter.values);
  });
  return { sql: `FROM ${fromClause(dataset, [...grouped, ...filtered])}\nWHERE ${where.join('\n  AND ')}`, params };
}

/**
 * Builds SQL from a validated plan. Identifiers and expressions come only from the catalogue;
 * everything that originates from a user is passed as a bound parameter.
 */
export function compileQuery(plan: QueryPlan, role: Role, range: DateRange): CompiledQuery {
  const { measures, dimensions } = CATALOGUE[plan.dataset];
  const grouped = plan.dimensions.map((id) => dimensions[id]!);
  const { sql, params } = scope(plan, range);

  const select = grouped.map((d, i) => `${role === 'analyst' && d.maskedSql ? d.maskedSql : d.sql} AS d${i}`);
  const measure = measures[plan.measure]!;
  select.push(`${measureSql(measure)} AS value`);
  if ('ratio' in measure.calculation) select.push(`${measure.calculation.ratio[1]} AS cases`);
  const lines = [`SELECT ${select.join(',\n       ')}`, sql];
  if (grouped.length > 0) {
    const direction = plan.order === 'asc' ? 'ASC' : 'DESC';
    const order = grouped[0]!.isTime ? grouped.map((_, i) => `d${i}`).join(', ') : `value ${direction}, d0`;
    lines.push(`GROUP BY ${grouped.map((d, i) => d.groupSql ?? `d${i}`).join(', ')}`, 'HAVING value IS NOT NULL', `ORDER BY ${order}`, 'LIMIT ?');
    params.push(plan.limit ?? MAX_ROWS + 1);
  }
  return { sql: lines.join('\n'), params };
}

/** The same question without grouping. Conditions attached to a dimension still apply. */
export function compileOverall(plan: QueryPlan, range: DateRange): CompiledQuery {
  const { sql, params } = scope(plan, range);
  return { sql: `SELECT ${measureSql(CATALOGUE[plan.dataset].measures[plan.measure]!)} AS value\n${sql}`, params };
}

/** Numerator and denominator per group, used to work out how much each group contributed to a change. */
export function compileParts(plan: QueryPlan, range: DateRange): CompiledQuery {
  const { measures, dimensions } = CATALOGUE[plan.dataset];
  const { calculation } = measures[plan.measure]!;
  const [numerator, denominator] = 'total' in calculation ? [calculation.total, calculation.total] : calculation.ratio;
  const { sql, params } = scope(plan, range);
  const label = plan.dimensions.map((id) => `${dimensions[id]!.sql} AS d0, `).join('');
  return {
    sql: `SELECT ${label}${numerator} AS numerator, ${denominator} AS denominator\n${sql}${label ? '\nGROUP BY d0' : ''}`,
    params,
  };
}
