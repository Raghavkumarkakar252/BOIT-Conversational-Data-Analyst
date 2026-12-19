import type { DatePreset } from '@analyst/shared';
import { AS_OF, FIRST_DAY } from '../db/schema.ts';

/** `start` is inclusive and `end` is exclusive. */
export interface DateRange {
  start: string | null;
  end: string;
}

export const DATE_LABELS: Record<DatePreset, string> = {
  last_month: 'Last month',
  last_3_months: 'Last 3 months',
  last_6_months: 'Last 6 months',
  last_12_months: 'Last 12 months',
  this_year: 'This year',
  last_year: 'Last year',
  all: 'All time',
};

/** Wording used inside a sentence. */
export const DATE_PHRASES: Record<DatePreset, string> = {
  last_month: 'in the last month',
  last_3_months: 'in the last 3 months',
  last_6_months: 'in the last 6 months',
  last_12_months: 'in the last 12 months',
  this_year: 'this year',
  last_year: 'last year',
  all: 'across all available data',
};

const MONTHS: Partial<Record<DatePreset, number>> = { last_month: 1, last_3_months: 3, last_6_months: 6, last_12_months: 12 };

const year = Number(AS_OF.slice(0, 4));
const dayAfterAsOf = new Date(Date.parse(AS_OF) + 86_400_000).toISOString().slice(0, 10);

function shiftMonths(date: string, months: number): string {
  const shifted = new Date(`${date}T00:00:00Z`);
  shifted.setUTCMonth(shifted.getUTCMonth() + months);
  return shifted.toISOString().slice(0, 10);
}

export function resolveRange(preset: DatePreset): DateRange {
  const months = MONTHS[preset];
  if (months) return { start: shiftMonths(dayAfterAsOf, -months), end: dayAfterAsOf };
  if (preset === 'this_year') return { start: `${year}-01-01`, end: dayAfterAsOf };
  if (preset === 'last_year') return { start: `${year - 1}-01-01`, end: `${year}-01-01` };
  return { start: null, end: dayAfterAsOf };
}

/** The comparable earlier period, or null when the data does not fully cover it. */
export function previousRange(preset: DatePreset): DateRange | null {
  const { start, end } = resolveRange(preset);
  if (!start) return null;
  const shift = -(MONTHS[preset] ?? 12);
  const previous = { start: shiftMonths(start, shift), end: shiftMonths(end, shift) };
  return previous.start >= FIRST_DAY ? previous : null;
}
