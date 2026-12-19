import type { Forecast, ResultRow } from '@analyst/shared';

const MONTHS_AHEAD = 3;
const MIN_POINTS = 9;

/** Straight-line fit. Returns a predictor and the typical size of its misses. */
export function fitLine(values: number[]) {
  const n = values.length;
  const meanX = (n - 1) / 2;
  const meanY = values.reduce((sum, y) => sum + y, 0) / n;
  const spreadX = values.reduce((sum, _, x) => sum + (x - meanX) ** 2, 0);
  const slope = values.reduce((sum, y, x) => sum + (x - meanX) * (y - meanY), 0) / spreadX;
  const at = (x: number) => meanY + slope * (x - meanX);
  const residual = Math.sqrt(values.reduce((sum, y, x) => sum + (y - at(x)) ** 2, 0) / Math.max(1, n - 2));
  /** Expected error for a single new point, wider the further it is from the known data. */
  const errorAt = (x: number) => residual * Math.sqrt(1 + 1 / n + (x - meanX) ** 2 / spreadX);
  return { at, errorAt };
}

function addMonths(month: string, count: number): string {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + count);
  return date.toISOString().slice(0, 7);
}

/** Extends a monthly trend, and reports how far off the same method was on the latest known months. */
export function project(rows: ResultRow[]): Forecast | null {
  const values = rows.map((row) => row.value);
  if (values.length < MIN_POINTS) return null;

  const known = values.slice(0, -MONTHS_AHEAD);
  const backtest = fitLine(known);
  const errors = values.slice(-MONTHS_AHEAD).map((actual, i) => (actual === 0 ? 0 : Math.abs(backtest.at(known.length + i) / actual - 1)));

  const line = fitLine(values);
  return {
    points: Array.from({ length: MONTHS_AHEAD }, (_, i) => {
      const x = values.length + i;
      const margin = 1.28 * line.errorAt(x); // about 80% if misses are normally distributed
      return { label: addMonths(rows.at(-1)!.label, i + 1), value: Math.max(0, line.at(x)), low: Math.max(0, line.at(x) - margin), high: line.at(x) + margin };
    }),
    backtestErrorPct: (errors.reduce((sum, error) => sum + error, 0) / errors.length) * 100,
  };
}
