/** Program forecasts for the academic dashboards (PRED-108), read through the BFF prediction facade. */
import { forecastPeriodLabel, type ForecastBandPoint } from '@dss-monorepo/charts';
import { randomUuid } from '../random-uuid';
import { integer } from './forecast-format';

/** Series shown to academic authorities: applications, admitted and enrolled students per program. */
export type ForecastSeriesCode = 'APPLICATIONS_BY_PROGRAM' | 'ADMITTED_BY_PROGRAM' | 'ENROLLED_BY_PROGRAM';
export type ForecastCadence = 'ANUAL' | 'SEMESTRAL';

export const FORECAST_SERIES: { code: ForecastSeriesCode; label: string; noun: string }[] = [
  { code: 'APPLICATIONS_BY_PROGRAM', label: 'Postulaciones', noun: 'postulaciones' },
  { code: 'ADMITTED_BY_PROGRAM', label: 'Admitidos', noun: 'admitidos' },
  { code: 'ENROLLED_BY_PROGRAM', label: 'Matriculados', noun: 'matriculados' },
];

export interface ForecastBacktestSummary {
  model?: string;
  mae?: number | null;
  rmse?: number | null;
  mape?: number | null;
  folds?: number | null;
}

/** Latest forecast of one program; ``points`` come with ``include_points=true``. */
export interface ProgramForecast {
  run_id: string;
  series_code: string;
  program_ref: string;
  cadence: ForecastCadence;
  horizon: number;
  model_kind: string;
  history_points: number;
  created_at: string;
  faculty_id?: number | null;
  faculty_name?: string | null;
  faculty_abbreviation?: string | null;
  backtest?: { selected?: ForecastBacktestSummary | null } | null;
  points?: ForecastBandPoint[];
}

export interface ForecastJobStatus {
  job_id: string;
  status: 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED';
  error?: { detail?: string; title?: string; code?: string } | null;
  result_ref?: string | null;
}

export class ForecastRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'ForecastRequestError';
  }
}

function bffUrl(path: string): string {
  const base = process.env.NEXT_PUBLIC_BFF_URL?.replace(/\/$/, '');
  if (!base) throw new ForecastRequestError('No se ha configurado la conexión del portal.', 0);
  return `${base}/api/prediction/${path}`;
}

/**
 * Time a read of the forecasts may take, body included. It is longer than the 15 s of the BFF so that, normally, its
 * 504 and its message arrive first; this deadline covers the BFF itself not answering.
 */
export const FORECAST_REQUEST_TIMEOUT_MS = 20_000;

const timeoutError = () => new ForecastRequestError('El servicio de pronósticos no respondió a tiempo.', 0);

const isAbortError = (error: unknown): boolean => error instanceof DOMException && error.name === 'AbortError';

async function getJson(path: string, signal?: AbortSignal): Promise<unknown> {
  signal?.throwIfAborted();
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, FORECAST_REQUEST_TIMEOUT_MS);
  const forwardAbort = () => controller.abort();
  signal?.addEventListener('abort', forwardAbort, { once: true });
  try {
    let response: Response;
    try {
      response = await fetch(bffUrl(path), { credentials: 'include', cache: 'no-store', signal: controller.signal });
    } catch (error) {
      if (error instanceof ForecastRequestError) throw error;
      if (timedOut && !signal?.aborted) throw timeoutError();
      if (isAbortError(error)) throw error;
      throw new ForecastRequestError('No se pudo conectar con el servicio de pronósticos.', 0);
    }
    if (!response.ok) {
      const message =
        response.status === 403
          ? 'Los pronósticos están fuera de tu alcance académico o tu cuenta no puede leerlos.'
          : response.status === 404
            ? 'Aún no hay un pronóstico generado para este programa.'
            : 'No se pudieron cargar los pronósticos.';
      throw new ForecastRequestError(message, response.status);
    }
    try {
      return await response.json();
    } catch (error) {
      if (timedOut && !signal?.aborted) throw timeoutError();
      throw error;
    }
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', forwardAbort);
  }
}

type JsonObject = Record<string, unknown>;

