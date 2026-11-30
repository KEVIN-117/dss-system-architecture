import type { SortingState } from '@tanstack/react-table';
import type {
  DataTableColumnFilter,
  DataTableDateRange,
  DataTableSort,
} from './types';

/** Lower-cases and strips diacritics so "Acción" matches "accion". */
export function normalizeText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();
}

function parseIsoDay(iso: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

/** Inclusive by calendar day, in local time. */
export function matchesDateRange(value: unknown, range: DataTableDateRange): boolean {
  const from = range.from ? parseIsoDay(range.from) : null;
  const to = range.to ? parseIsoDay(range.to) : null;
  if (!from && !to) return true;
  if (value == null || value === '') return false;
  const date = value instanceof Date ? value : new Date(value as string | number);
  const time = date.getTime();
  if (Number.isNaN(time)) return false;
  if (from && time < from.getTime()) return false;
  if (to && time >= to.getTime() + 24 * 60 * 60 * 1000) return false;
  return true;
}

/** Keeps only the digits of `value` (numeric column filter). */
export function digitsOnly(value: string): string {
  return value.replace(/\D+/g, '');
}

export function isDateRange(value: unknown): value is DataTableDateRange {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isFilterValueActive(value: unknown): boolean {
  if (value == null) return false;
  if (typeof value === 'string') return value.trim() !== '';
  if (isDateRange(value)) return Boolean(value.from || value.to);
  return true;
}

export function activeColumnFilters(filters: DataTableColumnFilter[]): DataTableColumnFilter[] {
  return filters.filter((f) => isFilterValueActive(f.value));
}

/** Returns a copy of `filters` with `id` set (or removed when the value is empty). */
export function setColumnFilter(
  filters: DataTableColumnFilter[],
  id: string,
  value: unknown,
): DataTableColumnFilter[] {
  const rest = filters.filter((f) => f.id !== id);
  return isFilterValueActive(value) ? [...rest, { id, value }] : rest;
}

/**
 * Sort cycle: asc → desc → none. The default-sort column only flips between
 * its two directions (starting at its default direction). A column limited to
 * one direction (`directions`) always resolves to that direction.
 */
export function nextSorting(
  current: SortingState,
  id: string,
  defaultSort?: DataTableSort,
  directions?: ('asc' | 'desc')[],
): DataTableSort[] {
  if (directions && directions.length === 1) {
    return [{ id, desc: directions[0] === 'desc' }];
  }
  const active = current.find((s) => s.id === id);
  if (directions && directions.length > 1 && !defaultSort) {
    // Cycle only within the allowed directions, then back to none.
    if (!active) return [{ id, desc: directions[0] === 'desc' }];
    const index = directions.indexOf(active.desc ? 'desc' : 'asc');
    const next = directions[index + 1];
    return next ? [{ id, desc: next === 'desc' }] : [];
  }
  if (defaultSort && defaultSort.id === id) {
    return [{ id, desc: active ? !active.desc : defaultSort.desc }];
  }
  if (!active) return [{ id, desc: false }];
  if (!active.desc) return [{ id, desc: true }];
  return [];
}
