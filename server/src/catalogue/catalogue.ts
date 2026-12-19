import type { DatasetId, DimensionId, MeasureId, ValueFormat } from '@analyst/shared';

export interface MeasureDef {
  label: string;
  definition: string;
  format: ValueFormat;
  /** Counts and sums use `total`, so groups add up. Rates and averages use `ratio`, so they do not. */
  calculation: { total: string } | { ratio: [numerator: string, denominator: string]; scale: number };
  synonyms: string[];
  /** Used only when nothing more specific matches. */
  weakSynonyms?: string[];
}

export interface DimensionDef {
  label: string;
  sql: string;
  /** Replaces `sql` for analysts, so the real value never leaves the database. */
  maskedSql?: string;
  /** Groups by this instead of the label, e.g. two customers who share a name. */
  groupSql?: string;
  /** Condition that applies whenever this dimension is used. */
  requires?: string;
  isTime?: boolean;
  /** Joins this dimension needs, in order. Left out of the query when nothing needs them. */
  joins?: string[];
}

export interface DatasetDef {
  label: string;
  description: string;
  from: string;
  dateColumn: string;
  measures: Partial<Record<MeasureId, MeasureDef>>;
  dimensions: Partial<Record<DimensionId, DimensionDef>>;
}

export const isAdditive = (measure: MeasureDef) => 'total' in measure.calculation;

/** The dataset's table plus only the joins these dimensions need. */
export function fromClause(dataset: DatasetDef, used: DimensionDef[]): string {
  return [dataset.from, ...new Set(used.flatMap((dimension) => dimension.joins ?? []))].join('\n  ');
}

export function measureSql({ calculation }: MeasureDef): string {
  if ('total' in calculation) return calculation.total;
  const [numerator, denominator] = calculation.ratio;
  return `${calculation.scale.toFixed(1)} * ${numerator} / NULLIF(${denominator}, 0)`;
}

const customerOf = (alias: string) => `JOIN customers c ON c.id = ${alias}.customer_id`;
const branchOf = (alias: string) => `JOIN branches b ON b.id = ${alias}.branch_id`;

const month = (column: string): DimensionDef => ({ label: 'Month', sql: `strftime('%Y-%m', ${column})`, isTime: true });
const quarter = (column: string): DimensionDef => ({
  label: 'Quarter',
  sql: `strftime('%Y', ${column}) || '-Q' || ((CAST(strftime('%m', ${column}) AS INTEGER) + 2) / 3)`,
  isTime: true,
});

/**
 * The only SQL fragments the application can run. Plans refer to these entries by id,
 * so neither the user nor the AI can introduce a table, column or expression of their own.
 */