const isObject = (value: unknown): value is JsonObject => typeof value === 'object' && value !== null && !Array.isArray(value);
const finiteNumber = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);

function parseInterval(value: unknown): ForecastBandPoint['interval'] {
  if (!isObject(value)) return null;
  const interval: Record<string, { lower: number; upper: number }> = {};
  for (const [level, band] of Object.entries(value)) {
    if (!isObject(band)) continue;
    const lower = finiteNumber(band['lower']);
    const upper = finiteNumber(band['upper']);
    if (lower !== null && upper !== null) interval[level] = { lower, upper };
  }
  return interval;
}

function parsePoint(value: unknown): ForecastBandPoint | null {
  if (!isObject(value)) return null;
  const year = finiteNumber(value['year']);
  const period = finiteNumber(value['period']);
  const amount = finiteNumber(value['value']);
  const kind = value['kind'];
  if (year === null || period === null || amount === null || (kind !== 'HISTORY' && kind !== 'FORECAST')) return null;
  return { year, period, kind, horizon: finiteNumber(value['horizon']), value: amount, interval: parseInterval(value['interval']) };
}

function parseBacktest(value: unknown): ProgramForecast['backtest'] {
  if (!isObject(value) || !isObject(value['selected'])) return null;
  const selected = value['selected'];
  const model = text(selected['model']);
  return {
    selected: {
      ...(model === null ? {} : { model }),
      mae: finiteNumber(selected['mae']),
      rmse: finiteNumber(selected['rmse']),
      mape: finiteNumber(selected['mape']),
      folds: finiteNumber(selected['folds']),
    },
  };
}

const INVALID_LISTING = 'No se pudieron cargar los pronósticos.';

/** One run of the BFF listing, or ``null`` when it lacks the run id, the creation time, the program or the cadence, or the requested points. */
function parseProgramForecast(value: unknown, includePoints: boolean): ProgramForecast | null {
  if (!isObject(value)) return null;
  const programRef = text(value['program_ref']);
  const runId = text(value['run_id']);
  const createdAt = text(value['created_at']);
  const cadence = value['cadence'];
  if (programRef === null || runId === null || createdAt === null || (cadence !== 'ANUAL' && cadence !== 'SEMESTRAL')) return null;
  const rawPoints = value['points'];
  let points: ForecastBandPoint[] | undefined;
  if (Array.isArray(rawPoints)) {
    const parsed = rawPoints.map(parsePoint);
    if (parsed.some((point) => point === null)) return null;
    points = parsed.flatMap((point) => point ?? []);
  } else if (includePoints) {
    return null;
  }
  return {
    run_id: runId,
    series_code: text(value['series_code']) ?? '',
    program_ref: programRef,
    cadence,
    horizon: finiteNumber(value['horizon']) ?? 0,
    model_kind: text(value['model_kind']) ?? '',
    history_points: finiteNumber(value['history_points']) ?? 0,
    created_at: createdAt,
    faculty_id: finiteNumber(value['faculty_id']),
    faculty_name: text(value['faculty_name']),
    faculty_abbreviation: text(value['faculty_abbreviation']),
    backtest: parseBacktest(value['backtest']),
    ...(points ? { points } : {}),
  };
}

/** True when ``candidate`` is a more recent run than ``current``; equal timestamps fall to the larger run id. */
function isNewer(candidate: ProgramForecast, current: ProgramForecast): boolean {
  if (candidate.created_at !== current.created_at) return candidate.created_at > current.created_at;
  return candidate.run_id > current.run_id;
}

/**
 * Runs of a ``{ forecasts: [...] }`` payload, one per program (the most recent). An envelope without the array,
 * a malformed entry, or an entry without points when they were requested is an invalid response: it throws instead
 * of returning a partial list.
 */
