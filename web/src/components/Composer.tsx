import { useState, type FormEvent } from 'react';

interface Props {
  onAsk: (question: string) => void;
  busy: boolean;
  disabled: boolean;
  followUp: boolean;
}

export function Composer({ onAsk, busy, disabled, followUp }: Props) {
  const [text, setText] = useState('');
  const question = text.trim();
  const ready = question.length >= 3 && !busy && !disabled;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!ready) return;
    onAsk(question);
    setText('');
  };

  return (
    <form className="composer" onSubmit={submit}>
      <label className="visually-hidden" htmlFor="question">Your question</label>
      <input
        id="question"
        value={text}
        onChange={(event) => setText(event.target.value)}
        maxLength={300}
        autoComplete="off"
        autoFocus
        placeholder={followUp ? 'Ask a follow-up, such as "now only SME"' : 'Ask about applications, transactions or customers'}
      />
      <button type="submit" className="button button-primary" disabled={!ready}>{busy ? 'Working' : 'Ask'}</button>
    </form>
  );
}
