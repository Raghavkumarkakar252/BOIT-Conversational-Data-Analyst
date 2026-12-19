import type { ConversationSummary, User } from '@analyst/shared';
import { useEffect, useState } from 'react';
import { api, messageOf } from '../lib/api.ts';
import type { Route } from '../lib/useRoute.ts';

interface Props {
  user: User;
  route: Route;
  /** Changes whenever the list should be read again. */
  version: number;
  onNavigate: (route: Route) => void;
  onAudit: () => void;
  onSignOut: () => void;
}

export function Sidebar({ user, route, version, onNavigate, onAudit, onSignOut }: Props) {
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<ConversationSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [edits, setEdits] = useState(0);
  const openId = route.view === 'chat' ? route.conversationId : null;

  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      api.conversations(search).then(
        (list) => { if (current) { setItems(list); setError(null); } },
        (reason) => current && setError(messageOf(reason)),
      );
    }, search ? 200 : 0);
    return () => { current = false; clearTimeout(timer); };
  }, [search, version, edits]);

  const change = async (action: () => Promise<unknown>) => {
    try {
      await action();
      setEdits((n) => n + 1);
    } catch (reason) {
      setError(messageOf(reason));
    }
  };
  const rename = (item: ConversationSummary) => {
    const title = window.prompt('Rename conversation', item.title)?.trim();
    if (title) void change(() => api.renameConversation(item.id, title.slice(0, 120)));
  };
  const remove = (item: ConversationSummary) => {
    if (!window.confirm(`Delete "${item.title}"? This cannot be undone.`)) return;
    void change(async () => {
      await api.deleteConversation(item.id);
      if (item.id === openId) onNavigate({ view: 'chat', conversationId: null });
    });
  };

  return (
    <nav className="sidebar" aria-label="Main">
      <button type="button" className="brand" title="Go to the home page" onClick={() => onNavigate({ view: 'chat', conversationId: null })}>
        <img src="/icon.svg" alt="" width={26} height={26} /> Clearbook
      </button>
      <button type="button" className="button button-primary" onClick={() => onNavigate({ view: 'chat', conversationId: null })}>New question</button>
      <button type="button" className="nav-item" aria-current={route.view === 'board' ? 'page' : undefined} onClick={() => onNavigate({ view: 'board' })}>Your board</button>
      <label className="visually-hidden" htmlFor="search">Search your questions</label>
      <input id="search" type="search" placeholder="Search your questions" value={search} onChange={(event) => setSearch(event.target.value)} />
      {error && <p className="notice notice-error" role="alert">{error}</p>}
      <ul className="conversations">
        {items.map((item) => (
          <li key={item.id} aria-current={item.id === openId ? 'page' : undefined}>
            <button type="button" className="conversation" title={item.title} onClick={() => onNavigate({ view: 'chat', conversationId: item.id })}>{item.title}</button>
            <button type="button" className="icon-button" aria-label={`Rename ${item.title}`} onClick={() => rename(item)}>✎</button>
            <button type="button" className="icon-button" aria-label={`Delete ${item.title}`} onClick={() => remove(item)}>×</button>
          </li>
        ))}
        {items.length === 0 && !error && <li className="empty">{search ? 'No matching questions.' : 'Your conversations will be kept here.'}</li>}
      </ul>
      <div className="account">
        <p><strong>{user.name}</strong><span>{user.email ?? 'Temporary account'}, {user.role}</span></p>
        <button type="button" className="link" onClick={onAudit}>Audit log</button>
        <button type="button" className="link" onClick={onSignOut}>Sign out</button>
      </div>
    </nav>
  );
}
