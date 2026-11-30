import * as React from 'react';
import type { Table } from '@tanstack/react-table';
import { Input } from '../../atoms/input';
import { Select } from '../../atoms/select';
import { TableHead, TableRow } from '../../molecules/table';
import { DebouncedInput } from './debounced-input';
import { digitsOnly, isDateRange } from './filters';
import type { DataTableDateRange, DataTableState } from './types';

interface Props<T> {
  table: Table<T>;
  state: DataTableState;
  onFilterChange: (columnId: string, value: unknown) => void;
}

/** Second header row: one filter control per visible column that declares one. */
export function FilterRow<T>({ table, state, onFilterChange }: Props<T>) {
  const valueOf = (id: string) => state.columnFilters.find((f) => f.id === id)?.value;

  return (
    <TableRow className="max-sm:hidden hover:bg-transparent">
      {table.getVisibleLeafColumns().map((column) => {
        const meta = column.columnDef.meta;
        const filter = meta?.filter;
        const label = meta?.label ?? column.id;
        const current = valueOf(column.id);
        let control: React.ReactNode = null;

        if (filter?.type === 'text') {
          control = (
            <DebouncedInput
              size="sm"
              className="h-9 min-w-28 text-sm"
              type="search"
              placeholder={filter.placeholder ?? `Filtrar ${label.toLowerCase()}`}
              aria-label={`Filtrar por ${label}`}
              value={typeof current === 'string' ? current : ''}
              onCommit={(next) => onFilterChange(column.id, next)}
            />
          );
        } else if (filter?.type === 'number') {
          control = (
            <DebouncedInput
              size="sm"
              className="h-9 min-w-24 text-sm"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              placeholder={filter.placeholder ?? `Filtrar ${label.toLowerCase()}`}
              aria-label={`Filtrar por ${label}`}
              value={typeof current === 'string' ? current : ''}
              sanitize={digitsOnly}
              onCommit={(next) => onFilterChange(column.id, next)}
            />
          );
        } else if (filter?.type === 'select') {
          control = (
            <Select
              size="lg"
              className="min-w-28 text-sm"
              aria-label={`Filtrar por ${label}`}
              value={typeof current === 'string' ? current : ''}
              onChange={(event) => onFilterChange(column.id, event.target.value)}
            >
              <option value="">Todos</option>
              {filter.options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          );
        } else if (filter?.type === 'date-range') {
          const range: DataTableDateRange = isDateRange(current) ? current : {};
          control = (
            <div className="flex gap-1.5">
              <Input
                type="date"
                size="sm"
                className="h-9 min-w-32 text-sm"
                aria-label={`Filtrar por ${label}: desde`}
                value={range.from ?? ''}
                max={range.to || undefined}
                onChange={(event) =>
                  onFilterChange(column.id, { ...range, from: event.target.value || undefined })
                }
              />
              <Input
                type="date"
                size="sm"
                className="h-9 min-w-32 text-sm"
                aria-label={`Filtrar por ${label}: hasta`}
                value={range.to ?? ''}
                min={range.from || undefined}
                onChange={(event) =>
                  onFilterChange(column.id, { ...range, to: event.target.value || undefined })
                }
              />
            </div>
          );
        }

        return (
          <TableHead
            key={column.id}
            scope="col"
            className="h-auto bg-card px-3 py-2 font-normal normal-case tracking-normal"
          >
            {control}
          </TableHead>
        );
      })}
    </TableRow>
  );
}
