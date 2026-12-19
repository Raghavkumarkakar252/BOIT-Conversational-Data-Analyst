import type { DatabaseSync } from 'node:sqlite';
import { formatValue, type ChangeExplanation, type Driver, type DimensionId, type QueryPlan } from '@analyst/shared';
import { CATALOGUE, isAdditive } from '../catalogue/catalogue.ts';
import { DATE_PHRASES, previousRange, resolveRange } from '../catalogue/dateRanges.ts';
import { AppError } from '../http/errors.ts';
import { compileParts } from '../query/compile.ts';

interface Parts {
  numerator: number;
  denominator: number;
}
const NOTHING: Parts = { numerator: 0, denominator: 0 };
const MAX_DRIVERS = 6;

/**
 * Explains why a figure changed since the previous period by checking every grouping in the dataset.
 *
 * For counts and sums a group contributes its own change. For rates and averages the contribution also
 * reflects the group becoming a larger or smaller share of the total, so contributions within one grouping always
 * add up to the full change. Groups are ranked by how far they moved beyond what their size would explain.
 */
export function explainChange(db: DatabaseSync, plan: QueryPlan, options: { only?: DimensionId; limit?: number } = {}): ChangeExplanation {
  const dataset = CATALOGUE[plan.dataset];
  const measure = dataset.measures[plan.measure]!;
  const before = previousRange(plan.dateRange);
  if (!before) throw new AppError('INVALID_INPUT', 'There is no complete earlier period to compare with. Try a shorter period.');
  const now = resolveRange(plan.dateRange);

  const additive = isAdditive(measure);
  const scale = 'ratio' in measure.calculation ? measure.calculation.scale : 1;
  const load = (dimensions: DimensionId[], range: typeof now): Map<string, Parts> => {
    const { sql, params } = compileParts({ ...plan, dimensions }, range);
    return new Map(db.prepare(sql).all(...params).map((row) => [
      String(row.d0 ?? ''), { numerator: Number(row.numerator ?? 0), denominator: Number(row.denominator ?? 0) },
    ]));
  };
  const valueOf = (parts: Parts) => (additive ? parts.numerator : parts.denominator ? (scale * parts.numerator) / parts.denominator : 0);

  const totalNow = load([], now).get('') ?? NOTHING;
  const totalBefore = load([], before).get('') ?? NOTHING;
  const current = valueOf(totalNow);
  const previous = valueOf(totalBefore);
  const change = current - previous;

  const contribution = (a: Parts, b: Parts) => {
    if (additive) return b.numerator - a.numerator;
    if (!totalNow.denominator || !totalBefore.denominator) return 0;
    const shareNow = b.denominator / totalNow.denominator;
    const shareBefore = a.denominator / totalBefore.denominator;
    return scale * (b.numerator / totalNow.denominator - a.numerator / totalBefore.denominator) - previous * (shareNow - shareBefore);
  };

  const pinned = new Set(plan.filters.filter((filter) => filter.values.length === 1).map((filter) => filter.dimension));
  const drivers: (Driver & { surprise: number })[] = [];
  for (const [id, dimension] of Object.entries(dataset.dimensions) as [DimensionId, (typeof dataset.dimensions)[DimensionId] & object][]) {
    // Status is part of how rates are defined, and reasons only exist for rejections, so neither explains a change.
    if (dimension.isTime || dimension.maskedSql || dimension.requires || id === 'status' || pinned.has(id)) continue;
    if (options.only && options.only !== id) continue;
    const groupsNow = load([id], now);
    const groupsBefore = load([id], before);
    for (const label of new Set([...groupsNow.keys(), ...groupsBefore.keys()])) {
      const a = groupsBefore.get(label) ?? NOTHING;
      const b = groupsNow.get(label) ?? NOTHING;
      const amount = contribution(a, b);
      const size = totalBefore.denominator ? a.denominator / totalBefore.denominator : 0;
      drivers.push({
        dimension: id, dimensionLabel: dimension.label, value: label, previous: valueOf(a), current: valueOf(b),
        contribution: amount, surprise: Math.abs(amount - size * change),
      });
    }
  }
  drivers.sort((a, b) => b.surprise - a.surprise);
  const top = drivers.slice(0, options.limit ?? MAX_DRIVERS).map(({ surprise: _, ...driver }) => driver);

  const show = (value: number) => formatValue(value, measure.format, true);
  const lead = top[0];
  const direction = change > 0 ? 'rose' : change < 0 ? 'fell' : 'did not change';
  return {
    measureLabel: measure.label,
    format: measure.format,
    previous,
    current,
    headline: `${measure.label} ${direction}${change ? ` from ${show(previous)} to ${show(current)}` : ''} ${DATE_PHRASES[plan.dateRange]} compared with the period before.`,
    finding: lead
      ? `${lead.value} (${lead.dimensionLabel.toLowerCase()}) stands out most: ${show(lead.previous)} before, ${show(lead.current)} now.`
      : null,
    drivers: top,
  };
}