export const CATALOGUE: Record<DatasetId, DatasetDef> = {
  applications: {
    label: 'Onboarding applications',
    description: 'Applications to open an account, with their outcome. Dated by submission.',
    from: 'onboarding_applications a',
    dateColumn: 'a.submitted_on',
    measures: {
      application_count: {
        label: 'Onboarding applications',
        definition: 'Number of applications submitted.',
        calculation: { total: 'COUNT(*)' }, format: 'number',
        synonyms: ['onboarding applications', 'onboarding volumes', 'onboarding volume', 'number of applications', 'how many applications', 'application volume', 'application volumes'],
        weakSynonyms: ['applications', 'application', 'onboarding', 'onboardings'],
      },
      rejection_rate: {
        label: 'Rejection rate',
        definition: 'Rejected applications divided by decided applications. Pending applications are left out.',
        calculation: { ratio: ["SUM(a.status = 'Rejected')", "SUM(a.status <> 'Pending')"], scale: 100 }, format: 'percent',
        synonyms: ['rejection rate', 'rejection rates', 'rejection percentage', 'decline rate', 'reject the most', 'rejects the most'],
      },
      approval_rate: {
        label: 'Approval rate',
        definition: 'Approved applications divided by decided applications. Pending applications are left out.',
        calculation: { ratio: ["SUM(a.status = 'Approved')", "SUM(a.status <> 'Pending')"], scale: 100 }, format: 'percent',
        synonyms: ['approval rate', 'approval rates', 'approval percentage', 'acceptance rate', 'conversion rate'],
      },
      avg_decision_days: {
        label: 'Average decision time',
        definition: 'Average days from submission to decision. Pending applications are left out.',
        calculation: { ratio: ['SUM(julianday(a.decided_on) - julianday(a.submitted_on))', 'COUNT(a.decided_on)'], scale: 1 }, format: 'days',
        synonyms: ['decision time', 'decision times', 'average decision time', 'time to decision', 'turnaround time', 'turnaround', 'processing time', 'time to decide', 'onboarding time'],
      },
    },
    dimensions: {
      month: month('a.submitted_on'),
      quarter: quarter('a.submitted_on'),
      segment: { label: 'Segment', sql: 'a.segment' },
      branch: { label: 'Branch', sql: 'b.name', joins: [branchOf('a')] },
      region: { label: 'Region', sql: 'b.region', joins: [branchOf('a')] },
      channel: { label: 'Channel', sql: 'a.channel' },
      status: { label: 'Status', sql: 'a.status' },
      rejection_reason: { label: 'Rejection reason', sql: 'a.rejection_reason', requires: 'a.rejection_reason IS NOT NULL' },
    },
  },
  transactions: {
    label: 'Transactions',
    description: 'Customer transactions with amount, type and channel. Dated by the day they occurred.',
    from: 'transactions t',
    dateColumn: 't.occurred_on',
    measures: {
      transaction_value: {
        label: 'Transaction value',
        definition: 'Total amount of completed transactions. Failed transactions are left out.',
        calculation: { total: "COALESCE(SUM(t.amount) FILTER (WHERE t.status = 'Completed'), 0)" }, format: 'currency',
        synonyms: ['transaction value', 'transaction values', 'transaction amount', 'value of transactions', 'by value', 'total value', 'money moved'],
      },
      transaction_count: {
        label: 'Transactions',
        definition: 'Number of transactions attempted, including failed ones.',
        calculation: { total: 'COUNT(*)' }, format: 'number',
        synonyms: ['number of transactions', 'how many transactions', 'transaction count', 'transaction volume', 'transaction volumes'],
        weakSynonyms: ['transactions', 'transaction'],
      },
      avg_transaction_value: {
        label: 'Average transaction value',
        definition: 'Average amount of a completed transaction.',
        calculation: { ratio: ["SUM(t.amount) FILTER (WHERE t.status = 'Completed')", "SUM(t.status = 'Completed')"], scale: 1 }, format: 'currency',
        synonyms: ['average transaction value', 'average transaction', 'average transaction size', 'mean transaction value'],
      },
      failure_rate: {
        label: 'Transaction failure rate',
        definition: 'Failed transactions divided by all attempted transactions.',
        calculation: { ratio: ["SUM(t.status = 'Failed')", 'COUNT(*)'], scale: 100 }, format: 'percent',
        synonyms: ['failure rate', 'failure rates', 'failed transaction rate', 'transaction failure rate', 'fail the most'],
      },
    },
    dimensions: {
      month: month('t.occurred_on'),
      quarter: quarter('t.occurred_on'),
      segment: { label: 'Segment', sql: 't.segment' },
      branch: { label: 'Branch', sql: 'b.name', joins: [branchOf('t')] },
      region: { label: 'Region', sql: 'b.region', joins: [branchOf('t')] },
      channel: { label: 'Channel', sql: 't.channel' },
      status: { label: 'Status', sql: 't.status' },
      transaction_type: { label: 'Transaction type', sql: 't.type' },
      customer: {
        label: 'Customer',
        sql: "c.full_name || ' (' || c.customer_ref || ')'",
        maskedSql: "substr(c.full_name, 1, 1) || '••••• (' || c.customer_ref || ')'",
        groupSql: 't.customer_id',
        joins: [customerOf('t')],
      },
    },
  },
  customers: {
    label: 'Customers and branches',
    description: 'Customers with their segment, risk rating and home branch. Dated by joining date.',
    from: 'customers c',
    dateColumn: 'c.joined_on',
    measures: {
      customer_count: {
        label: 'Customers',
        definition: 'Number of customers who joined in the period.',
        calculation: { total: 'COUNT(*)' }, format: 'number',
        synonyms: ['number of customers', 'how many customers', 'customer count', 'new customers', 'customer base'],
        weakSynonyms: ['customers'],
      },
    },
    dimensions: {
      month: month('c.joined_on'),
      quarter: quarter('c.joined_on'),
      segment: { label: 'Segment', sql: 'c.segment' },
      branch: { label: 'Branch', sql: 'b.name', joins: [branchOf('c')] },
      region: { label: 'Region', sql: 'b.region', joins: [branchOf('c')] },
      risk_rating: { label: 'Risk rating', sql: 'c.risk_rating' },
    },
  },
  loans: {
    label: 'Loans',
    description: 'Loans given to customers, by product. Dated by the day the money was paid out.',
    from: 'loans l',
    dateColumn: 'l.disbursed_on',
    measures: {
      loan_amount: {
        label: 'Loan value',
        definition: 'Total amount lent.',
        calculation: { total: 'COALESCE(SUM(l.amount), 0)' }, format: 'currency',
        synonyms: ['loan value', 'loan amount', 'loan amounts', 'amount lent', 'lending', 'loan book', 'value of loans'],
      },
      loan_count: {
        label: 'Loans',
        definition: 'Number of loans paid out.',
        calculation: { total: 'COUNT(*)' }, format: 'number',
        synonyms: ['number of loans', 'how many loans', 'loan count', 'loan volume', 'loan volumes'],
        weakSynonyms: ['loans', 'loan'],
      },
      avg_loan_amount: {
        label: 'Average loan size',
        definition: 'Total amount lent divided by the number of loans.',
        calculation: { ratio: ['SUM(l.amount)', 'COUNT(*)'], scale: 1 }, format: 'currency',
        synonyms: ['average loan', 'average loan size', 'average loan amount', 'loan size'],
      },
      overdue_rate: {
        label: 'Overdue rate',
        definition: 'Overdue loans divided by open loans. Closed loans are left out.',
        calculation: { ratio: ["SUM(l.status = 'Overdue')", "SUM(l.status <> 'Closed')"], scale: 100 }, format: 'percent',
        synonyms: ['overdue rate', 'overdue loan rate', 'loan overdue rate', 'delinquency rate', 'delinquency', 'default rate'],
      },
    },
    dimensions: {
      month: month('l.disbursed_on'),
      quarter: quarter('l.disbursed_on'),
      product: { label: 'Loan product', sql: 'l.product' },
      segment: { label: 'Segment', sql: 'c.segment', joins: [customerOf('l')] },
      branch: { label: 'Branch', sql: 'b.name', joins: [customerOf('l'), branchOf('c')] },
      region: { label: 'Region', sql: 'b.region', joins: [customerOf('l'), branchOf('c')] },
      risk_rating: { label: 'Risk rating', sql: 'c.risk_rating', joins: [customerOf('l')] },
      status: { label: 'Status', sql: 'l.status' },
    },
  },
  complaints: {
    label: 'Complaints',
    description: 'Customer complaints with category and channel. Dated by the day they were opened.',
    from: 'complaints k',
    dateColumn: 'k.opened_on',
    measures: {
      complaint_count: {
        label: 'Complaints',
        definition: 'Number of complaints opened.',
        calculation: { total: 'COUNT(*)' }, format: 'number',
        synonyms: ['number of complaints', 'how many complaints', 'complaint count', 'complaint volume', 'complaint volumes'],
        weakSynonyms: ['complaints', 'complaint'],
      },
      avg_resolution_days: {
        label: 'Average resolution time',
        definition: 'Average days from opening to resolution. Open complaints are left out.',
        calculation: { ratio: ['SUM(julianday(k.resolved_on) - julianday(k.opened_on))', 'COUNT(k.resolved_on)'], scale: 1 }, format: 'days',
        synonyms: ['resolution time', 'resolution times', 'average resolution time', 'time to resolve', 'complaint resolution time'],
      },
    },
    dimensions: {
      month: month('k.opened_on'),
      quarter: quarter('k.opened_on'),
      category: { label: 'Complaint category', sql: 'k.category' },
      channel: { label: 'Channel', sql: 'k.channel' },
      segment: { label: 'Segment', sql: 'c.segment', joins: [customerOf('k')] },
      branch: { label: 'Branch', sql: 'b.name', joins: [customerOf('k'), branchOf('c')] },
      region: { label: 'Region', sql: 'b.region', joins: [customerOf('k'), branchOf('c')] },
      status: { label: 'Status', sql: 'k.status' },
    },
  },
};

export const EXAMPLE_QUESTIONS = [
  'Show monthly onboarding applications by customer segment',
  'Which branches have the highest rejection rate?',
  'Compare retail and SME onboarding volumes',
  'Show the top five customers by transaction value',
];
