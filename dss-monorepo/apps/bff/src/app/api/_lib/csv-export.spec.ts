import { NextResponse } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { authenticateRequest, requirePermissions, openAuthServiceCsvExport } = vi.hoisted(() => ({
  authenticateRequest: vi.fn(),
  requirePermissions: vi.fn(),
  openAuthServiceCsvExport: vi.fn(),
}));

vi.mock('./auth-guard', () => ({ authenticateRequest, requirePermissions }));
vi.mock('@dss-monorepo/auth-connector', () => {
  class AuthServiceClientError extends Error {
    constructor(public readonly status: number) { super('auth-service client error'); }
  }
  class AuthServiceIamError extends AuthServiceClientError {
    constructor(status: number, public readonly title: string | null, public readonly detail: string | null) { super(status); }
  }
  return { AuthServiceClientError, AuthServiceIamError, openAuthServiceCsvExport };
});

import { AuthServiceClientError, AuthServiceIamError } from '@dss-monorepo/auth-connector';

import { GET as iamGet } from '../admin/iam/[...path]/route';
import { GET as exportUsers } from '../admin/users/export/route';

/** The audit CSV is served by the IAM catch-all route (a route directory named `audit/` is gitignored). */
const exportAudit = (request: Request) => iamGet(request, { params: Promise.resolve({ path: ['audit', 'export'] }) });

const admin = { authenticated: true as const, value: { token: 'verified-token', user: { id: 'admin-id' }, roles: ['SUPERADMIN'] } };
const CSV = '﻿Usuario,Nombre\r\nana,Ana\r\n';

function configureBff() {
  vi.stubEnv('AUTH_SERVICE_URL', 'http://auth-service:8000');
  vi.stubEnv('KEYCLOAK_URL', 'http://keycloak:8080');
  vi.stubEnv('KEYCLOAK_REALM', 'uatf-dss-realm');
  vi.stubEnv('KEYCLOAK_AUDIENCE', 'uatf-auth-service');
  vi.stubEnv('KEYCLOAK_BFF_CLIENT_ID', 'dss-bff');
  vi.stubEnv('KEYCLOAK_BFF_CLIENT_SECRET', 'test-secret');
  vi.stubEnv('KEYCLOAK_BFF_REDIRECT_URI', 'http://bff/api/auth/callback');
  vi.stubEnv('KEYCLOAK_BFF_POST_LOGOUT_REDIRECT_URI', 'http://portal/login');
  vi.stubEnv('BFF_DEFAULT_POST_LOGIN_REDIRECT_URI', 'http://portal/');
  vi.stubEnv('BFF_ALLOWED_ORIGINS', 'http://portal');
  vi.stubEnv('BFF_SESSION_SECRET', 'test-session-secret-with-enough-entropy');
}

function csvResponse() {
  return new Response(CSV, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv;charset=UTF-8',
      'Content-Disposition': 'attachment; filename="export-20261130-1200.csv"',
      'Cache-Control': 'no-store',
    },
  });
}

