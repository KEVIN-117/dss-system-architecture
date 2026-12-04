import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const nav = vi.hoisted(() => ({ query: '', replace: vi.fn(), pathname: '/roles' }));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(nav.query),
  useRouter: () => ({ replace: nav.replace }),
  usePathname: () => nav.pathname,
}));

import type { DataTableState } from '@dss-monorepo/design-system';
import { useTableUrlState } from './use-table-url-state.js';

const tableState = (patch: Partial<DataTableState> = {}): DataTableState => ({
  pageIndex: 0,
  pageSize: 20,
  sorting: [],
  globalFilter: '',
  columnFilters: [],
  columnVisibility: {},
  ...patch,
});

beforeEach(() => {
  window.localStorage.clear();
  nav.query = '';
  nav.pathname = '/roles';
  nav.replace.mockClear();
});

describe('useTableUrlState', () => {
  it('reads the table state from the query string, falling back to the defaults', () => {
    nav.query = 'q=rector&page=3&f.portal=Dashboard%20rector';
    const { result } = renderHook(() => useTableUrlState({ defaults: { sorting: [{ id: 'name', desc: false }] } }));

    expect(result.current.state).toMatchObject({
      globalFilter: 'rector',
      pageIndex: 2,
      pageSize: 20,
      sorting: [{ id: 'name', desc: false }],
      columnFilters: [{ id: 'portal', value: 'Dashboard rector' }],
    });
    expect(result.current.defaultState).toEqual({ sorting: [{ id: 'name', desc: false }] });
  });

  it('replaces the URL without scrolling and keeps unrelated params', () => {
    nav.query = 'tab=general';
    const { result } = renderHook(() => useTableUrlState());

    act(() => result.current.onStateChange(tableState({ globalFilter: 'becas', sorting: [{ id: 'name', desc: true }] })));

    expect(nav.replace).toHaveBeenCalledTimes(1);
    const [url, options] = nav.replace.mock.calls[0] as [string, { scroll: boolean }];
    expect(options).toEqual({ scroll: false });
    const params = new URLSearchParams(url.split('?')[1]);
    expect(url.startsWith('/roles?')).toBe(true);
    expect(params.get('tab')).toBe('general');
    expect(params.get('q')).toBe('becas');
    expect(params.get('sort')).toBe('name.desc');
  });

  it('leaves default values out and drops the query when nothing is left', () => {
    nav.query = 'q=becas';
    const { result } = renderHook(() => useTableUrlState());

    act(() => result.current.onStateChange(tableState()));

    expect(nav.replace).toHaveBeenCalledWith('/roles', { scroll: false });
  });

  it('does not touch the URL when the state is already there', () => {
    nav.query = 'q=becas';
    const { result } = renderHook(() => useTableUrlState());

    act(() => result.current.onStateChange(tableState({ globalFilter: 'becas' })));

    expect(nav.replace).not.toHaveBeenCalled();
  });

  it('keeps several tables apart with a prefix', () => {
    nav.query = 'jobs.q=ridge&runs.page=2';
    const jobs = renderHook(() => useTableUrlState({ prefix: 'jobs.' }));
    const runs = renderHook(() => useTableUrlState({ prefix: 'runs.' }));

    expect(jobs.result.current.state.globalFilter).toBe('ridge');
    expect(jobs.result.current.state.pageIndex).toBe(0);
    expect(runs.result.current.state.pageIndex).toBe(1);

    act(() => runs.result.current.onStateChange(tableState({ pageIndex: 1, globalFilter: 'x' })));
    const params = new URLSearchParams((nav.replace.mock.calls[0][0] as string).split('?')[1]);
    expect(params.get('jobs.q')).toBe('ridge');
    expect(params.get('runs.q')).toBe('x');
  });
});

describe('useTableUrlState: remembered page size', () => {
  afterEach(() => window.localStorage.clear());

  it('remembers the size per route when the table has maxPageSize', () => {
    const { result } = renderHook(() => useTableUrlState({ maxPageSize: 500 }));
    act(() => result.current.onStateChange(tableState({ pageSize: 37 })));

    expect(window.localStorage.getItem('dss:table-size:/roles:')).toBe('37');
    expect(nav.replace).toHaveBeenCalledWith('/roles?size=37', { scroll: false });
  });

  it('uses the remembered size when the URL has none', () => {
    window.localStorage.setItem('dss:table-size:/roles:', '37');
    const { result } = renderHook(() => useTableUrlState({ maxPageSize: 500 }));
    expect(result.current.state.pageSize).toBe(37);

    nav.pathname = '/users';
    const other = renderHook(() => useTableUrlState({ maxPageSize: 500 }));
    expect(other.result.current.state.pageSize).toBe(20);
  });

  it('keeps the tables of one screen apart by their prefix', () => {
    window.localStorage.setItem('dss:table-size:/roles:', '37');
    window.localStorage.setItem('dss:table-size:/roles:events.', '50');
    const closures = renderHook(() => useTableUrlState({ maxPageSize: 500 }));
    const events = renderHook(() => useTableUrlState({ prefix: 'events.', maxPageSize: 500 }));
    expect(closures.result.current.state.pageSize).toBe(37);
    expect(events.result.current.state.pageSize).toBe(50);

    act(() => events.result.current.onStateChange(tableState({ pageSize: 100 })));
    expect(window.localStorage.getItem('dss:table-size:/roles:')).toBe('37');
    expect(window.localStorage.getItem('dss:table-size:/roles:events.')).toBe('100');
  });

  it('neither reads nor writes localStorage without maxPageSize', () => {
    window.localStorage.setItem('dss:table-size:/roles:', '37');
    const { result } = renderHook(() => useTableUrlState());
    expect(result.current.state.pageSize).toBe(20);

    act(() => result.current.onStateChange(tableState({ pageSize: 50 })));
    expect(window.localStorage.getItem('dss:table-size:/roles:')).toBe('37');
  });
});
