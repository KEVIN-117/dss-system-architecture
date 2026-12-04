import * as React from 'react';
import type { Table } from '@tanstack/react-table';
import { Columns3, Download, ListFilter, Search } from 'lucide-react';
import { cn } from 'cn';
import { Button } from '../../atoms/button';
import {
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRoot,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../atoms/dropdown';
import { DebouncedInput } from './debounced-input';
import type { DataTableQuickFilter, DataTableState } from './types';

interface Props<T> {
  table: Table<T>;
  state: DataTableState;
  caption: string;
  search: { placeholder?: string; label?: string } | false;
  quickFilters: DataTableQuickFilter[];
  /** Counts shown on chips, already resolved. */
  quickCounts: Record<string, number | undefined>;
  hasColumnFilters: boolean;
  showFilterRow: boolean;
  onToggleFilterRow: () => void;
  onSearch: (value: string) => void;
  onQuickFilter: (columnId: string, value: string) => void;
  onColumnVisibility: (columnId: string, visible: boolean) => void;
  onExport?: () => void;
  onExportXlsx?: () => void;
  /** The export in progress: its button shows the spinner and the other one is disabled. */
  exporting?: 'csv' | 'xlsx' | null;
  actions?: React.ReactNode;
}

export function Toolbar<T>({
  table,
  state,
  caption,
  search,
  quickFilters,
  quickCounts,
  hasColumnFilters,
  showFilterRow,
  onToggleFilterRow,
  onSearch,
  onQuickFilter,
  onColumnVisibility,
  onExport,
  onExportXlsx,
  exporting = null,
  actions,
}: Props<T>) {
  const hideable = table
    .getAllLeafColumns()
    .filter((c) => c.columnDef.meta?.hideable !== false && c.columnDef.meta?.label);

  return (
    <div
      data-slot="data-table-toolbar"
      className="flex flex-wrap items-center gap-2.5 border-b border-border p-3.5"
    >
      {search !== false ? (
        <div className="min-w-60 flex-[1_1_16rem]">
          <DebouncedInput
            type="search"
            size="lg"
            iconLeft={<Search aria-hidden="true" className="size-4" />}
            placeholder={search?.placeholder ?? 'Buscar'}
            aria-label={search?.label ?? `Buscar en ${caption}`}
            value={state.globalFilter}
            onCommit={onSearch}
          />
        </div>
      ) : null}

      {quickFilters.map((group) => {
        const current = state.columnFilters.find((f) => f.id === group.columnId)?.value;
        return (
          <div
            key={group.columnId}
            role="group"
            aria-label={group.label}
            className="flex flex-wrap gap-1.5"
          >
            {group.options.map((option) => {
              const pressed = current === option.value;
              const count = option.count ?? quickCounts[`${group.columnId}:${option.value}`];
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={pressed}
                  onClick={() => onQuickFilter(group.columnId, option.value)}
                  className={cn(
                    'min-h-9 rounded-full border border-border px-3 text-sm font-medium outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/60',
                    pressed && 'border-primary bg-secondary text-secondary-foreground',
                  )}
                >
                  {option.label}
                  {count != null ? (
                    <span className="ml-1.5 font-normal text-muted-foreground tabular-nums">
                      {count}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        );
      })}

      <span className="flex-1" />

      {actions}

      {hasColumnFilters ? (
        <Button
          type="button"
          variant={showFilterRow ? 'secondary' : 'ghost'}
          size="lg"
          aria-pressed={showFilterRow}
          iconLeft={<ListFilter aria-hidden="true" />}
          className="max-sm:hidden"
          onClick={onToggleFilterRow}
        >
          Filtros por columna
        </Button>
      ) : null}

      {hideable.length > 0 ? (
        <DropdownMenuRoot>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="lg"
              iconLeft={<Columns3 aria-hidden="true" />}
            >
              Columnas
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-auto min-w-52">
            <DropdownMenuLabel>Columnas visibles</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {hideable.map((column) => (
              <DropdownMenuCheckboxItem
                key={column.id}
                className="min-h-9"
                checked={column.getIsVisible()}
                onSelect={(event) => event.preventDefault()}
                onCheckedChange={(checked) => onColumnVisibility(column.id, checked === true)}
              >
                {column.columnDef.meta?.label}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenuRoot>
      ) : null}

      {onExport ? (
        <Button
          type="button"
          variant="outline"
          size="lg"
          iconLeft={<Download aria-hidden="true" />}
          loading={exporting === 'csv'}
          disabled={exporting === 'xlsx'}
          onClick={onExport}
        >
          Exportar CSV
        </Button>
      ) : null}

      {onExportXlsx ? (
        <Button
          type="button"
          variant="outline"
          size="lg"
          iconLeft={<Download aria-hidden="true" />}
          loading={exporting === 'xlsx'}
          disabled={exporting === 'csv'}
          onClick={onExportXlsx}
        >
          Exportar Excel
        </Button>
      ) : null}
    </div>
  );
}
