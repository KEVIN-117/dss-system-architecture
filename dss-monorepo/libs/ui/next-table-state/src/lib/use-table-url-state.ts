'use client';

import * as React from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  useDataTableUrlState,
  type DataTableState,
  type DataTableUrlState,
} from '@dss-monorepo/design-system';

export interface TableUrlStateOptions {
  /** Prepended to every key, so several tables can share one URL (`jobs.page`, `jobs.q`...). */
  prefix?: string;
  /** Values equal to these never reach the URL (e.g. the page's default sort). */
  defaults?: Partial<DataTableUrlState>;
  /**
   * For tables in `free` page-size mode: a bigger `size` in the URL is clamped and rewritten. Default: no clamping.
   * These tables also remember the size the user picks, per route and `prefix`, in this browser's `localStorage`
   * (`dss:table-size:<route>:<prefix>`); without it nothing is stored.
   */
  maxPageSize?: number;
}

/**
 * Keeps a DataTable's page, size, sort, search and column filters in the URL through Next's router.
 * Spread the result on the table: `<DataTable {...useTableUrlState({ defaults })} />`.
 *
 * `useSearchParams` makes the calling component client-rendered up to the nearest Suspense boundary, so
 * route files wrap the page in `<React.Suspense>`.
 */
export function useTableUrlState(options: TableUrlStateOptions = {}): {
  state: DataTableUrlState;
  onStateChange: (state: DataTableState) => void;
  /** The same defaults, so the table knows which sort is "no sort". */
  defaultState: Partial<DataTableUrlState> | undefined;
  /** Set when the URL's `size` was out of range and adjusted; the table shows a notice. */
  pageSizeAdjusted: 'min' | 'max' | null;
} {
  const { prefix, defaults, maxPageSize } = options;
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname() ?? '';
  const search = searchParams?.toString() ?? '';

  const read = React.useCallback(() => new URLSearchParams(search), [search]);
  const write = React.useCallback(
    (params: URLSearchParams) => {
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [router, pathname],
  );

  const storageKey = maxPageSize != null ? `dss:table-size:${pathname}:${prefix ?? ''}` : undefined;

  const { state, onStateChange, pageSizeAdjusted } = useDataTableUrlState({
    read,
    write,
    prefix,
    defaults,
    maxPageSize,
    storageKey,
  });
  return { state, onStateChange, defaultState: defaults, pageSizeAdjusted };
}
