import type { CatalogueView, User } from '@analyst/shared';
import { useCallback, useEffect, useState } from 'react';
import { AuditPanel } from './components/AuditPanel.tsx';
import { Board } from './components/Board.tsx';
import { Chat } from './components/Chat.tsx';
import { Sidebar } from './components/Sidebar.tsx';
import { SignIn } from './components/SignIn.tsx';
import { api, messageOf, RequestError } from './lib/api.ts';
import { useRoute, type Route } from './lib/useRoute.ts';

export function App() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [catalogue, setCatalogue] = useState<CatalogueView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [auditOpen, setAuditOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [version, setVersion] = useState(0);
  const [route, go] = useRoute();

  const start = useCallback(() => {
    setError(null);
    api.me().then(setUser, (reason) => {
      if (reason instanceof RequestError && reason.code === 'UNAUTHENTICATED') setUser(null);
      else setError(messageOf(reason));
    });
  }, []);
  useEffect(start, [start]);
  useEffect(() => {
    if (user) api.catalogue().then(setCatalogue, (reason) => setError(messageOf(reason)));
  }, [user]);

  const navigate = useCallback((next: Route) => { setMenuOpen(false); go(next); }, [go]);
  const onSaved = useCallback((conversationId: string) => {
    go({ view: 'chat', conversationId });
    setVersion((n) => n + 1);
  }, [go]);
  const signOut = async () => {
    try {
      await api.logout();
      go({ view: 'chat', conversationId: null });
      setCatalogue(null);
      setUser(null);
    } catch (reason) {
      setError(messageOf(reason));
    }
  };

  if (error && !catalogue) {
    return <main className="signin"><p className="notice notice-error" role="alert">{error} <button type="button" className="link" onClick={start}>Try again</button></p></main>;
  }
  if (user === undefined) return null;
  if (user === null) return <SignIn onSignedIn={setUser} />;

  return (
    <div className={menuOpen ? 'app menu-open' : 'app'}>
      <header className="mobile-bar no-print">
        <button type="button" className="button" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>Menu</button>
        <strong>Clearbook</strong>
      </header>
      <Sidebar user={user} route={route} version={version} onNavigate={navigate} onAudit={() => setAuditOpen(true)} onSignOut={() => void signOut()} />
      <main className="content">
        {error && <p className="notice notice-error" role="alert">{error}</p>}
        {catalogue && (route.view === 'board' ? <Board catalogue={catalogue} /> : <Chat catalogue={catalogue} conversationId={route.conversationId} onSaved={onSaved} />)}
      </main>
      {auditOpen && <AuditPanel onClose={() => setAuditOpen(false)} />}
    </div>
  );
}
