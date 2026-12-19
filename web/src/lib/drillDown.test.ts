import type { CatalogueView, QueryPlan } from '@analyst/shared';
import { describe, expect, it } from 'vitest';
import { drillDown } from './drillDown.ts';

const dimension = (id: string, values: string[]) => ({ id, label: id, values });
const catalogue = {
  datasets: [{
    id: 'applications',
    dimensions: [
      dimension('month', []), dimension('branch', ['Pune Camp', 'Delhi']), dimension('segment', ['Retail', 'SME']),
      dimension('channel', ['Online']), dimension('customer', []),
    ],
  }],
} as unknown as CatalogueView;
const plan: QueryPlan = {
  dataset: 'applications', measure: 'rejection_rate', dimensions: ['branch'],
  filters: [{ dimension: 'branch', values: ['Pune Camp', 'Delhi'] }], dateRange: 'last_6_months', order: 'desc', limit: 1,
};

describe('drill-down', () => {
  it('narrows to the clicked bar and splits it by the next grouping', () => {
    expect(drillDown(plan, catalogue, 'Pune Camp', null)).toEqual({
      ...plan, dimensions: ['segment'], filters: [{ dimension: 'branch', values: ['Pune Camp'] }], limit: null,
    });
  });

  it('keeps both parts of a grouped bar', () => {
    expect(drillDown({ ...plan, dimensions: ['branch', 'segment'] }, catalogue, 'Delhi', 'SME')).toMatchObject({
      dimensions: ['channel'], filters: [{ dimension: 'branch', values: ['Delhi'] }, { dimension: 'segment', values: ['SME'] }],
    });
  });

  it('offers nothing for months, customers, or when every grouping is used', () => {
    expect(drillDown({ ...plan, dimensions: ['month'] }, catalogue, '2026-11', null)).toBeNull();
    expect(drillDown({ ...plan, dimensions: ['customer'] }, catalogue, 'O••••• (CU-00665)', null)).toBeNull();
    const used: QueryPlan['filters'] = [{ dimension: 'branch', values: ['Delhi'] }, { dimension: 'segment', values: ['SME'] }];
    expect(drillDown({ ...plan, dimensions: ['channel'], filters: used }, catalogue, 'Online', null)).toBeNull();
  });
});
