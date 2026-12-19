import type { PlannerName, QueryPlan } from '@analyst/shared';

export type PlanOutcome =
  | { kind: 'plan'; plan: QueryPlan; notes: string[] }
  | { kind: 'clarify'; message: string; options: string[] }
  | { kind: 'unsupported'; message: string; options: string[] };

/** Turns a question into a plan. Planners never see query results or customer records. */
export interface QueryPlanner {
  readonly name: PlannerName;
  plan(question: string, previousPlan: QueryPlan | null): Promise<PlanOutcome>;
}