export function parseProgramForecasts(payload: unknown, { includePoints = false }: { includePoints?: boolean } = {}): ProgramForecast[] {
  if (!isObject(payload) || !Array.isArray(payload['forecasts'])) throw new ForecastRequestError(INVALID_LISTING, 0);
  const latest = new Map<string, ProgramForecast>();
  for (const item of payload['forecasts']) {
    const parsed = parseProgramForecast(item, includePoints);
    if (parsed === null) throw new ForecastRequestError(INVALID_LISTING, 0);
    const current = latest.get(parsed.program_ref);
    if (!current || isNewer(parsed, current)) latest.set(parsed.program_ref, parsed);
  }
  return [...latest.values()];
}

/**
 * Latest forecast of every program the caller may read (Prediction Service applies the scope), with history and
 * projection when ``includePoints`` is set: one request instead of one per program.
 */
export async function listProgramForecasts(
  series: ForecastSeriesCode,
  cadence: ForecastCadence,
  { includePoints = false, signal }: { includePoints?: boolean; signal?: AbortSignal } = {},
): Promise<ProgramForecast[]> {
  const query = new URLSearchParams({ series, cadence });
  if (includePoints) query.set('include_points', 'true');
  return parseProgramForecasts(await getJson(`v1/forecasts?${query}`, signal), { includePoints });
}

/** Program names within the caller's scope; best effort (names fall back to the program code). */
export async function getProgramCatalog(signal?: AbortSignal): Promise<{ names: Record<string, string> }> {
  const payload = await getJson('v1/academic-options', signal);
  const names: Record<string, string> = {};
  const programs = isObject(payload) && Array.isArray(payload['programs']) ? payload['programs'] : [];
  for (const program of programs) {
    if (!isObject(program)) continue;
    const ref = text(program['program_ref']);
    if (ref === null) continue;
    names[ref] = text(program['name']) ?? ref;
  }
  return { names };
}

/** Submit a scoped forecast job for the selected series, cadence and horizon. */
export async function submitForecastJob(input: {
  cadence: ForecastCadence;
  series_codes: ForecastSeriesCode[];
  horizon: number;
  programs?: string[];
}): Promise<ForecastJobStatus> {
  let response: Response;
  try {
    response = await fetch(bffUrl('v1/forecast-jobs'), {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': randomUuid(),
      },
      body: JSON.stringify({
        cadence: input.cadence,
        series_codes: input.series_codes,
        horizon: input.horizon,
        programs: input.programs ?? [],
      }),
    });
  } catch {
    throw new ForecastRequestError('No se pudo conectar con el servicio de pronósticos.', 0);
  }
  const payload = (await response.json().catch(() => ({}))) as { detail?: string; error?: string } & Partial<ForecastJobStatus>;
  if (!response.ok) {
    throw new ForecastRequestError(
      payload.detail ?? payload.error ?? 'No se pudo iniciar la generación del pronóstico.',
      response.status,
    );
  }
  return payload as ForecastJobStatus;
}

/** Poll a forecast job submitted from the portal. */
export async function getForecastJob(jobId: string, signal?: AbortSignal): Promise<ForecastJobStatus> {
  const payload = await getJson(`v1/jobs/${encodeURIComponent(jobId)}`, signal);
  const status = isObject(payload) ? payload['status'] : null;
  if (
    !isObject(payload) ||
    (status !== 'QUEUED' && status !== 'RUNNING' && status !== 'SUCCEEDED' && status !== 'FAILED' && status !== 'CANCELLED')
  ) {
    throw new ForecastRequestError('No se pudo consultar el estado del pronóstico.', 0);
  }
  const error = isObject(payload['error'])
    ? { detail: text(payload['error']['detail']) ?? undefined, title: text(payload['error']['title']) ?? undefined, code: text(payload['error']['code']) ?? undefined }
    : null;
  return { job_id: text(payload['job_id']) ?? jobId, status, error, result_ref: text(payload['result_ref']) };
}

/** Last observed point and first projected point of a series. */
export function forecastHighlights(points: ForecastBandPoint[]): {
  lastObserved: ForecastBandPoint | null;
  nextProjected: ForecastBandPoint | null;
} {
  const history = points.filter((point) => point.kind === 'HISTORY');
  const projected = points.filter((point) => point.kind === 'FORECAST');
  return { lastObserved: history[history.length - 1] ?? null, nextProjected: projected[0] ?? null };
}

