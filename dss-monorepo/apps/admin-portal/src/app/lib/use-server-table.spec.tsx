import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import {
  buildListQuery,
  dayRangeFilter,
  numericFilter,
  useServerTable,
  type ServerTableState,
} from './use-server-table';

const state = (patch: Partial<ServerTableState> = {}): ServerTableState => ({
  pageIndex: 0,
  pageSize: 20,
  sorting: [],
  globalFilter: '',
  columnFilters: [],
  ...patch,
});

const page = <T,>(items: T[], totalElements = items.length) => ({
  items,
  page: 0,
  size: 20,
  totalElements,
  totalPages: Math.max(1, Math.ceil(totalElements / 20)),
  sort: [],
});

describe('buildListQuery', () => {
  it('maps page, size, sort, search and text filters', () => {
    const query = buildListQuery(
      state({
        pageIndex: 2,
        pageSize: 50,
        sorting: [{ id: 'actor', desc: false }, { id: 'occurredAt', desc: true }],
        globalFilter: '  ana ',
        columnFilters: [{ id: 'outcome', value: 'FAILURE' }, { id: 'actor', value: ' ana.admin ' }],
      }),
    );

    expect(query).toEqual({
      page: 2,
      size: 50,
      sort: [{ field: 'actor', direction: 'asc' }, { field: 'occurredAt', direction: 'desc' }],
      q: 'ana',
      filters: { outcome: 'FAILURE', actor: 'ana.admin' },
    });
  });

  it('renames a column to its BFF parameter and leaves out empty values', () => {
    const query = buildListQuery(
      state({ columnFilters: [{ id: 'active', value: 'true' }, { id: 'role', value: '  ' }] }),
      { filters: { active: 'enabled' } },
    );

    expect(query.filters).toEqual({ enabled: 'true' });
    expect(query).not.toHaveProperty('q');
  });

  it('does not send the search when the endpoint has none', () => {
    expect(buildListQuery(state({ globalFilter: 'ana' }), { search: false })).not.toHaveProperty('q');
  });

  it('turns a date range into local day boundaries, the last day included', () => {
    const query = buildListQuery(
      state({ columnFilters: [{ id: 'occurredAt', value: { from: '2026-11-01', to: '2026-11-20' } }] }),
      { filters: { occurredAt: dayRangeFilter('from', 'to') } },
    );

    const { from, to } = query.filters as Record<string, string>;
    expect(from).toBe(new Date(2026, 10, 1).toISOString());
    expect(to).toBe(new Date(2026, 10, 21).toISOString());
  });

  it('sends only the bound that is set', () => {
    const query = buildListQuery(
      state({ columnFilters: [{ id: 'occurredAt', value: { to: '2026-11-20' } }] }),
      { filters: { occurredAt: dayRangeFilter('from', 'to') } },
    );

    expect(Object.keys(query.filters)).toEqual(['to']);
  });

  it('keeps only digits in a numeric filter', () => {
    const options = { filters: { gestion: numericFilter('gestion') } };

    expect(buildListQuery(state({ columnFilters: [{ id: 'gestion', value: '2026' }] }), options).filters).toEqual({ gestion: '2026' });
    expect(buildListQuery(state({ columnFilters: [{ id: 'gestion', value: '20x6' }] }), options).filters).toEqual({});
  });
});

