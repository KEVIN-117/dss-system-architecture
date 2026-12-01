import { serializeListQuery, type ListQuery, type Page } from '@dss-monorepo/list-query';

export type ClosureStatus = 'PENDIENTE' | 'CERRADO' | 'REABIERTO' | 'PROCESADO';

export interface AcademicClosure {
  closureId: number;
  gestion: number;
  periodo: number;
  status: ClosureStatus;
  effectiveAt: string | null;
  authorizedBySubject: string | null;
  createdBySubject: string;
  closureReason: string;
  version: number;
  processedRunId: string | null;
  processedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AcademicClosureEvent {
  eventId: number;
  closureId: number;
  fromStatus: ClosureStatus | null;
  toStatus: ClosureStatus;
  actorSubject: string;
  reason: string;
  runId: string | null;
  occurredAt: string;
}

export type { Page };

export interface ClosureFilters {
  gestion?: number;
  periodo?: number;
  status?: ClosureStatus;
  page: number;
  size: number;
}

export interface DwClosureCapabilities {
  canReadClosures: boolean;
  canManageClosures: boolean;
  canReadEtlExecutions: boolean;
}

export type ExecutionStatus =
  | 'SOLICITADA'
  | 'EN_EJECUCION'
  | 'PUBLICANDO'
  | 'EXITOSA'
  | 'FALLIDA'
  | 'CANCELADA';
export type ExecutionKind = 'HISTORICA' | 'CIERRE_ACADEMICO' | 'REPROCESO';
export interface EtlExecutionSummary {
  runId: string;
  executionKind: ExecutionKind;
  status: ExecutionStatus;
  closureId: number | null;
  requestedGestion: number | null;
  requestedPeriodo: number | null;
  requestedBy: string;
  requestedAt: string;
  startedAt: string | null;
  endedAt: string | null;
}
export interface EtlExecutionStep {
  stepCode: string;
  phase:
    | 'EXTRACCION'
    | 'STAGING'
    | 'TRANSFORMACION'
    | 'VALIDACION'
    | 'PUBLICACION';
  status: 'PENDIENTE' | 'EN_EJECUCION' | 'EXITOSO' | 'FALLIDO' | 'OMITIDO';
  stepOrder: number;
  startedAt: string | null;
  endedAt: string | null;
}
export interface EtlExecutionMetric {
  name: string;
  value: number;
  unit: string;
  measuredAt: string;
  /** Contrato de origen que produjo la métrica (p. ej. `academico.alumnos`). */
  source?: string | null;
  /** Paso asociado a la métrica, si existe. */
  stepCode?: string | null;
}
export interface SanitizedExecutionError {
  severity: 'INFO' | 'WARN' | 'ERROR' | 'CRITICAL';
  code: string;
  message: string;
  stepCode: string | null;
  occurredAt: string;
}
export interface EtlExecutionDetail extends EtlExecutionSummary {
  steps: EtlExecutionStep[];
  metrics: EtlExecutionMetric[];
  errors: SanitizedExecutionError[];
}
export interface ExecutionFilters {
  status?: ExecutionStatus;
  executionKind?: ExecutionKind;
  gestion?: number;
  periodo?: number;
  closureId?: number;
  page: number;
  size: number;
}

const BFF_BASE_URL =
  process.env.NEXT_PUBLIC_BFF_URL?.trim().replace(/\/$/, '') ?? '';
const CLOSURES_URL = `${BFF_BASE_URL}/api/admin/dw/academic-closures`;
const EXECUTIONS_URL = `${BFF_BASE_URL}/api/admin/dw/etl/executions`;

async function requestError(
  response: Response,
  fallback: string,
): Promise<Error> {
  try {
    const body: unknown = await response.json();
    if (isRecord(body) && typeof body.error === 'string')
      return new Error(body.error);
  } catch {
    // Preserve a safe fallback for non-JSON BFF responses.
  }
  return new Error(fallback);
}

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    credentials: 'include',
    cache: 'no-store',
    headers: { Accept: 'application/json' },
    signal,
  });
  if (!response.ok)
    throw await requestError(
      response,
      `Solicitud fallida (${response.status}).`,
    );
  return (await response.json()) as T;
}

async function postJson<T>(
  url: string,
  body: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    credentials: 'include',
    cache: 'no-store',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok)
    throw await requestError(
      response,
      `Solicitud fallida (${response.status}).`,
    );
  return (await response.json()) as T;
}

export function getDwClosureCapabilities(
  signal?: AbortSignal,
): Promise<DwClosureCapabilities> {
  return getJson(`${BFF_BASE_URL}/api/admin/dw/capabilities`, signal);
}

