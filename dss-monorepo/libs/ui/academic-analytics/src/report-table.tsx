'use client';

import { DataTable, MAX_PAGE_SIZE, type DataTableProps, type XlsxValue } from '@dss-monorepo/design-system';

import { useCanExportReports } from './use-can-export-reports';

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
 *
 * The Excel cell holds the raw number, not the formatted text: a masked or non finite value is the placeholder.
 * `percent: true` marks a column of percentage points (0 to 100, as `45.3` for 45,3 %); `percent: 'fraction'` one
 * that already holds fractions (0 to 1). Both are written as a fraction with a percent format.
 */
export function numberColumn<T>(
  id: string,
  label: string,
  get: (row: T) => number | null,
  format: (value: number | null) => string,
  options: {
    cellClassName?: (row: T) => string | undefined;
    percent?: true | 'fraction';
  } = {},
): ReportColumn<T> {
  const xlsx = (row: T): XlsxValue => {
    const value = get(row);
    if (value === null || !Number.isFinite(value)) return MASKED_PLACEHOLDER;
    if (!options.percent) return value;
    // toPrecision drops the float noise of the division (45.3 / 100 is 0.45299999999999996).
    const fraction = options.percent === 'fraction' ? value : Number((value / 100).toPrecision(15));
    return { value: fraction, format: '0.0%' };
  };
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
      xlsx,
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
 * columns only, column sorting, 20 rows per page by default (free size up to 500) and CSV or Excel of the filtered + sorted rows.
 */
export function ReportTable<T extends { id: string }>({
  caption,
  columns,
  rows,
  empty,
  filename,
  search = true,
  pageSize = 20,
  pageSizeStorageKey,
  hidePaginationWhenSinglePage = false,
}: {
  caption: string;
  columns: ReportColumn<T>[];
  rows: T[];
  empty: string;
  /** CSV file name, without extension; the Excel file reuses it. */
  filename: string;
  /** `false` for short fixed tables. */
  search?: boolean;
  pageSize?: number;
  /** Makes this browser remember the page size the user chooses for this table (see `DataTable`). */
  pageSizeStorageKey?: string;
  /** Short fixed tables: no pagination bar when everything fits in one page. */
  hidePaginationWhenSinglePage?: boolean;
}) {
  const canExport = useCanExportReports();
  return (
    <DataTable<T>
      caption={caption}
      columns={columns}
      data={rows}
      getRowId={(row) => row.id}
      defaultState={{ pageSize }}
      pageSizeMode="free"
      maxPageSize={MAX_PAGE_SIZE}
      pageSizeStorageKey={pageSizeStorageKey}
      search={search ? { placeholder: 'Buscar en la tabla' } : false}
      showColumnFilters={false}
      exportCsv={canExport ? { filename } : false}
      exportXlsx={canExport}
      emptyMessage={empty}
      hidePaginationWhenSinglePage={hidePaginationWhenSinglePage}
    />
  );
}
