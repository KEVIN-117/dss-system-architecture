import {
  AuthServiceClientError,
  AuthServiceIamError,
  openAuthServiceCsvExport,
} from '@dss-monorepo/auth-connector';
import { NextResponse } from 'next/server';

import { BffConfigurationError, getBffAuthConfig } from '../../../lib/bff-config';
import { withCors } from '../../../lib/cors';
import { authenticateRequest, requirePermissions } from './auth-guard';
import { readListQuery, upstreamListParams, type BffListPolicy } from './list-query';

const NO_STORE = { 'Cache-Control': 'no-store' };

export interface CsvExportRoute {
  /** Permission the export needs; reading the list is not enough (TBL-103.4). */
  permission: string;
  /** Same policy as the list the export mirrors: filters, `q` and `sort` are validated and forwarded; page/size are ignored. */
  policy: BffListPolicy;
  /** auth-service path below `/api/v1`, for example `/admin/users/export`. */
  upstreamPath: string;
}

/**
 * Streams an auth-service CSV export through to the browser (TBL-103.4). The BFF validates the query with the
 * list policy, forwards it with the user's own token and hands back the upstream body unread, with its status
 * and `Content-Type`/`Content-Disposition`, always `Cache-Control: no-store`. auth-service's 403 (missing export
 * permission) and 422 (over the row cap) become the usual error JSON `{ error, code, detail }`; the CSV is
 * never buffered or parsed here.
 */
export async function proxyCsvExport(request: Request, route: CsvExportRoute): Promise<Response> {
  const authentication = await authenticateRequest(request);
  if (!authentication.authenticated) return withCors(request, authentication.response);

  const forbidden = requirePermissions(authentication.value, [route.permission]);
  if (forbidden) return withCors(request, withNoStore(forbidden));

  const parsed = readListQuery(request, route.policy);
  if (!parsed.ok) return withCors(request, withNoStore(parsed.response));
  const query = upstreamListParams(parsed.query, route.policy);
  query.delete('page');
  query.delete('size');

  try {
    const config = getBffAuthConfig();
    const upstream = await openAuthServiceCsvExport(
      config.authServiceUrl,
      authentication.value.token,
      route.upstreamPath,
      query,
      request.signal,
    );
    const headers = new Headers(NO_STORE);
    headers.set('Content-Type', upstream.headers.get('content-type') ?? 'text/csv; charset=utf-8');
    const disposition = upstream.headers.get('content-disposition');
    if (disposition) headers.set('Content-Disposition', disposition);
    return withCors(request, new Response(upstream.body, { status: upstream.status, headers }));
  } catch (error) {
    return withCors(request, mapExportError(error));
  }
}

function mapExportError(error: unknown): NextResponse {
  if (error instanceof BffConfigurationError) {
    console.error('[bff-export] invalid auth-service configuration', error.message);
    return NextResponse.json({ error: 'Export is unavailable' }, { status: 500, headers: NO_STORE });
  }
  if (error instanceof AuthServiceIamError && error.status >= 400 && error.status < 500) {
    return NextResponse.json(
      {
        error: error.status === 403 ? 'Export forbidden' : error.status === 422 ? 'Export too large' : 'Export request rejected',
        ...(error.title ? { code: error.title } : {}),
        ...(error.detail ? { detail: error.detail } : {}),
      },
      { status: error.status, headers: NO_STORE },
    );
  }
  if (error instanceof AuthServiceClientError) {
    const status = error.status === 504 ? 504 : error.status === 503 ? 503 : 502;
    return NextResponse.json({ error: 'Auth service is unavailable', upstreamStatus: error.status }, { status, headers: NO_STORE });
  }
  console.error('[bff-export] auth-service export request failed', error instanceof Error ? error.name : 'unknown');
  return NextResponse.json({ error: 'Auth service is unavailable' }, { status: 502, headers: NO_STORE });
}

function withNoStore<T extends Response>(response: T): T {
  response.headers.set('Cache-Control', 'no-store');
  return response;
}
