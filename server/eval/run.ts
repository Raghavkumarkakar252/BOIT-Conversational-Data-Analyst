/** Scores each planner against hand-written expectations: `npm run eval`. The Claude run needs an API key and is billed. */
import type { QueryPlan } from '@analyst/shared';
import { config } from '../src/config.ts';
import { openBankDatabase } from '../src/db/connection.ts';
import { ClaudePlanner } from '../src/planner/claudePlanner.ts';
import { RulePlanner } from '../src/planner/rulePlanner.ts';
import type { PlanOutcome, QueryPlanner } from '../src/planner/types.ts';
import { validatePlan } from '../src/query/validatePlan.ts';
import { CASES, type EvalCase } from './cases.ts';

const { values } = openBankDatabase(config.dataDir, config.dataScale).profile;
const DEFAULTS: QueryPlan = { dataset: 'applications', measure: 'application_count', dimensions: [], filters: [], dateRange: 'last_12_months', order: 'desc', limit: null };
const sorted = (items: readonly string[]) => [...items].sort().join();

function mismatch(outcome: PlanOutcome, expected: EvalCase['expect']): string | null {
  if (outcome.kind !== expected.kind) return `expected ${expected.kind}, got ${outcome.kind}`;
  if (outcome.kind !== 'plan' || expected.kind !== 'plan') return null;
  const actual = validatePlan(outcome.plan, values);
  if (actual.measure !== expected.measure) return `measure ${actual.measure}`;
  if (sorted(actual.dimensions) !== sorted(expected.dimensions ?? [])) return `grouped by ${actual.dimensions.join(', ') || 'nothing'}`;
  for (const [dimension, wanted] of Object.entries(expected.filters ?? {})) {
    if (sorted(actual.filters.find((f) => f.dimension === dimension)?.values ?? []) !== sorted(wanted)) return `missing filter ${dimension}`;
  }
  if (actual.dateRange !== (expected.dateRange ?? 'last_12_months')) return `period ${actual.dateRange}`;
  if (expected.limit && actual.limit !== expected.limit) return `limit ${actual.limit}`;
  if (expected.order && actual.order !== expected.order) return `order ${actual.order}`;
  return null;
}

async function score(planner: QueryPlanner): Promise<void> {
  let passed = 0;
  for (const { question, after, expect } of CASES) {
    const problem = await planner.plan(question, after ? { ...DEFAULTS, ...after } : null)
      .then((outcome) => mismatch(outcome, expect), (error: Error) => error.message);
    if (problem) console.log(`  miss: "${question}" (${problem})`);
    else passed += 1;
  }
  console.log(`${planner.name}: ${passed}/${CASES.length} correct\n`);
}

await score(new RulePlanner(values));
if (config.anthropicApiKey) await score(new ClaudePlanner({ apiKey: config.anthropicApiKey, model: config.anthropicModel, values }));
else console.log('claude: skipped, no ANTHROPIC_API_KEY set');