beforeEach(() => {
  configureBff();
  authenticateRequest.mockResolvedValue(admin);
  requirePermissions.mockReturnValue(null);
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

describe.each([
  {
    name: 'users',
    handler: exportUsers,
    url: 'http://bff/api/admin/users/export',
    permission: 'iam:users:export',
    upstreamPath: '/admin/users/export',
    valid: 'q=ana&active=true&role=DECANO&facultyId=4&careerId=INF&sort=name,desc&page=3&size=50',
    forwarded: 'q=ana&active=true&role=DECANO&facultyId=4&careerId=INF&sort=name%2Cdesc',
    invalid: 'sort=password,asc',
  },
  {
    name: 'audit',
    handler: exportAudit,
    url: 'http://bff/api/admin/iam/audit/export',
    permission: 'iam:audit:export',
    upstreamPath: '/admin/iam/audit/export',
    valid: 'actor=ana&q=role&targetType=USER&targetType=ROLE&outcome=FAILURE&sort=actor,asc&page=2&size=10',
    forwarded: 'actor=ana&q=role&targetType=USER&targetType=ROLE&outcome=FAILURE&sort=actor%2Casc',
    invalid: 'outcome=MAYBE',
  },
])('GET export of $name (TBL-103.4)', ({ handler, url, permission, upstreamPath, valid, forwarded, invalid }) => {
  it('requires the export permission, not the read one, before calling auth-service', async () => {
    requirePermissions.mockReturnValue(NextResponse.json({ error: 'Forbidden' }, { status: 403 }));

    const response = await handler(new Request(url));

    expect(response.status).toBe(403);
    expect(requirePermissions).toHaveBeenCalledWith(admin.value, [permission]);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(openAuthServiceCsvExport).not.toHaveBeenCalled();
  });

  it('answers 401 without a session', async () => {
    authenticateRequest.mockResolvedValue({
      authenticated: false,
      response: NextResponse.json({ error: 'Authentication required' }, { status: 401 }),
    });
    expect((await handler(new Request(url))).status).toBe(401);
    expect(openAuthServiceCsvExport).not.toHaveBeenCalled();
  });

  it('rejects an invalid query with the list policy before calling auth-service', async () => {
    const response = await handler(new Request(`${url}?${invalid}`));

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: 'INVALID_QUERY' });
    expect(openAuthServiceCsvExport).not.toHaveBeenCalled();
  });

  it('forwards the validated filters and order with the user token, ignoring page and size', async () => {
    openAuthServiceCsvExport.mockResolvedValue(csvResponse());

    await handler(new Request(`${url}?${valid}`));

    const [baseUrl, token, path, query] = openAuthServiceCsvExport.mock.calls[0] as [string, string, string, URLSearchParams];
    expect([baseUrl, token, path]).toEqual(['http://auth-service:8000', 'verified-token', upstreamPath]);
    const entries = (params: URLSearchParams) => [...params.entries()].map(([k, v]) => `${k}=${v}`).sort();
    expect(entries(query)).toEqual(entries(new URLSearchParams(forwarded)));
    expect(query.has('page')).toBe(false);
    expect(query.has('size')).toBe(false);
  });

  it('streams the upstream body through unread, with its status and download headers, never cached', async () => {
    const upstream = csvResponse();
    openAuthServiceCsvExport.mockResolvedValue(upstream);

    const response = await handler(new Request(url));

    expect(upstream.bodyUsed).toBe(false);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/csv;charset=UTF-8');
    expect(response.headers.get('content-disposition')).toBe('attachment; filename="export-20261130-1200.csv"');
    expect(response.headers.get('cache-control')).toBe('no-store');
    // text() strips the BOM (WHATWG UTF-8 decode); compare the raw bytes streamed to the browser.
    expect(Array.from(new Uint8Array(await response.arrayBuffer()))).toEqual(
      Array.from(new TextEncoder().encode(CSV)),
    );
  });

  it('maps a 403 from auth-service to the usual error JSON', async () => {
    openAuthServiceCsvExport.mockRejectedValue(new AuthServiceIamError(403, 'Forbidden', null));

    const response = await handler(new Request(url));

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'Export forbidden', code: 'Forbidden' });
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('maps the 422 over the row cap, keeping the Spanish message', async () => {
    const detail = 'La exportación supera el máximo de 10000 filas; aplica más filtros.';
    openAuthServiceCsvExport.mockRejectedValue(new AuthServiceIamError(422, 'ExportLimitExceededException', detail));

    const response = await handler(new Request(url));

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: 'Export too large', code: 'ExportLimitExceededException', detail });
  });

  it('reports an unreachable or failing auth-service as a bad gateway without upstream details', async () => {
    openAuthServiceCsvExport.mockRejectedValue(new AuthServiceClientError(500));
    const failing = await handler(new Request(url));
    expect(failing.status).toBe(502);
    expect(await failing.json()).toEqual({ error: 'Auth service is unavailable', upstreamStatus: 500 });

    openAuthServiceCsvExport.mockRejectedValue(new AuthServiceClientError(503));
    expect((await handler(new Request(url))).status).toBe(503);
  });
});
