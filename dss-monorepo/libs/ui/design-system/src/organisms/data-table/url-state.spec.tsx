import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  parseDataTableUrlState,
  parseDataTableUrlStateWithAdjustment,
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

describe('url state: page size limits', () => {
  it('keeps a size inside the range untouched', () => {
    const parsed = parseDataTableUrlStateWithAdjustment(new URLSearchParams('size=37'));
    expect(parsed.state.pageSize).toBe(37);
    expect(parsed.pageSizeAdjusted).toBeNull();
    expect(
      parseDataTableUrlStateWithAdjustment(new URLSearchParams('size=500'), { maxPageSize: 500 }).pageSizeAdjusted,
    ).toBeNull();
  });

  it('clamps a size above maxPageSize and reports it', () => {
    const parsed = parseDataTableUrlStateWithAdjustment(new URLSearchParams('size=99999'), { maxPageSize: 500 });
    expect(parsed.state.pageSize).toBe(500);
    expect(parsed.pageSizeAdjusted).toBe('max');
  });

  it('does not clamp without maxPageSize', () => {
    const parsed = parseDataTableUrlStateWithAdjustment(new URLSearchParams('size=99999'));
    expect(parsed.state.pageSize).toBe(99999);
    expect(parsed.pageSizeAdjusted).toBeNull();
    expect(parseDataTableUrlState(new URLSearchParams('size=99999')).pageSize).toBe(99999);
  });

  it('ignores 0 and non numeric sizes, like before', () => {
    for (const query of ['size=0', 'size=abc', 'size=-3']) {
      const parsed = parseDataTableUrlStateWithAdjustment(new URLSearchParams(query));
      expect(parsed.state.pageSize).toBe(20);
      expect(parsed.pageSizeAdjusted).toBeNull();
    }
  });
});

describe('useDataTableUrlState', () => {
  function Probe({
    store,
    out,
    maxPageSize,
  }: {
    store: { search: string };
    out: { current?: ReturnType<typeof useDataTableUrlState> };
    maxPageSize?: number;
  }) {
    out.current = useDataTableUrlState({
      maxPageSize,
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

  it('leaves a big size alone when maxPageSize is not set', () => {
    const store = { search: 'size=99999&sort=actor.desc' };
    const out: { current?: ReturnType<typeof useDataTableUrlState> } = {};
    render(<Probe store={store} out={out} />);

    expect(out.current?.state.pageSize).toBe(99999);
    expect(out.current?.pageSizeAdjusted).toBeNull();
    expect(store.search).toBe('size=99999&sort=actor.desc');
  });

  it('rewrites a size above maxPageSize in the URL and keeps the notice until the next change', () => {
    const store = { search: 'size=99999&sort=actor.desc' };
    const out: { current?: ReturnType<typeof useDataTableUrlState> } = {};
    const { rerender } = render(<Probe store={store} out={out} maxPageSize={500} />);

    expect(out.current?.state.pageSize).toBe(500);
    expect(store.search).toBe('size=500&sort=actor.desc');
    rerender(<Probe store={store} out={out} maxPageSize={500} />);
    expect(out.current?.state.pageSize).toBe(500);
    expect(out.current?.pageSizeAdjusted).toBe('max');

    act(() => out.current?.onStateChange({ ...(out.current?.state as DataTableState), columnVisibility: {}, pageIndex: 1 }));
    rerender(<Probe store={store} out={out} maxPageSize={500} />);
    expect(out.current?.pageSizeAdjusted).toBeNull();
  });
});
