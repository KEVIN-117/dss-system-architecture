import type { Page, SortSpec } from './types.js';

/** Raw envelope of a service: auth-service sends `content`, dw-control-service sends `items`. */
export interface RawPage<T> {
  items?: T[];
  content?: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

/** Normalises either service envelope to `Page<T>`, echoing the applied `sort`. */
export function toPage<T>(raw: RawPage<T>, sort: SortSpec[]): Page<T> {
  return {
    items: raw.items ?? raw.content ?? [],
    page: raw.page,
    size: raw.size,
    totalElements: raw.totalElements,
    totalPages: raw.totalPages,
    sort: sort.map((spec) => ({ ...spec })),
  };
}
