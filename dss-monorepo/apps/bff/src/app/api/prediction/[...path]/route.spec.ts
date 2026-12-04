import { NextResponse } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { authenticateRequest, requirePermissions, predict } = vi.hoisted(() => ({
  authenticateRequest: vi.fn(),
  requirePermissions: vi.fn(() => null),
  predict: vi.fn(),
}));

vi.mock('../../_lib/auth-guard', () => ({ authenticateRequest, requirePermissions }));
vi.mock('@dss-monorepo/ml-connector', () => ({
  getTrainingJob: vi.fn(),
  isPredictionRequest: (value: unknown) =>
    typeof value === 'object' &&
    value !== null &&
    'contract_version' in value &&
    'subject_ref' in value &&
    'program_ref' in value &&
    'academic_cut' in value,
  isTrainingJobRequest: () => false,
  MlServiceClientError: class MlServiceClientError extends Error {},
  MlServiceTimeoutError: class MlServiceTimeoutError extends Error {},
  predict,
  submitTrainingJob: vi.fn(),
}));

import { GET, POST } from './route';

const authentication = {
  authenticated: true as const,
  value: {
    token: 'verified-access-token',
    user: { id: 'user-1', isActive: true, roles: ['DIRECTOR'] },
    roles: ['DIRECTOR'],
  },
};

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  delete process.env.PREDICTION_SERVICE_URL;
});

