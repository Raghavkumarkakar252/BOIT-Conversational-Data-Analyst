import { formatLabel, formatValue, type Answer, type ChartType } from '@analyst/shared';
import {
  Area, Bar, CartesianGrid, Cell, ComposedChart, LabelList, Line, Pie, PieChart, ReferenceLine, ResponsiveContainer, Tooltip, Treemap, XAxis, YAxis,
} from 'recharts';
import { GRID, INK, MUTED, SERIES_COLORS } from '../lib/chartColors.ts';
import type { Series } from '../lib/chartOptions.ts';
import { Heatmap } from './Heatmap.tsx';

interface Props {
  answer: Answer;
  type: ChartType;
  series: Series[];
  showForecast: boolean;
  onSelect?: (label: string, series: string | null) => void;
}

type Point = { label: string; range?: [number, number] } & Record<string, unknown>;
const SINGLE = 'value';
const PROJECTION = 'projection';

function toPoints(answer: Answer, showForecast: boolean): Point[] {
  const points = new Map<string, Point>();
  for (const row of answer.rows) {
    const point = points.get(row.label) ?? { label: row.label };
    point[row.series ?? SINGLE] = row.value;
    points.set(row.label, point);
  }
  const list = [...points.values()];
  if (showForecast && answer.forecast) {
    const last = list.at(-1)!;
    last[PROJECTION] = last[SINGLE]; // Joins the dashed line to the solid one.
    for (const { label, value, low, high } of answer.forecast.points) list.push({ label, [PROJECTION]: value, range: [low, high] });
  }
  return list;
}

const axisText = { fontSize: 12, fill: MUTED };
const tooltipStyle = { borderRadius: 8, border: `1px solid ${GRID}`, fontSize: 13, color: INK };

export function ResultChart({ answer, type, series, showForecast, onSelect }: Props) {
  const full = (value: unknown) => (Array.isArray(value) ? value.map((v) => formatValue(Number(v), answer.format, true)).join(' to ') : formatValue(Number(value), answer.format));
  const compact = (value: unknown) => formatValue(Number(value), answer.format, true);
  const nameOf = (key: unknown) => ({ [SINGLE]: answer.measureLabel, [PROJECTION]: 'Projection', range: 'Likely range' })[String(key)] ?? String(key);

  if (type === 'heatmap') return <Heatmap answer={answer} />;
  if (type === 'donut' || type === 'treemap') return <ShareChart answer={answer} type={type} full={full} compact={compact} />;

  const points = toPoints(answer, showForecast && type !== 'column');
  const stacked = type === 'stacked_bar' || type === 'stacked_column' || (type === 'area' && series.length > 1);
  const horizontal = type === 'bar' || type === 'stacked_bar';
  const isLineLike = type === 'line' || type === 'area';
  const isRate = !answer.additive;
  const tooltip = (
    <Tooltip
      cursor={isLineLike ? { stroke: MUTED, strokeWidth: 1 } : { fill: '#f1f4f6' }}
      formatter={(value, key) => [full(value), nameOf(key)]}
      labelFormatter={(label) => formatLabel(String(label))}
      contentStyle={tooltipStyle}
      itemStyle={{ color: INK }}
    />
  );
  const bars = series.map(({ name, color }, index) => {
    const size = stacked ? 22 : series.length > 1 ? 14 : 20;
    const isEnd = !stacked || index === series.length - 1;
    const labelled = !stacked && (horizontal || points.length <= 12) && series.length * points.length <= 40;
    return (
      <Bar key={name ?? SINGLE} dataKey={name ?? SINGLE} fill={color} stackId={stacked ? 'all' : undefined} maxBarSize={size} isAnimationActive={false}
        cursor={onSelect ? 'pointer' : undefined} onClick={onSelect && ((bar) => onSelect(String(bar.payload?.label), name))}
        stroke={stacked ? '#fff' : undefined} strokeWidth={stacked ? 1 : 0} radius={!isEnd ? 0 : horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]}>
        {labelled && <LabelList dataKey={name ?? SINGLE} position={horizontal ? 'right' : 'top'} formatter={compact} style={{ fill: INK, fontSize: horizontal ? 12 : 11 }} />}
      </Bar>
    );
  });
  const average = isRate && series.length === 1 && !isLineLike && answer.overall !== null;

  if (horizontal) {
    const rowHeight = stacked ? 38 : series.length * 16 + 22;
    return (
      <ResponsiveContainer width="100%" height={Math.max(120, points.length * rowHeight + (average ? 24 : 8))}>
        <ComposedChart data={points} layout="vertical" barGap={2} margin={{ top: average ? 20 : 4, right: 84, bottom: 0, left: 4 }}>
          <XAxis type="number" hide domain={[0, 'auto']} />
          <YAxis type="category" dataKey="label" tickFormatter={formatLabel} tick={{ ...axisText, fill: INK, fontSize: 13 }} tickLine={false} axisLine={{ stroke: GRID }} width={168} interval={0} />
          {tooltip}
          {bars}
          {average && <ReferenceLine x={answer.overall!} stroke={MUTED} strokeWidth={1.5} strokeDasharray="6 4" label={{ value: `Overall ${compact(answer.overall)}`, position: 'top', fill: MUTED, fontSize: 12 }} />}
        </ComposedChart>
      </ResponsiveContainer>
    );
  }

  const wordy = !isLineLike && points.some((point) => formatLabel(point.label).length > 12) && points.length > 6;
  return (
    <ResponsiveContainer width="100%" height={wordy ? 380 : 310}>
      <ComposedChart data={points} barGap={2} margin={{ top: 20, right: 24, bottom: 4, left: 4 }}>
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis dataKey="label" tickFormatter={formatLabel} tick={axisText} tickLine={false} axisLine={{ stroke: GRID }} minTickGap={wordy ? 0 : 20}
          {...(wordy ? { angle: -35, textAnchor: 'end' as const, height: 96, interval: 0 } : {})} />
        <YAxis tickFormatter={compact} tick={axisText} tickLine={false} axisLine={false} width={80} domain={[0, 'auto']} />
        {tooltip}
        {!isLineLike && bars}
        {type === 'area' && series.map(({ name, color }) => (
          <Area key={name ?? SINGLE} type="linear" dataKey={name ?? SINGLE} stackId={stacked ? 'all' : undefined} stroke={stacked ? '#fff' : color} strokeWidth={2}
            fill={color} fillOpacity={stacked ? 0.85 : 0.12} isAnimationActive={false} />
        ))}
        {showForecast && isLineLike && answer.forecast && <Area type="linear" dataKey="range" stroke="none" fill={MUTED} fillOpacity={0.14} isAnimationActive={false} activeDot={false} />}
        {type === 'line' && series.map(({ name, color }) => (
          <Line key={name ?? SINGLE} type="linear" dataKey={name ?? SINGLE} stroke={color} strokeWidth={2} strokeLinecap="round" dot={false}
            activeDot={{ r: 5, stroke: '#fff', strokeWidth: 2 }} isAnimationActive={false} />
        ))}
        {showForecast && isLineLike && answer.forecast && <Line type="linear" dataKey={PROJECTION} stroke={MUTED} strokeWidth={2} strokeDasharray="6 4" dot={false} isAnimationActive={false} />}
        {average && <ReferenceLine y={answer.overall!} stroke={MUTED} strokeWidth={1.5} strokeDasharray="6 4" label={{ value: `Overall ${compact(answer.overall)}`, position: 'insideTopRight', fill: MUTED, fontSize: 12 }} />}
      </ComposedChart>
    </ResponsiveContainer>
  );
}

