import { DATASETS, type DatasetId, type DatePreset, type DimensionId, type MeasureId, type QueryPlan } from '@analyst/shared';
import { CATALOGUE, EXAMPLE_QUESTIONS } from '../catalogue/catalogue.ts';
import { DATE_LABELS } from '../catalogue/dateRanges.ts';
import type { DimensionValues } from '../catalogue/values.ts';
import type { PlanOutcome, QueryPlanner } from './types.ts';

const DIMENSION_WORDS: Record<DimensionId, string[]> = {
  month: ['monthly', 'by month', 'per month', 'each month', 'month by month', 'month on month', 'trend', 'trends', 'over time', 'month', 'months'],
  quarter: ['quarterly', 'by quarter', 'per quarter', 'each quarter', 'quarter', 'quarters'],
  segment: ['customer segment', 'customer segments', 'customer type', 'customer types', 'segment', 'segments'],
  branch: ['branch', 'branches'],
  region: ['region', 'regions', 'regional'],
  channel: ['channel', 'channels'],
  status: ['status', 'statuses', 'outcome', 'outcomes'],
  rejection_reason: ['rejection reason', 'rejection reasons', 'reasons for rejection', 'reason', 'reasons', 'why'],
  transaction_type: ['transaction type', 'transaction types', 'type of transaction', 'types of transaction', 'type', 'types'],
  customer: ['customer', 'customers', 'clients'],
  product: ['loan product', 'loan products', 'loan type', 'loan types', 'product', 'products'],
  category: ['complaint category', 'complaint categories', 'complaint type', 'complaint types', 'type of complaint', 'category', 'categories', 'issue', 'issues'],
  risk_rating: ['risk rating', 'risk ratings', 'risk level', 'risk'],
};

const DATE_WORDS: [string, DatePreset][] = [
  ['last twelve months', 'last_12_months'], ['last 12 months', 'last_12_months'], ['past 12 months', 'last_12_months'], ['past year', 'last_12_months'],
  ['last six months', 'last_6_months'], ['last 6 months', 'last_6_months'], ['past 6 months', 'last_6_months'],
  ['last three months', 'last_3_months'], ['last 3 months', 'last_3_months'], ['past 3 months', 'last_3_months'],
  ['last month', 'last_month'], ['this year', 'this_year'], ['year to date', 'this_year'], ['2026', 'this_year'],
  ['last year', 'last_year'], ['2025', 'last_year'], ['all time', 'all'], ['in total', 'all'], ['ever', 'all'],
];

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const ASCENDING = ['lowest', 'least', 'smallest', 'fewest', 'bottom', 'fastest', 'quickest'];
const IGNORABLE = new Set(
  `a about across all am an and are as at be been best between biggest bottom by can chart compare compared could count data did do does each every
  fastest fewest find first for from get give graph had has have highest how i in is it its just largest least list longest lowest many me more most much my
  number now of on one only or our over per percentage please plot quickest ranked same see show slowest smallest so split table tell than that the their
  them then there these they this those to top total us versus volume volumes vs want was we were what when where which who with would year years you
  break breakdown broken down worst come instead`.split(/\s+/),
);

/** Words waiting to be understood. Taking a phrase removes it, so "customer segment" is not also read as "customer". */
class Phrases {
  private text: string;

