import type { AskResult, QueryPlan } from '@analyst/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, messageOf } from './api.ts';

export type TurnState =
  | { status: 'loading' }
  | { status: 'done'; messageId: string | null; result: AskResult; updating: boolean; updateError: string | null }
  | { status: 'error'; message: string };

export interface Turn {
  key: string;
  question: string;
  state: TurnState;
}

interface Options {
  conversationId: string | null;
  /** Called when a first question creates a conversation, and whenever one changes. */
  onSaved: (conversationId: string) => void;
}

const done = (messageId: string | null, result: AskResult): TurnState => ({ status: 'done', messageId, result, updating: false, updateError: null });

export function useConversation({ conversationId, onSaved }: Options) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);
  const loadedId = useRef<string | null>(null);
  const latestRun = useRef(new Map<string, number>());

  useEffect(() => {
    if (conversationId === loadedId.current) return;
    loadedId.current = conversationId;
    setTurns([]);
    setOpenError(null);
    setOpening(conversationId !== null);
    if (conversationId === null) return;
    const isCurrent = () => loadedId.current === conversationId;
    api.conversation(conversationId).then(
      ({ messages }) => isCurrent() && setTurns(messages.map((m) => ({ key: m.id, question: m.question, state: done(m.id, m.result) }))),
      (error) => isCurrent() && setOpenError(messageOf(error)),
    ).finally(() => isCurrent() && setOpening(false));
  }, [conversationId]);

  const setState = useCallback((key: string, state: TurnState) => {
    setTurns((all) => all.map((turn) => (turn.key === key ? { ...turn, state } : turn)));
  }, []);

  const send = useCallback(async (key: string, question: string) => {
    const startedIn = loadedId.current;
    try {
      const response = await api.ask(question, startedIn);
      setState(key, done(response.message.id, response.message.result));
      // If the user has since opened another conversation, leave them there.
      if (loadedId.current === startedIn) loadedId.current = response.conversationId;
      if (loadedId.current === response.conversationId) onSaved(response.conversationId);
    } catch (error) {
      setState(key, { status: 'error', message: messageOf(error) });
    }
  }, [onSaved, setState]);

  const ask = useCallback((question: string) => {
    const key = crypto.randomUUID();
    setTurns((all) => [...all, { key, question, state: { status: 'loading' } }]);
    void send(key, question);
  }, [send]);

  const retry = useCallback((turn: Turn) => {
    setState(turn.key, { status: 'loading' });
    void send(turn.key, turn.question);
  }, [send, setState]);

  /** Re-runs an answer with an edited plan. Only the newest edit of a turn is kept. */
  const adjust = useCallback(async (turn: Turn, plan: QueryPlan) => {
    if (turn.state.status !== 'done') return;
    const before = turn.state;
    const run = (latestRun.current.get(turn.key) ?? 0) + 1;
    latestRun.current.set(turn.key, run);
    const isLatest = () => latestRun.current.get(turn.key) === run;
    setState(turn.key, { ...before, updating: true, updateError: null });
    try {
      const answer = await api.run(plan, before.messageId);
      if (isLatest()) setState(turn.key, done(before.messageId, { kind: 'answer', answer }));
    } catch (error) {
      if (isLatest()) setState(turn.key, { ...before, updating: false, updateError: messageOf(error) });
    }
  }, [setState]);

  return { turns, opening, openError, ask, retry, adjust };
}
