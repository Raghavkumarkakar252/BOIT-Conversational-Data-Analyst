import { formatLabel, formatValue, type Answer } from '@analyst/shared';
import { INK, RAMP } from '../lib/chartColors.ts';

const CELL_HEIGHT = 40;
const LABEL_WIDTH = 168;
const HEADER = 30;
const WIDTH = 780;

/** Compares two groupings at once. Darker means higher; every cell also shows its number. */
export function Heatmap({ answer }: { answer: Answer }) {
  const labels = [...new Set(answer.rows.map((row) => row.label))];
  const series = [...new Set(answer.rows.map((row) => row.series!))];
  const isTime = answer.visualization === 'line';
  const [rows, columns] = isTime ? [series, labels] : [labels, series];
  const values = new Map(answer.rows.map((row) => [isTime ? `${row.series}|${row.label}` : `${row.label}|${row.series}`, row.value]));
  const all = answer.rows.map((row) => row.value);
  const low = Math.min(...all);
  const span = Math.max(...all) - low || 1;
  const cellWidth = (WIDTH - LABEL_WIDTH) / columns.length;

  return (
    <div className="table-scroll">
      <svg viewBox={`0 0 ${WIDTH} ${HEADER + rows.length * CELL_HEIGHT}`} style={{ width: '100%', minWidth: 640, display: 'block' }} role="img" aria-label={`Heatmap of ${answer.measureLabel}. The Table tab lists every value.`}>
        {columns.map((column, i) => (
          <text key={column} x={LABEL_WIDTH + (i + 0.5) * cellWidth} y={18} textAnchor="middle" fontSize={columns.length > 8 ? 10 : 12} fill={INK}>{formatLabel(column)}</text>
        ))}
        {rows.map((row, r) => (
          <g key={row}>
            <text x={LABEL_WIDTH - 10} y={HEADER + (r + 0.5) * CELL_HEIGHT} textAnchor="end" dominantBaseline="central" fontSize={13} fill={INK}>{formatLabel(row)}</text>
            {columns.map((column, c) => {
              const value = values.get(`${row}|${column}`);
              const step = value === undefined ? 0 : Math.min(RAMP.length - 1, Math.floor(((value - low) / span) * RAMP.length));
              return (
                <g key={column}>
                  <rect x={LABEL_WIDTH + c * cellWidth + 1} y={HEADER + r * CELL_HEIGHT + 1} width={cellWidth - 2} height={CELL_HEIGHT - 2} rx={4} fill={value === undefined ? '#f3f5f7' : RAMP[step]}>
                    <title>{`${formatLabel(row)}, ${formatLabel(column)}: ${value === undefined ? 'no data' : formatValue(value, answer.format)}`}</title>
                  </rect>
                  {value !== undefined && (
                    <text x={LABEL_WIDTH + (c + 0.5) * cellWidth} y={HEADER + (r + 0.5) * CELL_HEIGHT} textAnchor="middle" dominantBaseline="central" fontSize={columns.length > 8 ? 10 : 12} fill={step >= 4 ? '#fff' : INK} pointerEvents="none">
                      {formatValue(value, answer.format, true)}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        ))}
      </svg>
    </div>
  );
}
