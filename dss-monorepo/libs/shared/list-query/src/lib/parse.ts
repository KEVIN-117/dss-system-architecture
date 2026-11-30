import type { FilterRule, ListQueryPolicy, ParseListQueryResult, SortSpec } from './types.js';

const INTEGER = /^\d+$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T/;
const MAX_DATE_LENGTH = 40;
const MAX_ECHO = 60;

/** Reserved parameter names; a filter cannot use them. */
export const RESERVED_PARAMS = ['page', 'size', 'sort', 'q'] as const;

/** Raw input is echoed in messages only up to 60 characters. */
function echo(value: string): string {
  return value.length > MAX_ECHO ? `${value.slice(0, MAX_ECHO)}…` : value;
}

/**
 * Reads a `ListQuery` from URL parameters and validates it against `policy`.
 *
 * Unknown parameters are ignored (forward compatible); invalid values of known parameters are rejected,
 * never clamped. A repeated parameter is an error unless it is `sort` or a `multiple` enum filter.
 * An empty value counts as absent.
 */
export function parseListQuery(params: URLSearchParams, policy: ListQueryPolicy): ParseListQueryResult {
  const errors: string[] = [];

  const page = readInteger(params, 'page', 0, errors, 0, Number.MAX_SAFE_INTEGER);
  const size = readInteger(params, 'size', policy.defaultSize, errors, 1, policy.maxSize);
  const sort = readSort(params, policy, errors);
  const q = readSearch(params, policy, errors);
  const filters: Record<string, string | string[]> = {};
  for (const [name, rule] of Object.entries(policy.filters)) {
    const value = readFilter(params, name, rule, errors);
    if (value !== undefined) filters[name] = value;
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, query: { page, size, sort, ...(q === undefined ? {} : { q }), filters } };
}

function single(params: URLSearchParams, name: string, errors: string[]): string | undefined {
  const values = params.getAll(name);
  if (values.length > 1) {
    errors.push(`El parámetro "${echo(name)}" no puede repetirse.`);
    return undefined;
  }
  return values[0] === '' ? undefined : values[0];
}

function readInteger(
  params: URLSearchParams,
  name: 'page' | 'size',
  fallback: number,
  errors: string[],
  min: number,
  max: number,
): number {
  const raw = single(params, name, errors);
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!INTEGER.test(raw) || !Number.isSafeInteger(value)) {
    errors.push(`"${name}" debe ser un entero no negativo.`);
    return fallback;
  }
  if (value < min || value > max) {
    errors.push(name === 'size' ? `"size" debe estar entre ${min} y ${max}.` : `"${name}" fuera de rango.`);
    return fallback;
  }
  return value;
}

function readSort(params: URLSearchParams, policy: ListQueryPolicy, errors: string[]): SortSpec[] {
  const values = params.getAll('sort').filter((value) => value !== '');
  if (values.length === 0) return policy.defaultSort.map((spec) => ({ ...spec }));
  const sort: SortSpec[] = [];
  for (const value of values) {
    const [field, direction = 'asc', ...rest] = value.split(',');
    if (rest.length > 0 || (direction !== 'asc' && direction !== 'desc')) {
      errors.push(`Dirección de orden inválida en "${echo(value)}"; use asc o desc.`);
    } else if (!policy.sortable.includes(field)) {
      errors.push(`No se puede ordenar por "${echo(field)}".`);
    } else if (sort.some((spec) => spec.field === field)) {
      errors.push(`El campo de orden "${echo(field)}" está repetido.`);
    } else {
      sort.push({ field, direction });
    }
  }
  return sort;
}

function readSearch(params: URLSearchParams, policy: ListQueryPolicy, errors: string[]): string | undefined {
  if (!policy.search) return undefined; // `q` is not accepted: ignored like any unknown parameter.
  const raw = single(params, 'q', errors);
  if (raw === undefined) return undefined;
  if (raw.length > policy.search.maxLength) {
    errors.push(`"q" no puede superar ${policy.search.maxLength} caracteres.`);
    return undefined;
  }
  return raw;
}

function readFilter(
  params: URLSearchParams,
  name: string,
  rule: FilterRule,
  errors: string[],
): string | string[] | undefined {
  if (rule.kind === 'enum' && rule.multiple) {
    const values = params.getAll(name).filter((value) => value !== '');
    if (values.length === 0) return undefined;
    const bad = values.find((value) => !rule.values.includes(value));
    if (bad !== undefined) {
      errors.push(`Valor no permitido para "${name}": "${echo(bad)}".`);
      return undefined;
    }
    return [...new Set(values)];
  }

  const raw = single(params, name, errors);
  if (raw === undefined) return undefined;
  const problem = checkValue(raw, rule);
  if (problem) {
    errors.push(`"${name}": ${problem}`);
    return undefined;
  }
  return raw;
}

function checkValue(value: string, rule: FilterRule): string | null {
  switch (rule.kind) {
    case 'text':
      return value.length > rule.maxLength ? `máximo ${rule.maxLength} caracteres.` : null;
    case 'enum':
      return rule.values.includes(value) ? null : `valor no permitido "${echo(value)}".`;
    case 'boolean':
      return value === 'true' || value === 'false' ? null : 'debe ser true o false.';
    case 'id':
      return rule.pattern ? (rule.pattern.test(value) ? null : 'formato inválido.') : null;
    case 'date':
      return isValidDate(value, rule.format ?? 'any') ? null : 'fecha inválida.';
  }
}

function isValidDate(value: string, format: 'date' | 'datetime' | 'any'): boolean {
  if (value.length > MAX_DATE_LENGTH || Number.isNaN(Date.parse(value))) return false;
  const day = DATE.test(value);
  const dateTime = DATE_TIME.test(value);
  if (day) return format !== 'datetime' && value === new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10);
  return dateTime && format !== 'date';
}

/** True when `query.sort` is exactly the policy's default order. */
export function isDefaultSort(sort: readonly SortSpec[], policy: ListQueryPolicy): boolean {
  return (
    sort.length === policy.defaultSort.length &&
    sort.every((spec, index) => spec.field === policy.defaultSort[index].field && spec.direction === policy.defaultSort[index].direction)
  );
}

