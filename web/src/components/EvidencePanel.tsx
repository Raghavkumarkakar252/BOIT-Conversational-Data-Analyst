import type { Evidence } from '@analyst/shared';

const PLANNERS = { claude: 'Claude', rules: 'Built-in rules', edited: 'Your edits, no AI used' } as const;
const SYMBOLS = { pass: '✓', info: 'i', fail: '!' } as const;
const STATUS_WORDS = { pass: 'Passed', info: 'Note', fail: 'Failed' } as const;

export function EvidencePanel({ evidence }: { evidence: Evidence }) {
  return (
    <div className="evidence">
      <dl>
        <div><dt>Dataset</dt><dd>{evidence.dataset}</dd></div>
        <div><dt>Definition</dt><dd>{evidence.definition}</dd></div>
        <div><dt>Period</dt><dd>{evidence.period}</dd></div>
        <div><dt>Question read by</dt><dd>{PLANNERS[evidence.planner]}</dd></div>
        <div><dt>Result</dt><dd>{evidence.rowCount} {evidence.rowCount === 1 ? 'row' : 'rows'}, {evidence.cached ? 'reused from memory' : `query took ${evidence.queryMs.toFixed(1)} ms`}</dd></div>
      </dl>
      <ul className="checks">
        {evidence.checks.map((check) => (
          <li key={check.name}>
            <span className={`check check-${check.status}`} role="img" aria-label={STATUS_WORDS[check.status]}>{SYMBOLS[check.status]}</span>
            <strong>{check.name}</strong> {check.detail}
          </li>
        ))}
      </ul>
      <h4>SQL that ran</h4>
      <pre tabIndex={0}>{evidence.sql}</pre>
      <p className="fineprint">Bound parameters: <code>{JSON.stringify(evidence.params)}</code></p>
      <div>
        <h4>How the database found the rows</h4>
        <ul className="access">{evidence.access.map((step, i) => <li key={i}><code>{step}</code></li>)}</ul>
      </div>
    </div>
  );
}
