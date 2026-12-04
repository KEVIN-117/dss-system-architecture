import {
  getTrainingJob,
  isPredictionRequest,
  isTrainingJobRequest,
  MlServiceClientError,
  MlServiceTimeoutError,
  predict,
  submitTrainingJob,
} from '@dss-monorepo/ml-connector';
import { NextResponse } from 'next/server';

import {
  BffConfigurationError,
  getPredictionServiceUrl,
} from '../../../../lib/bff-config';
import { withCors } from '../../../../lib/cors';
import { authenticateRequest, requirePermissions } from '../../_lib/auth-guard';
import { readPredictionExportQuery } from '../../_lib/prediction-export';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const XLSX_CONTENT_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
/** 503 problems of the export that keep their code and message (the rector page shows the service's text). */
const EXPORT_503_ERRORS: Record<string, string | undefined> = {
  EXPORT_AUDIT_UNAVAILABLE: 'Export audit unavailable',
  EXPORT_GENERATION_FAILED: 'Export generation failed',
};

type RouteContext = { params: Promise<{ path: string[] }> };

/** Authenticated BFF facade; only the documented v1 operations are reachable. */
async function handle(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  const authentication = await authenticateRequest(request);
  if (!authentication.authenticated)
    return withCors(request, authentication.response);

  const { path } = await context.params;
  const segments = path.filter(Boolean);
  const isPrediction =
    segments.length === 2 &&
    segments[0] === 'v1' &&
    segments[1] === 'predictions';
  const isTrainingCollection =
    segments.length === 2 &&
    segments[0] === 'v1' &&
    segments[1] === 'training-jobs';
  const isTrainingItem =
    segments.length === 3 &&
    segments[0] === 'v1' &&
    segments[1] === 'training-jobs' &&
    /^[A-Za-z0-9_-]{1,128}$/.test(segments[2]);
  const isBatchCollection =
    segments.length === 2 && segments[0] === 'v1' && segments[1] === 'prediction-batches';
  const isBatchItem =
    segments.length === 3 && segments[0] === 'v1' && segments[1] === 'prediction-batches' &&
    /^[0-9a-f-]{36}$/i.test(segments[2]);
  const isPublicationQuery =
    segments.length === 2 && segments[0] === 'v1' && segments[1] === 'prediction-publications';
  // TBL-103.4: CSV of the current publication; streamed through, gated by prediction:export.
  const isPublicationExport =
    segments.length === 3 && segments[0] === 'v1' && segments[1] === 'prediction-publications' && segments[2] === 'export';
  const isAcademicOptions =
    segments.length === 2 && segments[0] === 'v1' && segments[1] === 'academic-options';
  // PRED-108: program forecasts for the academic dashboards (scoped by Prediction Service).
  const isForecastQuery =
    segments.length === 2 && segments[0] === 'v1' && segments[1] === 'forecasts';
  const isForecastJobCollection =
    segments.length === 2 && segments[0] === 'v1' && segments[1] === 'forecast-jobs';
  const isJobItem =
    segments.length === 3 &&
    segments[0] === 'v1' &&
    segments[1] === 'jobs' &&
    /^[0-9a-f-]{36}$/i.test(segments[2]);
  const isDatasetCollection =
    segments.length === 2 && segments[0] === 'v1' && segments[1] === 'datasets';
  const isDatasetUpload =
    segments.length === 3 && segments[0] === 'v1' && segments[1] === 'datasets' && segments[2] === 'upload';
  const isModelCollection =
    segments.length === 2 && segments[0] === 'v1' && segments[1] === 'models';
  const isModelAction =
    segments.length === 3 && segments[0] === 'v1' && segments[1] === 'models' &&
    (segments[2] === 'activate' || segments[2] === 'deactivate');

  if (
    !(
      (request.method === 'POST' && (isPrediction || isTrainingCollection)) ||
      (request.method === 'POST' && (isBatchCollection || isDatasetUpload || isModelAction || isForecastJobCollection)) ||
      (request.method === 'GET' && isModelCollection) ||
      (request.method === 'GET' && isPublicationExport) ||
      (request.method === 'GET' && (isTrainingItem || isBatchItem || isPublicationQuery || isAcademicOptions || isDatasetCollection || isForecastQuery || isJobItem))
    )
  ) {
    return withCors(
      request,
      NextResponse.json(
        { error: 'Prediction route or method not found' },
        { status: 404 },
      ),
    );
  }

  // Model training changes the candidate registry and consumes worker capacity.
  // It requires prediction:train (IAM-014), the same permission prediction-service
  // enforces; academic users only read predictions through the separate routes.
  if (isTrainingCollection || isTrainingItem || isDatasetCollection || isDatasetUpload || isModelCollection || isModelAction) {
    const forbidden = requirePermissions(authentication.value, ['prediction:train']);
    if (forbidden) return withCors(request, forbidden);
  }
  // Reading predictions never allows downloading them: the export has its own permission, on top of the
  // academic scope that Prediction Service checks for the requested program.
  if (isPublicationExport) {
    const forbidden = requirePermissions(authentication.value, ['prediction:export']);
    if (forbidden) return withCors(request, forbidden);
  }
  // EXP-011: seeing the risk of a student needs its own permission, on top of the academic scope that
  // Prediction Service checks. The export is not checked here: Prediction Service rejects it with 403 and
  // audits the attempt as DENIED, which a cut in the BFF would leave unrecorded.
  if (isPrediction || isBatchItem || isPublicationQuery) {
    const forbidden = requirePermissions(authentication.value, ['prediction:results:read']);
    if (forbidden) return withCors(request, forbidden);
  }
  // Forecasts are program aggregates; Prediction Service narrows them to the caller's academic scope.
  if (isForecastQuery) {
    const forbidden = requirePermissions(authentication.value, ['prediction:forecast:read', 'prediction:train']);
    if (forbidden) return withCors(request, forbidden);
  }
  if (isForecastJobCollection || isJobItem) {
    const forbidden = requirePermissions(authentication.value, ['prediction:publish', 'prediction:train']);
    if (forbidden) return withCors(request, forbidden);
  }

  let serviceUrl: string;
  try {
    serviceUrl = getPredictionServiceUrl();
  } catch (error) {
    if (error instanceof BffConfigurationError) {
      console.error(
        '[bff-ml] invalid Prediction Service configuration',
        error.message,
      );
      return withCors(
        request,
        NextResponse.json(
          { error: 'Prediction Service is unavailable' },
          { status: 503 },
        ),
      );
    }
    throw error;
  }

  const options = {
    signal: request.signal,
    requestId: request.headers.get('x-request-id') ?? undefined,
  };

  if (isPublicationExport) {
    return withCors(request, await streamPublicationExport(request, serviceUrl, authentication.value.token));
  }

  if (isBatchCollection || isBatchItem || isPublicationQuery || isAcademicOptions || isDatasetCollection || isDatasetUpload || isModelCollection || isModelAction || isForecastQuery || isForecastJobCollection || isJobItem) {
    try {
      const upstream = new URL(`${segments.join('/')}`, `${serviceUrl.replace(/\/+$/, '')}/`);
      if (isPublicationQuery || isForecastQuery) upstream.search = new URL(request.url).search;
      const headers = new Headers({
        Authorization: `Bearer ${authentication.value.token}`,
        'X-Request-ID': options.requestId ?? crypto.randomUUID(),
      });
      const idempotencyKey = request.headers.get('idempotency-key');
      if (idempotencyKey) headers.set('Idempotency-Key', idempotencyKey);
      let body: BodyInit | undefined;
      if (request.method === 'POST') {
        if (isDatasetUpload) {
          body = await request.blob();
          const contentType = request.headers.get('content-type');
          if (contentType) headers.set('Content-Type', contentType);
        } else {
          body = await request.text();
          headers.set('Content-Type', 'application/json');
        }
      }
      const response = await fetch(upstream, { method: request.method, headers, body, signal: request.signal, cache: 'no-store' });
      return withCors(request, new Response(response.body, {
        status: response.status,
        headers: {
          'Content-Type': response.headers.get('content-type') ?? 'application/json',
          'Cache-Control': 'no-store',
        },
      }));
    } catch (error) {
      console.error('[bff-ml] Prediction request failed', error);
      return withCors(request, NextResponse.json({ error: 'Prediction Service is unavailable' }, { status: 502 }));
    }
  }

  try {
    if (isPrediction) {
      const body = await readJson(request);
      if (!isPredictionRequest(body)) {
        return withCors(
          request,
          NextResponse.json(
            { error: 'Invalid prediction request' },
            { status: 400 },
          ),
        );
      }
      const result = await predict(
        serviceUrl,
        authentication.value.token,
        body,
        options,
      );
      return withCors(
        request,
        NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } }),
      );
    }

    if (isTrainingCollection) {
      const body = await readJson(request);
      if (!isTrainingJobRequest(body)) {
        return withCors(
          request,
          NextResponse.json(
            { error: 'Invalid training job request' },
            { status: 400 },
          ),
        );
      }
      const job = await submitTrainingJob(
        serviceUrl,
        authentication.value.token,
        body,
        request.headers.get('idempotency-key') ?? '',
        options,
      );
      return withCors(
        request,
        NextResponse.json(job, {
          status: 202,
          headers: { 'Cache-Control': 'no-store' },
        }),
      );
    }

    const job = await getTrainingJob(
      serviceUrl,
      authentication.value.token,
      segments[2],
      options,
    );
    return withCors(
      request,
      NextResponse.json(job, { headers: { 'Cache-Control': 'no-store' } }),
    );
  } catch (error) {
    if (error instanceof SyntaxError) {
      return withCors(
        request,
        NextResponse.json(
          { error: 'Request body must be valid JSON' },
          { status: 400 },
        ),
      );
    }
    if (error instanceof MlServiceTimeoutError) {
      return withCors(
        request,
        NextResponse.json(
          { error: 'Prediction Service timed out' },
          { status: 504 },
        ),
      );
    }
    if (error instanceof MlServiceClientError) {
      const status =
        error.status >= 400 && error.status < 500 ? error.status : 502;
      return withCors(
        request,
        NextResponse.json(
          {
            error: 'Prediction Service request failed',
            ...(error.problem?.code ? { code: error.problem.code } : {}),
            ...(error.problem?.request_id
              ? { requestId: error.problem.request_id }
              : {}),
          },
          { status },
        ),
      );
    }
    console.error('[bff-ml] Prediction Service request failed', error);
    return withCors(
      request,
      NextResponse.json(
        { error: 'Prediction Service is unavailable' },
        { status: 502 },
      ),
    );
  }
}

