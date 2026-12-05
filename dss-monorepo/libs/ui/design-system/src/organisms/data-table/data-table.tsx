'use client';

import * as React from 'react';
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type FilterFn,
  type Row,
  type Updater,
} from '@tanstack/react-table';
import { cn } from 'cn';
import { Button } from '../../atoms/button';
import { Skeleton } from '../../atoms/skeleton';
import { EmptyState, StatusBanner } from '../../molecules/feedback';
import {
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '../../molecules/table';
import { ActiveFilters, type ActiveFilterTag } from './active-filters';
import { ColumnSortButton, toAriaSort } from './column-header';
import { downloadCsv, toCsv, type CsvColumn } from './csv';
import { FilterRow } from './filter-row';
import { downloadXlsx, type XlsxColumn } from './xlsx';
import {
  activeColumnFilters,
  isDateRange,
  matchesDateRange,
  nextSorting,
  normalizeText,
  setColumnFilter,
} from './filters';
import { DataTableHighlightContext } from './highlight';
import { DataTablePagination } from './pagination';
import { readStoredPageSize, storePageSize, useHydrated } from './page-size-storage';
import { DEFAULT_PAGE_SIZE_OPTIONS, MAX_PAGE_SIZE, useDataTableState } from './state';
import { Toolbar } from './toolbar';
import type {
  DataTableFilter,
  DataTableMobileRole,
  DataTableProps,
} from './types';

function resolveUpdater<V>(updater: Updater<V>, previous: V): V {
  return typeof updater === 'function' ? (updater as (old: V) => V)(previous) : updater;
}

function filterFnFor<T>(filter: DataTableFilter | undefined): FilterFn<T> {
  if (filter?.type === 'text') {
    return (row, columnId, value) =>
      normalizeText(row.getValue(columnId)).includes(normalizeText(value));
  }
  if (filter?.type === 'date-range') {
    return (row, columnId, value) =>
      isDateRange(value) ? matchesDateRange(row.getValue(columnId), value) : true;
  }
  return (row, columnId, value) => String(row.getValue(columnId) ?? '') === String(value);
}

/** Global search: accent-insensitive, one column at a time (any column may match). */
const globalFilterFn: FilterFn<unknown> = (row, columnId, query) => {
  const searchText = row.getAllCells().find((c) => c.column.id === columnId)?.column
    .columnDef.meta?.searchText;
  const raw = row.getValue(columnId);
  const text = searchText
    ? searchText(row.original)
    : typeof raw === 'string' || typeof raw === 'number'
      ? String(raw)
      : '';
  return normalizeText(text).includes(normalizeText(String(query).trim()));
};

const MOBILE_CLASS: Record<DataTableMobileRole, string> = {
  title: 'max-sm:order-1 max-sm:col-start-1 max-sm:font-medium',
  meta: 'max-sm:order-3 max-sm:col-start-1 max-sm:text-[13px] max-sm:text-muted-foreground',
  badge: 'max-sm:order-0 max-sm:col-start-2 max-sm:row-start-1 max-sm:justify-self-end',
  action: 'max-sm:order-4 max-sm:col-start-2 max-sm:row-span-3 max-sm:self-end',
  hidden: 'max-sm:hidden',
};

function cellToCsv(value: unknown): string {
  if (value == null) return '';
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

export function DataTable<T>({
  columns,
  data,
  getRowId,
  caption,
  mode = 'client',
  state: controlledState,
  defaultState,
  onStateChange,
  totalRows,
  loading = false,
  error = null,
  onRetry,
  search = {},
  quickFilters = [],
  pageSizeOptions = DEFAULT_PAGE_SIZE_OPTIONS,
  pageSizeMode = 'options',
  maxPageSize,
  pageSizeSuggestions,
  pageSizeStorageKey,
  pageSizeAdjusted,
  showColumnFilters = true,
  exportCsv,
  exportXlsx,
  emptyMessage = 'No hay registros para mostrar',
  toolbarActions,
  className,
  stickyHeader = false,
  maxHeight,
  footer,
  hidePaginationWhenSinglePage = false,
}: DataTableProps<T>) {
  const server = mode === 'server';
  const memoryKey =
    pageSizeMode === 'free' && pageSizeStorageKey ? `dss:table-size:${pageSizeStorageKey}` : null;
  const memoryMax = maxPageSize ?? MAX_PAGE_SIZE;
  // `localStorage` does not exist on the server: the remembered size is read once hydrated.
  const hydrated = useHydrated();
  // The size chosen in this mount belongs to the key it was chosen under: another key uses its own memory.
  const [chosen, setChosen] = React.useState<{ key: string; size: number } | null>(null);
  const chosenSize = chosen != null && chosen.key === memoryKey ? chosen.size : null;
  const rememberedSize = React.useMemo(
    () => (hydrated && memoryKey != null ? readStoredPageSize(memoryKey, memoryMax) : null),
    [hydrated, memoryKey, memoryMax],
  );
  const memorySize = controlledState?.pageSize == null ? (chosenSize ?? rememberedSize) : null;
  const { state, update } = useDataTableState({
    state: memorySize != null ? { ...controlledState, pageSize: memorySize } : controlledState,
    defaultState,
    onStateChange,
    pageSizeOptions,
  });
  const [showFilterRow, setShowFilterRow] = React.useState(showColumnFilters);
  const defaultSort = defaultState?.sorting?.[0];
  const [exporting, setExporting] = React.useState<'csv' | 'xlsx' | null>(null);
  const [exportError, setExportError] = React.useState(false);
  const mounted = React.useRef(true);
  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const tableColumns = React.useMemo(
    () =>
      columns.map((column) =>
        column.filterFn
          ? column
          : ({ ...column, filterFn: filterFnFor<T>(column.meta?.filter) } as ColumnDef<
              T,
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              any
            >),
      ),
    [columns],
  );

  const table = useReactTable<T>({
    data,
    columns: tableColumns,
    getRowId,
    state: {
      sorting: state.sorting,
      globalFilter: state.globalFilter,
      columnFilters: state.columnFilters,
      columnVisibility: state.columnVisibility,
      pagination: { pageIndex: state.pageIndex, pageSize: state.pageSize },
    },
    manualPagination: true,
    manualSorting: server,
    manualFiltering: server,
    pageCount: server
      ? Math.max(1, Math.ceil((totalRows ?? data.length) / state.pageSize))
      : undefined,
    autoResetPageIndex: false,
    enableSortingRemoval: true,
    globalFilterFn: globalFilterFn as FilterFn<T>,
    getColumnCanGlobalFilter: (column) =>
      column.getIsVisible() &&
      column.columnDef.meta?.searchable !== false &&
      (column.accessorFn != null || column.columnDef.meta?.searchText != null),
    onColumnVisibilityChange: (updater) =>
      update({ columnVisibility: resolveUpdater(updater, state.columnVisibility) }, false),
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  const filteredCount = server
    ? (totalRows ?? data.length)
    : table.getFilteredRowModel().rows.length;
  const unfilteredCount = server ? undefined : data.length;
  const pageCount = Math.max(1, Math.ceil(filteredCount / state.pageSize));
  // Client mode: a filter can leave fewer pages than the stored index.
  const pageIndex = server ? state.pageIndex : Math.min(state.pageIndex, pageCount - 1);
  const storedPageIndex = state.pageIndex;
  React.useEffect(() => {
    if (!server && storedPageIndex !== pageIndex) update({ pageIndex }, false);
  }, [server, storedPageIndex, pageIndex, update]);

  const rows = server
    ? table.getRowModel().rows
    : table
        .getPrePaginationRowModel()
        .rows.slice(pageIndex * state.pageSize, (pageIndex + 1) * state.pageSize);
  const visibleColumns = table.getVisibleLeafColumns();
  const hasColumnFilters = table.getAllLeafColumns().some((c) => c.columnDef.meta?.filter);
  const activeFilters = activeColumnFilters(state.columnFilters);
  const hasActiveFilters = state.globalFilter.trim() !== '' || activeFilters.length > 0;
  const sizes = pageSizeOptions.includes(state.pageSize)
    ? pageSizeOptions
    : [...pageSizeOptions, state.pageSize].sort((a, b) => a - b);

  const quickCounts = React.useMemo(() => {
    const counts: Record<string, number> = {};
    if (server) return counts;
    const core = table.getCoreRowModel().rows;
    for (const group of quickFilters) {
      for (const option of group.options) {
        if (option.count != null) continue;
        counts[`${group.columnId}:${option.value}`] = core.filter(
          (row) => String(row.getValue(group.columnId) ?? '') === option.value,
        ).length;
      }
    }
    return counts;
    // `table` is stable; the core model changes with `data`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, quickFilters, server]);

  const setFilter = (columnId: string, value: unknown) =>
    update({ columnFilters: setColumnFilter(state.columnFilters, columnId, value) });

  const clearAll = () => update({ globalFilter: '', columnFilters: [] });

  const tags: ActiveFilterTag[] = [];
  if (state.globalFilter.trim() !== '') {
    tags.push({
      key: 'q',
      label: `Búsqueda: “${state.globalFilter}”`,
      onRemove: () => update({ globalFilter: '' }),
    });
  }
  for (const filter of activeFilters) {
    const column = table.getColumn(filter.id);
    const label = column?.columnDef.meta?.label ?? filter.id;
    let shown: string;
    if (isDateRange(filter.value)) {
      shown = `${filter.value.from ?? '…'} → ${filter.value.to ?? '…'}`;
    } else {
      const value = String(filter.value);
      const meta = column?.columnDef.meta?.filter;
      const options =
        meta?.type === 'select'
          ? meta.options
          : (quickFilters.find((g) => g.columnId === filter.id)?.options ?? []);
      shown = options.find((o) => o.value === value)?.label ?? value;
    }
    tags.push({
      key: `f.${filter.id}`,
      label: `${label}: ${shown}`,
      onRemove: () => setFilter(filter.id, undefined),
    });
  }

  const highlight = React.useMemo(() => {
    const columnQueries: Record<string, string> = {};
    for (const f of state.columnFilters) {
      if (
        typeof f.value === 'string' &&
        table.getColumn(f.id)?.columnDef.meta?.filter?.type === 'text'
      ) {
        columnQueries[f.id] = f.value;
      }
    }
    return { globalQuery: state.globalFilter.trim(), columnQueries };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.globalFilter, state.columnFilters]);

  const canExport = Boolean(exportCsv) && (!server || Boolean(exportCsv && exportCsv.onServerExport));
  const canExportXlsx = server
    ? typeof exportXlsx === 'object'
    : exportXlsx === true && Boolean(exportCsv);
  /** Runs a server export; a returned promise keeps `kind` as the busy export until it settles either way. */
  const runServerExport = (kind: 'csv' | 'xlsx', result: void | Promise<unknown>) => {
    if (result && typeof (result as Promise<unknown>).then === 'function') {
      setExporting(kind);
      const done = () => {
        if (mounted.current) setExporting(null);
      };
      (result as Promise<unknown>).then(done, done);
    }
  };
  /** Rows (filtered and sorted, every page) and columns (visible, exportable) shared by the CSV and Excel files. */
  const exportSelection = () => ({
    rows: table.getPrePaginationRowModel().rows,
    columns: visibleColumns.filter((c) => {
      const csv = c.columnDef.meta?.csv;
      return csv !== false && (c.accessorFn != null || typeof csv === 'function');
    }),
  });
  const handleExportXlsx = () => {
    if (!exportXlsx) return;
    if (server) {
      if (typeof exportXlsx === 'object') runServerExport('xlsx', exportXlsx.onServerExport(state));
      return;
    }
    if (!exportCsv) return;
    const { rows, columns: selected } = exportSelection();
    const xlsxColumns: XlsxColumn<Row<T>>[] = selected.map((c) => {
      const meta = c.columnDef.meta;
      return {
        header: meta?.label ?? c.id,
        get: (row) => {
          if (meta?.xlsx) return meta.xlsx(row.original);
          const value = row.getValue(c.id);
          if (typeof value === 'number' && !meta?.csv) return value;
          return typeof meta?.csv === 'function' ? meta.csv(row.original) : cellToCsv(value);
        },
      };
    });
    setExportError(false);
    setExporting('xlsx');
    downloadXlsx(exportCsv.filename.replace(/\.csv$/i, ''), rows, xlsxColumns)
      .catch(() => {
        if (mounted.current) setExportError(true);
      })
      .finally(() => {
        if (mounted.current) setExporting(null);
      });
  };
  const handleExport = () => {
    if (!exportCsv) return;
    if (server) {
      runServerExport('csv', exportCsv.onServerExport?.(state));
      return;
    }
    const { rows, columns: selected } = exportSelection();
    const csvColumns: CsvColumn<Row<T>>[] = selected.map((c) => {
      const csv = c.columnDef.meta?.csv;
      return {
        header: c.columnDef.meta?.label ?? c.id,
        get: (row) =>
          typeof csv === 'function' ? csv(row.original) : cellToCsv(row.getValue(c.id)),
      };
    });
    downloadCsv(exportCsv.filename, toCsv(rows, csvColumns));
  };

  const showSkeleton = loading && (!server || data.length === 0);
  const refetching = loading && server && data.length > 0;
  const colSpan = Math.max(1, visibleColumns.length);

  let body: React.ReactNode;
  if (error) {
    body = (
      <TableRow className="hover:bg-transparent">
        <TableCell colSpan={colSpan} className="p-4 font-sans">
          <StatusBanner title="No se pudieron cargar los datos" description={error} onRetry={onRetry} />
        </TableCell>
      </TableRow>
    );
  } else if (showSkeleton) {
    body = Array.from({ length: Math.min(state.pageSize, 8) }, (_, i) => (
      <TableRow key={i} className="hover:bg-transparent">
        {visibleColumns.map((column, c) => (
          <TableCell key={column.id} className="px-3 py-3 font-sans">
            <Skeleton
              className="h-3"
              style={{ width: `${40 + ((i * 37 + c * 23) % 50)}%` }}
            />
          </TableCell>
        ))}
      </TableRow>
    ));
  } else if (rows.length === 0) {
    body = (
      <TableRow className="hover:bg-transparent">
        <TableCell colSpan={colSpan} className="p-0 font-sans">
          <EmptyState
            title={hasActiveFilters ? 'Ningún registro coincide con estos filtros' : emptyMessage}
            description={
              hasActiveFilters ? 'Quita algún filtro o amplía el rango de fechas.' : undefined
            }
            action={
              hasActiveFilters ? (
                <Button type="button" variant="outline" size="lg" onClick={clearAll}>
                  Limpiar filtros
                </Button>
              ) : undefined
            }
          />
        </TableCell>
      </TableRow>
    );
  } else {
    body = rows.map((row) => (
      <TableRow
        key={row.id}
        className="border-border/60 hover:bg-muted/60 max-sm:grid max-sm:grid-cols-[1fr_auto] max-sm:gap-x-3 max-sm:gap-y-0.5 max-sm:px-3.5 max-sm:py-3"
      >
        {row.getVisibleCells().map((cell) => {
          const meta = cell.column.columnDef.meta;
          return (
            <TableCell
              key={cell.id}
              className={cn(
                'px-3 py-2.5 font-sans max-sm:border-0 max-sm:p-0',
                meta?.align === 'right' && 'text-right',
                MOBILE_CLASS[meta?.mobile ?? 'meta'],
              )}
            >
              {flexRender(cell.column.columnDef.cell, cell.getContext())}
            </TableCell>
          );
        })}
      </TableRow>
    ));
  }

  return (
    <div
      data-slot="data-table"
      className={cn(
        'overflow-hidden rounded-xl border border-border bg-card text-card-foreground shadow-sm',
        className,
      )}
    >
      <Toolbar
        table={table}
        state={state}
        caption={caption}
        search={search}
        quickFilters={quickFilters}
        quickCounts={quickCounts}
        hasColumnFilters={hasColumnFilters}
        showFilterRow={showFilterRow}
        onToggleFilterRow={() => setShowFilterRow((v) => !v)}
        onSearch={(value) => update({ globalFilter: value })}
        onQuickFilter={(columnId, value) => {
          const current = state.columnFilters.find((f) => f.id === columnId)?.value;
          setFilter(columnId, current === value ? undefined : value);
        }}
        onColumnVisibility={(columnId, visible) =>
          update({ columnVisibility: { ...state.columnVisibility, [columnId]: visible } }, false)
        }
        onExport={canExport ? handleExport : undefined}
        onExportXlsx={canExportXlsx ? handleExportXlsx : undefined}
        exporting={exporting}
        actions={toolbarActions}
      />
      {exportError ? (
        <p role="alert" className="px-4 py-2 text-sm text-destructive">
          No se pudo generar el archivo de Excel. Inténtalo de nuevo o recarga la página.
        </p>
      ) : null}
      <ActiveFilters tags={tags} onClearAll={clearAll} />
      <DataTableHighlightContext.Provider value={highlight}>
        <div
          className={stickyHeader ? 'overflow-auto' : 'overflow-x-auto'}
          style={stickyHeader ? { maxHeight: maxHeight ?? '32rem' } : undefined}
        >
          <table
            aria-busy={loading || undefined}
            className="w-full caption-bottom text-sm"
          >
            <caption className="sr-only">{caption}</caption>
            <TableHeader
              className={cn(
                'border-border bg-muted/40',
                stickyHeader && 'sticky top-0 z-10 bg-muted shadow-[0_1px_0_0_var(--border)]',
              )}
            >
              <TableRow className="border-border max-sm:hidden hover:bg-transparent">
                {table.getHeaderGroups()[0]?.headers.map((header) => {
                  const column = header.column;
                  const meta = column.columnDef.meta;
                  const canSort = column.getCanSort();
                  const direction = column.getIsSorted();
                  return (
                    <TableHead
                      key={header.id}
                      scope="col"
                      aria-sort={canSort ? toAriaSort(direction) : undefined}
                      className={cn(
                        'h-11 px-3 text-xs font-semibold normal-case tracking-normal whitespace-nowrap font-sans',
                        meta?.align === 'right' && 'text-right',
                      )}
                    >
                      {canSort ? (
                        <ColumnSortButton
                          label={meta?.label ?? column.id}
                          direction={direction}
                          align={meta?.align}
                          onToggle={() =>
                            update({
                              sorting: nextSorting(
                                state.sorting,
                                column.id,
                                defaultSort,
                                meta?.sortDirections,
                              ),
                            })
                          }
                        />
                      ) : meta?.label ? (
                        // TanStack fills in a default `header` that returns the column id, so the label wins.
                        meta.label
                      ) : (
                        flexRender(column.columnDef.header, header.getContext())
                      )}
                    </TableHead>
                  );
                })}
              </TableRow>
              {showFilterRow && hasColumnFilters ? (
                <FilterRow table={table} state={state} onFilterChange={setFilter} />
              ) : null}
            </TableHeader>
            <TableBody
              className={cn(refetching && 'opacity-60 transition-opacity')}
              data-refetching={refetching || undefined}
            >
              {body}
            </TableBody>
            {footer && !error ? <TableFooter>{footer}</TableFooter> : null}
          </table>
        </div>
      </DataTableHighlightContext.Provider>
      {error || (hidePaginationWhenSinglePage && pageCount <= 1) ? null : (
        <DataTablePagination
          pageIndex={pageIndex}
          pageSize={state.pageSize}
          total={filteredCount}
          unfilteredTotal={unfilteredCount}
          pageSizeOptions={sizes}
          pageSizeMode={pageSizeMode}
          maxPageSize={maxPageSize}
          pageSizeSuggestions={pageSizeSuggestions}
          pageSizeAdjusted={pageSizeAdjusted}
          disabled={loading}
          onPageChange={(next) => update({ pageIndex: next }, false)}
          onPageSizeChange={(size) => {
            if (memoryKey != null) {
              setChosen({ key: memoryKey, size });
              storePageSize(memoryKey, size);
            }
            update({ pageSize: size });
          }}
        />
      )}
    </div>
  );
}

