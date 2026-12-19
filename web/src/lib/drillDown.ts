import type { CatalogueView, DimensionId, QueryPlan } from '@analyst/shared';

/** Most useful split first. Region is left out because a branch has only one. */
const NEXT: DimensionId[] = ['branch', 'segment', 'channel', 'product', 'category', 'transaction_type', 'risk_rating'];

/** The plan behind a clicked bar: the same question, narrowed to that bar and split by the next grouping. Null if there is none. */
export function drillDown(plan: QueryPlan, catalogue: CatalogueView, label: string, series: string | null): QueryPlan | null {
  const dimensions = catalogue.datasets.find((dataset) => dataset.id === plan.dataset)?.dimensions ?? [];
  const clicked = plan.dimensions.map((dimension, i) => ({ dimension, value: i === 0 ? label : series }));
  const filters = [...plan.filters.filter((filter) => !plan.dimensions.includes(filter.dimension))];
  for (const { dimension, value } of clicked) {
    // Months and customers have no listed values, so the server would refuse to filter by them.
    if (value === null || !dimensions.find((d) => d.id === dimension)?.values.includes(value)) return null;
    filters.push({ dimension, values: [value] });
  }
  const next = NEXT.find((id) => dimensions.some((d) => d.id === id) && !filters.some((filter) => filter.dimension === id));
  return clicked.length > 0 && next ? { ...plan, dimensions: [next], filters, limit: null } : null;
}
