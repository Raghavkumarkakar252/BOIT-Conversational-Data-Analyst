import type { Role, User } from '@analyst/shared';
import { useState, type FormEvent } from 'react';
import { api, messageOf } from '../lib/api.ts';

export function SignIn({ onSignedIn }: { onSignedIn: (user: User) => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const attempt = async (action: () => Promise<User>) => {
    setBusy(true);
    setError(null);
    try {
      onSignedIn(await action());
    } catch (reason) {
      setError(messageOf(reason));
      setBusy(false);
    }
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const field = (name: string) => String(new FormData(event.currentTarget).get(name) ?? '');
    const account = { email: field('email'), password: field('password') };
    const name = field('name');
    void attempt(() => (mode === 'login' ? api.login(account) : api.register({ ...account, name })));
  };
  const demo = (role: Role) => void attempt(() => api.demo(role));

  return (
    <main className="signin">
      <div className="signin-intro">
        <p className="brand"><img src="/icon.svg" alt="" width={28} height={28} /> Clearbook</p>
        <h1>Banking answers you can check</h1>
        <p>Ask in plain English. See the chart, the query behind it and what changed.</p>
        <div className="signin-demo">
          <button type="button" className="button button-primary" disabled={busy} onClick={() => demo('analyst')}>Try as an analyst</button>
          <button type="button" className="button" disabled={busy} onClick={() => demo('manager')}>Try as a manager</button>
        </div>
        <p className="fineprint">Demo accounts are private to you and are removed after 24 hours. Analysts see masked customer names; managers see full names. All data is synthetic.</p>
      </div>
      <form className="card" onSubmit={submit}>
        <h2>{mode === 'login' ? 'Sign in' : 'Create an account'}</h2>
        {mode === 'register' && <label>Name<input name="name" autoComplete="name" required maxLength={80} /></label>}
        <label>Email<input name="email" type="email" autoComplete="email" required /></label>
        <label>
          Password
          <input name="password" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required minLength={mode === 'login' ? 1 : 10} />
          {mode === 'register' && <span className="fineprint">At least 10 characters</span>}
        </label>
        {error && <p className="notice notice-error" role="alert">{error}</p>}
        <button type="submit" className="button button-primary" disabled={busy}>{mode === 'login' ? 'Sign in' : 'Create account'}</button>
        <p className="fineprint">
          {mode === 'login' ? 'New here?' : 'Already have an account?'}{' '}
          <button type="button" className="link" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(null); }}>{mode === 'login' ? 'Create an account' : 'Sign in'}</button>
        </p>
      </form>
    </main>
  );
}
