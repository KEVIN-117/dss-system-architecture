export type SortDirection = 'asc' | 'desc';

export interface SortSpec {
  field: string;
  direction: SortDirection;
}

/** A list request as the portals and the BFF exchange it. `page` is 0-based, like the services. */
export interface ListQuery {
  page: number;
  size: number;
  sort: SortSpec[];
  q?: string;
  filters: Record<string, string | string[]>;
}

/** A page of a list; `sort` echoes the order that was applied. */
export interface Page<T> {
  items: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
  sort: SortSpec[];
}

/**
 * - `date` accepts `YYYY-MM-DD` and ISO date-times by default; `format` narrows it to one of them.
 * - `id` is a free-form identifier or number, checked against `pattern` when given (any non-empty value otherwise).
 */
export type FilterRule =
  | { kind: 'text'; maxLength: number }
  | { kind: 'enum'; values: readonly string[]; multiple?: boolean }
  | { kind: 'date'; format?: 'date' | 'datetime' | 'any' }
  | { kind: 'id'; pattern?: RegExp }
  | { kind: 'boolean' };

/** What one resource accepts: an allowlist of sortable and filterable fields plus the size limits. */
export interface ListQueryPolicy {
  defaultSize: number;
  maxSize: number;
  /** Public field names allowed in `sort`. */
  sortable: readonly string[];
  defaultSort: SortSpec[];
  filters: Record<string, FilterRule>;
  /** Whether `q` is allowed, and its maximum length. */
  search?: { maxLength: number } | false;
}

export type ParseListQueryResult =
  | { ok: true; query: ListQuery }
  | { ok: false; errors: string[] };
