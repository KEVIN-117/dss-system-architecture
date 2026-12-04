import { NextResponse } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { authenticateRequest, requirePermissions } = vi.hoisted(() => ({
  authenticateRequest: vi.fn(),
  requirePermissions: vi.fn(() => null),
}));
vi.mock('../../_lib/auth-guard', () => ({
  authenticateRequest,
  requirePermissions,
}));

import { GET, POST } from './route';

const authentication = {
  authenticated: true as const,
  value: {
    token: 'verified-access-token',
    user: {
      id: 'user-1',
      username: 'director',
      academicContexts: [
        {
          id: 'aaaabbbb-1111-4111-8111-000000000001',
          userId: 'user-1',
          facultyId: 12,
          careerId: '025',
        },
      ],
      roles: ['DIRECTOR'],
    },
    roles: ['DIRECTOR'],
    permissions: ['analytics:read', 'analytics:career'],
  },
};

const adminAuthentication = {
  authenticated: true as const,
  value: {
    token: 'verified-admin-token',
    user: { id: 'admin-1', roles: ['SUPERADMIN'] },
    roles: ['SUPERADMIN'],
    permissions: ['olap:admin'],
  },
};

/** A platform administrator without the OLAP admin permission (D4). */
const superadminWithoutOlapAdmin = {
  authenticated: true as const,
  value: {
    token: 'verified-superadmin-token',
    user: { id: 'admin-2', roles: ['SUPERADMIN'] },
    roles: ['SUPERADMIN'],
    permissions: ['iam:users:write'],
  },
};

const EXECUTE_PATH = ['rest', 'saiku', 'api', 'query', 'execute'];
const PRIVACY_UNIQUE_NAME = '[Measures].[Conteo de privacidad]';

function cellsetResult(rows: Array<[number | null, number | null]>, extra: Record<string, unknown> = {}) {
  const header = (value: string, uniquename: string) => ({
    value,
    type: 'COLUMN_HEADER',
    properties: { uniquename },
  });
  const data = (raw: number | null) => ({
    value: raw === null ? '' : String(raw),
    type: 'DATA_CELL',
    properties: raw === null ? {} : { raw: String(raw) },
  });
  return {
    cellset: [
      [
        { value: 'Carrera', type: 'ROW_HEADER_HEADER', properties: {} },
        header('Matriculados', '[Measures].[Matriculados]'),
        header('Conteo de privacidad', PRIVACY_UNIQUE_NAME),
      ],
      ...rows.map(([measure, count], index) => [
        { value: `C${index}`, type: 'ROW_HEADER', properties: {} },
        data(measure),
        data(count),
      ]),
    ],
    width: 3,
    height: rows.length + 1,
    ...extra,
  };
}

