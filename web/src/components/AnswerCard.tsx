import { formatValue, type Answer, type CatalogueView, type ChartType, type QueryPlan } from '@analyst/shared';
import { lazy, Suspense, useRef, useState } from 'react';
import { api, messageOf } from '../lib/api.ts';
import { CHART_LABELS, chartOptions, chartTitle, seriesOf } from '../lib/chartOptions.ts';
import { drillDown } from '../lib/drillDown.ts';
import { answerCsv, answerText, copyChart, downloadCsv, downloadPng, downloadSvg, type ChartImage } from '../lib/exportAnswer.ts';
import { EvidencePanel } from './EvidencePanel.tsx';
import { ExplainPanel } from './ExplainPanel.tsx';
import { PlanEditor } from './PlanEditor.tsx';
import { ResultTable } from './ResultTable.tsx';

// The charting library is most of the app's size, so it loads with the first chart and not with the page.
const ResultChart = lazy(() => import('./ResultChart.tsx').then((module) => ({ default: module.ResultChart })));

interface Props {
  answer: Answer;
  catalogue: CatalogueView;
  /** On the board: a saved title and chart, without editing controls. */
  pinned?: { title: string; chart: ChartType; onRemove: () => void };
  updating?: boolean;
  updateError?: string | null;
  onAdjust?: (plan: QueryPlan) => void;
}

type View = 'result' | 'table' | 'explain' | 'evidence';

