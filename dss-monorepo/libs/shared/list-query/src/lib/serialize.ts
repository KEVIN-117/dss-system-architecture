import { isDefaultSort } from './parse.js';
import type { ListQuery, ListQueryPolicy } from './types.js';

/**
 * Writes a query as URL parameters (`page`, `size`, `sort=field,dir` repeated, `q`, one parameter per filter,
 * repeated for lists). With `policy`, values equal to the defaults are omitted. Empty values are never written.
 */
export function serializeListQuery(query: Partial<ListQuery>, policy?: ListQueryPolicy): URLSearchParams {
  const params = new URLSearchParams();
  if (query.page !== undefined && !(policy && query.page === 0)) params.set('page', String(query.page));
  if (query.size !== undefined && !(policy && query.size === policy.defaultSize)) params.set('size', String(query.size));
  if (query.sort && query.sort.length > 0 && !(policy && isDefaultSort(query.sort, policy))) {
    for (const { field, direction } of query.sort) params.append('sort', `${field},${direction}`);
  }
  if (query.q) params.set('q', query.q);
  for (const [name, value] of Object.entries(query.filters ?? {})) {
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item !== '') params.append(name, item);
    }
  }
  return params;
}
