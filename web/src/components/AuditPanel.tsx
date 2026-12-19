import type { AuditView } from '@analyst/shared';
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.ts';

const OUTCOMES: Record<string, string> = { answered: 'Answered', clarify: 'Asked to clarify', unsupported: 'Declined' };

export function AuditPanel({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [view, setView] = useState<AuditView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    dialog.current?.showModal();
    api.audit().then(setView, (reason: Error) => setError(reason.message));
  }, []);

  return (
    <dialog ref={dialog} className="audit" onClose={onClose} aria-labelledby="audit-title">
      <header>
        <h2 id="audit-title">Audit log</h2>
        <button type="button" className="button" onClick={() => dialog.current?.close()}>Close</button>
      </header>
      {error && <p className="notice notice-error" role="alert">{error}</p>}
      {view && (
        <>
          <p className={view.intact ? 'notice notice-good' : 'notice notice-error'}>
            {view.intact ? '✓ Records are intact. Entries cannot be edited or deleted, and each carries the hash of the one before it.' : '! A record has been changed or removed.'}
          </p>
          {view.entries.length === 0 ? <p className="empty">Nothing yet. Your questions will be listed here.</p> : (
            <div className="table-scroll" tabIndex={0} role="region" aria-label="Audit entries">
              <table>
                <thead><tr><th>Time</th><th>Request</th><th>Outcome</th><th className="numeric">Rows</th><th>Hash</th></tr></thead>
                <tbody>
                  {view.entries.map((entry) => (
                    <tr key={entry.seq}>
                      <td>{new Date(entry.at).toLocaleTimeString()}</td>
                      <td>{entry.action}</td>
                      <td>{OUTCOMES[entry.outcome] ?? entry.outcome}</td>
                      <td className="numeric">{entry.rowCount ?? ''}</td>
                      <td><code>{entry.hash}</code></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </dialog>
  );
}
