import { formatLabel, formatValue, type QueryPlan, type ResultRow } from '@analyst/shared';
import { CATALOGUE, isAdditive, type MeasureDef } from '../catalogue/catalogue.ts';
import { DATE_PHRASES } from '../catalogue/dateRanges.ts';

export interface NarrationInput {
  plan: QueryPlan;
  measure: MeasureDef;
  rows: ResultRow[];
  overall: number | null;
  previous: number | null;
}

export interface Narration {
  headline: string;
  finding: string | null;
}

const list = (items: string[]) =>
  items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;

function change(from: number, to: number, measure: MeasureDef): string {
  const direction = to > from ? 'up' : 'down';
  if (to === from) return 'unchanged';
  if (measure.format === 'percent') return `${direction} ${Math.abs(to - from).toFixed(1)} percentage points`;
  if (from === 0) return `${direction} from zero`;
  return `${direction} ${Math.abs(((to - from) / from) * 100).toFixed(0)}%`;
}

/** Writes the answer from the returned rows. No AI is involved, so the text cannot disagree with the data. */
export function narrate({ plan, measure, rows, overall, previous }: NarrationInput): Narration {
  const show = (value: number) => formatValue(value, measure.format, true);
  const period = DATE_PHRASES[plan.dateRange];
  const { dimensions } = CATALOGUE[plan.dataset];
  const scope = plan.filters.length
    ? ` (${plan.filters.map((f) => `${dimensions[f.dimension]!.label.toLowerCase()}: ${f.values.join(', ')}`).join('; ')})`
    : '';
  const name = measure.label;
  const first = rows[0];
  if (!first) return { headline: `No data matches this question ${period}${scope}.`, finding: null };

  if (plan.dimensions.length === 0) {
    return {
      headline: `${name}${scope}: ${show(first.value)} ${period}.`,
      finding: previous === null ? null : `That is ${change(previous, first.value, measure)} on the previous period (${show(previous)}).`,
    };
  }

  const isTime = dimensions[plan.dimensions[0]!]!.isTime === true;
  if (isTime) return narrateTrend(rows, name, scope, measure, show);

  const word = plan.order === 'asc' ? 'lowest' : 'highest';
  const describe = (row: ResultRow) => (row.series ? `${row.label}, ${row.series}` : row.label);
  const others = rows.slice(1, 3).map((row) => `${describe(row)} (${show(row.value)})`);
  const headline =
    rows.length === 1
      ? `${name}${scope} ${period}: ${describe(first)} at ${show(first.value)}.`
      : `${name}${scope} ${period}: ${describe(first)} is ${word} at ${show(first.value)}, followed by ${list(others)}.`;

  let finding: string | null = null;
  if (overall && rows.length > 1 && plan.dimensions.length === 1) {
    if (isAdditive(measure)) {
      const shown = rows.reduce((sum, row) => sum + row.value, 0);
      finding = plan.limit
        ? `These ${rows.length} account for ${((shown / overall) * 100).toFixed(1)}% of the total ${show(overall)}.`
        : `${first.label} makes up ${((first.value / overall) * 100).toFixed(0)}% of the total ${show(overall)}.`;
    } else {
      const ratio = first.value / overall;
      finding = ratio >= 1.2 || ratio <= 0.8
        ? `${first.label} is at ${ratio.toFixed(1)} times the overall figure of ${show(overall)}.`
        : `All groups are fairly close to the overall figure of ${show(overall)}.`;
      if (ratio > 0.8 && ratio < 1.2 && rows.some((r) => Math.abs(r.value / overall - 1) >= 0.2)) finding = `The overall figure is ${show(overall)}.`;
    }
  }
  return { headline, finding };
}

function narrateTrend(rows: ResultRow[], name: string, scope: string, measure: MeasureDef, show: (v: number) => string): Narration {
  const bySeries = Map.groupBy(rows, (row) => row.series);
  const trends = [...bySeries].map(([series, points]) => ({ series, points, first: points[0]!, last: points.at(-1)! }));

  if (trends.length === 1) {
    const { points, first, last } = trends[0]!;
    const peak = points.reduce((a, b) => (b.value > a.value ? b : a));
    const headline = points.length === 1
      ? `${name}${scope}: ${show(first.value)} in ${formatLabel(first.label)}.`
      : `${name}${scope} went from ${show(first.value)} in ${formatLabel(first.label)} to ${show(last.value)} in ${formatLabel(last.label)}, with a peak of ${show(peak.value)} in ${formatLabel(peak.label)}.`;
    const steps = points.slice(1).map((point, i) => ({ point, before: points[i]! }));
    const biggest = steps.length > 1
      ? steps.reduce((a, b) => (Math.abs(b.point.value - b.before.value) > Math.abs(a.point.value - a.before.value) ? b : a))
      : null;
    return {
      headline,
      finding: biggest && `The biggest move was in ${formatLabel(biggest.point.label)}: ${change(biggest.before.value, biggest.point.value, measure)} on the period before.`,
    };
  }

  const growth = (t: (typeof trends)[number]) =>
    measure.format === 'percent' ? t.last.value - t.first.value : t.first.value === 0 ? 0 : t.last.value / t.first.value - 1;
  const fastest = trends.reduce((a, b) => (growth(b) > growth(a) ? b : a));
  const total = (t: (typeof trends)[number]) => t.points.reduce((sum, p) => sum + p.value, 0);
  const span = `${formatLabel(fastest.first.label)} to ${formatLabel(fastest.last.label)}`;
  const headline = isAdditive(measure)
    ? `${name}${scope}, ${span}: ${list([...trends].sort((a, b) => total(b) - total(a)).slice(0, 4).map((t) => `${t.series} ${show(total(t))}`))}.`
    : `${name}${scope} in ${formatLabel(fastest.last.label)}: ${list([...trends].sort((a, b) => b.last.value - a.last.value).slice(0, 4).map((t) => `${t.series} ${show(t.last.value)}`))}.`;
  const finding = growth(fastest) > 0
    ? `${fastest.series} rose the most: ${show(fastest.first.value)} to ${show(fastest.last.value)}, ${change(fastest.first.value, fastest.last.value, measure)}.`
    : 'Every group ended the period at or below where it started.';
  return { headline, finding };
}
