import { formatLabel, formatValue, type Answer } from '@analyst/shared';

export function ResultTable({ answer }: { answer: Answer }) {
  const hasSeries = answer.columns.length === 3;
  const hasLabel = answer.columns.length > 1;
  return (
    <div className="table-scroll" tabIndex={0} role="region" aria-label="Result table">
      <table>
        <thead>
          <tr>{answer.columns.map((column, i) => <th key={column} className={i === answer.columns.length - 1 ? 'numeric' : undefined}>{column}</th>)}</tr>
        </thead>
        <tbody>
          {answer.rows.map((row) => (
            <tr key={`${row.label}|${row.series}`}>
              {hasLabel && <td>{formatLabel(row.label)}</td>}
              {hasSeries && <td>{row.series}</td>}
              <td className="numeric">{formatValue(row.value, answer.format)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
