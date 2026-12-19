import type { CatalogueView } from '@analyst/shared';
import { useEffect, useRef } from 'react';
import { useConversation } from '../lib/useConversation.ts';
import { AnswerCard } from './AnswerCard.tsx';
import { Composer } from './Composer.tsx';
import { Options } from './Options.tsx';
import { Welcome } from './Welcome.tsx';

interface Props {
  catalogue: CatalogueView;
  conversationId: string | null;
  onSaved: (conversationId: string) => void;
}

export function Chat({ catalogue, conversationId, onSaved }: Props) {
  const { turns, opening, openError, ask, retry, adjust } = useConversation({ conversationId, onSaved });
  const lastTurn = useRef<HTMLElement>(null);
  const linkedQuestionAsked = useRef(false);

  // A link such as /?q=Compare+retail+and+SME opens with that question answered.
  useEffect(() => {
    const url = new URL(window.location.href);
    const question = url.searchParams.get('q')?.trim();
    if (!question || linkedQuestionAsked.current) return;
    linkedQuestionAsked.current = true;
    url.searchParams.delete('q');
    window.history.replaceState(null, '', url);
    ask(question.slice(0, 300));
  }, [ask]);

  useEffect(() => {
    lastTurn.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [turns.length, turns.at(-1)?.state.status]);

  const busy = turns.some((turn) => turn.state.status === 'loading');
  return (
    <>
      <div className="thread">
        {opening && <div className="card skeleton"><span className="visually-hidden">Opening the conversation</span><i /><i /><i /></div>}
        {openError && <p className="notice notice-error" role="alert">{openError}</p>}
        {!opening && !openError && turns.length === 0 && <Welcome catalogue={catalogue} onAsk={ask} />}
        {turns.map((turn, index) => {
          const { state } = turn;
          return (
            <section key={turn.key} className="turn" ref={index === turns.length - 1 ? lastTurn : undefined}>
              <h2 className="question">{turn.question}</h2>
              <div aria-live="polite">
                {state.status === 'loading' && <div className="card skeleton"><span className="visually-hidden">Working on the answer</span><i /><i /><i /></div>}
                {state.status === 'error' && (
                  <div className="notice notice-error" role="alert">{state.message} <button type="button" className="link" onClick={() => retry(turn)}>Try again</button></div>
                )}
                {state.status === 'done' && (state.result.kind === 'answer' ? (
                  <AnswerCard answer={state.result.answer} catalogue={catalogue} updating={state.updating} updateError={state.updateError} onAdjust={(plan) => void adjust(turn, plan)} />
                ) : (
                  <div className="card"><p className="headline">{state.result.message}</p><Options options={state.result.options} onAsk={ask} disabled={busy} /></div>
                ))}
              </div>
            </section>
          );
        })}
      </div>
      <Composer onAsk={ask} busy={busy} disabled={opening} followUp={turns.length > 0} />
    </>
  );
}