/**
 * Opens the CSV or XLSX export of Prediction Service and returns its body unread, with `Content-Type` and
 * `Content-Disposition`. Its 403 (no `prediction:export` or out of scope) and 422 (over the row cap, invalid
 * query) become the usual error JSON `{ error, code, detail }`. So do its 503 `EXPORT_AUDIT_UNAVAILABLE`
 * (the audit could not be written) and `EXPORT_GENERATION_FAILED` (the file could not be built). Other failures
 * are a 502.
 */
async function streamPublicationExport(request: Request, serviceUrl: string, token: string): Promise<Response> {
  const parsed = readPredictionExportQuery(request);
  if (!parsed.ok) return parsed.response;
  try {
    const upstream = new URL('v1/prediction-publications/export', `${serviceUrl.replace(/\/+$/, '')}/`);
    upstream.search = parsed.params.toString();
    const response = await fetch(upstream, {
      method: 'GET',
      headers: {
        Accept: parsed.params.get('format') === 'xlsx' ? XLSX_CONTENT_TYPE : 'text/csv',
        Authorization: `Bearer ${token}`,
        'X-Request-ID': request.headers.get('x-request-id') ?? crypto.randomUUID(),
      },
      signal: request.signal,
      cache: 'no-store',
    });
    if (!response.ok) {
      if (response.status >= 400 && response.status < 500) {
        const problem = await readProblem(response);
        return NextResponse.json(
          {
            error: response.status === 403 ? 'Export forbidden' : response.status === 422 ? 'Export rejected' : 'Prediction Service request failed',
            ...(problem.code ? { code: problem.code } : {}),
            ...(problem.detail ? { detail: problem.detail } : {}),
          },
          { status: response.status, headers: { 'Cache-Control': 'no-store' } },
        );
      }
      if (response.status === 503) {
        // The audit could not be written (fail-closed) or the file could not be built: the rector page shows
        // the service's own message, so these two keep their code and detail.
        const problem = await readProblem(response);
        const error = problem.code ? EXPORT_503_ERRORS[problem.code] : undefined;
        if (problem.code && error) {
          return NextResponse.json(
            { error, code: problem.code, ...(problem.detail ? { detail: problem.detail } : {}) },
            { status: 503, headers: { 'Cache-Control': 'no-store' } },
          );
        }
      }
      return NextResponse.json({ error: 'Prediction Service is unavailable' }, { status: 502, headers: { 'Cache-Control': 'no-store' } });
    }
    const headers = new Headers({
      'Content-Type': response.headers.get('content-type') ?? 'text/csv; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    const disposition = response.headers.get('content-disposition');
    if (disposition) headers.set('Content-Disposition', disposition);
    return new Response(response.body, { status: 200, headers });
  } catch (error) {
    console.error('[bff-ml] Prediction export failed', error instanceof Error ? error.name : 'unknown');
    return NextResponse.json({ error: 'Prediction Service is unavailable' }, { status: 502, headers: { 'Cache-Control': 'no-store' } });
  }
}

async function readProblem(response: Response): Promise<{ code: string | null; detail: string | null }> {
  try {
    const payload: unknown = await response.json();
    if (typeof payload !== 'object' || payload === null) return { code: null, detail: null };
    const { code, detail } = payload as Record<string, unknown>;
    return {
      code: typeof code === 'string' ? code.slice(0, 100) : null,
      detail: typeof detail === 'string' ? detail.slice(0, 1000) : null,
    };
  } catch {
    return { code: null, detail: null };
  }
}

async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new SyntaxError('Invalid JSON request body');
  }
}

export const GET = handle;
export const POST = handle;
