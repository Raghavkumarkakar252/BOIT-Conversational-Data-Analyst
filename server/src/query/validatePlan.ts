import { queryPlanSchema, type QueryPlan } from '@analyst/shared';
import { CATALOGUE } from '../catalogue/catalogue.ts';
import type { DimensionValues } from '../catalogue/values.ts';
import { AppError } from '../http/errors.ts';

const DEFAULT_CUSTOMER_LIMIT = 10;

/**
 * Every plan passes through here, whether it came from the AI, the rules or the browser.
 * Returns a tidied plan, or throws if it refers to anything outside the catalogue.
 */
export function validatePlan(input: unknown, values: DimensionValues): QueryPlan {
  const parsed = queryPlanSchema.safeParse(input);
  if (!parsed.success) throw new AppError('INVALID_PLAN', 'The query plan is not in the expected format.');
  const plan = parsed.data;
  const dataset = CATALOGUE[plan.dataset];

  if (!dataset.measures[plan.measure]) {
    throw new AppError('INVALID_PLAN', `"${plan.measure}" is not available in ${dataset.label}.`);
  }
  for (const id of plan.dimensions) {
    if (!dataset.dimensions[id]) throw new AppError('INVALID_PLAN', `${dataset.label} cannot be grouped by "${id}".`);
  }

  const filters = plan.filters.map((filter) => {
    const allowed = values[plan.dataset][filter.dimension];
    if (!allowed) throw new AppError('INVALID_PLAN', `${dataset.label} cannot be filtered by "${filter.dimension}".`);
    const matched = filter.values.map((value) => {
      const match = allowed.find((candidate) => candidate.toLowerCase() === value.toLowerCase());
      if (!match) throw new AppError('INVALID_PLAN', `"${value}" is not a known value. Try: ${allowed.slice(0, 6).join(', ')}.`);
      return match;
    });
    return { dimension: filter.dimension, values: [...new Set(matched)] };
  });

  const isTime = (id: QueryPlan['dimensions'][number]) => dataset.dimensions[id]?.isTime === true;
  let dimensions = [...new Set(plan.dimensions)].sort((a, b) => Number(isTime(b)) - Number(isTime(a)));
  let limit = plan.limit;
  if (dimensions.includes('customer')) {
    dimensions = ['customer'];
    limit ??= DEFAULT_CUSTOMER_LIMIT;
  } else if (dimensions.length !== 1 || isTime(dimensions[0]!)) {
    limit = null; // "Top N" only makes sense for a single ranked list.
  }
  return { ...plan, dimensions, filters, limit };
}
