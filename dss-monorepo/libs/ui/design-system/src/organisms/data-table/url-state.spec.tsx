import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  parseDataTableUrlState,
  serializeDataTableUrlState,
  useDataTableUrlState,
  type DataTableUrlState,
} from './url-state';
import type { DataTableState } from './types';

afterEach(cleanup);

const full: DataTableUrlState = {
  pageIndex: 2,
  pageSize: 50,
  sorting: [
    { id: 'at', desc: true },
    { id: 'actor', desc: false },
  ],
  globalFilter: 'qui spe & más',
  columnFilters: [
    { id: 'outcome', value: 'FAILURE' },
    { id: 'at', value: { from: '2026-01-02', to: '2026-02-03' } },
    { id: 'tail', value: { from: undefined, to: '2026-02-03' } },
  ],
};

describe('url state', () => {
  it('serializes with 1-based page, size, sort, q and f.<col>', () => {
    const params = serializeDataTableUrlState(full);
    expect(params.get('page')).toBe('3');
    expect(params.get('size')).toBe('50');
    expect(params.get('sort')).toBe('at.desc,actor.asc');
    expect(params.get('q')).toBe('qui spe & más');
    expect(params.get('f.outcome')).toBe('FAILURE');
    expect(params.get('f.at')).toBe('2026-01-02..2026-02-03');
    expect(params.get('f.tail')).toBe('..2026-02-03');
  });

  it('round-trips through a query string', () => {
    const query = serializeDataTableUrlState(full).toString();
    expect(parseDataTableUrlState(new URLSearchParams(query))).toEqual(full);
  });

  it('round-trips with a prefix and keeps unrelated keys', () => {
    const base = new URLSearchParams('tab=audit&page=9');
    const params = serializeDataTableUrlState(full, { prefix: 't_', base });
    expect(params.get('tab')).toBe('audit');
    expect(params.get('page')).toBe('9');
    expect(params.get('t_page')).toBe('3');
    expect(parseDataTableUrlState(params, { prefix: 't_' })).toEqual(full);
  });

  it('omits values equal to the defaults and replaces stale keys', () => {
    const defaults = { sorting: [{ id: 'at', desc: true }], pageSize: 20 };
    const state: DataTableUrlState = { ...full, pageIndex: 0, pageSize: 20, sorting: defaults.sorting, globalFilter: '', columnFilters: [] };
    const params = serializeDataTableUrlState(state, { defaults, base: new URLSearchParams('page=4&q=viejo&f.x=1') });
    expect(params.toString()).toBe('');
    expect(parseDataTableUrlState(params, { defaults })).toEqual(state);
  });

  it('falls back to defaults on invalid values', () => {
    const parsed = parseDataTableUrlState(new URLSearchParams('page=-2&size=abc&sort=bad,x.up'));
    expect(parsed).toEqual({ pageIndex: 0, pageSize: 20, sorting: [], globalFilter: '', columnFilters: [] });
  });

  it('applies defaults for missing keys', () => {
    const parsed = parseDataTableUrlState(new URLSearchParams(''), {
      defaults: { sorting: [{ id: 'at', desc: true }], pageSize: 10 },
    });
    expect(parsed.sorting).toEqual([{ id: 'at', desc: true }]);
    expect(parsed.pageSize).toBe(10);
  });
});

describe('useDataTableUrlState', () => {
  function Probe({ store, out }: { store: { search: string }; out: { current?: ReturnType<typeof useDataTableUrlState> } }) {
    out.current = useDataTableUrlState({
      read: () => new URLSearchParams(store.search),
      write: (p) => {
        store.search = p.toString();
      },
    });
    return null;
  }

  it('reads the URL and writes changes back', () => {
    const store = { search: 'page=2&sort=actor.desc' };
    const out: { current?: ReturnType<typeof useDataTableUrlState> } = {};
    const { rerender } = render(<Probe store={store} out={out} />);
    expect(out.current?.state.pageIndex).toBe(1);
    expect(out.current?.state.sorting).toEqual([{ id: 'actor', desc: true }]);

    const next: DataTableState = { ...(out.current?.state as DataTableState), columnVisibility: {}, pageIndex: 0, globalFilter: 'hola' };
    act(() => out.current?.onStateChange(next));
    expect(store.search).toBe('sort=actor.desc&q=hola');
    rerender(<Probe store={store} out={out} />);
    expect(out.current?.state.globalFilter).toBe('hola');
    expect(out.current?.state.pageIndex).toBe(0);
  });
});
