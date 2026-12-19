import { useCallback, useSyncExternalStore } from 'react';

export type Route = { view: 'chat'; conversationId: string | null } | { view: 'board' };

const subscribe = (notify: () => void) => {
  window.addEventListener('hashchange', notify);
  return () => window.removeEventListener('hashchange', notify);
};

/** The open conversation lives in the address, so refresh and the back button work. */
export function useRoute(): [Route, (route: Route) => void] {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  const route: Route = hash === '#/board' ? { view: 'board' } : { view: 'chat', conversationId: /^#\/c\/([\w-]+)$/.exec(hash)?.[1] ?? null };
  const go = useCallback((next: Route) => {
    window.location.hash = next.view === 'board' ? '/board' : next.conversationId ? `/c/${next.conversationId}` : '/';
  }, []);
  return [route, go];
}