export function AnswerCard({ answer, catalogue, pinned, updating = false, updateError, onAdjust }: Props) {
  const [view, setView] = useState<View>('result');
  const [chosen, setChosen] = useState<ChartType | null>(pinned?.chart ?? null);
  const [showForecast, setShowForecast] = useState(false);
  const [message, setMessage] = useState('');
  const [trail, setTrail] = useState<QueryPlan[]>([]);
  const container = useRef<HTMLDivElement>(null);
  const messageTimer = useRef<number>(undefined);

  const options = chartOptions(answer);
  const type = chosen && options.includes(chosen) ? chosen : options[0]!;
  const isChart = type !== 'table' && type !== 'kpi';
  const shown = (view === 'result' && type === 'table') || (view === 'explain' && !answer.canExplain) ? 'table' : view;
  const series = seriesOf(answer, catalogue);
  const legend = series.flatMap(({ name, color }) => (name === null ? [] : [{ name, color }]));
  const title = chartTitle(answer);
  const first = answer.rows[0];
  const canDrill = !!onAdjust && !updating && !!first && drillDown(answer.plan, catalogue, first.label, first.series) !== null;
  const select = canDrill ? (label: string, part: string | null) => {
    const next = drillDown(answer.plan, catalogue, label, part);
    if (!next) return;
    setTrail([...trail, answer.plan]);
    onAdjust(next);
  } : undefined;
  const goBack = () => {
    onAdjust?.(trail.at(-1)!);
    setTrail(trail.slice(0, -1));
  };
  const tabs: [View, string][] = [
    ...(type === 'table' ? [] : [['result', isChart ? 'Chart' : 'Figure'] as [View, string]]),
    ['table', 'Table'],
    ...(answer.canExplain ? [['explain', 'What changed'] as [View, string]] : []),
    ['evidence', 'How this was answered'],
  ];

  const report = async (action: () => Promise<string> | string, failure = 'Copying was blocked by the browser.') => {
    try {
      setMessage(await action());
    } catch (error) {
      setMessage(failure || messageOf(error));
    }
    window.clearTimeout(messageTimer.current); // Otherwise an earlier message's timer clears this one too soon.
    messageTimer.current = window.setTimeout(() => setMessage(''), 3_000);
  };
  const withChart = (use: (chart: ChartImage) => Promise<unknown> | unknown, success?: string) => report(async () => {
    const svg = container.current?.querySelector('svg');
    if (!svg) return 'Open the Chart tab first';
    const result = await use({ svg, title: pinned?.title ?? title, legend: type === 'heatmap' ? [] : legend });
    return success ?? String(result);
  }, 'The chart could not be saved.');
  const copyText = (text: string, success: string) => report(async () => {
    await navigator.clipboard.writeText(text);
    return success;
  });

  return (
    <article className="card" aria-busy={updating}>
      {pinned && <h2 className="pin-title">{pinned.title}</h2>}
      <p className="headline">{answer.headline}</p>
      {answer.finding && <p className="finding">{answer.finding}</p>}
      {answer.notes.map((note) => <p key={note} className="notice">{note}</p>)}
      {onAdjust && <PlanEditor plan={answer.plan} catalogue={catalogue} onChange={onAdjust} />}
      {updateError && <p className="notice notice-error" role="alert">{updateError}</p>}

      {trail.length > 0 && <p className="no-print"><button type="button" className="link" disabled={updating} onClick={goBack}>Back to the previous view</button></p>}
      <div className="tabs no-print">
        {tabs.map(([id, label]) => <button key={id} type="button" aria-pressed={shown === id} onClick={() => setView(id)}>{label}</button>)}
      </div>

      <div className={updating ? 'result is-updating' : 'result'}>
        {shown === 'result' && isChart && (
          <>
            <div className="chart-controls no-print">
              {options.length > 1 && (
                <div className="segmented" role="group" aria-label="Chart type">
                  {options.map((option) => <button key={option} type="button" aria-pressed={option === type} onClick={() => setChosen(option)}>{CHART_LABELS[option]}</button>)}
                </div>
              )}
              {answer.forecast && (type === 'line' || type === 'area') && (
                <label className="toggle"><input type="checkbox" checked={showForecast} onChange={(e) => setShowForecast(e.target.checked)} /> Show 3-month projection</label>
              )}
            </div>
            {legend.length > 0 && type !== 'heatmap' && (
              <ul className="legend">{legend.map(({ name, color }) => <li key={name}><i style={{ background: color }} />{name}</li>)}</ul>
            )}
            <div ref={container} className="chart">
              <Suspense fallback={null}><ResultChart answer={answer} type={type} series={series} showForecast={showForecast} onSelect={select} /></Suspense>
            </div>
            {select && ['bar', 'column', 'stacked_bar', 'stacked_column'].includes(type) && <p className="fineprint no-print">Select a bar to look deeper.</p>}
            {showForecast && answer.forecast && (type === 'line' || type === 'area') && (
              <p className="fineprint">
                The projection extends the straight-line trend, with an approximate 80% range. Tested on the last three known months, the same method missed by {answer.forecast.backtestErrorPct.toFixed(0)}% on average.
              </p>
            )}
          </>
        )}
        {shown === 'result' && type === 'kpi' && (
          <div className="kpi">
            <span>{answer.measureLabel}</span>
            <strong>{formatValue(answer.rows[0]!.value, answer.format, true)}</strong>
            {answer.previous !== null && <span>Previous period: {formatValue(answer.previous, answer.format, true)}</span>}
          </div>
        )}
        {shown === 'table' && (answer.rows.length ? <ResultTable answer={answer} onSelect={select} /> : <p className="empty">No rows. Try a longer period or remove a filter.</p>)}
        {shown === 'explain' && <ExplainPanel plan={answer.plan} />}
        {shown === 'evidence' && <EvidencePanel evidence={answer.evidence} />}
      </div>

      <footer className="actions no-print">
        {pinned ? (
          <button type="button" className="button" onClick={pinned.onRemove}>Remove from board</button>
        ) : (
          <button type="button" className="button" onClick={() => report(async () => {
            await api.pin(title, answer.plan, type);
            return 'Added to your board';
          }, '')}>Add to board</button>
        )}
        <Menu label="Copy" items={[
          ['Answer text', () => copyText(answerText(answer), 'Answer copied')],
          ['Data as CSV', () => copyText(answerCsv(answer), 'Data copied')],
          ...(isChart && shown === 'result' ? [['Chart image', () => withChart(copyChart)] as MenuItem] : []),
        ]} />
        <Menu label="Download" items={[
          ...(isChart && shown === 'result' ? [
            ['Chart as PNG', () => withChart(downloadPng, 'PNG downloaded')] as MenuItem,
            ['Chart as SVG', () => withChart(downloadSvg, 'SVG downloaded')] as MenuItem,
          ] : []),
          ['Data as CSV', () => report(() => { downloadCsv(answer, title); return 'CSV downloaded'; })],
        ]} />
        <span className="action-message" role="status">{message}</span>
      </footer>
    </article>
  );
}

type MenuItem = [label: string, action: () => void];

function Menu({ label, items }: { label: string; items: MenuItem[] }) {
  const details = useRef<HTMLDetailsElement>(null);
  const close = () => { if (details.current) details.current.open = false; };
  return (
    <details ref={details} className="menu" name="answer-menu"
      onKeyDown={(event) => { if (event.key === 'Escape') { close(); details.current?.querySelector('summary')?.focus(); } }}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) close(); }}>
      <summary className="button">{label}</summary>
      {/* Safari does not focus a clicked button, so without this the menu loses focus and closes before the click lands. */}
      <div onMouseDown={(event) => event.preventDefault()}>{items.map(([name, action]) => <button key={name} type="button" onClick={() => { close(); action(); }}>{name}</button>)}</div>
    </details>
  );
}
