import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  closeAcademicPeriod,
  getEtlExecution,
  getDwClosureCapabilities,
  listEtlExecutions,
  listAcademicClosures,
  queryAcademicClosureEvents,
  queryAcademicClosures,
  listPendingClosures,
  queryEtlExecutions,
  reopenAcademicPeriod,
} from './dw-control';

afterEach(() => vi.unstubAllGlobals());

describe('DW control data access', () => {
  it('requests closure filters through the BFF session', async () => {
    const result = {
      items: [],
      page: 0,
      size: 20,
      totalElements: 0,
      totalPages: 0,
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify(result), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      listAcademicClosures({
        gestion: 2026,
        periodo: 2,
        status: 'CERRADO',
        page: 1,
        size: 20,
      }),
    ).resolves.toEqual(result);

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining(
        '/api/admin/dw/academic-closures?page=1&size=20&gestion=2026&periodo=2&status=CERRADO',
      ),
      expect.objectContaining({ credentials: 'include', cache: 'no-store' }),
    );
  });

  it('loads safe boolean capabilities without exposing a token', async () => {
    const capabilities = {
      canReadClosures: true,
      canManageClosures: false,
      canReadEtlExecutions: true,
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify(capabilities), { status: 200 }),
      );
    vi.stubGlobal('fetch', fetchMock);

    await expect(getDwClosureCapabilities()).resolves.toEqual(capabilities);
    const [, request] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(new Headers(request.headers).has('authorization')).toBe(false);
  });

  it('requests ETL execution filters through the BFF session', async () => {
    const result = {
      items: [],
      page: 0,
      size: 20,
      totalElements: 0,
      totalPages: 0,
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify(result), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      listEtlExecutions({
        status: 'FALLIDA',
        executionKind: 'CIERRE_ACADEMICO',
        gestion: 2026,
        periodo: 1,
        closureId: 4,
        page: 2,
        size: 20,
      }),
    ).resolves.toEqual(result);

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining(
        '/api/admin/dw/etl/executions?page=2&size=20&status=FALLIDA&executionKind=CIERRE_ACADEMICO&gestion=2026&periodo=1&closureId=4',
      ),
      expect.objectContaining({ credentials: 'include', cache: 'no-store' }),
    );
  });

  it('loads a specific ETL execution detail using its encoded run ID', async () => {
    const detail = { runId: 'run-1', steps: [], metrics: [], errors: [] };
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify(detail), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(getEtlExecution('run-1')).resolves.toEqual(detail);
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/admin/dw/etl/executions/run-1'),
      expect.objectContaining({ credentials: 'include', cache: 'no-store' }),
    );
  });

  it('sends close and reopen reasons to their state-transition endpoints', async () => {
    const closure = { closureId: 7, status: 'CERRADO' };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify(closure), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(closure), { status: 200 }),
      );
    vi.stubGlobal('fetch', fetchMock);

    await closeAcademicPeriod(7, {
      effectiveAt: '2026-10-25T12:00:00.000Z',
      reason: 'Fin del periodo',
    });
    await reopenAcademicPeriod(7, { reason: 'Corrección autorizada' });

    expect(fetchMock.mock.calls[0]?.[0]).toContain(
      '/academic-closures/7/close',
    );
    expect(fetchMock.mock.calls[1]?.[0]).toContain(
      '/academic-closures/7/reopen',
    );
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
      reason: 'Corrección autorizada',
    });
  });
});

describe('dw-control list queries (TBL-104)', () => {
  const emptyPage = { items: [], page: 1, size: 50, totalElements: 0, totalPages: 0, sort: [] };

  it.each([
    ['queryEtlExecutions', () => queryEtlExecutions({ page: 1, size: 50, sort: [{ field: 'status', direction: 'asc' }], filters: { status: 'FALLIDA' } }), '/api/admin/dw/etl/executions'],
    ['queryAcademicClosures', () => queryAcademicClosures({ page: 1, size: 50, sort: [{ field: 'status', direction: 'asc' }], filters: { status: 'FALLIDA' } }), '/api/admin/dw/academic-closures'],
    ['queryAcademicClosureEvents', () => queryAcademicClosureEvents(7, { page: 1, size: 50, sort: [{ field: 'status', direction: 'asc' }], filters: { status: 'FALLIDA' } }), '/api/admin/dw/academic-closures/7/events'],
  ])('%s sends page, size, sort and filters to the BFF', async (_name, call, path) => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(emptyPage), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(call()).resolves.toEqual(emptyPage);

    const url = new URL(String(fetchMock.mock.calls[0]?.[0]), 'http://portal');
    expect(url.pathname).toBe(path);
    expect(url.searchParams.toString()).toBe('page=1&size=50&sort=status%2Casc&status=FALLIDA');
  });

  it('lists every pending closure oldest first, across pages (more than 50)', async () => {
    const closure = (n: number) => ({ closureId: n, gestion: 2005 + Math.floor(n / 3), periodo: (n % 3) + 1, status: 'CERRADO' });
    const all = Array.from({ length: 166 }, (_, n) => closure(n));
    const fetchMock = vi.fn().mockImplementation(async (input: string) => {
      const url = new URL(String(input), 'http://portal');
      const page = Number(url.searchParams.get('page') ?? 0);
      const size = Number(url.searchParams.get('size'));
      const items = all.slice(page * size, (page + 1) * size);
      return new Response(
        JSON.stringify({ items, page, size, totalElements: all.length, totalPages: Math.ceil(all.length / size), sort: [] }),
        { status: 200 },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const items = await listPendingClosures();

    expect(items).toHaveLength(166);
    expect(items[0]).toMatchObject({ gestion: 2005, periodo: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const first = new URL(String(fetchMock.mock.calls[0]?.[0]), 'http://portal');
    expect(first.pathname).toBe('/api/admin/dw/academic-closures');
    expect(first.searchParams.get('status')).toBe('CERRADO');
    expect(first.searchParams.get('size')).toBe('100');
    expect(first.searchParams.getAll('sort')).toEqual(['gestion,asc']);
  });

  it('shows the BFF message when the query is refused', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'Parámetros de consulta no válidos' }), { status: 400 })),
    );

    await expect(queryEtlExecutions({ page: 0, size: 20 })).rejects.toThrow('Parámetros de consulta no válidos');
  });
});