'use client';

import { DataTable, type DataTableProps } from '@dss-monorepo/design-system';

/** A DataTable column definition, taken from the design system so this lib needs no TanStack dependency. */
export type ReportColumn<T> = DataTableProps<T>['columns'][number];

/** What a report table shows where the BFF masked a small cell (k-anonymity) or there is no value. */
export const MASKED_PLACEHOLDER = '—';

/** Dimension column (year, career, category...): plain text, sorted alphanumerically. */
export function textColumn<T>(
  id: string,
  label: string,
  get: (row: T) => string,
  options: { mobile?: 'title' | 'meta' | 'badge' } = {},
): ReportColumn<T> {
  return {
    id,
    accessorFn: get,
    sortingFn: 'alphanumeric',
    meta: { label, mobile: options.mobile ?? 'meta' },
    cell: ({ row }) => get(row.original),
  };
}

/**
 * Measure column. The BFF sends masked cells as `null`, which `get` returns as `null`: they render with
 * `format` (the placeholder), are exported as the placeholder, and sort after every real value in both
 * directions. The accessor hands TanStack `undefined` for them, the only value `sortUndefined` handles.
 */
export function numberColumn<T>(
  id: string,
  label: string,
  get: (row: T) => number | null,
  format: (value: number | null) => string,
  options: { cellClassName?: (row: T) => string | undefined } = {},
): ReportColumn<T> {
  return {
    id,
    accessorFn: (row) => get(row) ?? undefined,
    sortingFn: 'basic',
    sortUndefined: 'last',
    meta: {
      label,
      align: 'right',
      mobile: 'meta',
      // Search covers the dimension columns; a number typed in the box must not hit measure cells.
      searchable: false,
      csv: (row) => format(get(row)),
    },
    cell: ({ row }) => (
      <span className={['tabular-nums', options.cellClassName?.(row.original)].filter(Boolean).join(' ')}>
        {format(get(row.original))}
      </span>
    ),
  };
}

/**
 * Client-mode DataTable over rows the BFF already returned (and masked): search on the dimension (label)
 * columns only, column sorting, 10 rows per page and CSV of the filtered + sorted rows.
 */
export function ReportTable<T extends { id: string }>({
  caption,
  columns,
  rows,
  empty,
  filename,
  search = true,
  pageSize = 10,
  hidePaginationWhenSinglePage = false,
}: {
  caption: string;
  columns: ReportColumn<T>[];
  rows: T[];
  empty: string;
  /** CSV file name, without extension. */
  filename: string;
  /** `false` for short fixed tables. */
  search?: boolean;
  pageSize?: number;
  /** Short fixed tables: no pagination bar when everything fits in one page. */
  hidePaginationWhenSinglePage?: boolean;
}) {
  return (
    <DataTable<T>
      caption={caption}
      columns={columns}
      data={rows}
      getRowId={(row) => row.id}
      defaultState={{ pageSize }}
      search={search ? { placeholder: 'Buscar en la tabla' } : false}
      showColumnFilters={false}
      exportCsv={{ filename }}
      emptyMessage={empty}
      hidePaginationWhenSinglePage={hidePaginationWhenSinglePage}
    />
  );
}
