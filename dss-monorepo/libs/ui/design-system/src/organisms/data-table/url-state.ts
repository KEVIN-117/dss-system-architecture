import * as React from 'react';
import type {
  DataTableColumnFilter,
  DataTableSort,
  DataTableState,
} from './types';
import { isDateRange, isFilterValueActive } from './filters';
import { clampPageSize, type PageSizeAdjustment } from './state';

export type DataTableUrlState = Pick<
  DataTableState,
  'pageIndex' | 'pageSize' | 'sorting' | 'globalFilter' | 'columnFilters'
>;

export interface DataTableUrlStateOptions {
  /** Current query string (e.g. from Next `useSearchParams`). */
  read: () => URLSearchParams;
  /** Persists a new query string (e.g. `router.replace`). */
  write: (params: URLSearchParams) => void;
  /** Prepended to every key, so several tables can share one URL. */
  prefix?: string;
  defaults?: Partial<DataTableUrlState>;
  /**
   * Largest `size` the table accepts (tables in `free` page-size mode). A bigger value in the URL is clamped
   * and rewritten. Without it the URL's `size` is taken as is.
   */
  maxPageSize?: number;
  /**
   * Remembers, in this browser's `localStorage`, the size the user chooses for this table. Used when the URL has
   * no `size`. Only works with `maxPageSize` (a stored value outside `1..maxPageSize` is discarded); without it
   * `localStorage` is neither read nor written.
   */
  storageKey?: string;
}

const DEFAULT_PAGE_SIZE = 20;
const RANGE = /^(\d{4}-\d{2}-\d{2})?\.\.(\d{4}-\d{2}-\d{2})?$/;

function resolveDefaults(defaults?: Partial<DataTableUrlState>): DataTableUrlState {
  return {
    pageIndex: 0,
    pageSize: DEFAULT_PAGE_SIZE,
    sorting: [],
    globalFilter: '',
    columnFilters: [],
    ...defaults,
  };
}

function parseSort(raw: string): DataTableSort[] {
  return raw
    .split(',')
    .map((part) => {
      const dot = part.lastIndexOf('.');
      if (dot <= 0) return null;
      const dir = part.slice(dot + 1);
      if (dir !== 'asc' && dir !== 'desc') return null;
      return { id: part.slice(0, dot), desc: dir === 'desc' };
    })
    .filter((s): s is DataTableSort => s !== null);
}

