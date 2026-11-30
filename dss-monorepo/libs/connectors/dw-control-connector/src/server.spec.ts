import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  DwControlClientError,
  listAcademicClosureEvents,
  listAcademicClosures,
  listEtlExecutions,
  listEtlLaunches,
  getEtlExecution,
  type AcademicClosure,
  type DwControlServiceConfig,
} from './server';

const config: DwControlServiceConfig = {
  baseUrl: 'http://dw-control-service:8090',
  accessToken: 'verified-user-token',
  timeoutMs: 2_000,
};

const closure: AcademicClosure = {
  closureId: 12,
  gestion: 2026,
  periodo: 1,
  status: 'CERRADO',
  effectiveAt: '2026-01-15T10:00:00Z',
  authorizedBySubject: 'user-subject',
  createdBySubject: 'user-subject',
  closureReason: 'Cierre aprobado',
  version: 2,
  processedRunId: null,
  processedAt: null,
  createdAt: '2026-01-15T09:00:00Z',
  updatedAt: '2026-01-15T10:00:00Z',
};

afterEach(() => vi.unstubAllGlobals());

describe('dw-control-service server connector', () => {
  it('forwards the verified bearer token, pagination and only allowlisted closure fields', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      Response.json({
        items: [{ ...closure, internalStackTrace: 'must not escape' }],
        page: 1,
        size: 10,
        totalElements: 1,
        totalPages: 1,
        privateMetadata: 'must not escape',
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await listAcademicClosures(config, {
      gestion: 2026,
      page: 1,
      size: 10,
    });

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(url.toString()).toBe(
      'http://dw-control-service:8090/api/v1/academic-closures?gestion=2026&page=1&size=10',
    );
    expect(new Headers(init.headers).get('authorization')).toBe(
      'Bearer verified-user-token',
    );
    expect(init.cache).toBe('no-store');
    expect(result.items).toEqual([closure]);
    expect(result).not.toHaveProperty('privateMetadata');
  });

  it('maps upstream errors without returning their response body', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify({ message: 'database password is secret' }),
            { status: 403, headers: { 'Content-Type': 'application/json' } },
          ),
        ),
    );

    await expect(listAcademicClosures(config)).rejects.toMatchObject({
      status: 403,
      code: 'DW_CONTROL_FORBIDDEN',
      message: 'dw-control-service request failed',
    });
  });

  it('rejects malformed upstream DTOs and never exposes unapproved execution error text', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json({
          runId: '248c6e1c-ff2e-45ab-9ddc-dcf501220b9a',
          executionKind: 'HISTORICA',
          status: 'FALLIDA',
          closureId: null,
          requestedGestion: 2026,
          requestedPeriodo: 1,
          requestedBy: 'subject',
          requestedAt: '2026-01-15T09:00:00Z',
          startedAt: null,
          endedAt: null,
          steps: [],
          metrics: [],
          errors: [
            {
              severity: 'ERROR',
              code: 'DB_FAILURE',
              message: 'password=secret',
              stepCode: null,
              occurredAt: '2026-01-15T09:00:00Z',
            },
          ],
          internalException: 'private stack trace',
        }),
      ),
    );

    await expect(
      getEtlExecution(config, '248c6e1c-ff2e-45ab-9ddc-dcf501220b9a'),
    ).rejects.toMatchObject({
      status: 502,
      code: 'DW_CONTROL_INVALID_RESPONSE',
    });
  });

  it('exposes the metric source and step, dropping unsafe or missing values', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json({
          runId: '248c6e1c-ff2e-45ab-9ddc-dcf501220b9a',
          executionKind: 'HISTORICA',
          status: 'EXITOSA',
          closureId: null,
          requestedGestion: 2026,
          requestedPeriodo: 1,
          requestedBy: 'subject',
          requestedAt: '2026-01-15T09:00:00Z',
          startedAt: '2026-01-15T09:01:00Z',
          endedAt: '2026-01-15T09:05:00Z',
          steps: [],
          metrics: [
            {
              name: 'source_rows_observed',
              value: 107560,
              unit: 'ROWS',
              measuredAt: '2026-01-15T09:02:00Z',
              source: 'academico.alumnos',
              stepCode: 'source_alumnos',
            },
            {
              name: 'source_rows_observed',
              value: 23,
              unit: 'ROWS',
              measuredAt: '2026-01-15T09:03:00Z',
              source: '<script>',
              stepCode: null,
            },
            {
              name: 'student_snapshot_rows',
              value: 10,
              unit: 'ROWS',
              measuredAt: '2026-01-15T09:04:00Z',
            },
          ],
          errors: [],
        }),
      ),
    );

    const detail = await getEtlExecution(
      config,
      '248c6e1c-ff2e-45ab-9ddc-dcf501220b9a',
    );
    expect(detail.metrics.map(({ source, stepCode }) => ({ source, stepCode }))).toEqual([
      { source: 'academico.alumnos', stepCode: 'source_alumnos' },
      { source: null, stepCode: null },
      { source: null, stepCode: null },
    ]);
  });

  it('maps network failures to a safe unavailable error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new Error('connection details')),
    );

    await expect(listAcademicClosures(config)).rejects.toBeInstanceOf(
      DwControlClientError,
    );
    await expect(listAcademicClosures(config)).rejects.toMatchObject({
      status: 503,
      code: 'DW_CONTROL_UNAVAILABLE',
    });
  });

  describe('sort forwarding', () => {
    const emptyPage = () =>
      Response.json({
        items: [],
        page: 0,
        size: 20,
        totalElements: 0,
        totalPages: 0,
      });
    const sortOf = (fetchMock: ReturnType<typeof vi.fn>) => {
      const [url] = fetchMock.mock.calls[0] as [URL];
      return { path: url.pathname, sort: url.searchParams.getAll('sort') };
    };
    const lists = {
      executions: (sort?: { field: string; direction: 'asc' | 'desc' }[]) =>
        listEtlExecutions(config, { sort }),
      launches: (sort?: { field: string; direction: 'asc' | 'desc' }[]) =>
        listEtlLaunches(config, { sort }),
      closures: (sort?: { field: string; direction: 'asc' | 'desc' }[]) =>
        listAcademicClosures(config, { sort }),
      events: (sort?: { field: string; direction: 'asc' | 'desc' }[]) =>
        listAcademicClosureEvents(config, 7, { sort }),
    };

    it.each(Object.entries(lists))(
      'sends %s sort as repeated field,direction parameters in order',
      async (_name, list) => {
        const fetchMock = vi.fn().mockImplementation(async () => emptyPage());
        vi.stubGlobal('fetch', fetchMock);

        await list([
          { field: 'status', direction: 'asc' },
          { field: 'requestedAt', direction: 'desc' },
        ]);

        expect(sortOf(fetchMock).sort).toEqual([
          'status,asc',
          'requestedAt,desc',
        ]);
      },
    );

    it.each(Object.entries(lists))(
      'omits sort for %s when none is given',
      async (_name, list) => {
        const fetchMock = vi.fn().mockImplementation(async () => emptyPage());
        vi.stubGlobal('fetch', fetchMock);

        await list(undefined);
        await list([]);

        expect(sortOf(fetchMock).sort).toEqual([]);
      },
    );

    it.each(Object.entries(lists))(
      'rejects malformed %s sort before calling the service',
      (_name, list) => {
        const fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);

        expect(() => list([{ field: 'a;b', direction: 'asc' }])).toThrow();
        expect(() => list([{ field: 'x'.repeat(33), direction: 'asc' }])).toThrow();
        expect(() =>
          list([{ field: 'status', direction: 'up' as never }]),
        ).toThrow();
        expect(() =>
          list(
            ['a', 'b', 'c', 'd'].map((field) => ({
              field,
              direction: 'asc' as const,
            })),
          ),
        ).toThrow();
        expect(fetchMock).not.toHaveBeenCalled();
      },
    );

    it('keeps sort next to filters and pagination for executions', async () => {
      const fetchMock = vi.fn().mockImplementation(async () => emptyPage());
      vi.stubGlobal('fetch', fetchMock);

      await listEtlExecutions(config, {
        status: 'FALLIDA',
        sort: [{ field: 'startedAt', direction: 'desc' }],
        page: 2,
        size: 10,
      });

      const [url] = fetchMock.mock.calls[0] as [URL];
      expect(url.search).toBe(
        '?status=FALLIDA&sort=startedAt%2Cdesc&page=2&size=10',
      );
    });
  });
});
