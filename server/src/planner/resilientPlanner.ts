import Anthropic from '@anthropic-ai/sdk';
import type { PlannerName, QueryPlan } from '@analyst/shared';
import type { PlanOutcome, QueryPlanner } from './types.ts';

export interface PlannedQuestion {
  outcome: PlanOutcome;
  planner: PlannerName;
  plannerMs: number;
}

/** Tries the AI first and falls back to the rules, so an outage or spending limit never stops the app. */
export class ResilientPlanner {
  private readonly rules: QueryPlanner;
  private readonly ai: QueryPlanner | null;
  private readonly dailyLimit: number;
  private day = '';
  private callsToday = 0;

  constructor(options: { rules: QueryPlanner; ai: QueryPlanner | null; dailyLimit: number }) {
    this.rules = options.rules;
    this.ai = options.ai;
    this.dailyLimit = options.dailyLimit;
  }

  async plan(question: string, previousPlan: QueryPlan | null): Promise<PlannedQuestion> {
    const started = performance.now();
    const finish = (outcome: PlanOutcome, planner: PlannerName): PlannedQuestion => ({ outcome, planner, plannerMs: performance.now() - started });

    if (this.ai && this.withinDailyLimit()) {
      try {
        return finish(await this.ai.plan(question, previousPlan), this.ai.name);
      } catch (error) {
        console.warn(JSON.stringify({ event: 'ai_planner_failed', reason: describeFailure(error) }));
      }
    }
    return finish(await this.rules.plan(question, previousPlan), this.rules.name);
  }

  private withinDailyLimit(): boolean {
    const today = new Date().toISOString().slice(0, 10);
    if (today !== this.day) {
      this.day = today;
      this.callsToday = 0;
    }
    this.callsToday += 1;
    return this.callsToday <= this.dailyLimit;
  }
}

function describeFailure(error: unknown): string {
  if (error instanceof Anthropic.AuthenticationError) return 'the API key was rejected';
  if (error instanceof Anthropic.RateLimitError) return 'rate limited';
  if (error instanceof Anthropic.APIConnectionError) return 'could not connect or timed out';
  if (error instanceof Anthropic.APIError) return `API error ${error.status}`;
  return error instanceof Error ? error.message : 'unknown error';
}
