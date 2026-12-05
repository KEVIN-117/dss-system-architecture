import type { ColumnDef, RowData } from '@tanstack/react-table';
import type * as React from 'react';
import type { XlsxValue } from './xlsx';

export type DataTableFilter =
  | { type: 'text'; placeholder?: string }
  | { type: 'number'; placeholder?: string }
  | { type: 'select'; options: { value: string; label: string }[] }
  | { type: 'date-range' };

/** Value stored in `columnFilters` for a `date-range` filter (ISO `YYYY-MM-DD`). */
export interface DataTableDateRange {
  from?: string;
  to?: string;
}

export type DataTableMobileRole = 'title' | 'meta' | 'badge' | 'action' | 'hidden';

/** Read through `ColumnDef['meta']`; every DataTable column must declare a `label`. */
export interface DataTableColumnMeta<TData = unknown> {
  /** Human label: header text, filter aria-labels, tags and CSV header. */
  label: string;
  filter?: DataTableFilter;
  align?: 'left' | 'right';
  /** Default true. Set false to keep the column out of the "Columnas" menu. */
  hideable?: boolean;
  /** Role of the cell when rows collapse into cards (<640px). Default `meta`. */
  mobile?: DataTableMobileRole;
  /** `false` leaves the column out of the CSV; a function overrides the value. */
  csv?: false | ((row: TData) => string);
  /**
   * Value of the Excel cell: text, a number, or a number with its display format (e.g. `'0.0%'`, where the number is
   * the fraction: 0.453). Without it a finite number with no `csv` is written as a number and anything else as the
   * CSV text.
   */
  xlsx?: (row: TData) => XlsxValue;
  /** Text used by the global search when the cell value is not a string/number. */
  searchText?: (row: TData) => string;
  /** `false` keeps the column out of the global search (e.g. measure columns). */
  searchable?: false;
  /**
   * Directions the header button may select. `['desc']` fixes the sort of the
   * column to descending (the indicator stays, the button no longer cycles).
   */
  sortDirections?: ('asc' | 'desc')[];
}

declare module '@tanstack/react-table' {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars, @typescript-eslint/no-empty-object-type, @typescript-eslint/no-empty-interface
  interface ColumnMeta<TData extends RowData, TValue>
    extends DataTableColumnMeta<TData> {}
}

export interface DataTableSort {
  id: string;
  desc: boolean;
}

export interface DataTableColumnFilter {
  id: string;
  /** string for text/select, {@link DataTableDateRange} for date-range. */
  value: unknown;
}

export interface DataTableState {
  /** Zero-based. */
  pageIndex: number;
  pageSize: number;
  sorting: DataTableSort[];
  globalFilter: string;
  columnFilters: DataTableColumnFilter[];
  columnVisibility: Record<string, boolean>;
}

export interface DataTableQuickFilter {
  columnId: string;
  label: string;
  options: { value: string; label: string; count?: number }[];
}

interface DataTableBaseProps<T> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  columns: ColumnDef<T, any>[];
  data: T[];
  getRowId: (row: T) => string;
  /** Required accessible name (rendered as an sr-only `<caption>`). */
  caption: string;
  /** Controlled keys; keys left out stay uncontrolled. */
  state?: Partial<DataTableState>;
  defaultState?: Partial<DataTableState>;
  onStateChange?: (state: DataTableState) => void;
  /** Required in server mode. */
  totalRows?: number;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  search?: { placeholder?: string; label?: string } | false;
  quickFilters?: DataTableQuickFilter[];
  /** Default `[10, 20, 50]`. */
  pageSizeOptions?: number[];
  /**
   * `'options'` (default): a select with `pageSizeOptions`. `'free'`: a numeric input that takes any size from 1 to
   * `maxPageSize`. The server must accept that range.
   */
  pageSizeMode?: 'options' | 'free';
  /** Largest size in `'free'` mode. Default `MAX_PAGE_SIZE` (500). */
  maxPageSize?: number;
  /** Shortcuts under the `'free'` input. Default `[10, 20, 50, 100, 200, 500]`, without the ones above `maxPageSize`. */
  pageSizeSuggestions?: number[];
  /**
   * Remembers, in this browser's `localStorage` (key `dss:table-size:<value>`), the size the user chooses, for tables
   * that keep no state in the URL. Only works with `pageSizeMode="free"`; without it `localStorage` is neither read
   * nor written. The remembered size is read after hydration; a `state.pageSize` from the parent wins over it, and a
   * value outside `1..maxPageSize` is ignored. Only the number of rows is stored.
   */
  pageSizeStorageKey?: string;
  /** Set by `useDataTableUrlState` when the URL's `size` was adjusted; shows the notice. */
  pageSizeAdjusted?: 'min' | 'max' | null;
  /** Default true. */
  showColumnFilters?: boolean;
  emptyMessage?: string;
  toolbarActions?: React.ReactNode;
  className?: string;
  /** Keeps the header visible while the body scrolls (use with `maxHeight`). */
  stickyHeader?: boolean;
  /** Max height of the scroll container (CSS length). Default `32rem` when `stickyHeader`. */
  maxHeight?: string;
  /** Rendered inside `<tfoot>`: pass `<tr>` rows (e.g. a reference row). */
  footer?: React.ReactNode;
  /** Hides the pagination bar when everything fits in one page. */
  hidePaginationWhenSinglePage?: boolean;
}

/** Value of `exportCsv`: `false` turns the export off, the object configures it. */
export type DataTableExportCsv =
  | false
  | {
      filename: string;
      /** Server mode only. May return a promise: the button shows a spinner and `aria-busy` while it is pending. */
      onServerExport?: (state: DataTableState) => void | Promise<unknown>;
    };

/** Server-side Excel export: same contract as `exportCsv.onServerExport`. */
export interface DataTableServerXlsxExport {
  onServerExport: (state: DataTableState) => void | Promise<unknown>;
}

/** Client mode (`mode` omitted or `'client'`). `exportXlsx` as `true` requires `exportCsv`. */
export type DataTableClientProps<T> = DataTableBaseProps<T> & {
  mode?: 'client';
} & (
    | {
        /** Downloads the filtered and sorted rows of the visible columns. */
        exportCsv?: DataTableExportCsv;
        /** No Excel button. */
        exportXlsx?: false;
      }
    | {
        /** Downloads the filtered and sorted rows of the visible columns. */
        exportCsv: DataTableExportCsv;
        /**
         * `true` builds the file in the browser with the same rows and columns as the CSV and the name of
         * `exportCsv.filename`. If `exportCsv` is `false`, the button is hidden. The Excel library loads on the
         * first click.
         */
        exportXlsx: boolean;
      }
  );

/** Server mode: the table asks the server for each page and for the exports. */
export type DataTableServerProps<T> = DataTableBaseProps<T> & {
  mode: 'server';
  /** Calls `exportCsv.onServerExport`. Without it the button is hidden. */
  exportCsv?: DataTableExportCsv;
  /**
   * Calls its own `onServerExport`. The file is never built in the browser. The Excel library is not loaded.
   */
  exportXlsx?: false | DataTableServerXlsxExport;
};

export type DataTableProps<T> = DataTableClientProps<T> | DataTableServerProps<T>;
