import {
  isDefaultSort,
  parseListQuery,
  serializeListQuery,
  type ListQuery,
  type ListQueryPolicy,
  type RawPage,
} from '@dss-monorepo/list-query';
import { NextResponse } from 'next/server';

/**
 * A resource's list policy plus how the BFF treats it.
 *
 * - `upstreamSort`: `fixed` while the service always uses its own ORDER BY: only that order is accepted
 *   and nothing is forwarded. `forwarded` once the service takes `sort` (TBL-103): `sortable` is then
 *   the allowlist and the order is forwarded.
 * - `rejectUnknownParams`: routes that already refused unknown query parameters keep doing so.
 * - `upstreamSearchParam`: name the service uses for the free-text search when it is not `q`
 *   (IAM clients: `search`).
 */
export interface BffListPolicy extends ListQueryPolicy {
  upstreamSort: 'fixed' | 'forwarded';
  rejectUnknownParams?: boolean;
  upstreamSearchParam?: string;
}

export type ReadListQueryResult =
  | { ok: true; query: ListQuery }
  | { ok: false; response: NextResponse };

/** Parses the list parameters of `request`, or answers 400 `{ error, code: 'INVALID_QUERY', details }`. */
export function readListQuery(request: Request, policy: BffListPolicy): ReadListQueryResult {
  const params = new URL(request.url).searchParams;
  const errors: string[] = [];

  if (policy.rejectUnknownParams) {
    const known = new Set(['page', 'size', 'sort', ...(policy.search ? ['q'] : []), ...Object.keys(policy.filters)]);
    for (const key of new Set(params.keys())) {
      if (!known.has(key)) errors.push(`Parámetro no admitido: "${key.length > 60 ? `${key.slice(0, 60)}…` : key}".`);
    }
  }

  const parsed = parseListQuery(params, policy);
  if (!parsed.ok) errors.push(...parsed.errors);
  else if (policy.upstreamSort === 'fixed' && !isDefaultSort(parsed.query.sort, policy)) {
    errors.push('Este recurso aún no admite otro orden.');
  }

  if (errors.length > 0 || !parsed.ok) return { ok: false, response: invalidQuery(errors) };
  return { ok: true, query: parsed.query };
}

export function invalidQuery(details: string[]): NextResponse {
  // Portals show `error` verbatim, so it carries a readable message; `code` is for programs.
  return NextResponse.json(
    { error: `Parámetros de consulta no válidos: ${details.join(' ')}`, code: 'INVALID_QUERY', details },
    { status: 400 },
  );
}

/** Parameters to send upstream: page, size, `q` and filters; `sort` only when the service takes it. */
export function upstreamListParams(query: ListQuery, policy: BffListPolicy): URLSearchParams {
  const params = serializeListQuery({ ...query, sort: policy.upstreamSort === 'forwarded' ? query.sort : [] });
  const searchParam = policy.upstreamSearchParam;
  if (searchParam && searchParam !== 'q' && params.has('q')) {
    const search = params.get('q') as string;
    params.delete('q');
    params.set(searchParam, search);
  }
  return params;
}

export function isRawPage(value: unknown): value is RawPage<unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const page = value as Record<string, unknown>;
  return (
    (Array.isArray(page['items']) || Array.isArray(page['content'])) &&
    ['page', 'size', 'totalElements', 'totalPages'].every((key) => typeof page[key] === 'number')
  );
}
