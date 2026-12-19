import type { DatabaseSync } from 'node:sqlite';
import { AS_OF, FIRST_DAY, SCHEMA } from './schema.ts';

/**
 * Synthetic data only. A fixed seed gives identical data on every machine, so tests can rely on it.
 * EVENTS plants a few realistic problems for the briefing and the change explanations to find.
 */
const EVENTS = {
  /** A faulty mobile release makes transactions fail. */
  mobileOutage: (date: string) => date >= '2026-11-01',
  /** Pune's identity-check supplier starts rejecting genuine applicants. */
  puneIdentityChecks: (date: string) => date >= '2026-11-01',
  /** Card disputes jump. */
  cardDisputes: (date: string) => date >= '2026-11-01',
};

function createRandom(seed: number) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    between: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)]!,
    weighted: <T>(items: readonly (readonly [T, number])[]): T => {
      let roll = next() * items.reduce((sum, [, weight]) => sum + weight, 0);
      for (const [item, weight] of items) if ((roll -= weight) <= 0) return item;
      return items[items.length - 1]![0];
    },
    /** Skewed amounts: many small, a few very large. */
    lognormal: (median: number, spread: number) =>
      median * Math.exp(spread * Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next())),
  };
}

// name, region, share of volume, change to the rejection probability
const BRANCHES = [
  ['Mumbai Fort', 'West', 16, 0], ['Pune Camp', 'West', 9, 0.17], ['Ahmedabad Navrangpura', 'West', 8, 0.01],
  ['Delhi Connaught Place', 'North', 14, 0.02], ['Jaipur Malviya Nagar', 'North', 7, 0.06], ['Lucknow Hazratganj', 'North', 6, 0.03],
  ['Bengaluru Indiranagar', 'South', 15, -0.05], ['Chennai T Nagar', 'South', 10, -0.02], ['Hyderabad Banjara Hills', 'South', 9, 0],
  ['Kolkata Park Street', 'East', 8, 0.04],
] as const;

const FIRST_NAMES = ['Aarav', 'Ananya', 'Rohan', 'Priya', 'Kabir', 'Meera', 'Arjun', 'Isha', 'Vikram', 'Neha', 'Farhan', 'Sara', 'Daniel', 'Maria', 'Harpreet', 'Simran', 'Dev', 'Tara', 'Imran', 'Leela'];
const LAST_NAMES = ['Sharma', 'Iyer', 'Khan', 'Patel', 'Reddy', 'Das', 'Singh', 'Fernandes', 'Nair', 'Gupta', 'Bose', 'Kulkarni', 'Mehta', 'Joshi', 'Thomas', 'Chopra'];
const TRADE_NAMES = ['Kaveri', 'Nilgiri', 'Sagar', 'Aravalli', 'Lotus', 'Meridian', 'Banyan', 'Saffron', 'Monsoon', 'Deccan', 'Coral', 'Indus', 'Teak', 'Orchid', 'Summit', 'Harbour'];
const TRADES = ['Textiles', 'Logistics', 'Foods', 'Engineering', 'Pharma', 'Traders', 'Packaging', 'Exports', 'Components', 'Retail', 'Agro', 'Systems'];

const REASONS = {
  Retail: [['Incomplete documents', 38], ['Low credit score', 30], ['Identity check failed', 20], ['Address mismatch', 12]],
  SME: [['Incomplete documents', 44], ['Ownership unclear', 24], ['Low credit score', 20], ['Sanctions screening hit', 5]],
  Corporate: [['Ownership unclear', 45], ['Incomplete documents', 33], ['Sanctions screening hit', 14]],
} as const;

const SEGMENTS = {
  Retail: { rejection: 0.17, decisionDays: [1, 6], transactionsPerMonth: 0.55, medianAmount: 4_500, spread: 1.0 },
  SME: { rejection: 0.23, decisionDays: [4, 14], transactionsPerMonth: 1.1, medianAmount: 65_000, spread: 1.1 },
  Corporate: { rejection: 0.13, decisionDays: [10, 28], transactionsPerMonth: 1.6, medianAmount: 900_000, spread: 1.0 },
} as const;
type Segment = keyof typeof SEGMENTS;