describe('useServerTable', () => {
  it('fetches the query built from the state and exposes rows and total', async () => {
    const fetcher = vi.fn().mockResolvedValue(page(['a', 'b'], 45));
    const { result } = renderHook(() =>
      useServerTable<string>({ state: state({ pageIndex: 1, sorting: [{ id: 'name', desc: true }] }), fetcher }),
    );

    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith(
      { page: 1, size: 20, sort: [{ field: 'name', direction: 'desc' }], filters: {} },
      expect.any(AbortSignal),
    );
    expect(result.current.rows).toEqual(['a', 'b']);
    expect(result.current.totalRows).toBe(45);
    expect(result.current.error).toBeNull();
  });

  it('refetches when the state changes, aborts the request in flight and keeps the rows while loading', async () => {
    const signals: AbortSignal[] = [];
    let release: (value: unknown) => void = () => undefined;
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(page(['first']))
      .mockImplementationOnce((_query, signal: AbortSignal) => {
        signals.push(signal);
        return new Promise((resolve) => {
          release = resolve;
        });
      })
      .mockResolvedValue(page(['third']));
    const { result, rerender } = renderHook(({ pageIndex }) => useServerTable<string>({ state: state({ pageIndex }), fetcher }), {
      initialProps: { pageIndex: 0 },
    });
    await waitFor(() => expect(result.current.rows).toEqual(['first']));

    rerender({ pageIndex: 1 });
    await waitFor(() => expect(result.current.loading).toBe(true));
    expect(result.current.rows).toEqual(['first']);

    rerender({ pageIndex: 2 });
    expect(signals[0].aborted).toBe(true);
    await waitFor(() => expect(result.current.rows).toEqual(['third']));
    // The aborted request answering late must not overwrite the newer rows.
    await act(async () => release(page(['stale'])));
    expect(result.current.rows).toEqual(['third']);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('does not refetch when only the identity of the state changes', async () => {
    const fetcher = vi.fn().mockResolvedValue(page(['a']));
    const { result, rerender } = renderHook(() => useServerTable<string>({ state: state(), fetcher }));
    await waitFor(() => expect(result.current.loading).toBe(false));

    rerender();
    rerender();

    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('reports the failure and retries the same query', async () => {
    const fetcher = vi.fn().mockRejectedValueOnce(new Error('Servicio caído')).mockResolvedValue(page(['ok']));
    const { result } = renderHook(() => useServerTable<string>({ state: state(), fetcher }));

    await waitFor(() => expect(result.current.error).toBe('Servicio caído'));
    expect(result.current.loading).toBe(false);

    act(() => result.current.retry());
    await waitFor(() => expect(result.current.rows).toEqual(['ok']));

    expect(result.current.error).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[1][0]).toEqual(fetcher.mock.calls[0][0]);
  });

  it('uses the fallback message for failures that are not errors', async () => {
    const fetcher = vi.fn().mockRejectedValue('boom');
    const { result } = renderHook(() =>
      useServerTable<string>({ state: state(), fetcher, fallbackError: 'No se pudo cargar.' }),
    );

    await waitFor(() => expect(result.current.error).toBe('No se pudo cargar.'));
  });

  it('aborts the request when it unmounts', async () => {
    let signal: AbortSignal | undefined;
    const fetcher = vi.fn().mockImplementation((_query, received: AbortSignal) => {
      signal = received;
      return new Promise(() => undefined);
    });
    const { unmount } = renderHook(() => useServerTable<string>({ state: state(), fetcher }));
    await waitFor(() => expect(fetcher).toHaveBeenCalled());

    unmount();

    expect(signal?.aborted).toBe(true);
  });

  it('waits while disabled', async () => {
    const fetcher = vi.fn().mockResolvedValue(page(['a']));
    const { result, rerender } = renderHook(({ enabled }) => useServerTable<string>({ state: state(), fetcher, enabled }), {
      initialProps: { enabled: false },
    });

    expect(fetcher).not.toHaveBeenCalled();
    rerender({ enabled: true });
    await waitFor(() => expect(result.current.rows).toEqual(['a']));
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('lets the caller edit the loaded rows', async () => {
    const fetcher = vi.fn().mockResolvedValue(page(['a', 'b']));
    const { result } = renderHook(() => useServerTable<string>({ state: state(), fetcher }));
    await waitFor(() => expect(result.current.rows).toEqual(['a', 'b']));

    act(() => result.current.setRows((current) => current.map((row) => row.toUpperCase())));

    expect(result.current.rows).toEqual(['A', 'B']);
  });

  it('polls quietly: no loading flag, rows replaced', async () => {
    vi.useFakeTimers();
    try {
      const fetcher = vi.fn().mockResolvedValueOnce(page(['old'])).mockResolvedValue(page(['new']));
      const { result } = renderHook(() => useServerTable<string>({ state: state(), fetcher, pollMs: 1000 }));
      await act(async () => undefined);
      expect(result.current.rows).toEqual(['old']);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });

      expect(fetcher).toHaveBeenCalledTimes(2);
      expect(result.current.rows).toEqual(['new']);
      expect(result.current.loading).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('skips a poll when pollWhen says there is nothing to follow', async () => {
    vi.useFakeTimers();
    try {
      const fetcher = vi.fn().mockResolvedValue(page(['done']));
      const pollWhen = vi.fn().mockReturnValue(false);
      const { result } = renderHook(() => useServerTable<string>({ state: state(), fetcher, pollMs: 1000, pollWhen }));
      await act(async () => undefined);
      expect(result.current.rows).toEqual(['done']);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });

      expect(pollWhen).toHaveBeenCalledWith(['done']);
      expect(fetcher).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
