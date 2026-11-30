import * as React from 'react';

/**
 * In-memory stand-in for `next/navigation` in component specs: `router.replace` updates the query string
 * and re-renders the hooks, like the real router. Use it as
 * `vi.mock('next/navigation', async () => (await import('../lib/navigation-mock')).navigationMock('/roles'))`.
 */
export function navigationMock(pathname: string, options: { query?: string; push?: (url: string) => void } = {}) {
  const initialQuery = options.query ?? '';
  let query = initialQuery;
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const replace = (url: string) => {
    query = url.includes('?') ? url.slice(url.indexOf('?') + 1) : '';
    listeners.forEach((listener) => listener());
  };
  // Each test starts on a clean URL (vitest globals are on in this app).
  (globalThis as { beforeEach?: (hook: () => void) => void }).beforeEach?.(() => {
    query = initialQuery;
  });
  const router = { replace, push: options.push ?? replace, prefetch: () => undefined, back: () => undefined };
  return {
    useSearchParams: () => {
      const current = React.useSyncExternalStore(subscribe, () => query, () => query);
      return React.useMemo(() => new URLSearchParams(current), [current]);
    },
    useRouter: () => router,
    usePathname: () => pathname,
    /** Test helper: current query string. */
    currentQuery: () => query,
  };
}
