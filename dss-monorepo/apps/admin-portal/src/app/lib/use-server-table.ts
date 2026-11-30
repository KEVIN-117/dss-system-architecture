'use client';

import * as React from 'react';
import type { DataTableUrlState } from '@dss-monorepo/design-system';
import type { ListQuery, Page } from '@dss-monorepo/list-query';

/** Parameters one column filter contributes to the query (a date range gives two). */
export type FilterParams = Record<string, string | string[]>;
export type FilterMapper = (value: unknown) => FilterParams;

export interface ListQueryOptions {
  /**
   * Column id → BFF parameter name, or a function that turns the filter value into parameters. Ids that are
   * not listed use their own name, so columns named after the BFF field need no entry.
   */
  filters?: Record<string, string | FilterMapper>;
  /** `false` when the endpoint has no `q`: the table's search is then not sent. Default true. */
  search?: boolean;
}

/** The part of the DataTable state that reaches the server. */
export type ServerTableState = Pick<
  DataTableUrlState,
  'pageIndex' | 'pageSize' | 'sorting' | 'globalFilter' | 'columnFilters'
>;

const DIGITS = /^\d{1,15}$/;

function isRange(value: unknown): value is { from?: string; to?: string } {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Local midnight of a `YYYY-MM-DD` day as an ISO instant, optionally shifted by whole days. */
function localDayStart(day: string, shift = 0): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + shift).toISOString();
}

/** A numeric text filter: anything but digits is not sent (the BFF would answer 400). */
export function numericFilter(param: string): FilterMapper {
  return (value) => (typeof value === 'string' && DIGITS.test(value.trim()) ? { [param]: value.trim() } : {});
}

/**
 * A date-range filter as two instants: `from` is local midnight of the first day and `to` local midnight of the day
 * after the last one (exclusive), so the last day is included.
 */
export function dayRangeFilter(fromParam: string, toParam: string): FilterMapper {
  return (value) => {
    if (!isRange(value)) return {};
    const params: FilterParams = {};
    const from = value.from ? localDayStart(value.from) : null;
    const to = value.to ? localDayStart(value.to, 1) : null;
    if (from) params[fromParam] = from;
    if (to) params[toParam] = to;
    return params;
  };
}

/** DataTable state → the list request the BFF takes: `page` is 0-based, `sort` is `field,dir`, empty values are left out. */
export function buildListQuery(state: ServerTableState, options: ListQueryOptions = {}): ListQuery {
  const filters: Record<string, string | string[]> = {};
  for (const { id, value } of state.columnFilters) {
    const rule = options.filters?.[id] ?? id;
    if (typeof rule === 'function') {
      Object.assign(filters, rule(value));
    } else if (typeof value === 'string' && value.trim() !== '') {
      filters[rule] = value.trim();
    }
  }
  const q = options.search === false ? '' : state.globalFilter.trim();
  return {
    page: state.pageIndex,
    size: state.pageSize,
    sort: state.sorting.map((sort) => ({ field: sort.id, direction: sort.desc ? ('desc' as const) : ('asc' as const) })),
    ...(q ? { q } : {}),
    filters,
  };
}

export interface UseServerTableOptions<T> extends ListQueryOptions {
  /** From `useTableUrlState().state`. */
  state: ServerTableState;
  fetcher: (query: ListQuery, signal: AbortSignal) => Promise<Page<T>>;
  /** `false` holds the first request back (e.g. until permissions are known). Default true. */
  enabled?: boolean;
  /** Shown when the fetcher rejects with something that is not an `Error`. */
  fallbackError?: string;
  /** Re-reads the current page every so many ms, without dimming the rows. */
  pollMs?: number | null;
  /** Checked on every poll with the rows on screen: return false to skip it (e.g. nothing is running any more). */
  pollWhen?: (rows: T[]) => boolean;
}

export interface ServerTable<T> {
  rows: T[];
  totalRows: number;
  loading: boolean;
  error: string | null;
  /** Reads the current query again. */
  retry: () => void;
  /** Edits the rows already loaded (e.g. after a change made from a detail panel). */
  setRows: React.Dispatch<React.SetStateAction<T[]>>;
}

/**
 * Reads one page of a server-side list for the DataTable's `mode="server"`. Every change of the table state builds a
 * new query, aborts the request in flight and fetches again; the previous rows stay on screen while it loads.
 */
export function useServerTable<T>({
  state,
  fetcher,
  filters,
  search,
  enabled = true,
  fallbackError = 'No se pudieron cargar los datos.',
  pollMs = null,
  pollWhen,
}: UseServerTableOptions<T>): ServerTable<T> {
  const [rows, setRows] = React.useState<T[]>([]);
  const [totalRows, setTotalRows] = React.useState(0);
  const [loading, setLoading] = React.useState(enabled);
  const [error, setError] = React.useState<string | null>(null);
  const [attempt, setAttempt] = React.useState(0);

  // The key, not the object, drives the effect: callers may build `state` and `filters` on every render.
  const queryKey = JSON.stringify(buildListQuery(state, { filters, search }));

  const latest = React.useRef({ fetcher, fallbackError, pollWhen, rows });
  React.useEffect(() => {
    latest.current = { fetcher, fallbackError, pollWhen, rows };
  });

  const read = React.useCallback(
    async (signal: AbortSignal, quiet: boolean) => {
      if (!quiet) {
        setLoading(true);
        setError(null);
      }
      try {
        const page = await latest.current.fetcher(JSON.parse(queryKey) as ListQuery, signal);
        if (signal.aborted) return;
        setRows(page.items);
        setTotalRows(page.totalElements);
        setError(null);
      } catch (cause) {
        if (signal.aborted) return;
        setError(cause instanceof Error && cause.message ? cause.message : latest.current.fallbackError);
      } finally {
        if (!signal.aborted && !quiet) setLoading(false);
      }
    },
    [queryKey],
  );

  React.useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return undefined;
    }
    const controller = new AbortController();
    void read(controller.signal, false);
    return () => controller.abort();
  }, [enabled, read, attempt]);

  React.useEffect(() => {
    if (!enabled || !pollMs) return undefined;
    let controller: AbortController | null = null;
    const timer = window.setInterval(() => {
      const { pollWhen: when, rows: current } = latest.current;
      if (when && !when(current)) return;
      controller?.abort();
      controller = new AbortController();
      void read(controller.signal, true);
    }, pollMs);
    return () => {
      window.clearInterval(timer);
      controller?.abort();
    };
  }, [enabled, pollMs, read]);

  const retry = React.useCallback(() => setAttempt((current) => current + 1), []);

  return { rows, totalRows, loading, error, retry, setRows };
}