function positiveInt(raw: string | null): number | null {
  if (raw == null || !/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return n > 0 ? n : null;
}

/** Reads the table keys out of `params`; missing or invalid keys use `defaults`. */
export function parseDataTableUrlState(
  params: URLSearchParams,
  options: { prefix?: string; defaults?: Partial<DataTableUrlState> } = {},
): DataTableUrlState {
  return parseDataTableUrlStateWithAdjustment(params, options).state;
}

/**
 * Same as {@link parseDataTableUrlState}, and also says whether `size` was above `maxPageSize` and had to be
 * clamped to it (a number below 1 is always ignored). Without `maxPageSize` nothing is clamped. The table
 * shows a notice for the adjustment.
 */
export function parseDataTableUrlStateWithAdjustment(
  params: URLSearchParams,
  options: { prefix?: string; defaults?: Partial<DataTableUrlState>; maxPageSize?: number } = {},
): { state: DataTableUrlState; pageSizeAdjusted: PageSizeAdjustment | null } {
  const prefix = options.prefix ?? '';
  const base = resolveDefaults(options.defaults);
  const page = positiveInt(params.get(`${prefix}page`));
  const rawSize = positiveInt(params.get(`${prefix}size`));
  const clamped =
    rawSize != null && options.maxPageSize != null && rawSize > options.maxPageSize
      ? clampPageSize(rawSize, options.maxPageSize)
      : null;
  const size = clamped?.value ?? rawSize;
  const sortRaw = params.get(`${prefix}sort`);
  const q = params.get(`${prefix}q`);
  const filterPrefix = `${prefix}f.`;
  const columnFilters: DataTableColumnFilter[] = [];
  params.forEach((value, key) => {
    if (!key.startsWith(filterPrefix) || value === '') return;
    const id = key.slice(filterPrefix.length);
    if (!id) return;
    const range = RANGE.exec(value);
    columnFilters.push({
      id,
      value: range ? { from: range[1] || undefined, to: range[2] || undefined } : value,
    });
  });
  const hasFilters = columnFilters.length > 0;
  return {
    state: {
      pageIndex: page != null ? page - 1 : base.pageIndex,
      pageSize: size ?? base.pageSize,
      sorting: sortRaw != null ? parseSort(sortRaw) : base.sorting,
      globalFilter: q ?? base.globalFilter,
      columnFilters: hasFilters ? columnFilters : base.columnFilters,
    },
    pageSizeAdjusted: clamped?.adjusted ?? null,
  };
}

const subscribeHydration = () => () => undefined;
const clientSnapshot = () => true;
const serverSnapshot = () => false;

function readStoredPageSize(storageKey: string, max: number): number | null {
  try {
    const raw = window.localStorage.getItem(storageKey);
    const size = positiveInt(raw);
    return size != null && size <= max ? size : null;
  } catch {
    return null;
  }
}

function storePageSize(storageKey: string, size: number) {
  try {
    window.localStorage.setItem(storageKey, String(size));
  } catch {
    // Storage blocked or full: the size just is not remembered.
  }
}

function sameSorting(a: DataTableSort[], b: DataTableSort[]) {
  return a.length === b.length && a.every((s, i) => s.id === b[i].id && s.desc === b[i].desc);
}

function filterToParam(value: unknown): string {
  if (isDateRange(value)) return `${value.from ?? ''}..${value.to ?? ''}`;
  return String(value);
}

/**
 * Returns a copy of `base` with the table keys replaced by `state`. Values
 * equal to the defaults are left out so URLs stay short. Other keys survive.
 */
export function serializeDataTableUrlState(
  state: DataTableUrlState,
  options: {
    prefix?: string;
    defaults?: Partial<DataTableUrlState>;
    base?: URLSearchParams;
  } = {},
): URLSearchParams {
  const prefix = options.prefix ?? '';
  const defaults = resolveDefaults(options.defaults);
  const params = new URLSearchParams(options.base);
  const filterPrefix = `${prefix}f.`;
  for (const key of [...params.keys()]) {
    if (
      key === `${prefix}page` ||
      key === `${prefix}size` ||
      key === `${prefix}sort` ||
      key === `${prefix}q` ||
      key.startsWith(filterPrefix)
    ) {
      params.delete(key);
    }
  }
  if (state.pageIndex !== defaults.pageIndex) params.set(`${prefix}page`, String(state.pageIndex + 1));
  if (state.pageSize !== defaults.pageSize) params.set(`${prefix}size`, String(state.pageSize));
  if (!sameSorting(state.sorting, defaults.sorting)) {
    params.set(
      `${prefix}sort`,
      state.sorting.map((s) => `${s.id}.${s.desc ? 'desc' : 'asc'}`).join(','),
    );
  }
  if (state.globalFilter.trim() !== '' && state.globalFilter !== defaults.globalFilter) {
    params.set(`${prefix}q`, state.globalFilter);
  }
  for (const filter of state.columnFilters) {
    if (isFilterValueActive(filter.value)) {
      params.set(`${filterPrefix}${filter.id}`, filterToParam(filter.value));
    }
  }
  return params;
}

/**
 * Keeps page, size, sort, search and column filters in the URL. Framework
 * agnostic: pass `read`/`write` from the router. Spread the result on
 * `<DataTable>`: `<DataTable {...useDataTableUrlState(...)} />`.
 */
export function useDataTableUrlState(options: DataTableUrlStateOptions): {
  state: DataTableUrlState;
  onStateChange: (state: DataTableState) => void;
  /** Set when the URL carried a `size` above `maxPageSize` that was clamped; cleared on the next change. */
  pageSizeAdjusted: PageSizeAdjustment | null;
} {
  const { read, write, prefix, defaults, maxPageSize, storageKey } = options;
  const search = read().toString();
  const defaultsKey = JSON.stringify(defaults ?? null);
  const defaultSize = resolveDefaults(defaults).pageSize;

  // `localStorage` does not exist on the server: it is read once hydrated, when the URL changes, and not on every render.
  const hydrated = React.useSyncExternalStore(subscribeHydration, clientSnapshot, serverSnapshot);
  const remembered = React.useMemo(
    () => (hydrated && storageKey != null && maxPageSize != null ? readStoredPageSize(storageKey, maxPageSize) : null),
    // `search` makes the stored value be read again after each change of the URL.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hydrated, search, storageKey, maxPageSize],
  );

  const parsed = React.useMemo(
    () =>
      parseDataTableUrlStateWithAdjustment(new URLSearchParams(search), {
        prefix,
        defaults: remembered != null ? { ...defaults, pageSize: remembered } : defaults,
        maxPageSize,
      }),
    // `defaults` is compared by value through `defaultsKey`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [search, prefix, defaultsKey, maxPageSize, remembered],
  );
  const state = parsed.state;
  const [pageSizeAdjusted, setPageSizeAdjusted] = React.useState<PageSizeAdjustment | null>(null);

  // `size` is left out of the URL only when it is the default and also the remembered size; otherwise the table
  // would jump to the remembered size as soon as the URL loses its `size`.
  const serialize = React.useCallback(
    (next: DataTableUrlState, base: URLSearchParams) => {
      const params = serializeDataTableUrlState(next, { prefix, defaults, base });
      // `remembered` may be stale (another tab can have stored a size since): the stored value is read again now.
      const live = storageKey != null && maxPageSize != null ? readStoredPageSize(storageKey, maxPageSize) : null;
      const differsFromDefault = (remembered != null && remembered !== defaultSize) || (live != null && live !== defaultSize);
      if (differsFromDefault && next.pageSize === defaultSize) {
        params.set(`${prefix ?? ''}size`, String(next.pageSize));
      }
      return params;
    },
    // `defaults` is compared by value through `defaultsKey`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [prefix, defaultsKey, remembered, defaultSize, storageKey, maxPageSize],
  );

  // An out-of-range `size` in the URL is rewritten to the adjusted value; the notice outlives the rewrite.
  const adjustedNow = parsed.pageSizeAdjusted;
  React.useEffect(() => {
    if (adjustedNow == null) return;
    setPageSizeAdjusted(adjustedNow);
    write(serialize(state, new URLSearchParams(search)));
    // `state` and `serialize` follow `search`, `prefix`, `defaultsKey` and `remembered`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adjustedNow, search]);

  const currentSize = state.pageSize;
  const onStateChange = React.useCallback(
    (next: DataTableState) => {
      setPageSizeAdjusted(null);
      if (storageKey != null && maxPageSize != null && next.pageSize !== currentSize) {
        storePageSize(storageKey, next.pageSize);
      }
      const current = read();
      const params = serialize(next, current);
      if (params.toString() !== current.toString()) write(params);
    },
    [read, write, serialize, storageKey, maxPageSize, currentSize],
  );

  return { state, onStateChange, pageSizeAdjusted };
}
