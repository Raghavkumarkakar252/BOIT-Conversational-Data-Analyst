import { formatValue, type ChangeExplanation, type QueryPlan } from '@analyst/shared';
import { useEffect, useState } from 'react';
import { api, messageOf } from '../lib/api.ts';

/** Shows which groups drove a change since the previous period. */
export function ExplainPanel({ plan }: { plan: QueryPlan }) {
  const [explanation, setExplanation] = useState<ChangeExplanation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const key = JSON.stringify(plan);

  useEffect(() => {
    let current = true;
    setExplanation(null);
    setError(null);
    api.explain(JSON.parse(key) as QueryPlan).then(
      (result) => current && setExplanation(result),
      (reason) => current && setError(messageOf(reason)),
    );
    return () => { current = false; };
  }, [key]);

  if (error) return <p className="notice notice-error" role="alert">{error}</p>;
  if (!explanation) return <p className="empty" role="status">Comparing every group with the period before</p>;

  const { drivers, format } = explanation;
  const largest = Math.max(...drivers.map((driver) => Math.abs(driver.contribution)), Number.EPSILON);
  const signed = (value: number) => {
    const size = format === 'percent' ? `${Math.abs(value).toFixed(1)} points` : formatValue(Math.abs(value), format, true);
    return `${value < 0 ? '−' : '+'}${size}`;
  };
  return (
    <div className="explain">
      <p><strong>{explanation.headline}</strong></p>
      {explanation.finding && <p>{explanation.finding}</p>}
      <div className="table-scroll" tabIndex={0} role="region" aria-label="What drove the change">
        <table>
          <thead><tr><th>Group</th><th className="numeric">Before</th><th className="numeric">Now</th><th>Effect on the overall figure</th></tr></thead>
          <tbody>
            {drivers.map((driver) => (
              <tr key={`${driver.dimension}|${driver.value}`}>
                <td>{driver.value} <span className="muted">{driver.dimensionLabel.toLowerCase()}</span></td>
                <td className="numeric">{formatValue(driver.previous, format, true)}</td>
                <td className="numeric">{formatValue(driver.current, format, true)}</td>
                <td>
                  <span className="effect">
                    <i className={driver.contribution < 0 ? 'effect-down' : 'effect-up'} style={{ width: `${(Math.abs(driver.contribution) / largest) * 110}px` }} />
                    {signed(driver.contribution)}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="fineprint">
        Ranked by how far each group moved beyond what its size would explain. Branches, channels and other groupings are different views of the same change, so they overlap. This shows where a change happened, not why.
      </p>
    </div>
  );
}
