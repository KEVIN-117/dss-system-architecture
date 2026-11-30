import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { navigationMock } from './navigation-mock.js';

describe('navigationMock', () => {
  it('re-renders the hooks when the router replaces the query', () => {
    const nav = navigationMock('/roles', { query: 'page=2' });
    const { result } = renderHook(() => ({ params: nav.useSearchParams(), router: nav.useRouter() }));
    expect(result.current.params.get('page')).toBe('2');
    act(() => result.current.router.replace('/roles?q=rector'));
    expect(result.current.params.get('q')).toBe('rector');
    expect(nav.currentQuery()).toBe('q=rector');
    expect(nav.usePathname()).toBe('/roles');
  });
});
