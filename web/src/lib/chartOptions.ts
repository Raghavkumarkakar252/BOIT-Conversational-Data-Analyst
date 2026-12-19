import type { Answer, CatalogueView, ChartType } from '@analyst/shared';
import { SERIES_COLORS } from './chartColors.ts';

export const CHART_LABELS: Record<ChartType, string> = {
  bar: 'Bars', column: 'Columns', stacked_bar: 'Stacked bars', stacked_column: 'Stacked columns', line: 'Line', area: 'Area',
  donut: 'Donut', treemap: 'Treemap', heatmap: 'Heatmap', table: 'Table', kpi: 'Figure',
};

/** Only charts that represent this result honestly. Rates never get shares or stacks, because they do not add up. */
export function chartOptions(answer: Answer): ChartType[] {
  if (answer.visualization === 'kpi' || answer.visualization === 'table') return [answer.visualization];
  const hasSeries = answer.columns.length === 3;
  if (answer.visualization === 'line') {
    if (!hasSeries) return ['line', 'area', 'column'];
    return answer.additive ? ['line', 'area', 'stacked_column', 'heatmap'] : ['line', 'heatmap'];
  }
  if (hasSeries) return answer.additive ? ['bar', 'stacked_bar', 'stacked_column', 'heatmap'] : ['bar', 'heatmap'];
  const isWhole = answer.additive && answer.plan.limit === null && answer.rows.length > 1;
  return ['bar', 'column', ...(isWhole && answer.rows.length <= 6 ? ['donut' as const] : []), ...(isWhole ? ['treemap' as const] : [])];
}

export interface Series {
  /** Key in the chart data; null when the answer has a single unnamed series. */
  name: string | null;
  color: string;
}

/** Colour follows the item, not its rank, so filtering never repaints what remains. */
export function seriesOf(answer: Answer, catalogue: CatalogueView): Series[] {
  if (answer.columns.length < 3) return [{ name: null, color: SERIES_COLORS[0]! }];
  const order = catalogue.datasets.find((d) => d.id === answer.plan.dataset)?.dimensions.find((d) => d.id === answer.plan.dimensions[1])?.values ?? [];
  const present = [...new Set(answer.rows.map((row) => row.series!))];
  return present
    .map((name) => ({ name, position: order.indexOf(name) === -1 ? order.length + present.indexOf(name) : order.indexOf(name) }))
    .sort((a, b) => a.position - b.position)
    .map(({ name, position }) => ({ name, color: SERIES_COLORS[position % SERIES_COLORS.length]! }));
}

export const chartTitle = (answer: Answer) =>
  answer.columns.length < 2 ? answer.measureLabel : `${answer.measureLabel} by ${answer.columns.slice(0, -1).map((c) => c.toLowerCase()).join(' and ')}`;
