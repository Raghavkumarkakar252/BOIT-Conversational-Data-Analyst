import type { ChartType, DatasetId, DatePreset, DimensionId, MeasureId, QueryPlan } from './plan.ts';
import type { ValueFormat } from './format.ts';

export type Role = 'analyst' | 'manager';
export type PlannerName = 'claude' | 'rules' | 'edited';

export interface User {
  id: string;
  name: string;
  /** Null for a temporary demo visitor. */
  email: string | null;
  role: Role;
}

export interface ResultRow {
  label: string;
  series: string | null;
  value: number;
  /** For rates and averages: how many records the value is based on. */
  cases?: number;
}

export interface Check {
  name: string;
  status: 'pass' | 'info' | 'fail';
  detail: string;
}

export interface Evidence {
  dataset: string;
  definition: string;
  period: string;
  sql: string;
  params: (string | number)[];
  /** How the database found the rows, from EXPLAIN QUERY PLAN. */
  access: string[];
  rowCount: number;
  queryMs: number;
  cached: boolean;
  planner: PlannerName;
  plannerMs: number;
  checks: Check[];
}

export interface Forecast {
  points: { label: string; value: number; low: number; high: number }[];
  /** Average miss when the same method predicted the latest three known months. */
  backtestErrorPct: number;
}

export interface Driver {
  dimension: DimensionId;
  dimensionLabel: string;
  value: string;
  previous: number;
  current: number;
  contribution: number;
}

export interface ChangeExplanation {
  measureLabel: string;
  format: ValueFormat;
  previous: number;
  current: number;
  headline: string;
  finding: string | null;
  drivers: Driver[];
}

export interface BriefingItem {
  title: string;
  detail: string;
  trend: number[];
  plan: QueryPlan;
}

export interface Briefing {
  month: string;
  seriesChecked: number;
  items: BriefingItem[];
}

export interface Answer {
  plan: QueryPlan;
  headline: string;
  finding: string | null;
  notes: string[];
  visualization: 'kpi' | 'bar' | 'line' | 'table';
  measureLabel: string;
  format: ValueFormat;
  /** True when group values add up to a meaningful total, so shares and stacks make sense. */
  additive: boolean;
  columns: string[];
  rows: ResultRow[];
  /** Same measure and filters without grouping: a total for counts and sums, a benchmark for rates. */
  overall: number | null;
  previous: number | null;
  forecast: Forecast | null;
  canExplain: boolean;
  evidence: Evidence;
}

export type AskResult =
  | { kind: 'answer'; answer: Answer }
  | { kind: 'clarify'; message: string; options: string[] }
  | { kind: 'unsupported'; message: string; options: string[] };

export interface Message {
  id: string;
  question: string;
  result: AskResult;
}

export interface AskResponse {
  conversationId: string;
  message: Message;
}

export interface ConversationSummary {
  id: string;
  title: string;
  updatedAt: string;
}

export interface Conversation extends ConversationSummary {
  messages: Message[];
}

export interface Pin {
  id: string;
  title: string;
  chart: ChartType;
  answer: Answer;
}

export interface CatalogueView {
  asOf: string;
  aiEnabled: boolean;
  examples: string[];
  rowCounts: { label: string; rows: number }[];
  briefing: Briefing;
  datePresets: { id: DatePreset; label: string }[];
  datasets: {
    id: DatasetId;
    label: string;
    description: string;
    measures: { id: MeasureId; label: string; definition: string }[];
    dimensions: { id: DimensionId; label: string; values: string[] }[];
  }[];
}

export interface AuditEntry {
  seq: number;
  at: string;
  role: Role;
  action: string;
  outcome: string;
  rowCount: number | null;
  hash: string;
}

export interface AuditView {
  intact: boolean;
  entries: AuditEntry[];
}

export type ErrorCode = 'INVALID_INPUT' | 'UNAUTHENTICATED' | 'CONFLICT' | 'INVALID_PLAN' | 'RATE_LIMITED' | 'NOT_FOUND' | 'INTERNAL';

export type ApiResponse<T> =
  | { ok: true; data: T; requestId: string }
  | { ok: false; error: { code: ErrorCode; message: string }; requestId: string };