describe('Prediction BFF route', () => {
  it('requires a valid BFF session before invoking the connector', async () => {
    authenticateRequest.mockResolvedValue({
      authenticated: false,
      response: NextResponse.json(
        { error: 'Authentication required' },
        { status: 401 },
      ),
    });
    const request = new Request(
      'http://localhost:3006/api/prediction/v1/predictions',
      {
        method: 'POST',
        body: JSON.stringify({}),
      },
    );

    const response = await POST(request, {
      params: Promise.resolve({ path: ['v1', 'predictions'] }),
    });
    expect(response.status).toBe(401);
    expect(predict).not.toHaveBeenCalled();
  });

  it('forwards only a validated prediction request with the verified token', async () => {
    process.env.PREDICTION_SERVICE_URL = 'http://prediction-service:8000';
    authenticateRequest.mockResolvedValue(authentication);
    predict.mockResolvedValue({ prediction_id: 'prediction-1' });
    const body = {
      contract_version: '1.0',
      subject_ref: 'student-1',
      program_ref: 'program-1',
      academic_cut: { cut_id: 'cut-2026' },
    };
    const request = new Request(
      'http://localhost:3006/api/prediction/v1/predictions',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-request-id': 'req-1',
        },
        body: JSON.stringify(body),
      },
    );

    const response = await POST(request, {
      params: Promise.resolve({ path: ['v1', 'predictions'] }),
    });
    expect(response.status).toBe(200);
    expect(predict).toHaveBeenCalledWith(
      'http://prediction-service:8000',
      'verified-access-token',
      body,
      expect.objectContaining({ requestId: 'req-1' }),
    );
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('does not expose arbitrary upstream paths through the BFF', async () => {
    authenticateRequest.mockResolvedValue(authentication);
    const request = new Request(
      'http://localhost:3006/api/prediction/admin/secrets',
      { method: 'POST', body: '{}' },
    );

    const response = await POST(request, {
      params: Promise.resolve({ path: ['admin', 'secrets'] }),
    });
    expect(response.status).toBe(404);
    expect(predict).not.toHaveBeenCalled();
  });

  it('forwards a population batch request only with the authenticated token', async () => {
    process.env.PREDICTION_SERVICE_URL = 'http://prediction-service:8000';
    authenticateRequest.mockResolvedValue(authentication);
    const upstream = vi.fn().mockResolvedValue(new Response(JSON.stringify({ batch_id: 'batch-1', status: 'QUEUED' }), { status: 202 }));
    vi.stubGlobal('fetch', upstream);
    const request = new Request('http://localhost:3006/api/prediction/v1/prediction-batches', {
      method: 'POST', headers: { 'Idempotency-Key': 'population-batch-key-001', 'content-type': 'application/json' },
      body: JSON.stringify({ contract_version: '1.0', program_ref: 'P01', academic_cut: { cut_id: '42' } }),
    });

    const response = await POST(request, { params: Promise.resolve({ path: ['v1', 'prediction-batches'] }) });
    expect(response.status).toBe(202);
    expect(upstream).toHaveBeenCalledTimes(1);
    const [url, options] = upstream.mock.calls[0] as [URL, RequestInit];
    expect(url.toString()).toBe('http://prediction-service:8000/v1/prediction-batches');
    expect(new Headers(options.headers).get('authorization')).toBe('Bearer verified-access-token');
    expect(new Headers(options.headers).get('idempotency-key')).toBe('population-batch-key-001');
  });

  it('forwards authorized publication reads and preserves selection filters', async () => {
    process.env.PREDICTION_SERVICE_URL = 'http://prediction-service:8000';
    authenticateRequest.mockResolvedValue(authentication);
    const upstream = vi.fn().mockResolvedValue(new Response(JSON.stringify({ publication: null }), { status: 200 }));
    vi.stubGlobal('fetch', upstream);
    const response = await GET(new Request('http://localhost:3006/api/prediction/v1/prediction-publications?program_ref=P01&cut_id=42'), {
      params: Promise.resolve({ path: ['v1', 'prediction-publications'] }),
    });
    expect(response.status).toBe(200);
    const [url, options] = upstream.mock.calls[0] as [URL, RequestInit];
    expect(url.toString()).toBe('http://prediction-service:8000/v1/prediction-publications?program_ref=P01&cut_id=42');
    expect(new Headers(options.headers).get('authorization')).toBe('Bearer verified-access-token');
  });

  it('forwards program forecast reads with their filters behind prediction:forecast:read', async () => {
    process.env.PREDICTION_SERVICE_URL = 'http://prediction-service:8000';
    authenticateRequest.mockResolvedValue(authentication);
    const upstream = vi.fn().mockResolvedValue(new Response(JSON.stringify({ series: 'ENROLLED_BY_PROGRAM', forecasts: [] }), { status: 200 }));
    vi.stubGlobal('fetch', upstream);
    const response = await GET(
      new Request('http://localhost:3006/api/prediction/v1/forecasts?series=ENROLLED_BY_PROGRAM&cadence=ANUAL'),
      { params: Promise.resolve({ path: ['v1', 'forecasts'] }) },
    );
    expect(response.status).toBe(200);
    expect(requirePermissions).toHaveBeenCalledWith(authentication.value, ['prediction:forecast:read', 'prediction:train']);
    const [url, options] = upstream.mock.calls[0] as [URL, RequestInit];
    expect(url.toString()).toBe('http://prediction-service:8000/v1/forecasts?series=ENROLLED_BY_PROGRAM&cadence=ANUAL');
    expect(new Headers(options.headers).get('authorization')).toBe('Bearer verified-access-token');
  });

  it('rejects forecast reads without prediction:forecast:read before calling the service', async () => {
    process.env.PREDICTION_SERVICE_URL = 'http://prediction-service:8000';
    authenticateRequest.mockResolvedValue(authentication);
    requirePermissions.mockReturnValueOnce(NextResponse.json({ error: 'Forbidden' }, { status: 403 }) as never);
    const upstream = vi.fn();
    vi.stubGlobal('fetch', upstream);
    const response = await GET(new Request('http://localhost:3006/api/prediction/v1/forecasts?series=APPLICATIONS_BY_PROGRAM'), {
      params: Promise.resolve({ path: ['v1', 'forecasts'] }),
    });
    expect(response.status).toBe(403);
    expect(upstream).not.toHaveBeenCalled();
  });

  it('keeps the model registry behind the prediction:train permission', async () => {
    process.env.PREDICTION_SERVICE_URL = 'http://prediction-service:8000';
    authenticateRequest.mockResolvedValue(authentication);
    requirePermissions.mockReturnValueOnce(NextResponse.json({ error: 'Forbidden' }, { status: 403 }) as never);
    const upstream = vi.fn();
    vi.stubGlobal('fetch', upstream);
    const response = await GET(new Request('http://localhost:3006/api/prediction/v1/models'), {
      params: Promise.resolve({ path: ['v1', 'models'] }),
    });
    expect(response.status).toBe(403);
    expect(requirePermissions).toHaveBeenCalledWith(authentication.value, ['prediction:train']);
    expect(upstream).not.toHaveBeenCalled();
  });

  it('forwards model listing, activation and deactivation with the verified token', async () => {
    process.env.PREDICTION_SERVICE_URL = 'http://prediction-service:8000';
    authenticateRequest.mockResolvedValue(authentication);
    const upstream = vi.fn().mockImplementation(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal('fetch', upstream);

    expect((await GET(new Request('http://localhost:3006/api/prediction/v1/models'), {
      params: Promise.resolve({ path: ['v1', 'models'] }),
    })).status).toBe(200);
    for (const action of ['activate', 'deactivate']) {
      const body = JSON.stringify({ reason: 'Revisión de métricas' });
      const response = await POST(new Request(`http://localhost:3006/api/prediction/v1/models/${action}`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body,
      }), { params: Promise.resolve({ path: ['v1', 'models', action] }) });
      expect(response.status).toBe(200);
    }
    const urls = upstream.mock.calls.map(([url]) => (url as URL).toString());
    expect(urls).toEqual([
      'http://prediction-service:8000/v1/models',
      'http://prediction-service:8000/v1/models/activate',
      'http://prediction-service:8000/v1/models/deactivate',
    ]);
    const [, activateOptions] = upstream.mock.calls[1] as [URL, RequestInit];
    expect(activateOptions.method).toBe('POST');
    expect(activateOptions.body).toBe(JSON.stringify({ reason: 'Revisión de métricas' }));
    expect(new Headers(activateOptions.headers).get('authorization')).toBe('Bearer verified-access-token');
  });

  it('rejects other model paths and methods', async () => {
    authenticateRequest.mockResolvedValue(authentication);
    const deleteModels = await POST(new Request('http://localhost:3006/api/prediction/v1/models/delete', { method: 'POST', body: '{}' }), {
      params: Promise.resolve({ path: ['v1', 'models', 'delete'] }),
    });
    expect(deleteModels.status).toBe(404);
    const activateViaGet = await GET(new Request('http://localhost:3006/api/prediction/v1/models/activate'), {
      params: Promise.resolve({ path: ['v1', 'models', 'activate'] }),
    });
    expect(activateViaGet.status).toBe(404);
  });

  it('forwards scoped forecast jobs and job polling with prediction:publish', async () => {
    process.env.PREDICTION_SERVICE_URL = 'http://prediction-service:8000';
    authenticateRequest.mockResolvedValue(authentication);
    const upstream = vi.fn().mockResolvedValue(new Response(JSON.stringify({ job_id: '00000000-0000-0000-0000-000000000001', status: 'QUEUED' }), { status: 202 }));
    vi.stubGlobal('fetch', upstream);

    const postRes = await POST(
      new Request('http://localhost:3006/api/prediction/v1/forecast-jobs', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': 'forecast-portal-key-1' },
        body: JSON.stringify({ cadence: 'SEMESTRAL', series_codes: ['APPLICATIONS_BY_PROGRAM'], horizon: 4 }),
      }),
      { params: Promise.resolve({ path: ['v1', 'forecast-jobs'] }) },
    );
    expect(postRes.status).toBe(202);
    expect(requirePermissions).toHaveBeenCalledWith(authentication.value, ['prediction:publish', 'prediction:train']);

    const getRes = await GET(
      new Request('http://localhost:3006/api/prediction/v1/jobs/00000000-0000-0000-0000-000000000001'),
      { params: Promise.resolve({ path: ['v1', 'jobs', '00000000-0000-0000-0000-000000000001'] }) },
    );
    expect(getRes.status).toBe(202);
  });

  describe('publication export (TBL-103.4)', () => {
    const EXPORT = 'http://localhost:3006/api/prediction/v1/prediction-publications/export';
    const context = { params: Promise.resolve({ path: ['v1', 'prediction-publications', 'export'] }) };

    function csvUpstream() {
      return new Response('\uFEFFEstudiante\r\nana\r\n', {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="predicciones-20261130-1200.csv"',
        },
      });
    }

    it('requires prediction:export, not just reading, before calling Prediction Service', async () => {
      authenticateRequest.mockResolvedValue(authentication);
      requirePermissions.mockReturnValueOnce(NextResponse.json({ error: 'Forbidden' }, { status: 403 }) as never);
      const upstream = vi.fn();
      vi.stubGlobal('fetch', upstream);

      const response = await GET(new Request(`${EXPORT}?program_ref=P01&cut_id=42`), context);

      expect(response.status).toBe(403);
      expect(requirePermissions).toHaveBeenCalledWith(authentication.value, ['prediction:export']);
      expect(upstream).not.toHaveBeenCalled();
    });

    it('rejects an invalid query (missing cut, unknown sort field) with 400 before calling upstream', async () => {
      process.env.PREDICTION_SERVICE_URL = 'http://prediction-service:8000';
      authenticateRequest.mockResolvedValue(authentication);
      const upstream = vi.fn();
      vi.stubGlobal('fetch', upstream);

      for (const query of ['program_ref=P01', 'program_ref=P01&cut_id=42&sort=password,asc', 'program_ref=P01&cut_id=42&predicted_class=a b']) {
        const response = await GET(new Request(`${EXPORT}?${query}`), context);
        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({ code: 'INVALID_QUERY' });
      }
      expect(upstream).not.toHaveBeenCalled();
    });

    it('forwards the filters and order (not limit/offset) with the user token and streams the CSV through', async () => {
      process.env.PREDICTION_SERVICE_URL = 'http://prediction-service:8000';
      authenticateRequest.mockResolvedValue(authentication);
      const upstream = vi.fn().mockResolvedValue(csvUpstream());
      vi.stubGlobal('fetch', upstream);

      const response = await GET(
        new Request(`${EXPORT}?program_ref=P01&cut_id=42&sort=event_probability,desc&q=ana&predicted_class=POSITIVE_EVENT&result_program_ref=P01&limit=5&offset=10`),
        context,
      );

      const [url, options] = upstream.mock.calls[0] as [URL, RequestInit];
      expect(url.pathname).toBe('/v1/prediction-publications/export');
      expect([...url.searchParams.entries()].sort()).toEqual([
        ['cut_id', '42'], ['predicted_class', 'POSITIVE_EVENT'], ['program_ref', 'P01'], ['q', 'ana'],
        ['result_program_ref', 'P01'], ['sort', 'event_probability,desc'],
      ]);
      expect(new Headers(options.headers).get('authorization')).toBe('Bearer verified-access-token');
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe('text/csv; charset=utf-8');
      expect(response.headers.get('content-disposition')).toBe('attachment; filename="predicciones-20261130-1200.csv"');
      expect(response.headers.get('cache-control')).toBe('no-store');
      // text() strips the BOM (WHATWG UTF-8 decode); compare the raw bytes streamed to the browser.
      expect(Array.from(new Uint8Array(await response.arrayBuffer()))).toEqual(
      Array.from(new TextEncoder().encode('\uFEFFEstudiante\r\nana\r\n')),
    );
    });

    it.each([
      [403, { code: 'INSUFFICIENT_SCOPE', detail: 'The account cannot export predictions.' }, 'Export forbidden'],
      [422, { code: 'EXPORT_LIMIT_EXCEEDED', detail: 'La exportación supera el máximo de 10000 filas; aplica más filtros.' }, 'Export rejected'],
    ])('maps an upstream %s to the usual error JSON', async (status, problem, error) => {
      process.env.PREDICTION_SERVICE_URL = 'http://prediction-service:8000';
      authenticateRequest.mockResolvedValue(authentication);
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ ...problem, status }), {
        status, headers: { 'Content-Type': 'application/problem+json' },
      })));

      const response = await GET(new Request(`${EXPORT}?program_ref=P01&cut_id=42`), context);

      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ error, ...problem });
      expect(response.headers.get('cache-control')).toBe('no-store');
    });

    it('passes a 503 EXPORT_AUDIT_UNAVAILABLE through with its message', async () => {
      process.env.PREDICTION_SERVICE_URL = 'http://prediction-service:8000';
      authenticateRequest.mockResolvedValue(authentication);
      const problem = {
        code: 'EXPORT_AUDIT_UNAVAILABLE',
        detail: 'No se pudo registrar la auditoría de la exportación; inténtalo más tarde.',
      };
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ ...problem, status: 503 }), {
        status: 503, headers: { 'Content-Type': 'application/problem+json' },
      })));

      const response = await GET(new Request(`${EXPORT}?program_ref=P01&cut_id=42`), context);

      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: 'Export audit unavailable', ...problem });
      expect(response.headers.get('cache-control')).toBe('no-store');
    });

    describe('Excel format (EXP-003)', () => {
      const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      const BYTES = [0x50, 0x4b, 0x03, 0x04, 0x00, 0xff, 0x10, 0x80];

      function xlsxUpstream() {
        return new Response(new Uint8Array(BYTES), {
          status: 200,
          headers: {
            'Content-Type': XLSX,
            'Content-Disposition': 'attachment; filename="predicciones-20261130-1200.xlsx"',
          },
        });
      }

      it('answers 401 without a session, before calling Prediction Service', async () => {
        authenticateRequest.mockResolvedValue({
          authenticated: false,
          response: NextResponse.json({ error: 'Authentication required' }, { status: 401 }),
        });
        const upstream = vi.fn();
        vi.stubGlobal('fetch', upstream);

        const response = await GET(new Request(`${EXPORT}?program_ref=P01&cut_id=42&format=xlsx`), context);

        expect(response.status).toBe(401);
        expect(upstream).not.toHaveBeenCalled();
      });

      it('answers 403 with format=xlsx when prediction:export is missing, without calling upstream', async () => {
        authenticateRequest.mockResolvedValue(authentication);
        requirePermissions.mockReturnValueOnce(NextResponse.json({ error: 'Forbidden' }, { status: 403 }) as never);
        const upstream = vi.fn();
        vi.stubGlobal('fetch', upstream);

        const response = await GET(new Request(`${EXPORT}?program_ref=P01&cut_id=42&format=xlsx`), context);

        expect(response.status).toBe(403);
        expect(requirePermissions).toHaveBeenCalledWith(authentication.value, ['prediction:export']);
        expect(upstream).not.toHaveBeenCalled();
      });

      it('forwards format=xlsx with the xlsx Accept and streams the body through with its headers', async () => {
        process.env.PREDICTION_SERVICE_URL = 'http://prediction-service:8000';
        authenticateRequest.mockResolvedValue(authentication);
        const source = xlsxUpstream();
        const upstream = vi.fn().mockResolvedValue(source);
        vi.stubGlobal('fetch', upstream);

        const response = await GET(
          new Request(`${EXPORT}?program_ref=P01&cut_id=42&format=xlsx&sort=event_probability,desc&q=ana`),
          context,
        );

        const [url, options] = upstream.mock.calls[0] as [URL, RequestInit];
        expect(url.searchParams.get('format')).toBe('xlsx');
        expect(url.searchParams.get('q')).toBe('ana');
        expect(url.searchParams.getAll('sort')).toEqual(['event_probability,desc']);
        expect(new Headers(options.headers).get('accept')).toBe(XLSX);
        expect(response.status).toBe(200);
        expect(response.headers.get('content-type')).toBe(XLSX);
        expect(response.headers.get('content-disposition')).toBe('attachment; filename="predicciones-20261130-1200.xlsx"');
        expect(response.headers.get('cache-control')).toBe('no-store');
        // Streamed through: the BFF did not read the upstream body, and the bytes arrive intact.
        expect(source.bodyUsed).toBe(false);
        expect(Array.from(new Uint8Array(await response.arrayBuffer()))).toEqual(BYTES);
      });

      it('keeps asking for text/csv, without sending format, when none is requested', async () => {
        process.env.PREDICTION_SERVICE_URL = 'http://prediction-service:8000';
        authenticateRequest.mockResolvedValue(authentication);
        const upstream = vi.fn().mockResolvedValue(csvUpstream());
        vi.stubGlobal('fetch', upstream);

        await GET(new Request(`${EXPORT}?program_ref=P01&cut_id=42`), context);

        const [url, options] = upstream.mock.calls[0] as [URL, RequestInit];
        expect(url.searchParams.has('format')).toBe(false);
        expect(new Headers(options.headers).get('accept')).toBe('text/csv');
      });

      it.each(['pdf', 'XLSX', '', 'xlsx&format=csv', 'csv&format=xlsx', 'xlsx&format=xlsx', 'csv&format='])(
        'rejects format=%s with 400 INVALID_QUERY without calling upstream',
        async (format) => {
          process.env.PREDICTION_SERVICE_URL = 'http://prediction-service:8000';
          authenticateRequest.mockResolvedValue(authentication);
          const upstream = vi.fn();
          vi.stubGlobal('fetch', upstream);

          const response = await GET(new Request(`${EXPORT}?program_ref=P01&cut_id=42&format=${format}`), context);

          expect(response.status).toBe(400);
          expect(await response.json()).toMatchObject({ code: 'INVALID_QUERY' });
          expect(upstream).not.toHaveBeenCalled();
        },
      );

      it.each([
        [403, { code: 'INSUFFICIENT_SCOPE', detail: 'The account cannot export predictions.' }, 'Export forbidden'],
        [422, { code: 'EXPORT_LIMIT_EXCEEDED', detail: 'La exportación supera el máximo de 10000 filas.' }, 'Export rejected'],
        [503, { code: 'EXPORT_AUDIT_UNAVAILABLE', detail: 'No se pudo registrar la auditoría.' }, 'Export audit unavailable'],
        [503, { code: 'EXPORT_GENERATION_FAILED', detail: 'No se pudo generar el archivo Excel; inténtalo más tarde.' }, 'Export generation failed'],
      ])('maps an upstream %s %s to the usual error JSON for xlsx', async (status, problem, error) => {
        process.env.PREDICTION_SERVICE_URL = 'http://prediction-service:8000';
        authenticateRequest.mockResolvedValue(authentication);
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ ...problem, status }), {
          status, headers: { 'Content-Type': 'application/problem+json' },
        })));

        const response = await GET(new Request(`${EXPORT}?program_ref=P01&cut_id=42&format=xlsx`), context);

        expect(response.status).toBe(status);
        expect(await response.json()).toEqual({ error, ...problem });
        expect(response.headers.get('cache-control')).toBe('no-store');
      });
    });

    describe('CORS exposure of the filename', () => {
      const PORTAL = 'http://localhost:3001';

      it.each([
        ['csv', ''],
        ['xlsx', '&format=xlsx'],
      ])('exposes Content-Disposition to an allowed origin on the %s export', async (_format, query) => {
        vi.stubEnv('BFF_ALLOWED_ORIGINS', PORTAL);
        try {
          process.env.PREDICTION_SERVICE_URL = 'http://prediction-service:8000';
          authenticateRequest.mockResolvedValue(authentication);
          vi.stubGlobal('fetch', vi.fn().mockResolvedValue(csvUpstream()));

          const response = await GET(
            new Request(`${EXPORT}?program_ref=P01&cut_id=42${query}`, { headers: { Origin: PORTAL } }),
            context,
          );

          expect(response.status).toBe(200);
          expect(response.headers.get('access-control-allow-origin')).toBe(PORTAL);
          expect(response.headers.get('access-control-expose-headers')).toBe('Content-Disposition');
        } finally {
          vi.unstubAllEnvs();
        }
      });

      it('does not expose it to an origin that is not allowed', async () => {
        vi.stubEnv('BFF_ALLOWED_ORIGINS', PORTAL);
        try {
          process.env.PREDICTION_SERVICE_URL = 'http://prediction-service:8000';
          authenticateRequest.mockResolvedValue(authentication);
          vi.stubGlobal('fetch', vi.fn().mockResolvedValue(csvUpstream()));

          const response = await GET(
            new Request(`${EXPORT}?program_ref=P01&cut_id=42`, { headers: { Origin: 'http://evil.example' } }),
            context,
          );

          expect(response.headers.get('access-control-expose-headers')).toBeNull();
          expect(response.headers.get('access-control-allow-origin')).toBeNull();
        } finally {
          vi.unstubAllEnvs();
        }
      });
    });

    it('reports an upstream failure as a bad gateway', async () => {
      process.env.PREDICTION_SERVICE_URL = 'http://prediction-service:8000';
      authenticateRequest.mockResolvedValue(authentication);
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('boom', { status: 503 })));

      const response = await GET(new Request(`${EXPORT}?program_ref=P01&cut_id=42`), context);

      expect(response.status).toBe(502);
    });
  });
});