const periodKey = (point: Pick<ForecastBandPoint, 'year' | 'period'>) => `${point.year}-${point.period}`;
const byPeriod = (a: ForecastBandPoint, b: ForecastBandPoint) => a.year - b.year || a.period - b.period;

export interface FacultyAggregate {
  points: ForecastBandPoint[];
  /** Careers that enter the sum (the ones with points). */
  included: number;
  /** Careers of the faculty. */
  total: number;
}

/**
 * Faculty series: the sum of its careers on the periods every career has. A period is a projection when any
 * career projects it, and it carries no band (prediction bands cannot be added). Careers without points are ignored.
 */
export function aggregateFaculty(runs: readonly ProgramForecast[]): FacultyAggregate {
  const usable = runs.filter((run) => (run.points?.length ?? 0) > 0);
  const periods = new Map<string, { point: ForecastBandPoint; count: number }>();
  for (const run of usable) {
    for (const point of run.points ?? []) {
      const key = periodKey(point);
      const current = periods.get(key);
      if (!current) {
        periods.set(key, { point: { ...point, interval: null }, count: 1 });
        continue;
      }
      const forecast = current.point.kind === 'FORECAST' || point.kind === 'FORECAST';
      const horizons = [current.point.horizon, point.horizon].filter((value): value is number => value !== null);
      periods.set(key, {
        count: current.count + 1,
        point: {
          year: point.year,
          period: point.period,
          kind: forecast ? 'FORECAST' : 'HISTORY',
          horizon: forecast && horizons.length ? Math.min(...horizons) : null,
          value: current.point.value + point.value,
          interval: null,
        },
      });
    }
  }
  const points = [...periods.values()]
    .filter((entry) => entry.count === usable.length)
    .map((entry) => entry.point)
    .sort(byPeriod);
  return { points, included: usable.length, total: runs.length };
}

/** Name the rector sees for the runs without faculty. */
export const NO_FACULTY_LABEL = 'Sin facultad';
/** Name the dean and the director see for the runs without faculty: for them it is not a faculty. */
export const OTHER_PROGRAMS_LABEL = 'Otras carreras';

/** Name of the faculty of a run: its name, else the abbreviation, else ``Facultad <id>``; ``Sin facultad`` without id. */
export function facultyLabel(run: Pick<ProgramForecast, 'faculty_id' | 'faculty_name' | 'faculty_abbreviation'>): string {
  if (run.faculty_name) return run.faculty_name;
  if (run.faculty_abbreviation) return run.faculty_abbreviation;
  return typeof run.faculty_id === 'number' ? `Facultad ${run.faculty_id}` : NO_FACULTY_LABEL;
}

export interface FacultyGroup {
  /** ``<faculty_id>`` or ``none`` for programs without faculty; the value of the ``facultad`` URL parameter. */
  key: string;
  id: number | null;
  name: string;
  programs: ProgramForecast[];
}

/**
 * Groups runs by faculty, in order of appearance. ``noneLabel`` fixes the name of the group of runs without faculty;
 * without it that group is named after its runs, like any other.
 */
export function groupByFaculty(
  runs: readonly ProgramForecast[],
  { noneLabel }: { noneLabel?: string } = {},
): FacultyGroup[] {
  const groups = new Map<string, FacultyGroup>();
  for (const run of runs) {
    const id = typeof run.faculty_id === 'number' ? run.faculty_id : null;
    const key = id === null ? 'none' : String(id);
    const group = groups.get(key);
    if (group) {
      group.programs.push(run);
      if (run.faculty_name && (id !== null || noneLabel === undefined)) group.name = run.faculty_name;
    } else {
      const name = id === null && noneLabel !== undefined ? noneLabel : facultyLabel(run);
      groups.set(key, { key, id, name, programs: [run] });
    }
  }
  return [...groups.values()];
}