export function listEtlExecutions(
  filters: ExecutionFilters,
  signal?: AbortSignal,
): Promise<Page<EtlExecutionSummary>> {
  const params = new URLSearchParams({
    page: String(filters.page),
    size: String(filters.size),
  });
  if (filters.status) params.set('status', filters.status);
  if (filters.executionKind) params.set('executionKind', filters.executionKind);
  if (filters.gestion !== undefined)
    params.set('gestion', String(filters.gestion));
  if (filters.periodo !== undefined)
    params.set('periodo', String(filters.periodo));
  if (filters.closureId !== undefined)
    params.set('closureId', String(filters.closureId));
  return getJson(`${EXECUTIONS_URL}?${params}`, signal);
}

/** One page of executions for the server-mode table (TBL-104): `page`, `size`, `sort` and the execution filters. */
export function queryEtlExecutions(
  query: Partial<ListQuery>,
  signal?: AbortSignal,
): Promise<Page<EtlExecutionSummary>> {
  return getJson(`${EXECUTIONS_URL}?${serializeListQuery(query)}`, signal);
}

export function getEtlExecution(
  runId: string,
  signal?: AbortSignal,
): Promise<EtlExecutionDetail> {
  return getJson(`${EXECUTIONS_URL}/${encodeURIComponent(runId)}`, signal);
}

export function listAcademicClosures(
  filters: ClosureFilters,
  signal?: AbortSignal,
): Promise<Page<AcademicClosure>> {
  const params = new URLSearchParams({
    page: String(filters.page),
    size: String(filters.size),
  });
  if (filters.gestion !== undefined)
    params.set('gestion', String(filters.gestion));
  if (filters.periodo !== undefined)
    params.set('periodo', String(filters.periodo));
  if (filters.status) params.set('status', filters.status);
  return getJson(`${CLOSURES_URL}?${params.toString()}`, signal);
}

/** One page of closures for the server-mode table (TBL-104): `page`, `size`, `sort` and `gestion`, `periodo`, `status`. */
export function queryAcademicClosures(
  query: Partial<ListQuery>,
  signal?: AbortSignal,
): Promise<Page<AcademicClosure>> {
  return getJson(`${CLOSURES_URL}?${serializeListQuery(query)}`, signal);
}

/** Largest page the BFF and dw-control-service accept for closures. */
const CLOSURES_MAX_PAGE_SIZE = 100;
/** Guard against a server that never reports the last page. */
const CLOSURES_MAX_PAGES = 50;

/**
 * Every closure still pending a vertical load (`CERRADO`), oldest period first. Loads must run in
 * calendar order (SCD2 versions take each closure's effective date), so the oldest one is the next
 * to process; walking all the pages keeps old periods from being cut off by a page limit.
 */
export async function listPendingClosures(signal?: AbortSignal): Promise<AcademicClosure[]> {
  const items: AcademicClosure[] = [];
  for (let page = 0; page < CLOSURES_MAX_PAGES; page++) {
    const result = await queryAcademicClosures(
      {
        page,
        size: CLOSURES_MAX_PAGE_SIZE,
        sort: [{ field: 'gestion', direction: 'asc' }],
        filters: { status: 'CERRADO' },
      },
      signal,
    );
    items.push(...result.items);
    if (result.items.length === 0 || page + 1 >= result.totalPages) break;
  }
  return items;
}

export function getAcademicClosure(
  closureId: number,
  signal?: AbortSignal,
): Promise<AcademicClosure> {
  return getJson(`${CLOSURES_URL}/${closureId}`, signal);
}

export function listAcademicClosureEvents(
  closureId: number,
  page = 0,
  size = 20,
  signal?: AbortSignal,
): Promise<Page<AcademicClosureEvent>> {
  const params = new URLSearchParams({
    page: String(page),
    size: String(size),
  });
  return getJson(`${CLOSURES_URL}/${closureId}/events?${params}`, signal);
}

/** One page of the history of a closure (TBL-104): `page`, `size` and `sort`; the endpoint has no filters. */
export function queryAcademicClosureEvents(
  closureId: number,
  query: Partial<ListQuery>,
  signal?: AbortSignal,
): Promise<Page<AcademicClosureEvent>> {
  return getJson(`${CLOSURES_URL}/${closureId}/events?${serializeListQuery(query)}`, signal);
}

export function createAcademicClosure(input: {
  gestion: number;
  periodo: number;
  reason: string;
}): Promise<AcademicClosure> {
  return postJson(CLOSURES_URL, input);
}

export function closeAcademicPeriod(
  closureId: number,
  input: { effectiveAt: string; reason: string },
): Promise<AcademicClosure> {
  return postJson(`${CLOSURES_URL}/${closureId}/close`, input);
}

export function reopenAcademicPeriod(
  closureId: number,
  input: { reason: string },
): Promise<AcademicClosure> {
  return postJson(`${CLOSURES_URL}/${closureId}/reopen`, input);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