describe('prediction:results:read (EXP-011)', () => {
  const RESULTS = 'prediction:results:read';

  afterEach(() => {
    requirePermissions.mockImplementation(() => null);
  });

  const routes = [
    { name: 'a single prediction', method: 'POST', path: ['v1', 'predictions'], init: { method: 'POST', body: JSON.stringify({ contract_version: '1.0', subject_ref: 's', program_ref: 'p', academic_cut: { cut_id: 'c' } }), headers: { 'content-type': 'application/json' } } },
    { name: 'the publication query', method: 'GET', path: ['v1', 'prediction-publications'], init: { method: 'GET' } },
    { name: 'a batch with its results', method: 'GET', path: ['v1', 'prediction-batches', '9f321dd1-51cc-4da5-85d2-c6b686cbdf40'], init: { method: 'GET' } },
  ] as const;

  function holdingEverythingBut(missing: string) {
    requirePermissions.mockImplementation(((_auth: unknown, required: readonly string[]) =>
      required.includes(missing) ? NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }) : null) as never);
  }

  async function call(route: (typeof routes)[number]) {
    const request = new Request(`http://localhost:3006/api/prediction/${route.path.join('/')}${'search' in route ? route.search : ''}`, route.init);
    const context = { params: Promise.resolve({ path: [...route.path] }) };
    return route.method === 'POST' ? POST(request, context) : GET(request, context);
  }

  it.each(routes)('rejects $name without the permission, before calling Prediction Service', async (route) => {
    process.env.PREDICTION_SERVICE_URL = 'http://prediction-service:8000';
    authenticateRequest.mockResolvedValue(authentication);
    holdingEverythingBut(RESULTS);
    const upstream = vi.fn();
    vi.stubGlobal('fetch', upstream);

    const response = await call(route);

    expect(response.status).toBe(403);
    expect(requirePermissions).toHaveBeenCalledWith(authentication.value, [RESULTS]);
    expect(upstream).not.toHaveBeenCalled();
    expect(predict).not.toHaveBeenCalled();
  });

  it('leaves the export to Prediction Service, which rejects it with 403 and audits it as DENIED', async () => {
    process.env.PREDICTION_SERVICE_URL = 'http://prediction-service:8000';
    authenticateRequest.mockResolvedValue(authentication);
    const upstream = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ code: 'INSUFFICIENT_SCOPE', detail: 'The account cannot read prediction results.' }), {
        status: 403,
      }),
    );
    vi.stubGlobal('fetch', upstream);

    const response = await GET(
      new Request('http://localhost:3006/api/prediction/v1/prediction-publications/export?program_ref=P01&cut_id=42'),
      { params: Promise.resolve({ path: ['v1', 'prediction-publications', 'export'] }) },
    );

    expect(requirePermissions).toHaveBeenCalledWith(authentication.value, ['prediction:export']);
    expect(requirePermissions).not.toHaveBeenCalledWith(authentication.value, [RESULTS]);
    expect(upstream).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'INSUFFICIENT_SCOPE' });
  });

  it('does not ask for it when submitting a batch', async () => {
    process.env.PREDICTION_SERVICE_URL = 'http://prediction-service:8000';
    authenticateRequest.mockResolvedValue(authentication);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 202 })));

    await POST(new Request('http://localhost:3006/api/prediction/v1/prediction-batches', { method: 'POST', body: '{}' }), {
      params: Promise.resolve({ path: ['v1', 'prediction-batches'] }),
    });

    expect(requirePermissions).not.toHaveBeenCalledWith(authentication.value, [RESULTS]);
  });
});
