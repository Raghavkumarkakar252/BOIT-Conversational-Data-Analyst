import { describe, expect, it } from 'vitest';
import { explainChange } from '../src/answer/explain.ts';
import { answerPlan } from '../src/answer/answerPlan.ts';
import { resolveRange } from '../src/catalogue/dateRanges.ts';
import { compileQuery } from '../src/query/compile.ts';
import { validatePlan } from '../src/query/validatePlan.ts';
import { db, plan, values } from './fixtures.ts';

const run = (changes: Parameters<typeof plan>[0], role: 'analyst' | 'manager' = 'analyst') =>
  answerPlan(db, validatePlan(plan(changes), values), role);

describe('plan validation', () => {
  it('rejects SQL smuggled in as a filter value', () => {
    const attack = plan({ filters: [{ dimension: 'segment', values: ["Retail'; DROP TABLE customers; --"] }] });
    expect(() => validatePlan(attack, values)).toThrow(/not a known value/);
  });

  it('rejects unknown fields, extra keys and measures from another dataset', () => {
    expect(() => validatePlan({ ...plan(), measure: 'password' }, values)).toThrow();
    expect(() => validatePlan({ ...plan(), sql: 'SELECT 1' }, values)).toThrow();
    expect(() => validatePlan(plan({ measure: 'transaction_value' }), values)).toThrow(/not available/);
  });

  it('does not allow filtering by customer, so nobody can look a person up', () => {
    const lookup = plan({ dataset: 'transactions', measure: 'transaction_value', filters: [{ dimension: 'customer', values: ['Priya'] }] });
    expect(() => validatePlan(lookup, values)).toThrow(/cannot be filtered/);
  });

  it('corrects the case of filter values and puts time first', () => {
    const tidy = validatePlan(plan({ dimensions: ['segment', 'month'], filters: [{ dimension: 'segment', values: ['sme'] }] }), values);
    expect(tidy.filters[0]!.values).toEqual(['SME']);
    expect(tidy.dimensions).toEqual(['month', 'segment']);
  });
});

describe('SQL builder', () => {
  it('passes user values as parameters and never places them in the SQL', () => {
    const query = compileQuery(plan({ dimensions: ['branch'], filters: [{ dimension: 'segment', values: ['SME'] }] }), 'analyst', resolveRange('last_12_months'));
    expect(query.sql).not.toContain('SME');
    expect(query.params).toEqual(['2025-12-01', '2026-12-01', 'SME', 501]);
  });

  it('runs on a connection that refuses writes, other tables and settings changes', () => {
    for (const sql of ['DELETE FROM customers', 'DROP TABLE customers', 'SELECT * FROM sqlite_master', "ATTACH 'x.db' AS x", 'PRAGMA query_only = OFF']) {
      expect(() => db.prepare(sql).all(), sql).toThrow(/not authorized|prohibited/);
    }
  });
});

describe('answers', () => {
  it('calculates rejection rate from decided applications only', () => {
    const counts = db.prepare(`SELECT SUM(status = 'Rejected') r, SUM(status = 'Approved') a, SUM(status = 'Pending') p
      FROM onboarding_applications WHERE submitted_on >= '2025-12-01'`).get() as { r: number; a: number; p: number };
    expect(counts.p).toBeGreaterThan(0);
    expect(run({ measure: 'rejection_rate' }).rows[0]!.value).toBeCloseTo((100 * counts.r) / (counts.r + counts.a), 8);
  });

  it('reconciles grouped counts with a separate total, including rejection reasons', () => {
    for (const dimensions of [['segment'], ['month', 'channel'], ['rejection_reason']] as const) {
      const totals = run({ dimensions: [...dimensions] }).evidence.checks.find((check) => check.name === 'Totals');
      expect(totals?.status).toBe('pass');
    }
  });

  it('warns when a rate rests on few cases, and stays quiet when it does not', () => {
    const few = run({ dataset: 'transactions', measure: 'failure_rate', dimensions: ['customer'], limit: 5 });
    expect(few.rows.every((row) => row.cases! > 0 && row.cases! < 30)).toBe(true);
    expect(few.notes.join()).toContain('fewer than 30 cases');

    const many = run({ measure: 'rejection_rate', dimensions: ['segment'] });
    expect(many.rows.every((row) => row.cases! >= 30)).toBe(true);
    expect(many.notes).toEqual([]);
    expect(run({ dataset: 'transactions', measure: 'transaction_count', dimensions: ['customer'], order: 'asc', limit: 5 }).notes).toEqual([]); // A count is exact, however small.
  });

  it('masks customer names for analysts and shows them to managers', () => {
    const top = { dataset: 'transactions', measure: 'transaction_value', dimensions: ['customer'], limit: 5 } as const;
    const request = { ...top, dimensions: [...top.dimensions] };
    const masked = run(request);
    const full = run(request, 'manager');
    expect(masked.rows).toHaveLength(5);
    expect(masked.rows.every((row) => /^.•+ \(CU-\d{5}\)$/.test(row.label))).toBe(true);
    expect(JSON.stringify(masked)).not.toContain(full.rows[0]!.label.split(' (')[0]);
    expect(masked.rows.map((row) => row.value)).toEqual(full.rows.map((row) => row.value));
  });

  it('splits a change into contributions that add up to the whole, for rates as well as counts', () => {
    for (const measure of ['rejection_rate', 'application_count'] as const) {
      const explanation = explainChange(db, plan({ measure, dateRange: 'last_3_months' }));
      const { contribution } = explanation.drivers[0]!;
      expect(Math.abs(contribution)).toBeGreaterThan(0);
      const { dimension } = explanation.drivers[0]!;
      // Narrowing to one grouping must reproduce the full change.
      const all = explainChange(db, plan({ measure, dateRange: 'last_3_months' }), { only: dimension, limit: 100 });
      const sum = all.drivers.reduce((total, driver) => total + driver.contribution, 0);
      expect(sum).toBeCloseTo(all.current - all.previous, 6);
    }
  });

  it('answers the heaviest questions from an index, without joining tables it does not need', () => {
    const { evidence } = run({ dataset: 'transactions', measure: 'transaction_value', dimensions: ['month', 'segment'] });
    expect(evidence.sql).not.toContain('JOIN');
    expect(evidence.access.join()).toContain('COVERING INDEX idx_transactions_facts');
  });

  it('chooses a presentation that suits the result', () => {
    expect(run({}).visualization).toBe('kpi');
    expect(run({ dimensions: ['segment'] }).visualization).toBe('bar');
    expect(run({ dimensions: ['month', 'segment'] }).visualization).toBe('line');
    expect(run({ dimensions: ['month', 'branch'] }).visualization).toBe('table');
  });
});
