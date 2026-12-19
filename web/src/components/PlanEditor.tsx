import type { CatalogueView, DatePreset, DimensionId, MeasureId, QueryPlan } from '@analyst/shared';

interface Props {
  plan: QueryPlan;
  catalogue: CatalogueView;
  onChange: (plan: QueryPlan) => void;
}

/** Shows how the question was understood. Each part can be corrected without asking again. */
export function PlanEditor({ plan, catalogue, onChange }: Props) {
  const dataset = catalogue.datasets.find((candidate) => candidate.id === plan.dataset)!;
  const [first, second] = plan.dimensions;
  const filterable = dataset.dimensions.filter((d) => d.values.length > 0);

  const setDimension = (index: 0 | 1, id: string) => {
    const next: (DimensionId | undefined)[] = [first, second];
    next[index] = (id || undefined) as DimensionId | undefined;
    onChange({ ...plan, dimensions: next.filter((d) => d !== undefined), limit: null });
  };
  const setFilter = (dimension: DimensionId, values: string[]) => {
    const others = plan.filters.filter((filter) => filter.dimension !== dimension);
    onChange({ ...plan, filters: values.length ? [...others, { dimension, values }] : others });
  };

  return (
    <div className="plan" role="group" aria-label="How your question was understood">
      <label className="chip">
        <span>Measure</span>
        <select value={plan.measure} onChange={(e) => onChange({ ...plan, measure: e.target.value as MeasureId })}>
          {dataset.measures.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
      </label>
      <label className="chip">
        <span>By</span>
        <select value={first ?? ''} onChange={(e) => setDimension(0, e.target.value)}>
          <option value="">No grouping</option>
          {dataset.dimensions.filter((d) => d.id !== second).map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
        </select>
      </label>
      {first && first !== 'customer' && (
        <label className="chip">
          <span>Then</span>
          <select value={second ?? ''} onChange={(e) => setDimension(1, e.target.value)}>
            <option value="">None</option>
            {dataset.dimensions.filter((d) => d.id !== first && d.id !== 'customer').map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
          </select>
        </label>
      )}
      <label className="chip">
        <span>Period</span>
        <select value={plan.dateRange} onChange={(e) => onChange({ ...plan, dateRange: e.target.value as DatePreset })}>
          {catalogue.datePresets.map((preset) => <option key={preset.id} value={preset.id}>{preset.label}</option>)}
        </select>
      </label>
      {plan.filters.map((filter) => {
        const label = dataset.dimensions.find((d) => d.id === filter.dimension)?.label ?? filter.dimension;
        return filter.values.map((value) => (
          <span key={`${filter.dimension}:${value}`} className="chip chip-filter">
            <span>{label}</span> {value}
            <button type="button" aria-label={`Remove filter ${label} ${value}`} onClick={() => setFilter(filter.dimension, filter.values.filter((v) => v !== value))}>×</button>
          </span>
        ));
      })}
      <select
        className="chip chip-add"
        aria-label="Add a filter"
        value=""
        onChange={(e) => {
          const [dimension, value] = JSON.parse(e.target.value) as [DimensionId, string];
          setFilter(dimension, [...(plan.filters.find((f) => f.dimension === dimension)?.values ?? []), value]);
        }}
      >
        <option value="" disabled>Add filter</option>
        {filterable.map((dimension) => (
          <optgroup key={dimension.id} label={dimension.label}>
            {dimension.values
              .filter((value) => !plan.filters.some((f) => f.dimension === dimension.id && f.values.includes(value)))
              .map((value) => <option key={value} value={JSON.stringify([dimension.id, value])}>{value}</option>)}
          </optgroup>
        ))}
      </select>
    </div>
  );
}
