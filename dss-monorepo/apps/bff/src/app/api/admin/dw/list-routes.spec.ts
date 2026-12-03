import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { authenticateRequest, requirePermissions, connector } = vi.hoisted(() => ({
  authenticateRequest: vi.fn(),
  requirePermissions: vi.fn(),
  connector: {
    listEtlExecutions: vi.fn(),
    listEtlLaunches: vi.fn(),
    listAcademicClosures: vi.fn(),
    listAcademicClosureEvents: vi.fn(),
  },
}));

vi.mock('../../_lib/auth-guard', () => ({ authenticateRequest, requirePermissions }));
vi.mock('@dss-monorepo/dw-control-connector/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@dss-monorepo/dw-control-connector/server')>()),
  ...connector,
}));

import { GET as listClosures } from './academic-closures/route';
import { GET as listEvents } from './academic-closures/[closureId]/events/route';
import { GET as listExecutions } from './etl/executions/route';
import { GET as listLaunches } from './etl/launches/route';

const page = { items: [{ id: 1 }], page: 0, size: 20, totalElements: 1, totalPages: 1 };

beforeEach(() => {
  vi.stubEnv('DW_CONTROL_SERVICE_URL', 'http://dw-control-service:8090');
  authenticateRequest.mockResolvedValue({
    authenticated: true,
    value: { token: 'verified-jwt', user: { sub: 'subject' }, roles: [], permissions: [] },
  });
  requirePermissions.mockReturnValue(null);
  for (const fn of Object.values(connector)) fn.mockResolvedValue(page);
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

describe('DW list routes answer Page<T>', () => {
  it('launches: forwards filters and echoes the applied sort', async () => {
    const response = await listLaunches(
      new Request('http://bff/api/admin/dw/etl/launches?status=FAILED&scheduleId=7&size=10'),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ...page, sort: [{ field: 'requestedAt', direction: 'desc' }] });
    expect(connector.listEtlLaunches.mock.calls[0][1]).toEqual({
      status: 'FAILED',
      scheduleId: 7,
      sort: [{ field: 'requestedAt', direction: 'desc' }],
      page: 0,
      size: 10,
    });
  });

  it('launches: forwards the requested date range to the connector', async () => {
    const response = await listLaunches(
      new Request(
        'http://bff/api/admin/dw/etl/launches?requestedFrom=2026-01-01T04:00:00.000Z&requestedTo=2026-01-02T04:00:00.000Z',
      ),
    );

    expect(response.status).toBe(200);
    expect(connector.listEtlLaunches.mock.calls[0][1]).toMatchObject({
      requestedFrom: '2026-01-01T04:00:00.000Z',
      requestedTo: '2026-01-02T04:00:00.000Z',
    });
  });

  it('launches: a bad date answers 400 INVALID_QUERY without calling the connector', async () => {
    const response = await listLaunches(new Request('http://bff/api/admin/dw/etl/launches?requestedFrom=nope'));

    expect(response.status).toBe(400);
    expect((await response.json()).code).toBe('INVALID_QUERY');
    expect(connector.listEtlLaunches).not.toHaveBeenCalled();
  });

  it('closures: forwards filters and echoes gestion/periodo order', async () => {
    const response = await listClosures(
      new Request('http://bff/api/admin/dw/academic-closures?gestion=2026&status=CERRADO&page=1'),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ...page,
      sort: [
        { field: 'gestion', direction: 'desc' },
        { field: 'periodo', direction: 'desc' },
      ],
    });
    expect(connector.listAcademicClosures.mock.calls[0][1]).toEqual({
      gestion: 2026,
      status: 'CERRADO',
      sort: [
        { field: 'gestion', direction: 'desc' },
        { field: 'periodo', direction: 'desc' },
      ],
      page: 1,
      size: 20,
    });
  });

  it('closure events: forwards page and size and echoes the order', async () => {
    const response = await listEvents(
      new Request('http://bff/api/admin/dw/academic-closures/5/events?size=50'),
      { params: Promise.resolve({ closureId: '5' }) },
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ...page, sort: [{ field: 'occurredAt', direction: 'desc' }] });
    expect(connector.listAcademicClosureEvents.mock.calls[0].slice(1, 3)).toEqual([
      5,
      { sort: [{ field: 'occurredAt', direction: 'desc' }], page: 0, size: 50 },
    ]);
  });

  it('executions: forwards the requested sort to the connector and echoes it', async () => {
    const response = await listExecutions(
      new Request('http://bff/api/admin/dw/etl/executions?sort=startedAt,asc&sort=status,desc'),
    );

    const sort = [
      { field: 'startedAt', direction: 'asc' },
      { field: 'status', direction: 'desc' },
    ];
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ...page, sort });
    expect(connector.listEtlExecutions.mock.calls[0][1]).toEqual({ sort, page: 0, size: 20 });
  });

  it('launches: forwards the requested sort to the connector and echoes it', async () => {
    const response = await listLaunches(
      new Request('http://bff/api/admin/dw/etl/launches?sort=processCode,asc&sort=finishedAt,desc'),
    );

    const sort = [
      { field: 'processCode', direction: 'asc' },
      { field: 'finishedAt', direction: 'desc' },
    ];
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ...page, sort });
    expect(connector.listEtlLaunches.mock.calls[0][1]).toMatchObject({ sort });
  });

  it('closures: forwards the requested sort to the connector and echoes it', async () => {
    const response = await listClosures(new Request('http://bff/api/admin/dw/academic-closures?sort=effectiveAt,asc'));

    const sort = [{ field: 'effectiveAt', direction: 'asc' }];
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ...page, sort });
    expect(connector.listAcademicClosures.mock.calls[0][1]).toMatchObject({ sort });
  });

  it('closure events: forwards the requested sort to the connector and echoes it', async () => {
    const response = await listEvents(
      new Request('http://bff/api/admin/dw/academic-closures/5/events?sort=actorSubject,asc'),
      { params: Promise.resolve({ closureId: '5' }) },
    );

    const sort = [{ field: 'actorSubject', direction: 'asc' }];
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ...page, sort });
    expect(connector.listAcademicClosureEvents.mock.calls[0][2]).toMatchObject({ sort });
  });

  it.each([
    ['executions', () => listExecutions(new Request('http://bff/api/admin/dw/etl/executions?sort=requestedBy,asc'))],
    ['launches', () => listLaunches(new Request('http://bff/api/admin/dw/etl/launches?sort=hopExecutionId,asc'))],
    ['closures', () => listClosures(new Request('http://bff/api/admin/dw/academic-closures?size=501'))],
    [
      'events',
      () =>
        listEvents(new Request('http://bff/api/admin/dw/academic-closures/5/events?sort=reason,asc'), {
          params: Promise.resolve({ closureId: '5' }),
        }),
    ],
  ])('%s: rejects what the policy does not allow with INVALID_QUERY', async (_name, call) => {
    const response = await call();

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: expect.stringMatching(/^Parámetros de consulta no válidos/), code: 'INVALID_QUERY', details: expect.any(Array) });
    for (const fn of Object.values(connector)) expect(fn).not.toHaveBeenCalled();
  });
});