interface ShareProps {
  answer: Answer;
  type: 'donut' | 'treemap';
  full: (value: unknown) => string;
  compact: (value: unknown) => string;
}

/** Parts of a whole. Each part is named on the chart itself, so colour is never the only clue. */
function ShareChart({ answer, type, full, compact }: ShareProps) {
  const total = answer.rows.reduce((sum, row) => sum + row.value, 0);
  const share = (value: number) => `${((value / total) * 100).toFixed(0)}%`;
  const data = answer.rows.map((row) => ({ name: formatLabel(row.label), value: row.value }));
  const tooltip = <Tooltip formatter={(value, name) => [`${full(value)} (${share(Number(value))})`, name]} contentStyle={tooltipStyle} itemStyle={{ color: INK }} />;

  if (type === 'donut') {
    return (
      <ResponsiveContainer width="100%" height={320}>
        <PieChart>
          <Pie data={data} dataKey="value" nameKey="name" innerRadius={68} outerRadius={108} stroke="#fff" strokeWidth={2} isAnimationActive={false} startAngle={90} endAngle={-270}
            labelLine={{ stroke: MUTED }}
            label={({ x, y, textAnchor, name, value }) => <text x={x} y={y} textAnchor={textAnchor} dominantBaseline="central" fill={INK} fontSize={13}>{`${name} ${share(Number(value))}`}</text>}>
            {data.map((item, index) => <Cell key={item.name} fill={SERIES_COLORS[index]!} />)}
          </Pie>
          <text x="50%" y="48%" textAnchor="middle" fill={INK} fontSize={20} fontWeight={600}>{compact(total)}</text>
          <text x="50%" y="55%" textAnchor="middle" fill={MUTED} fontSize={12}>Total</text>
          {tooltip}
        </PieChart>
      </ResponsiveContainer>
    );
  }
  return (
    <ResponsiveContainer width="100%" height={340}>
      <Treemap data={data} dataKey="value" nameKey="name" isAnimationActive={false}
        content={({ x, y, width, height, name, value }) => {
          const label = String(name ?? '');
          const fits = width > label.length * 7 + 14 && height > 46;
          return (
            <g>
              <rect x={x} y={y} width={width} height={height} rx={4} fill="#2370cd" stroke="#fff" strokeWidth={2} />
              {fits && <text x={x + 12} y={y + 22} fill="#fff" fontSize={13} fontWeight={600}>{label}</text>}
              {!fits && width > 40 && height > 24 && <text x={x + 8} y={y + 18} fill="#fff" fontSize={12}>{share(Number(value))}</text>}
              {fits && <text x={x + 12} y={y + 39} fill="#fff" fontSize={12}>{`${compact(value)} (${share(Number(value))})`}</text>}
            </g>
          );
        }}>
        {tooltip}
      </Treemap>
    </ResponsiveContainer>
  );
}
