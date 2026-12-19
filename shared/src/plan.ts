import { z } from 'zod';

/** Everything a question may refer to. The AI can only choose from these lists. */
export const DATASETS = ['applications', 'transactions', 'customers', 'loans', 'complaints'] as const;
export const MEASURES = [
  'application_count', 'rejection_rate', 'approval_rate', 'avg_decision_days',
  'transaction_value', 'transaction_count', 'avg_transaction_value', 'failure_rate',
  'customer_count',
  'loan_count', 'loan_amount', 'avg_loan_amount', 'overdue_rate',
  'complaint_count', 'avg_resolution_days',
] as const;
export const DIMENSIONS = [
  'month', 'quarter', 'segment', 'branch', 'region', 'channel', 'status',
  'rejection_reason', 'transaction_type', 'customer', 'risk_rating', 'product', 'category',
] as const;
export const DATE_PRESETS = [
  'last_month', 'last_3_months', 'last_6_months', 'last_12_months', 'this_year', 'last_year', 'all',
] as const;

export type DatasetId = (typeof DATASETS)[number];
export type MeasureId = (typeof MEASURES)[number];
export type DimensionId = (typeof DIMENSIONS)[number];
export type DatePreset = (typeof DATE_PRESETS)[number];

export const queryPlanSchema = z.strictObject({
  dataset: z.enum(DATASETS),
  measure: z.enum(MEASURES),
  dimensions: z.array(z.enum(DIMENSIONS)).max(2),
  filters: z
    .array(
      z.strictObject({
        dimension: z.enum(DIMENSIONS),
        values: z.array(z.string().min(1).max(80)).min(1).max(20),
      }),
    )
    .max(6),
  dateRange: z.enum(DATE_PRESETS),
  order: z.enum(['desc', 'asc']),
  limit: z.number().int().min(1).max(100).nullable(),
});

/** A question expressed as data. The server turns it into SQL; the AI never does. */
export type QueryPlan = z.infer<typeof queryPlanSchema>;

const id = z.uuid();
export const CHART_TYPES = ['bar', 'column', 'stacked_bar', 'stacked_column', 'line', 'area', 'donut', 'treemap', 'heatmap', 'table', 'kpi'] as const;
export type ChartType = (typeof CHART_TYPES)[number];

export const askRequestSchema = z.strictObject({
  question: z.string().trim().min(3, 'Please type a longer question.').max(300, 'Please keep questions under 300 characters.'),
  conversationId: id.nullish(),
});
/** `messageId` saves the adjusted plan to the conversation it came from. */
export const runRequestSchema = z.strictObject({ plan: queryPlanSchema, messageId: id.nullish() });
export const explainRequestSchema = z.strictObject({ plan: queryPlanSchema });
export const pinRequestSchema = z.strictObject({ title: z.string().trim().min(1).max(300), plan: queryPlanSchema, chart: z.enum(CHART_TYPES) });
export const renameRequestSchema = z.strictObject({ title: z.string().trim().min(1, 'Please enter a name.').max(120) });

const email = z.string().trim().toLowerCase().pipe(z.email('Please enter a valid email address.').max(254));
export const registerRequestSchema = z.strictObject({
  name: z.string().trim().min(1, 'Please enter your name.').max(80),
  email,
  password: z.string().min(10, 'Please use a password of at least 10 characters.').max(200),
});
export const loginRequestSchema = z.strictObject({ email, password: z.string().min(1).max(200) });
export const demoRequestSchema = z.strictObject({ role: z.enum(['analyst', 'manager']) });
