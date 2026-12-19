import { formatLabel, type CatalogueView } from '@analyst/shared';
import { Options } from './Options.tsx';

interface Props {
  catalogue: CatalogueView;
  onAsk: (question: string) => void;
}

/** Plain-language question that leads to the same plan as a briefing item. */
const questionFor = (item: CatalogueView['briefing']['items'][number], catalogue: CatalogueView) => {
  const measure = catalogue.datasets.find((d) => d.id === item.plan.dataset)!.measures.find((m) => m.id === item.plan.measure)!;
  return `Monthly ${measure.label.toLowerCase()} for ${item.plan.filters[0]!.values[0]}`;
};

export function Welcome({ catalogue, onAsk }: Props) {
  const { briefing, rowCounts } = catalogue;
  return (
    <div className="welcome">
      <h1>Ask the bank's data a question</h1>
      <Options options={catalogue.examples} onAsk={onAsk} />

      {briefing.items.length > 0 && (
        <section aria-labelledby="briefing-title">
          <h2 id="briefing-title">Worth a look in {formatLabel(briefing.month)}</h2>
          <p className="muted">Checked {briefing.seriesChecked} monthly trends for anything far from its usual path.</p>
          <ul className="briefing">
            {briefing.items.map((item) => (
              <li key={item.title}>
                <button type="button" onClick={() => onAsk(questionFor(item, catalogue))}>
                  <Sparkline values={item.trend} />
                  <span><strong>{item.title}</strong>{item.detail}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="data-title">
        <h2 id="data-title">What you can ask about</h2>
        <dl className="datasets">
          {catalogue.datasets.map((dataset) => (
            <div key={dataset.id}><dt>{dataset.label}</dt><dd>{dataset.measures.map((measure) => measure.label).join(', ')}</dd></div>
          ))}
        </dl>
      </section>
      <p className="fineprint">
        Synthetic data: {rowCounts.reduce((sum, table) => sum + table.rows, 0).toLocaleString('en-IN')} rows in {rowCounts.length} tables, up to {formatLabel(catalogue.asOf.slice(0, 7))}.{' '}
        {catalogue.aiEnabled ? 'Questions are interpreted by Claude, with built-in rules as backup.' : 'Questions are interpreted by built-in rules because no AI key is set.'}
      </p>
    </div>
  );
}

function Sparkline({ values }: { values: number[] }) {
  const max = Math.max(...values);
  const point = (value: number, i: number) => [4 + (i / (values.length - 1)) * 88, 36 - (value / max) * 30] as const;
  const [x, y] = point(values.at(-1)!, values.length - 1);
  return (
    <svg className="sparkline" viewBox="0 0 96 40" width={96} height={40} aria-hidden="true">
      <polyline points={values.map((v, i) => point(v, i).join()).join(' ')} fill="none" stroke="#9aa6b1" strokeWidth={2} strokeLinejoin="round" />
      <circle cx={x} cy={y} r={4} fill="#257de0" />
    </svg>
  );
}
