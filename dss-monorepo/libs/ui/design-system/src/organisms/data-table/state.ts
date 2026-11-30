import * as React from 'react';
import type { DataTableState } from './types';

export const DEFAULT_PAGE_SIZE_OPTIONS = [10, 20, 50];

export function baseState(pageSizeOptions: number[]): DataTableState {
  return {
    pageIndex: 0,
    pageSize: pageSizeOptions.includes(20) ? 20 : (pageSizeOptions[0] ?? 20),
    sorting: [],
    globalFilter: '',
    columnFilters: [],
    columnVisibility: {},
  };
}

function definedOnly<T extends object>(value: Partial<T> | undefined): Partial<T> {
  if (!value) return {};
  return Object.fromEntries(
    Object.entries(value).filter(([, v]) => v !== undefined),
  ) as Partial<T>;
}

interface Options {
  state?: Partial<DataTableState>;
  defaultState?: Partial<DataTableState>;
  onStateChange?: (state: DataTableState) => void;
  pageSizeOptions: number[];
}

/**
 * Controlled/uncontrolled state per key: keys present in `state` come from
 * the parent, the rest live here. `update` always emits the full state.
 */
export function useDataTableState({
  state,
  defaultState,
  onStateChange,
  pageSizeOptions,
}: Options) {
  const [internal, setInternal] = React.useState<DataTableState>(() => ({
    ...baseState(pageSizeOptions),
    ...definedOnly(defaultState),
  }));
  const merged: DataTableState = { ...internal, ...definedOnly(state) };

  const latest = React.useRef(merged);
  const notify = React.useRef(onStateChange);
  React.useEffect(() => {
    latest.current = merged;
    notify.current = onStateChange;
  });

  const update = React.useCallback(
    (patch: Partial<DataTableState>, resetPage = true) => {
      const next: DataTableState = {
        ...latest.current,
        ...patch,
        ...(resetPage && patch.pageIndex === undefined ? { pageIndex: 0 } : {}),
      };
      latest.current = next;
      setInternal(next);
      notify.current?.(next);
    },
    [],
  );

  return { state: merged, update };
}