const LOANS = {
  Retail: { chance: 0.3, median: 600_000, products: [['Personal loan', 38], ['Home loan', 24], ['Vehicle loan', 26], ['Education loan', 12]] },
  SME: { chance: 0.5, median: 3_500_000, products: [['Working capital', 62], ['Equipment loan', 38]] },
  Corporate: { chance: 0.6, median: 60_000_000, products: [['Term loan', 60], ['Trade finance', 40]] },
} as const;
const OVERDUE: Record<string, number> = { 'Personal loan': 0.11, 'Working capital': 0.09, 'Education loan': 0.07, 'Vehicle loan': 0.05, 'Equipment loan': 0.05, 'Trade finance': 0.03, 'Term loan': 0.025, 'Home loan': 0.02 };
const COMPLAINTS = [['Failed transaction', 30], ['Card dispute', 22], ['Fees and charges', 20], ['Account access', 16], ['Service quality', 12]] as const;

const DAY = 86_400_000;
const addDays = (date: string, days: number) => new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10);
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);

/** `scale` multiplies the number of rows: 1 gives a small set for tests, the app uses far more. */
export function seedDatabase(db: DatabaseSync, scale = 1): void {
  const random = createRandom(20261130);
  db.exec('BEGIN');
  db.exec(SCHEMA);

  const insertBranch = db.prepare('INSERT INTO branches VALUES (?, ?, ?)');
  BRANCHES.forEach(([name, region], i) => insertBranch.run(i + 1, name, region));
  const branchWeights = BRANCHES.map(([, , weight], i) => [i, weight] as const);

  const insertCustomer = db.prepare('INSERT INTO customers VALUES (?, ?, ?, ?, ?, ?, ?)');
  const insertApplication = db.prepare('INSERT INTO onboarding_applications VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const insertTransaction = db.prepare(
    'INSERT INTO transactions (customer_id, branch_id, segment, type, channel, status, amount, occurred_on) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  );

  const insertLoan = db.prepare('INSERT INTO loans (customer_id, product, status, amount, disbursed_on) VALUES (?, ?, ?, ?, ?)');
  const insertComplaint = db.prepare(
    'INSERT INTO complaints (customer_id, category, channel, status, opened_on, resolved_on) VALUES (?, ?, ?, ?, ?, ?)',
  );

  let customerId = 0;
  const addCustomer = (segment: Segment, branch: number, joinedOn: string): number => {
    customerId += 1;
    const name = segment === 'Retail'
      ? `${random.pick(FIRST_NAMES)} ${random.pick(LAST_NAMES)}`
      : `${random.pick(TRADE_NAMES)} ${random.pick(TRADES)} ${segment === 'SME' ? 'LLP' : 'Ltd'}`;
    const risk = random.weighted([['Low', 70], ['Medium', 24], ['High', segment === 'Corporate' ? 10 : 5]] as const);
    insertCustomer.run(customerId, `CU-${String(customerId).padStart(5, '0')}`, name, segment, risk, branch + 1, joinedOn);

    const profile = SEGMENTS[segment];
    const start = joinedOn < FIRST_DAY ? FIRST_DAY : joinedOn;
    const days = daysBetween(start, AS_OF);
    const typicalAmount = random.lognormal(profile.medianAmount, 0.6);
    const count = Math.round((days / 30) * profile.transactionsPerMonth * (0.5 + random.next()));
    for (let i = 0; i < count; i++) {
      const channel = random.weighted([['Mobile app', 46], ['Internet banking', 28], ['ATM', 12], ['In branch', 14]] as const);
      const type = channel === 'ATM'
        ? 'Cash withdrawal'
        : random.weighted([['Transfer', 42], ['Card payment', 24], ['Deposit', 20], ['Loan repayment', 14]] as const);
      const date = addDays(start, random.between(0, days));
      const failureChance = channel !== 'Mobile app' ? 0.018 : EVENTS.mobileOutage(date) ? 0.092 : 0.03;
      insertTransaction.run(
        customerId, branch + 1, segment, type, channel, random.next() < failureChance ? 'Failed' : 'Completed',
        Math.max(1, Math.round(random.lognormal(typicalAmount, profile.spread))), date,
      );
    }
    addLoan(segment, start, days);
    addComplaints(start, days);
    return customerId;
  };

  const addLoan = (segment: Segment, start: string, days: number) => {
    const { chance, median, products } = LOANS[segment];
    if (random.next() >= chance) return;
    const product = random.weighted<string>(products);
    const status = random.next() < 0.18 ? 'Closed' : random.next() < OVERDUE[product]! ? 'Overdue' : 'Current';
    const amount = Math.round(random.lognormal(product === 'Home loan' ? median * 5 : median, 0.5));
    insertLoan.run(customerId, product, status, amount, addDays(start, random.between(0, days)));
  };

  const addComplaints = (start: string, days: number) => {
    const count = Math.floor((days / 365) * 0.5 + random.next());
    for (let i = 0; i < count; i++) {
      const openedOn = addDays(start, random.between(0, days));
      const category = random.weighted(COMPLAINTS);
      const channel = random.weighted([['Mobile app', 34], ['Phone', 32], ['Email', 20], ['In branch', 14]] as const);
      const repeats = category === 'Card dispute' && EVENTS.cardDisputes(openedOn) ? 2 : 1;
      for (let j = 0; j < repeats; j++) {
        const resolvedOn = addDays(openedOn, random.between(1, category === 'Card dispute' ? 21 : 9));
        const open = resolvedOn > AS_OF;
        insertComplaint.run(customerId, category, channel, open ? 'Open' : 'Resolved', openedOn, open ? null : resolvedOn);
      }
    }
  };

  // Customers who joined before the period covered by the sample.
  for (let i = 0; i < 400 * scale; i++) {
    const segment = random.weighted([['Retail', 68], ['SME', 25], ['Corporate', 7]] as const);
    addCustomer(segment, random.weighted(branchWeights), addDays(FIRST_DAY, -random.between(1, 900)));
  }

  let applicationId = 0;
  const totalDays = daysBetween(FIRST_DAY, AS_OF);
  for (let day = 0; day <= totalDays; day++) {
    const submittedOn = addDays(FIRST_DAY, day);
    const progress = day / totalDays;
    const seasonal = submittedOn.slice(5, 7) === '08' ? 0.72 : submittedOn.slice(5, 7) === '03' ? 1.2 : 1;
    const expected = 4.8 * scale * (1 + 0.35 * progress) * seasonal;
    const count = Math.floor(expected) + (random.next() < expected % 1 ? 1 : 0);

    for (let i = 0; i < count; i++) {
      // SME grows much faster than the other segments.
      const segment = random.weighted([['Retail', 68], ['SME', 14 + 26 * progress], ['Corporate', 6]] as const);
      const branch = random.weighted(branchWeights);
      const channel = random.weighted(
        segment === 'Retail'
          ? ([['Mobile app', 48], ['Website', 24], ['In branch', 28]] as const)
          : ([['Relationship manager', 46], ['Website', 22], ['In branch', 32]] as const),
      );
      const [fastest, slowest] = SEGMENTS[segment].decisionDays;
      const digital = channel === 'Mobile app' || channel === 'Website';
      const decisionDays = Math.max(1, random.between(fastest, slowest) - (digital ? 1 : 0));
      const decidedOn = addDays(submittedOn, decisionDays);
      applicationId += 1;

      if (decidedOn > AS_OF) {
        insertApplication.run(applicationId, branch + 1, null, segment, channel, 'Pending', null, submittedOn, null);
        continue;
      }
      const identityProblem = BRANCHES[branch]![0] === 'Pune Camp' && EVENTS.puneIdentityChecks(submittedOn) && random.next() < 0.25;
      if (identityProblem || random.next() < SEGMENTS[segment].rejection + BRANCHES[branch]![3]) {
        const reason = identityProblem ? 'Identity check failed' : random.weighted<string>(REASONS[segment]);
        insertApplication.run(applicationId, branch + 1, null, segment, channel, 'Rejected', reason, submittedOn, decidedOn);
      } else {
        const id = addCustomer(segment, branch, decidedOn);
        insertApplication.run(applicationId, branch + 1, id, segment, channel, 'Approved', null, submittedOn, decidedOn);
      }
    }
  }
  db.exec('COMMIT');
  db.exec('ANALYZE');
}