  constructor(question: string) {
    this.text = ` ${question.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
  }
  has(phrase: string): boolean {
    return this.text.includes(` ${phrase.toLowerCase()} `);
  }
  take(phrase: string): boolean {
    if (!this.has(phrase)) return false;
    this.text = this.text.replaceAll(` ${phrase.toLowerCase()} `, ' | ');
    return true;
  }
  match(pattern: RegExp): RegExpExecArray | null {
    const found = pattern.exec(this.text);
    if (found) this.text = this.text.replace(found[0], ' | ');
    return found;
  }
  leftovers(): string[] {
    return this.text.split(/[\s|]+/).filter((word) => word && !IGNORABLE.has(word) && !ASCENDING.includes(word));
  }
}

const longestFirst = <T>(entries: [string, T][]) => entries.sort((a, b) => b[0].length - a[0].length);

const MEASURE_WORDS = longestFirst(DATASETS.flatMap((dataset) =>
  Object.entries(CATALOGUE[dataset].measures).flatMap(([id, m]) =>
    m.synonyms.map((s): [string, Pick<QueryPlan, 'dataset' | 'measure'>] => [s, { dataset, measure: id as MeasureId }]))));
const WEAK_MEASURE_WORDS = longestFirst(DATASETS.flatMap((dataset) =>
  Object.entries(CATALOGUE[dataset].measures).flatMap(([id, m]) =>
    (m.weakSynonyms ?? []).map((s): [string, Pick<QueryPlan, 'dataset' | 'measure'>] => [s, { dataset, measure: id as MeasureId }]))));
const DIMENSION_PHRASES = longestFirst(Object.entries(DIMENSION_WORDS).flatMap(([id, words]) =>
  words.map((word): [string, DimensionId] => [word, id as DimensionId])));

/** Understands common wording without any AI. Used when there is no API key or the AI is unavailable. */
export class RulePlanner implements QueryPlanner {
  readonly name = 'rules';
  private readonly values: DimensionValues;

  constructor(values: DimensionValues) {
    this.values = values;
  }

  async plan(question: string, previousPlan: QueryPlan | null): Promise<PlanOutcome> {
    if (/\b(delete|truncate)\b|\b(drop|alter|create)\s+(table|database)|\binsert\s+into\b|\bupdate\s+\w+\s+set\b|\bselect\b.+\bfrom\b|--|;\s*\w/i.test(question)) {
      return { kind: 'unsupported', message: 'I can only read approved banking data. I cannot run SQL or change records.', options: EXAMPLE_QUESTIONS };
    }

    const words = new Phrases(question);
    const dateRange = DATE_WORDS.find(([phrase]) => words.take(phrase))?.[1];
    if (words.match(/ (?:(?:19|20)\d\d|yesterday|today|(?:last|past|this) (?:\w+ )?(?:days?|weeks?|months?|quarters?|years?)) /)) {
      return {
        kind: 'clarify',
        message: 'I do not have that exact period. Which of these would you like?',
        options: (['last_3_months', 'last_12_months', 'last_year'] as const).map((preset) =>
          `${question.replace(/\s*\b(in|for|from|over|during)?\s*(the\s+)?((19|20)\d\d|yesterday|today|(last|past|this)\s+(\w+\s+)?(days?|weeks?|months?|quarters?|years?))\b/i, '').replace(/[?.!]+$/, '')} ${DATE_LABELS[preset].toLowerCase()}`),
      };
    }

    const ascending = ASCENDING.some((word) => words.has(word));
    const top = words.match(/ (top|bottom|best|worst|highest|lowest|largest|biggest|smallest) (\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten) /);
    const limit = top ? Math.min(100, Number(top[2]) || NUMBER_WORDS.indexOf(top[2]!)) || null : null;

    let target = MEASURE_WORDS.find(([phrase]) => words.take(phrase))?.[1];
    if (!target) {
      const ranked = /\b(top|best|worst|biggest|largest)\b/i.test(question);
      const subject = ['customers', 'clients', 'branches', 'segments', 'regions', 'channels'].find((word) => words.has(word));
      const weak = WEAK_MEASURE_WORDS.find(([phrase]) => phrase !== 'customers' && words.has(phrase));
      if (ranked && subject && !weak) {
        const count = limit ? `${limit} ` : '';
        const byCustomer = subject === 'customers' || subject === 'clients';
        return {
          kind: 'clarify',
          message: `How should I rank the ${subject}?`,
          options: [
            `Top ${count}${subject} by transaction value`,
            `Top ${count}${subject} by number of transactions`,
            ...(byCustomer ? [] : [`Top ${count}${subject} by approval rate`]),
          ],
        };
      }
      const mentionsReason = DIMENSION_WORDS.rejection_reason.some((word) => words.has(word)) && /reject|reason/i.test(question);
      const followsUp = previousPlan !== null && (!weak || /^\W*(now|only|just|and|what about|how about|same|instead)\b/i.test(question));
      if (!followsUp) {
        if (weak) words.take(weak[0]);
        else if (words.has('customers') && !mentionsReason) words.take('customers');
        target = weak?.[1]
          ?? (mentionsReason ? { dataset: 'applications', measure: 'application_count' } : undefined)
          ?? (/\bcustomers\b/i.test(question) ? { dataset: 'customers', measure: 'customer_count' } : undefined);
      }
    }

    const base = target ?? previousPlan;
    if (!base) {
      return {
        kind: 'unsupported',
        message: 'I could not match that to the data I have. I can answer questions about onboarding applications, transactions, customers and branches.',
        options: EXAMPLE_QUESTIONS,
      };
    }

    const filters = this.takeFilters(words, base.dataset);
    const asked = new Set<DimensionId>();
    for (const [phrase, id] of DIMENSION_PHRASES) if (words.take(phrase)) asked.add(id);
    const available = CATALOGUE[base.dataset].dimensions;
    // "By type" means something different in each dataset.
    const ownType = base.dataset === 'loans' ? 'product' : base.dataset === 'complaints' ? 'category' : null;
    if (ownType && asked.delete('transaction_type')) asked.add(ownType);
    const unavailable = [...asked].filter((id) => !available[id]);
    const dimensions = [...asked].filter((id) => available[id]);
    // "Compare retail and SME" names values rather than the thing they belong to.
    for (const filter of filters) {
      if (filter.values.length > 1 && dimensions.length < 2 && !dimensions.includes(filter.dimension)) dimensions.push(filter.dimension);
    }

    const notes: string[] = [];
    if (unavailable.length) {
      notes.push(`${CATALOGUE[base.dataset].label} has no ${unavailable.map((id) => DIMENSION_WORDS[id][0]).join(' or ')} field, so that part was left out.`);
    }
    if (dimensions.length > 2) notes.push('Only the first two groupings were used.');
    const ignored = words.leftovers();
    if (ignored.length) notes.push(`Not used in this answer: ${ignored.map((word) => `"${word}"`).join(', ')}.`);

    if (!target && previousPlan) {
      if (!filters.length && !dimensions.length && !dateRange && !limit) {
        return { kind: 'unsupported', message: 'I did not understand that follow-up. Try naming a segment, branch, period or grouping.', options: EXAMPLE_QUESTIONS };
      }
      const replaced = new Set(filters.map((f) => f.dimension));
      return {
        kind: 'plan', notes,
        plan: {
          ...previousPlan,
          dimensions: dimensions.length ? dimensions.slice(0, 2) : previousPlan.dimensions,
          filters: [...previousPlan.filters.filter((f) => !replaced.has(f.dimension)), ...filters],
          dateRange: dateRange ?? previousPlan.dateRange,
          limit: limit ?? previousPlan.limit,
        },
      };
    }

    return {
      kind: 'plan', notes,
      plan: {
        ...base,
        dimensions: dimensions.slice(0, 2),
        filters,
        dateRange: dateRange ?? (base.dataset === 'customers' ? 'all' : 'last_12_months'),
        order: ascending ? 'asc' : 'desc',
        limit,
      },
    };
  }

  private takeFilters(words: Phrases, dataset: DatasetId): QueryPlan['filters'] {
    const candidates = longestFirst(Object.entries(this.values[dataset]).flatMap(([dimension, values]) =>
      values.flatMap((value): [string, { dimension: DimensionId; value: string }][] => {
        const entry = { dimension: dimension as DimensionId, value };
        // Branches are usually named by city: "Pune" for "Pune Camp".
        const names = dimension === 'branch' ? [value, value.split(' ')[0]!] : [value];
        // "Corporate customers" is a segment, not a request to list customers.
        if (dimension === 'segment') names.push(`${value} customers`, `${value} customer`);
        if (dimension === 'risk_rating') return [[`${value} risk`, entry]];
        return names.map((name): [string, typeof entry] => [name, entry]);
      })));
    const found = new Map<DimensionId, string[]>();
    for (const [phrase, { dimension, value }] of candidates) {
      if (words.take(phrase)) found.set(dimension, [...(found.get(dimension) ?? []), value]);
    }
    return [...found].map(([dimension, values]) => ({ dimension, values }));
  }
}