function executeRequest(query: unknown, search = '') {
  return new Request(`http://bff/api/olap/rest/saiku/api/query/execute${search}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/vnd.apache.arrow.stream, application/json;q=0.1',
    },
    body: JSON.stringify(query),
  });
}

function executeQuery(overrides: Record<string, unknown> = {}) {
  return {
    type: 'QUERYMODEL',
    queryModel: {
      axes: {
        FILTER: { hierarchies: [], aggregators: [] },
        COLUMNS: { hierarchies: [], aggregators: ['SUM'] },
        ROWS: {
          hierarchies: [
            {
              name: '[Programa].[Facultad y carrera]',
              levels: { Carrera: { name: 'Carrera', aggregators: ['SUM'] } },
              cmembers: {},
            },
          ],
          aggregators: ['SUM'],
        },
        PAGES: { hierarchies: [], aggregators: [] },
      },
      visualTotals: true,
      visualTotalsPattern: 'Total',
      details: {
        axis: 'COLUMNS',
        location: 'BOTTOM',
        measures: [
          {
            name: 'Matriculados',
            uniqueName: '[Measures].[Matriculados]',
            caption: 'Matriculados',
            type: 'EXACT',
          },
        ],
      },
      ...overrides,
    },
  };
}

const globalAuthentication = {
  authenticated: true as const,
  value: {
    token: 'verified-global-token',
    user: { id: 'rector-1', username: 'rector', roles: ['RECTOR'] },
    roles: ['RECTOR'],
    permissions: ['analytics:read', 'analytics:global'],
  },
};

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('OLAP BFF proxy route', () => {
  it('requires an authenticated session and rejects paths outside Saiku', async () => {
    authenticateRequest.mockResolvedValue({
      authenticated: false,
      response: NextResponse.json(
        { error: 'Authentication required' },
        { status: 401 },
      ),
    });
    const unauthorized = await POST(
      new Request('http://bff/api/olap/rest/saiku/api/graphql', {
        method: 'POST',
      }),
      {
        params: Promise.resolve({ path: ['rest', 'saiku', 'api', 'graphql'] }),
      },
    );
    expect(unauthorized.status).toBe(401);

    authenticateRequest.mockResolvedValue(authentication);
    const invalidPath = await POST(
      new Request('http://bff/api/olap/admin/secrets', { method: 'POST' }),
      { params: Promise.resolve({ path: ['admin', 'secrets'] }) },
    );
    expect(invalidPath.status).toBe(400);

    const traversalPath = await POST(
      new Request('http://bff/api/olap/rest/saiku/../admin/schema', {
        method: 'POST',
      }),
      {
        params: Promise.resolve({
          path: ['rest', 'saiku', '..', 'admin', 'schema'],
        }),
      },
    );
    expect(traversalPath.status).toBe(400);
  });

  it('forwards the verified bearer token to the configured OLAP service', async () => {
    authenticateRequest.mockResolvedValue(adminAuthentication);
    vi.stubEnv('OLAP_SERVICE_URL', 'http://olap-service:8080/');
    const upstream = Response.json({ data: { ping: 'pong' } });
    const fetchMock = vi.fn().mockResolvedValue(upstream);
    vi.stubGlobal('fetch', fetchMock);

    const response = await POST(
      new Request('http://bff/api/olap/rest/saiku/api/graphql?x=1', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ query: '{ ping }' }),
      }),
      {
        params: Promise.resolve({ path: ['rest', 'saiku', 'api', 'graphql'] }),
      },
    );

    expect(response.status).toBe(200);
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      'http://olap-service:8080/rest/saiku/api/graphql?x=1',
    );
    const upstreamOptions = fetchMock.mock.calls[0][1] as RequestInit;
    expect(upstreamOptions.method).toBe('POST');
    expect(new Headers(upstreamOptions.headers).get('authorization')).toBe(
      'Bearer verified-admin-token',
    );
    expect(upstreamOptions.signal).toBeInstanceOf(AbortSignal);
    expect(upstreamOptions.redirect).toBe('manual');
  });

  it('preserves a trailing slash on Saiku endpoint paths', async () => {
    authenticateRequest.mockResolvedValue(authentication);
    vi.stubEnv('OLAP_SERVICE_URL', 'http://olap-service:8080');
    const fetchMock = vi.fn().mockResolvedValue(Response.json([]));
    vi.stubGlobal('fetch', fetchMock);

    const path = [
      'rest',
      'saiku',
      'director',
      'discover',
      'uatf-dw',
      'UATF_DW',
      'UATF_DW',
      'Admisión',
      'metadata',
    ];
    await GET(
      new Request(
        'http://bff/api/olap/rest/saiku/director/discover/uatf-dw/UATF_DW/UATF_DW/Admisi%C3%B3n/metadata/',
      ),
      { params: Promise.resolve({ path }) },
    );

    expect(String(fetchMock.mock.calls[0][0])).toBe(
      'http://olap-service:8080/rest/saiku/director/discover/uatf-dw/UATF_DW/UATF_DW/Admisi%C3%B3n/metadata/',
    );
  });

  it('returns 504 when the OLAP upstream exceeds the proxy timeout', async () => {
    vi.useFakeTimers();
    authenticateRequest.mockResolvedValue(adminAuthentication);
    vi.stubEnv('OLAP_SERVICE_URL', 'http://olap-service:8080');
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_input: string | URL | Request, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () =>
              reject(new DOMException('Aborted', 'AbortError')),
            );
          }),
      ),
    );

    const pending = POST(
      new Request('http://bff/api/olap/rest/saiku/api/graphql', {
        method: 'POST',
        body: JSON.stringify({ query: '{ ping }' }),
      }),
      {
        params: Promise.resolve({ path: ['rest', 'saiku', 'api', 'graphql'] }),
      },
    );
    const assertion = expect(pending).resolves.toMatchObject({ status: 504 });
    await vi.advanceTimersByTimeAsync(30_000);
    await assertion;
  });

  it('rejects users without olap:admin from OLAP admin paths before proxying', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    for (const caller of [authentication, superadminWithoutOlapAdmin]) {
      authenticateRequest.mockResolvedValue(caller);
      const response = await GET(
        new Request('http://bff/api/olap/rest/saiku/admin/schema'),
        {
          params: Promise.resolve({ path: ['rest', 'saiku', 'admin', 'schema'] }),
        },
      );

      expect(response.status).toBe(403);
      await expect(response.json()).resolves.toMatchObject({
        requiredPermissions: ['olap:admin'],
      });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  describe('Saiku exports (EXP-005)', () => {
    const EXPORT_PATH = ['rest', 'saiku', 'api', 'query', 'Q1', 'export', 'csv'];
    const exportRequest = (method: 'GET' | 'POST') =>
      new Request(`http://bff/api/olap/${EXPORT_PATH.join('/')}`, { method });
    const context = { params: Promise.resolve({ path: EXPORT_PATH }) };

    it('answers 401 without a session and never proxies', async () => {
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);
      authenticateRequest.mockResolvedValue({
        authenticated: false,
        response: NextResponse.json({ error: 'Authentication required' }, { status: 401 }),
      });

      expect((await GET(exportRequest('GET'), context)).status).toBe(401);
      expect((await POST(exportRequest('POST'), context)).status).toBe(401);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('answers 403 to analytics:read without olap:admin, and never proxies', async () => {
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);
      authenticateRequest.mockResolvedValue({
        ...authentication,
        value: { ...authentication.value, permissions: ['analytics:read', 'reports:export'] },
      });

      expect((await GET(exportRequest('GET'), context)).status).toBe(403);
      expect((await POST(exportRequest('POST'), context)).status).toBe(403);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  it('rejects the retired OLAP_ADMIN client role (IAM-019)', async () => {
    const legacyAdmin = {
      authenticated: true as const,
      value: {
        token: 'verified-legacy-token',
        user: { id: 'admin-3', roles: [] },
        roles: [],
        permissions: [],
      },
    };
    authenticateRequest.mockResolvedValue(legacyAdmin);
    vi.stubEnv('OLAP_SERVICE_URL', 'http://olap-service:8080');
    vi.stubEnv('OLAP_LEGACY_ROLES_ENABLED', 'true');
    const fetchMock = vi.fn().mockResolvedValue(new Response('[]', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const response = await GET(new Request('http://bff/api/olap/rest/saiku/admin/schema'), {
      params: Promise.resolve({ path: ['rest', 'saiku', 'admin', 'schema'] }),
    });

    expect(response.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('forwards OLAP admin operations with olap:admin, without academic-scope checks', async () => {
    const olapAdminOnly = {
      authenticated: true as const,
      value: {
        token: 'verified-admin-token',
        user: { id: 'admin-4', roles: [] },
        roles: [],
        permissions: ['olap:admin'],
      },
    };
    authenticateRequest.mockResolvedValue(olapAdminOnly);
    vi.stubEnv('OLAP_SERVICE_URL', 'http://olap-service:8080');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('[]', { status: 200 })));

    const response = await GET(
      new Request('http://bff/api/olap/rest/saiku/admin/datasources'),
      {
        params: Promise.resolve({ path: ['rest', 'saiku', 'admin', 'datasources'] }),
      },
    );

    expect(response.status).toBe(200);
    expect(requirePermissions).not.toHaveBeenCalled();
  });

  it('forwards OLAP admin operations only after the olap:admin guard passes', async () => {
    authenticateRequest.mockResolvedValue(adminAuthentication);
    vi.stubEnv('OLAP_SERVICE_URL', 'http://olap-service:8080');
    const fetchMock = vi.fn().mockResolvedValue(
      new Response('[{"name":"academic.xml"}]', {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const response = await GET(
      new Request('http://bff/api/olap/rest/saiku/admin/schema'),
      {
        params: Promise.resolve({ path: ['rest', 'saiku', 'admin', 'schema'] }),
      },
    );

    expect(response.status).toBe(200);
    const upstreamOptions = fetchMock.mock.calls[0][1] as RequestInit;
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      'http://olap-service:8080/rest/saiku/admin/schema',
    );
    expect(new Headers(upstreamOptions.headers).get('authorization')).toBe(
      'Bearer verified-admin-token',
    );
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('keeps ordinary OLAP paths available to users with analytics:read', async () => {
    authenticateRequest.mockResolvedValue(authentication);
    vi.stubEnv('OLAP_ACADEMIC_SCOPE_FILTERS', JSON.stringify({
      career: {
        dimension: 'Ámbito de carrera',
        hierarchy: 'Carrera',
        level: 'Carrera',
        memberTemplate: '[Ámbito de carrera].[Carrera].[Carrera].&[{id}]',
      },
    }));
    vi.stubEnv('OLAP_SERVICE_URL', 'http://olap-service:8080');
    const fetchMock = vi.fn().mockResolvedValue(Response.json(cellsetResult([[5, 9]])));
    vi.stubGlobal('fetch', fetchMock);
    const query = {
      type: 'QUERYMODEL',
      queryModel: {
        axes: {
          FILTER: { hierarchies: [] },
          COLUMNS: { hierarchies: [] },
          ROWS: { hierarchies: [] },
          PAGES: { hierarchies: [] },
        },
        details: { measures: [] },
      },
    };

    const response = await POST(
      new Request('http://bff/api/olap/rest/saiku/api/query/execute', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(query),
      }),
      {
        params: Promise.resolve({
          path: ['rest', 'saiku', 'api', 'query', 'execute'],
        }),
      },
    );

    expect(response.status).toBe(200);
    expect(requirePermissions).toHaveBeenCalledWith(authentication.value, [
      'analytics:read',
    ]);
    const upstreamOptions = fetchMock.mock.calls[0][1] as RequestInit;
    expect(JSON.parse(String(upstreamOptions.body))).toMatchObject({
      queryModel: {
        axes: {
          FILTER: {
            hierarchies: [
              {
                name: '[Ámbito de carrera].[Carrera]',
                dimension: 'Ámbito de carrera',
              },
            ],
          },
        },
      },
    });
  });

  it('gives SUPERADMIN no implicit data access and lets olap:admin skip the academic scope (IAM-014)', async () => {
    vi.stubEnv('OLAP_SERVICE_URL', 'http://olap-service:8080');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ ok: true })));
    const graphql = () =>
      POST(
        new Request('http://bff/api/olap/rest/saiku/api/graphql', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ query: '{ ping }' }),
        }),
        { params: Promise.resolve({ path: ['rest', 'saiku', 'api', 'graphql'] }) },
      );

    authenticateRequest.mockResolvedValue(superadminWithoutOlapAdmin);
    requirePermissions.mockReturnValueOnce(
      NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }) as never,
    );
    expect((await graphql()).status).toBe(403);
    expect(requirePermissions).toHaveBeenCalledWith(superadminWithoutOlapAdmin.value, ['analytics:read']);

    requirePermissions.mockClear();
    authenticateRequest.mockResolvedValue(adminAuthentication);
    expect((await graphql()).status).toBe(200);
    expect(requirePermissions).not.toHaveBeenCalled();
  });
  describe('k-anonymity on non-admin query execution (OLAP-101)', () => {
    const careerScopes = JSON.stringify({
      career: {
        dimension: 'Ámbito de carrera',
        hierarchy: 'Carrera',
        level: 'Carrera',
        memberTemplate: '[Ámbito de carrera].[Carrera].[Carrera].&[{id}]',
      },
    });
    const run = (query: unknown, upstream: Response, search = '') => {
      vi.stubEnv('OLAP_ACADEMIC_SCOPE_FILTERS', careerScopes);
      vi.stubEnv('OLAP_SERVICE_URL', 'http://olap-service:8080');
      const fetchMock = vi.fn().mockResolvedValue(upstream);
      vi.stubGlobal('fetch', fetchMock);
      return POST(executeRequest(query, search), {
        params: Promise.resolve({ path: EXECUTE_PATH }),
      }).then((response) => ({ response, fetchMock }));
    };

    it('injects the privacy measure, forces JSON, strips totals and masks cells below k', async () => {
      authenticateRequest.mockResolvedValue(authentication);
      const { response, fetchMock } = await run(
        executeQuery(),
        Response.json(
          cellsetResult([[100, 4], [200, 5], [300, null]], {
            rowTotalsLists: [[{ cells: [[{ value: '600' }]] }]],
            colTotalsLists: [[{ cells: [[{ value: '600' }]] }]],
            query: {
              queryModel: {
                details: {
                  measures: [
                    { name: 'Matriculados', uniqueName: '[Measures].[Matriculados]' },
                    { name: 'Conteo de privacidad', uniqueName: PRIVACY_UNIQUE_NAME },
                  ],
                },
              },
            },
          }),
          { headers: { 'content-length': '999999' } },
        ),
        '?format=arrow',
      );

      const [target, options] = fetchMock.mock.calls[0] as [URL, RequestInit];
      expect(String(target)).not.toContain('format=');
      const headers = new Headers(options.headers);
      expect(headers.get('accept')).toBe('application/json');
      const sent = JSON.parse(String(options.body));
      expect(sent.queryModel.details.measures.map((m: { uniqueName: string }) => m.uniqueName)).toEqual([
        '[Measures].[Matriculados]',
        PRIVACY_UNIQUE_NAME,
      ]);
      expect(sent.queryModel.details.axis).toBe('COLUMNS');
      expect(sent.queryModel.visualTotals).toBe(false);
      type SentAxis = {
        aggregators: unknown[];
        hierarchies: Array<{ levels: Record<string, { aggregators?: unknown[] }> }>;
      };
      for (const axis of Object.values(sent.queryModel.axes) as SentAxis[]) {
        // olap-service rejects unknown ThinAxis fields; the JSON name is `aggregators`.
        expect(axis).not.toHaveProperty('aggs');
        expect(axis.aggregators).toEqual([]);
        for (const hierarchy of axis.hierarchies) {
          for (const level of Object.values(hierarchy.levels)) {
            expect(level.aggregators).toEqual([]);
          }
        }
      }

      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toContain('application/json');
      expect(response.headers.get('content-length')).not.toBe('999999');
      const body = await response.json();
      expect(body).not.toHaveProperty('rowTotalsLists');
      expect(body).not.toHaveProperty('colTotalsLists');
      expect(body.width).toBe(2);
      expect(body.cellset.map((row: Array<{ value: string; type: string }>) => row.map((c) => c.value))).toEqual([
        ['Carrera', 'Matriculados'],
        ['C0', ''],
        ['C1', '200'],
        ['C2', ''],
      ]);
      expect(body.cellset[1][1].type).toBe('EMPTY');
      expect(JSON.stringify(body)).not.toContain('privacidad');
    });

    it('masks global-scope (rector) results too, without adding a scope filter', async () => {
      authenticateRequest.mockResolvedValue(globalAuthentication);
      const { response, fetchMock } = await run(
        executeQuery(),
        Response.json(cellsetResult([[10, 2], [20, 8]])),
      );
      const sent = JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body));
      expect(sent.queryModel.axes.FILTER.hierarchies).toEqual([]);
      expect(sent.queryModel.details.measures.at(-1).uniqueName).toBe(PRIVACY_UNIQUE_NAME);
      const body = await response.json();
      expect(body.cellset[1][1].value).toBe('');
      expect(body.cellset[2][1].value).toBe('20');
    });

    it('rejects a client that requests the privacy measure', async () => {
      authenticateRequest.mockResolvedValue(authentication);
      const query = executeQuery();
      query.queryModel.details.measures.push({
        name: 'Conteo de privacidad',
        uniqueName: PRIVACY_UNIQUE_NAME,
        caption: 'Conteo de privacidad',
        type: 'EXACT',
      });
      const { response, fetchMock } = await run(query, Response.json({}));
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({ code: 'MEASURE_FORBIDDEN' });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('rejects measures placed on the ROWS axis and raw MDX queries', async () => {
      authenticateRequest.mockResolvedValue(globalAuthentication);
      const rows = executeQuery();
      rows.queryModel.details.axis = 'ROWS';
      const first = await run(rows, Response.json({}));
      expect(first.response.status).toBe(400);
      await expect(first.response.json()).resolves.toMatchObject({ code: 'MEASURES_AXIS_UNSUPPORTED' });

      const second = await run({ type: 'MDX', mdx: 'SELECT FROM [x]' }, Response.json({}));
      expect(second.response.status).toBe(400);
      expect(second.fetchMock).not.toHaveBeenCalled();
    });

    it('returns 502 without data when the upstream result lacks the privacy column', async () => {
      authenticateRequest.mockResolvedValue(authentication);
      const unmasked = cellsetResult([[100, 4]]);
      unmasked.cellset = unmasked.cellset.map((row) => row.slice(0, 2));
      const { response } = await run(executeQuery(), Response.json(unmasked));
      expect(response.status).toBe(502);
      const text = await response.text();
      expect(JSON.parse(text)).toMatchObject({ code: 'PRIVACY_ENFORCEMENT_FAILED' });
      expect(text).not.toContain('Matriculados');
      expect(text).not.toContain('"100"');
    });

    it('returns 502 when a successful upstream body is not JSON', async () => {
      authenticateRequest.mockResolvedValue(authentication);
      const { response } = await run(executeQuery(), new Response('not json', { status: 200 }));
      expect(response.status).toBe(502);
    });

    it('passes an upstream error envelope through but masks any cellset it carries', async () => {
      authenticateRequest.mockResolvedValue(authentication);
      const envelope = await run(
        executeQuery(),
        Response.json({ cellset: null, error: 'Unknown member' }, { status: 400 }),
      );
      expect(envelope.response.status).toBe(400);
      await expect(envelope.response.json()).resolves.toEqual({ cellset: null, error: 'Unknown member' });

      const withCells = await run(
        executeQuery(),
        Response.json(cellsetResult([[100, 1]], { error: 'partial' }), { status: 500 }),
      );
      expect(withCells.response.status).toBe(500);
      const body = await withCells.response.json();
      expect(body.cellset[1][1].value).toBe('');
    });

    it.each([
      ['calculatedMeasures', { calculatedMeasures: [{ name: 'X', formula: '([Measures].[A], [C].[X])' }] }],
      ['calculatedMembers', { calculatedMembers: [{ name: 'X', formula: '[C].[X] * 1000' }] }],
      ['namedSets', { namedSets: [{ name: 'S', mdx: '{[C].[X]}' }] }],
    ])('rejects %s for non-admin users in every scope', async (_label, override) => {
      for (const caller of [authentication, globalAuthentication]) {
        authenticateRequest.mockResolvedValue(caller);
        const { response, fetchMock } = await run(executeQuery(override), Response.json({}));
        expect(response.status).toBe(400);
        await expect(response.json()).resolves.toMatchObject({ code: 'CALCULATED_MEMBERS_FORBIDDEN' });
        expect(fetchMock).not.toHaveBeenCalled();
      }
    });

    it('rejects non-empty cmembers on a hierarchy or level', async () => {
      authenticateRequest.mockResolvedValue(globalAuthentication);
      const onHierarchy = executeQuery();
      (onHierarchy.queryModel.axes.ROWS.hierarchies as unknown[]).push({
        name: '[C].[C]', levels: {}, cmembers: { '[C].[X]': '[C].[X]' },
      });
      const onLevel = executeQuery();
      (onLevel.queryModel.axes.ROWS.hierarchies as unknown[]).push({
        name: '[C].[C]', levels: { L: { name: 'L', cmembers: { m: 'm' } } }, cmembers: {},
      });
      for (const query of [onHierarchy, onLevel]) {
        const { response, fetchMock } = await run(query, Response.json({}));
        expect(response.status).toBe(400);
        await expect(response.json()).resolves.toMatchObject({ code: 'CALCULATED_MEMBERS_FORBIDDEN' });
        expect(fetchMock).not.toHaveBeenCalled();
      }
    });

    it('rejects any non-empty axis.mdx for global and career scopes, accepting empty or absent mdx', async () => {
      for (const caller of [globalAuthentication, authentication]) {
        authenticateRequest.mockResolvedValue(caller);
        const query = executeQuery();
        query.queryModel.axes.ROWS.mdx = 'Filter([C].Members, [Measures].[X] > 3)';
        const { response, fetchMock } = await run(query, Response.json({}));
        expect(response.status).toBe(400);
        await expect(response.json()).resolves.toMatchObject({ code: 'AXIS_MDX_FORBIDDEN' });
        expect(fetchMock).not.toHaveBeenCalled();
      }
      authenticateRequest.mockResolvedValue(globalAuthentication);
      const empty = executeQuery();
      empty.queryModel.axes.ROWS.mdx = '';
      expect((await run(empty, Response.json(cellsetResult([[10, 9]])))).response.status).toBe(200);
      const absent = executeQuery();
      delete (absent.queryModel.axes.ROWS as { mdx?: string }).mdx;
      expect((await run(absent, Response.json(cellsetResult([[10, 9]])))).response.status).toBe(200);
    });

    it.each([
      ['TopCount 10', { filterType: 'TopCount', count: 10 }],
      ['count 1000', { filterType: 'TopCount', count: 1000 }],
    ])('accepts the axis filter %s', async (_label, filter) => {
      authenticateRequest.mockResolvedValue(globalAuthentication);
      const query = executeQuery();
      (query.queryModel.axes.ROWS as { filters: unknown[] }).filters = [filter];
      const { response } = await run(query, Response.json(cellsetResult([[10, 9]])));
      expect(response.status).toBe(200);
    });

    it.each([
      ['count 0', { filterType: 'TopCount', count: 0 }],
      ['count 1001', { filterType: 'TopCount', count: 1001 }],
      ['non-integer count', { filterType: 'TopCount', count: 2.5 }],
      ['string count', { filterType: 'TopCount', count: '10' }],
      ['unknown filterType', { filterType: 'Filter', count: 10 }],
      ['TopPercent', { filterType: 'TopPercent', count: 10 }],
      ['BottomCount (hidden)', { filterType: 'BottomCount', count: 5 }],
      ['extra expression field', { filterType: 'TopCount', count: 10, expressions: ['[Measures].[X] > 3'] }],
      ['saiku-native generic filter', { flavour: 'Generic', function: 'Filter', expressions: ['x'] }],
      ['non-object entry', 'TopCount'],
    ])('rejects the axis filter %s', async (_label, filter) => {
      for (const caller of [globalAuthentication, authentication]) {
        authenticateRequest.mockResolvedValue(caller);
        const query = executeQuery();
        (query.queryModel.axes.ROWS as { filters: unknown[] }).filters = [filter];
        const { response, fetchMock } = await run(query, Response.json({}));
        expect(response.status).toBe(400);
        await expect(response.json()).resolves.toMatchObject({ code: 'AXIS_FILTER_FORBIDDEN' });
        expect(fetchMock).not.toHaveBeenCalled();
      }
    });

    describe('Top/Bottom N translation (OLAP-106)', () => {
      const sentRows = (fetchMock: ReturnType<typeof vi.fn>) =>
        (JSON.parse(fetchMock.mock.calls[0][1].body as string) as {
          queryModel: { axes: { ROWS: { filters: unknown[] } } };
        }).queryModel.axes.ROWS;

      it.each([
        ['TopCount with a measure', { filterType: 'TopCount', count: 5, measure: '[Measures].[Tasa de reprobación]' },
          { flavour: 'N', operator: null, function: 'TopCount', expressions: ['5', '[Measures].[Tasa de reprobación]'] }],
        ['TopCount without measure ranks by the first requested measure', { filterType: 'TopCount', count: 10 },
          { flavour: 'N', operator: null, function: 'TopCount', expressions: ['10', '[Measures].[Matriculados]'] }],
      ])('translates %s to the native Saiku filter', async (_label, filter, native) => {
        for (const caller of [globalAuthentication, authentication]) {
          authenticateRequest.mockResolvedValue(caller);
          const query = executeQuery();
          (query.queryModel.axes.ROWS as { filters: unknown[] }).filters = [filter];
          const { response, fetchMock } = await run(query, Response.json(cellsetResult([[10, 9]])));
          expect(response.status).toBe(200);
          expect(sentRows(fetchMock).filters).toEqual([native]);
        }
      });

      it.each([
        ['the privacy measure', '[Measures].[Conteo de privacidad]'],
        ['raw MDX', 'TopCount([C].Members, 3)'],
        ['a nested expression', '[Measures].[X] + [Measures].[Y]'],
        ['a measure of another dimension', '[Programa].[Facultad]'],
        ['an injected bracket', '[Measures].[X]], [Measures].[Y]'],
        ['a non-string', 5],
      ])('rejects a Top/Bottom measure that is %s', async (_label, measure) => {
        authenticateRequest.mockResolvedValue(globalAuthentication);
        const query = executeQuery();
        (query.queryModel.axes.ROWS as { filters: unknown[] }).filters = [
          { filterType: 'TopCount', count: 5, measure },
        ];
        const { response, fetchMock } = await run(query, Response.json({}));
        expect(response.status).toBe(400);
        await expect(response.json()).resolves.toMatchObject({ code: 'AXIS_FILTER_FORBIDDEN' });
        expect(fetchMock).not.toHaveBeenCalled();
      });

      it('rejects the native Saiku filter even with the right fields', async () => {
        authenticateRequest.mockResolvedValue(globalAuthentication);
        const query = executeQuery();
        (query.queryModel.axes.ROWS as { filters: unknown[] }).filters = [
          { flavour: 'N', operator: null, function: 'TopCount', expressions: ['5', '[Measures].[Matriculados]'] },
        ];
        const { response, fetchMock } = await run(query, Response.json({}));
        expect(response.status).toBe(400);
        await expect(response.json()).resolves.toMatchObject({ code: 'AXIS_FILTER_FORBIDDEN' });
        expect(fetchMock).not.toHaveBeenCalled();
      });

      it('keeps the privacy measure and masking when ranking', async () => {
        authenticateRequest.mockResolvedValue(authentication);
        const query = executeQuery();
        (query.queryModel.axes.ROWS as { filters: unknown[] }).filters = [
          { filterType: 'TopCount', count: 5, measure: '[Measures].[Matriculados]' },
        ];
        const { response, fetchMock } = await run(query, Response.json(cellsetResult([[100, 4]])));
        const sent = JSON.parse(fetchMock.mock.calls[0][1].body as string) as {
          queryModel: { details: { measures: { uniqueName: string }[] } };
        };
        expect(sent.queryModel.details.measures.map((m) => m.uniqueName)).toContain(PRIVACY_UNIQUE_NAME);
        const body = (await response.json()) as { cellset: { value: string; type: string }[][] };
        expect(JSON.stringify(body)).not.toContain('100');
      });

      it.each([
        ['order by a measure', { sortOrder: 'BDESC', sortEvaluationLiteral: '[Measures].[Matriculados]' }, 200],
        ['order by the privacy measure', { sortOrder: 'BDESC', sortEvaluationLiteral: PRIVACY_UNIQUE_NAME }, 400],
        ['order by an MDX expression', { sortOrder: 'ASC', sortEvaluationLiteral: '[Measures].[X] * 2' }, 400],
        ['an unknown sort order', { sortOrder: 'RANDOM', sortEvaluationLiteral: '[Measures].[Matriculados]' }, 400],
      ])('axis sort: %s', async (_label, sort, status) => {
        authenticateRequest.mockResolvedValue(globalAuthentication);
        const query = executeQuery();
        Object.assign(query.queryModel.axes.ROWS, sort);
        const { response } = await run(query, Response.json(cellsetResult([[10, 9]])));
        expect(response.status).toBe(status);
        if (status === 400) {
          await expect(response.json()).resolves.toMatchObject({ code: 'AXIS_SORT_FORBIDDEN' });
        }
      });
    });

    it('still accepts a normal workspace query and empty cmembers', async () => {
      authenticateRequest.mockResolvedValue(globalAuthentication);
      const query = executeQuery({ calculatedMeasures: [], calculatedMembers: [], namedSets: [] });
      (query.queryModel.axes.ROWS.hierarchies as unknown[]).push({
        name: '[C].[C]', levels: { L: { name: 'L' } }, cmembers: {},
      });
      const { response } = await run(query, Response.json(cellsetResult([[10, 9]])));
      expect(response.status).toBe(200);
      const scoped = await run(executeQuery({}), Response.json(cellsetResult([[10, 9]])));
      authenticateRequest.mockResolvedValue(authentication);
      const career = await run(executeQuery(), Response.json(cellsetResult([[10, 9]])));
      expect(scoped.response.status).toBe(200);
      expect(career.response.status).toBe(200);
    });

    describe('level members for the member picker', () => {
      const LEVEL_PATH = [
        'rest', 'saiku', 'director', 'discover', 'uatf-dw', 'UATF_DW', 'UATF_DW', 'Matricula',
        'dimensions', 'Programa', 'hierarchies', 'Facultad y carrera', 'levels', 'Carrera',
      ];
      const levelRequest = (path: string[], search = '') =>
        GET(new Request(`http://bff/api/olap/${path.join('/')}${search}`), {
          params: Promise.resolve({ path }),
        });
      const asUser = (username: string, base = authentication) => ({
        ...base,
        value: { ...base.value, user: { ...base.value.user, username } },
      });
      const memberCell = (value: string, uniquename: string) => ({
        value,
        type: 'ROW_HEADER',
        properties: { uniquename, level: '[Programa].[Facultad y carrera].[Carrera]' },
      });
      const membersCellset = (members: Array<[string, string]>) => ({
        cellset: [
          [
            { value: 'Carrera', type: 'ROW_HEADER_HEADER', properties: {} },
            { value: 'Conteo de privacidad', type: 'COLUMN_HEADER', properties: { uniquename: PRIVACY_UNIQUE_NAME } },
          ],
          ...members.map(([caption, uniqueName]) => [
            memberCell(caption, uniqueName),
            { value: '2', type: 'DATA_CELL', properties: { raw: '2' } },
          ]),
        ],
        width: 2,
        height: members.length + 1,
      });
      const globalMembers = [
        { name: 'Ingeniería', uniqueName: '[Programa].[Facultad y carrera].[Carrera].&[1]', caption: 'Ingeniería', extra: 1 },
        { name: 'Derecho', uniqueName: '[Programa].[Facultad y carrera].[Carrera].&[2]', caption: 'Derecho' },
        { name: 'Medicina', uniqueName: '[Programa].[Facultad y carrera].[Carrera].&[3]', caption: 'Medicina' },
      ];
      const stubEnv = () => {
        vi.stubEnv('OLAP_ACADEMIC_SCOPE_FILTERS', careerScopes);
        vi.stubEnv('OLAP_SERVICE_URL', 'http://olap-service:8080');
      };

      it('passes global-scope members through, filtering by accent-insensitive q and capping by limit', async () => {
        authenticateRequest.mockResolvedValue(asUser('rector', globalAuthentication));
        stubEnv();
        const fetchMock = vi.fn().mockImplementation(async () => Response.json(globalMembers));
        vi.stubGlobal('fetch', fetchMock);
        const path = LEVEL_PATH.map((s, i) => (i === 2 ? 'rector' : s));

        const all = await levelRequest(path);
        expect(all.status).toBe(200);
        const body = await all.json();
        expect(body).toHaveLength(3);
        expect(body[0]).toEqual({ name: 'Ingeniería', uniqueName: globalMembers[0].uniqueName, caption: 'Ingeniería' });
        expect(String(fetchMock.mock.calls[0][0])).toContain('/levels/Carrera');
        expect(String(fetchMock.mock.calls[0][0])).not.toContain('q=');

        const filtered = await (await levelRequest(path, '?q=%20INGENIERIA%20')).json();
        expect(filtered.map((m: { name: string }) => m.name)).toEqual(['Ingeniería']);
        const capped = await (await levelRequest(path, '?limit=2')).json();
        expect(capped).toHaveLength(2);
      });

      it('rejects an invalid limit or oversized q with 400 and a mismatched username with 403', async () => {
        authenticateRequest.mockResolvedValue(asUser('rector', globalAuthentication));
        stubEnv();
        const fetchMock = vi.fn().mockResolvedValue(Response.json(globalMembers));
        vi.stubGlobal('fetch', fetchMock);
        const path = LEVEL_PATH.map((s, i) => (i === 2 ? 'rector' : s));
        for (const search of ['?limit=0', '?limit=1001', '?limit=abc', '?limit=1.5', `?q=${'a'.repeat(101)}`]) {
          expect((await levelRequest(path, search)).status).toBe(400);
        }
        expect((await levelRequest(LEVEL_PATH)).status).toBe(403); // username "director" != "rector"
        expect(fetchMock).not.toHaveBeenCalled();
      });

      it('career scope: runs a scoped, masked execute query instead of the discover URL, mapping and deduplicating row headers', async () => {
        authenticateRequest.mockResolvedValue(authentication);
        stubEnv();
        const fetchMock = vi.fn().mockImplementation(async (url: URL) =>
          String(url).endsWith('/metadata')
            ? Response.json({
                dimensions: [{
                  name: 'Programa',
                  hierarchies: [{ name: 'Facultad y carrera', uniqueName: '[Programa].[Facultad y carrera]' }],
                }],
              })
            : Response.json(membersCellset([
                ['Ingeniería', '[Programa].[Facultad y carrera].[Carrera].&[1]'],
                ['Ingeniería', '[Programa].[Facultad y carrera].[Carrera].&[1]'],
                ['Derecho', '[Programa].[Facultad y carrera].[Carrera].&[2]'],
              ])),
        );
        vi.stubGlobal('fetch', fetchMock);

        const response = await levelRequest(LEVEL_PATH);
        expect(response.status).toBe(200);
        await expect(response.json()).resolves.toEqual([
          { name: '1', uniqueName: '[Programa].[Facultad y carrera].[Carrera].&[1]', caption: 'Ingeniería' },
          { name: '2', uniqueName: '[Programa].[Facultad y carrera].[Carrera].&[2]', caption: 'Derecho' },
        ]);
        const urls = fetchMock.mock.calls.map((call) => String(call[0]));
        expect(urls.some((url) => url.includes('/levels/'))).toBe(false);
        const execute = fetchMock.mock.calls.find((call) => String(call[0]).endsWith('/api/query/execute'));
        expect(execute).toBeDefined();
        const sent = JSON.parse(String((execute![1] as RequestInit).body));
        expect(sent.queryModel.axes.FILTER.hierarchies[0].name).toBe('[Ámbito de carrera].[Carrera]');
        expect(sent.queryModel.axes.ROWS.nonEmpty).toBe(true);
        expect(sent.queryModel.axes.ROWS.hierarchies[0]).toMatchObject({
          name: '[Programa].[Facultad y carrera]',
          levels: { Carrera: { name: 'Carrera' } },
        });
        expect(sent.queryModel.details.measures.map((m: { uniqueName: string }) => m.uniqueName)).toEqual([
          PRIVACY_UNIQUE_NAME,
        ]);
        expect(sent.queryModel.axes.COLUMNS.hierarchies).toEqual([]);
        expect(sent.queryModel.axes.PAGES.hierarchies).toEqual([]);
      });

      it('career scope: requesting the scope hierarchy returns only the scoped members via ROWS selection', async () => {
        authenticateRequest.mockResolvedValue(authentication);
        stubEnv();
        const fetchMock = vi.fn().mockImplementation(async (url: URL) =>
          String(url).endsWith('/metadata')
            ? Response.json({})
            : Response.json(membersCellset([['Sistemas', '[Ámbito de carrera].[Carrera].[Carrera].&[025]']])),
        );
        vi.stubGlobal('fetch', fetchMock);
        const path = LEVEL_PATH.map((s, i) =>
          i === 9 ? 'Ámbito de carrera' : i === 11 ? 'Carrera' : s,
        );

        const response = await levelRequest(path);
        expect(response.status).toBe(200);
        const execute = fetchMock.mock.calls.find((call) => String(call[0]).endsWith('/api/query/execute'));
        const sent = JSON.parse(String((execute![1] as RequestInit).body));
        expect(sent.queryModel.axes.FILTER.hierarchies).toEqual([]);
        expect(sent.queryModel.axes.ROWS.hierarchies[0].levels.Carrera.selection.members[0].uniqueName).toBe(
          '[Ámbito de carrera].[Carrera].[Carrera].&[025]',
        );

        const otherLevel = await levelRequest(path.map((s, i) => (i === 13 ? 'Facultad' : s)));
        expect(otherLevel.status).toBe(403);
        await expect(otherLevel.json()).resolves.toMatchObject({ code: 'SCOPE_FILTER_IMMUTABLE' });
      });

      it('returns 502 on upstream failure, never unmasked data', async () => {
        stubEnv();
        authenticateRequest.mockResolvedValue(authentication);
        vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response('boom', { status: 500 })));
        const career = await levelRequest(LEVEL_PATH);
        expect(career.status).toBe(502);
        await expect(career.json()).resolves.toMatchObject({ code: 'LEVEL_MEMBERS_UNAVAILABLE' });

        authenticateRequest.mockResolvedValue(asUser('rector', globalAuthentication));
        vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('down')));
        const global = await levelRequest(LEVEL_PATH.map((s, i) => (i === 2 ? 'rector' : s)));
        expect(global.status).toBe(502);
      });

      it('keeps drillthrough, query mdx, execute-async and member children blocked for non-admin', async () => {
        stubEnv();
        const fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);
        const blocked = [
          ['rest', 'saiku', 'api', 'query', 'q1', 'drillthrough'],
          ['rest', 'saiku', 'api', 'query', 'q1', 'mdx'],
          ['rest', 'saiku', 'api', 'query', 'execute_async'],
          [...LEVEL_PATH.slice(0, 13), 'Carrera', 'children'],
          [...LEVEL_PATH.slice(0, 8), 'dimensions', 'Programa', 'hierarchies', 'H', 'levels', 'Carrera', 'members'],
        ];
        for (const caller of [authentication, asUser('rector', globalAuthentication)]) {
          authenticateRequest.mockResolvedValue(caller);
          for (const path of blocked) {
            expect((await levelRequest(path)).status).toBe(403);
          }
        }
        expect(fetchMock).not.toHaveBeenCalled();
      });

      it('lets olap:admin list members unchanged, forwarding q and limit upstream', async () => {
        authenticateRequest.mockResolvedValue(adminAuthentication);
        stubEnv();
        const fetchMock = vi.fn().mockResolvedValue(Response.json(globalMembers));
        vi.stubGlobal('fetch', fetchMock);
        const response = await levelRequest(LEVEL_PATH, '?q=x&limit=7');
        expect(response.status).toBe(200);
        expect(String(fetchMock.mock.calls[0][0])).toContain('?q=x&limit=7');
      });
    });

    it('forwards olap:admin execution unchanged: no injection, no masking, original Accept', async () => {
      authenticateRequest.mockResolvedValue(adminAuthentication);
      const query = executeQuery();
      const upstreamBody = cellsetResult([[100, 1]], { rowTotalsLists: [[{ cells: [] }]] });
      const { response, fetchMock } = await run(query, Response.json(upstreamBody), '?format=arrow');

      const [target, options] = fetchMock.mock.calls[0] as [URL, RequestInit];
      expect(String(target)).toContain('format=arrow');
      expect(JSON.parse(new TextDecoder().decode(options.body as ArrayBuffer))).toEqual(query);
      expect(new Headers(options.headers).get('accept')).toContain('arrow');
      await expect(response.json()).resolves.toEqual(upstreamBody);
    });
  });
});
