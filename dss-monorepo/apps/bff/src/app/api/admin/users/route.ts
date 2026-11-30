import {
  AuthServiceClientError,
  listAdminUsers,
  type AdminUserDirectoryQuery,
} from '@dss-monorepo/auth-connector';
import { toPage, type ListQuery } from '@dss-monorepo/list-query';
import { NextResponse } from 'next/server';

import { BffConfigurationError, getBffAuthConfig } from '../../../../lib/bff-config';
import { withCors } from '../../../../lib/cors';
import { authenticateRequest, requirePermissions } from '../../_lib/auth-guard';
import { readListQuery } from '../../_lib/list-query';
import { USERS_LIST_POLICY } from '../../_lib/list-policies';

export const runtime = 'nodejs';

/** GET /api/admin/users — proxy to the Auth Service directory, gated by `iam:users:read`. */
export async function GET(request: Request): Promise<NextResponse> {
  const authentication = await authenticateRequest(request);
  if (!authentication.authenticated) return withCors(request, authentication.response);

  const forbidden = requirePermissions(authentication.value, ['iam:users:read']);
  if (forbidden) return withCors(request, forbidden);

  const parsed = readListQuery(request, USERS_LIST_POLICY);
  if (!parsed.ok) return withCors(request, parsed.response);
  const { query } = parsed;

  try {
    const config = getBffAuthConfig();
    const page = await listAdminUsers(
      config.authServiceUrl,
      authentication.value.token,
      toDirectoryQuery(query),
      request.signal,
    );
    return withCors(request, NextResponse.json(toPage(page, query.sort), { headers: { 'Cache-Control': 'no-store' } }));
  } catch (error) {
    return withCors(request, mapDirectoryError(error));
  }
}

function toDirectoryQuery(query: ListQuery): AdminUserDirectoryQuery {
  const { role, active, facultyId, careerId } = query.filters as Record<string, string | undefined>;
  return {
    ...(query.q === undefined ? {} : { q: query.q }),
    ...(active === undefined ? {} : { active: active === 'true' }),
    ...(role === undefined ? {} : { role }),
    ...(facultyId === undefined ? {} : { facultyId: Number(facultyId) }),
    ...(careerId === undefined ? {} : { careerId }),
    sort: query.sort,
    page: query.page,
    size: query.size,
  };
}

function mapDirectoryError(error: unknown): NextResponse {
  if (error instanceof BffConfigurationError) {
    console.error('[bff-admin] invalid auth-service configuration', error.message);
    return NextResponse.json({ error: 'Admin integration is unavailable' }, { status: 500 });
  }
  if (error instanceof AuthServiceClientError) {
    const status = error.status === 504 ? 504 : error.status >= 400 && error.status < 500 ? error.status : 502;
    return NextResponse.json({ error: 'Unable to list users', upstreamStatus: error.status }, { status });
  }
  console.error('[bff-admin] auth-service user directory request failed', error);
  return NextResponse.json({ error: 'Auth service is unavailable' }, { status: 502 });
}
