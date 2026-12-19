import type { CatalogueView, Pin } from '@analyst/shared';
import { useEffect, useState } from 'react';
import { api, messageOf } from '../lib/api.ts';
import { AnswerCard } from './AnswerCard.tsx';

/** Saved answers. Each one is re-run when the board opens, so figures are always current. */
export function Board({ catalogue }: { catalogue: CatalogueView }) {
  const [pins, setPins] = useState<Pin[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.pins().then(setPins, (reason) => setError(messageOf(reason)));
  }, []);

  const remove = async (id: string) => {
    try {
      await api.unpin(id);
      setPins((all) => all?.filter((pin) => pin.id !== id) ?? null);
    } catch (reason) {
      setError(messageOf(reason));
    }
  };

  return (
    <div className="board">
      <header>
        <h1>Your board</h1>
        {pins !== null && pins.length > 0 && <button type="button" className="button no-print" onClick={() => window.print()}>Print or save as PDF</button>}
      </header>
      {error && <p className="notice notice-error" role="alert">{error}</p>}
      {pins === null && !error && <div className="card skeleton"><span className="visually-hidden">Loading your board</span><i /><i /><i /></div>}
      {pins?.length === 0 && <p className="empty">Nothing here yet. Use "Add to board" under any answer to keep it.</p>}
      <div className="board-grid">
        {pins?.map((pin) => <AnswerCard key={pin.id} answer={pin.answer} catalogue={catalogue} pinned={{ title: pin.title, chart: pin.chart, onRemove: () => void remove(pin.id) }} />)}
      </div>
    </div>
  );
}
