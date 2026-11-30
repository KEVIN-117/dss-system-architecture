import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { authenticateRequest, requirePermissions, connector } = vi.hoisted(() => ({
  authenticateRequest: vi.fn(),
  requirePermissions: vi.fn(),
  connector: {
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
      page: 0,
      size: 10,
    });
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
    expect(connector.listAcademicClosureEvents.mock.calls[0].slice(1, 3)).toEqual([5, { page: 0, size: 50 }]);
  });

  it.each([
    ['launches', () => listLaunches(new Request('http://bff/api/admin/dw/etl/launches?sort=status,asc'))],
    ['closures', () => listClosures(new Request('http://bff/api/admin/dw/academic-closures?size=101'))],
    [
      'events',
      () =>
        listEvents(new Request('http://bff/api/admin/dw/academic-closures/5/events?sort=occurredAt,asc'), {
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