export interface RankingRow {
  /** ``program_ref`` of a career, ``key`` of a faculty. */
  id: string;
  label: string;
  kind: 'faculty' | 'program';
  programCount: number;
  lastObserved: number | null;
  lastObservedPoint: ForecastBandPoint | null;
  projected: number | null;
  projectedPoint: ForecastBandPoint | null;
  /** 80 % band of the next period; only careers have one. */
  band80: { lower: number; upper: number } | null;
  /** Change of the projection against the same period of the previous year, as a fraction. */
  change: number | null;
  mape: number | null;
  points: ForecastBandPoint[];
}

function rowFrom(
  base: Pick<RankingRow, 'id' | 'label' | 'kind' | 'programCount' | 'mape'>,
  points: ForecastBandPoint[],
): RankingRow {
  const { lastObserved, nextProjected } = forecastHighlights(points);
  const previous = nextProjected
    ? points.find((point) => point.year === nextProjected.year - 1 && point.period === nextProjected.period)
    : undefined;
  return {
    ...base,
    lastObserved: lastObserved?.value ?? null,
    lastObservedPoint: lastObserved,
    projected: nextProjected?.value ?? null,
    projectedPoint: nextProjected,
    band80: nextProjected?.interval?.['0.8'] ?? null,
    change: nextProjected && previous && previous.value > 0 ? nextProjected.value / previous.value - 1 : null,
    points,
  };
}

/** Rows of the ranking table, largest projection first; rows without projection go last. */
export function rankingRows(
  items: readonly (ProgramForecast | FacultyGroup)[],
  { programName }: { programName?: (programRef: string) => string },
): RankingRow[] {
  const rows = items.map((item) =>
    'programs' in item
      ? rowFrom(
          { id: item.key, label: item.name, kind: 'faculty', programCount: item.programs.length, mape: null },
          aggregateFaculty(item.programs).points,
        )
      : rowFrom(
          {
            id: item.program_ref,
            label: programName?.(item.program_ref) ?? item.program_ref,
            kind: 'program',
            programCount: 1,
            mape: item.backtest?.selected?.mape ?? null,
          },
          item.points ?? [],
        ),
  );
  return rows.sort((a, b) => {
    if (a.projected === null || b.projected === null) {
      return a.projected === b.projected ? a.label.localeCompare(b.label, 'es') : a.projected === null ? 1 : -1;
    }
    return b.projected - a.projected || a.label.localeCompare(b.label, 'es');
  });
}

/** Bars the comparison chart draws; its description says how many rows it shows. */
export const RANKING_CHART_LIMIT = 10;

/** Text twin of the detail chart: last observed value and next projection with its 80 % band. */
export function seriesSummary(points: readonly ForecastBandPoint[], cadence: ForecastCadence): string {
  const { lastObserved, nextProjected } = forecastHighlights([...points]);
  if (!lastObserved && !nextProjected) return 'Sin datos para describir.';
  const observed = lastObserved
    ? `Último observado: ${integer(lastObserved.value)} (${forecastPeriodLabel(lastObserved, cadence)}).`
    : 'Sin periodos observados.';
  if (!nextProjected) return `${observed} Sin periodos proyectados.`;
  const band = nextProjected.interval?.['0.8'];
  const projection = `Proyección ${forecastPeriodLabel(nextProjected, cadence)}: ${integer(nextProjected.value)}`;
  return `${observed} ${projection}${band ? `, banda 80 %: ${integer(band.lower)} – ${integer(band.upper)}` : ''}.`;
}

/** Text twin of the comparison chart: how many rows it shows and which one is first. */
export function rankingSummary(
  rows: readonly RankingRow[],
  levelLabel: 'facultad' | 'carrera',
  limit: number = RANKING_CHART_LIMIT,
): string {
  const shown = Math.min(rows.length, Math.max(limit, 0));
  const first = rows[0];
  if (shown === 0 || !first) return 'Sin filas para describir.';
  const noun = shown === 1 ? levelLabel : levelLabel === 'facultad' ? 'facultades' : 'carreras';
  const projection = first.projected === null ? 'sin proyección' : `con proyección ${integer(first.projected)}`;
  return `Muestra ${shown} ${noun}; la primera es ${first.label}, ${projection}.`;
}
