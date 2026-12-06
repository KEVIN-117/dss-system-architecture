'use client';

import { Fragment, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState, type MouseEvent } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Play, RefreshCw, ShieldCheck } from 'lucide-react';
import { useAuth } from '@dss-monorepo/auth';
import { ForecastRankingChart } from '@dss-monorepo/charts';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@dss-monorepo/design-system';
import {
  ChartFrame,
  EmptyState,
  FilterBar,
  NativeSelect,
  PageContainer,
  PageHeader,
  StatusBanner,
} from '@dss-monorepo/design-system/page';

import type { AcademicScopeKind } from '../panel/rendimiento-data';
import {
  FORECAST_SERIES,
  ForecastRequestError,
  aggregateFaculty,
  getForecastJob,
  getProgramCatalog,
  listProgramForecasts,
  RANKING_CHART_LIMIT,
  rankingRows,
  rankingSummary,
  submitForecastJob,
  type ForecastCadence,
  type ForecastJobStatus,
  type ForecastSeriesCode,
  type ProgramForecast,
  type RankingRow,
} from './forecast-data';
import { ForecastChartData } from './forecast-chart-data';
import { aggregateNote } from './forecast-format';
import {
  DEFAULT_CADENCE,
  DEFAULT_SERIES,
  FORECAST_PARAMS,
  parseCadence,
  parseSeries,
  resolveView,
  withParams,
} from './forecast-navigation';
import { ForecastKpis, ForecastProgramDetail } from './forecast-program-detail';
import { ForecastRankingTable } from './forecast-ranking-table';

const HORIZONS = [1, 2, 3, 4, 5, 6, 7, 8] as const;
/** Bars of the comparison chart; the table below lists every row. */
const TOP_N = RANKING_CHART_LIMIT;

/** "La carrera" for one row, "Las 3 carreras" for several. */
function topLabel(count: number, faculties: boolean): string {
  if (count === 1) return faculties ? 'La facultad' : 'La carrera';
  return `Las ${count} ${faculties ? 'facultades' : 'carreras'}`;
}

const SCOPE_NOTE: Record<AcademicScopeKind, string | null> = {
  global: null,
  faculty: 'Solo ves los programas de tu facultad.',
  career: 'Solo ves tus carreras.',
};

function errorText(error: unknown, fallback: string): string {
  return error instanceof ForecastRequestError ? error.message : fallback;
}

interface Crumb {
  label: string;
  /** Parameters to change when the crumb is a link; the last crumb is the current page. */
  updates: Record<string, string | null>;
}

/** Parameters that open a row: a faculty, or a career. */
const rowUpdates = (row: RankingRow): Record<string, string | null> =>
  row.kind === 'faculty'
    ? { [FORECAST_PARAMS.faculty]: row.id, [FORECAST_PARAMS.program]: null }
    : { [FORECAST_PARAMS.program]: row.id };

const isPlainClick = (event: MouseEvent) =>
  event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

/**
 * Applications, admitted and enrolled-students forecasts of the faculties and careers in the caller's academic
 * scope, shared by the rector, decano and director portals (PRED-108, PRED-111). Prediction Service filters the
 * programs; ``scope`` decides where the view starts and which filters it offers. The state of the view lives in the
 * URL, which needs the Suspense boundary.
 */
export function ForecastPanel({ scope = 'global' }: { scope?: AcademicScopeKind }) {
  return (
    <Suspense fallback={null}>
      <ForecastPanelContent scope={scope} />
    </Suspense>
  );
}

function ForecastPanelContent({ scope }: { scope: AcademicScopeKind }) {
  const { hasPermission } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const canGenerate = hasPermission('prediction:publish') || hasPermission('prediction:train');

  const rawSeries = searchParams.get(FORECAST_PARAMS.series);
  const rawCadence = searchParams.get(FORECAST_PARAMS.cadence);
  const rawFaculty = searchParams.get(FORECAST_PARAMS.faculty);
  const rawProgram = searchParams.get(FORECAST_PARAMS.program);
  const series: ForecastSeriesCode = parseSeries(rawSeries) ?? DEFAULT_SERIES;
  const cadence: ForecastCadence = parseCadence(rawCadence) ?? DEFAULT_CADENCE;

  const [horizon, setHorizon] = useState<number>(4);
  // The list with the query (series and cadence) it answers: a response of another query is never shown.
  const requestKey = `${series}|${cadence}`;
  const [loaded, setLoaded] = useState<{ key: string; runs: ProgramForecast[] } | null>(null);
  const programs = loaded?.key === requestKey ? loaded.runs : null;
  // The academic catalog: names and the careers of the caller's scope. ``failed`` falls back to the runs.
  const [catalog, setCatalog] = useState<{ status: 'loading' | 'failed' } | { status: 'ready'; names: Record<string, string> }>({
    status: 'loading',
  });
  const [listError, setListError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [job, setJob] = useState<ForecastJobStatus | null>(null);
  const [jobError, setJobError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    getProgramCatalog(controller.signal)
      .then((loaded) => setCatalog(Object.keys(loaded.names).length > 0 ? { status: 'ready', names: loaded.names } : { status: 'failed' }))
      .catch(() => {
        if (!controller.signal.aborted) setCatalog({ status: 'failed' });
      });
    return () => controller.abort();
  }, []);

  // The only list request: one per series or cadence change, with the points of every program.
  useEffect(() => {
    const controller = new AbortController();
    const key = `${series}|${cadence}`;
    setLoaded(null);
    setListError(null);
    listProgramForecasts(series, cadence, { includePoints: true, signal: controller.signal })
      .then((runs) => setLoaded({ key, runs }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setLoaded({ key, runs: [] });
        setListError(errorText(error, 'No se pudieron cargar los pronósticos.'));
      });
    return () => controller.abort();
  }, [series, cadence, attempt]);

  useEffect(() => {
    if (!job || (job.status !== 'QUEUED' && job.status !== 'RUNNING')) return undefined;
    const timer = window.setInterval(() => {
      getForecastJob(job.job_id)
        .then((next) => {
          setJob(next);
          if (next.status === 'SUCCEEDED') {
            setAttempt((n) => n + 1);
          } else if (next.status === 'FAILED') {
            setJobError(next.error?.detail ?? 'No se pudo generar el pronóstico.');
          }
        })
        .catch((error: unknown) => {
          setJobError(errorText(error, 'No se pudo consultar el estado del pronóstico.'));
        });
    }, 2000);
    return () => window.clearInterval(timer);
  }, [job]);

  const names = useMemo(() => (catalog.status === 'ready' ? catalog.names : {}), [catalog]);
  // The director needs the catalog to know how many careers the scope has, so the list waits for it.
  const catalogPending = scope === 'career' && catalog.status === 'loading';
  const loading = programs === null || catalogPending;
  const runs = useMemo(() => (catalogPending ? [] : (programs ?? [])), [programs, catalogPending]);
  const scopeRefs = useMemo(() => (catalog.status === 'ready' ? Object.keys(catalog.names) : null), [catalog]);
  const view = useMemo(
    () => resolveView(scope, runs, { faculty: rawFaculty, program: rawProgram }, scopeRefs),
    [scope, runs, rawFaculty, rawProgram, scopeRefs],
  );
  const { groups } = view;

  // Invalid values are dropped from the URL (replace, so "back" does not return to them).
  useEffect(() => {
    const updates: Record<string, string | null> = {};
    if (rawSeries !== null && parseSeries(rawSeries) === null) updates[FORECAST_PARAMS.series] = null;
    if (rawCadence !== null && parseCadence(rawCadence) === null) updates[FORECAST_PARAMS.cadence] = null;
    if (programs && programs.length > 0) {
      if (rawFaculty !== null && (!view.byFaculty || !groups.some((group) => group.key === rawFaculty))) {
        updates[FORECAST_PARAMS.faculty] = null;
      }
      if (rawProgram !== null && !programs.some((run) => run.program_ref === rawProgram)) {
        updates[FORECAST_PARAMS.program] = null;
      }
      // A hand-made link can pair a program with another faculty: the URL follows the faculty of the program.
      if (view.level === 'program' && view.byFaculty && view.faculty && rawFaculty !== null && rawFaculty !== view.faculty.key) {
        updates[FORECAST_PARAMS.faculty] = view.faculty.key;
      }
    }
    if (Object.keys(updates).length > 0) router.replace(withParams(pathname, searchParams, updates));
  }, [programs, groups, view.byFaculty, view.level, view.faculty, rawSeries, rawCadence, rawFaculty, rawProgram, pathname, searchParams, router]);

  const hrefFor = useCallback(
    (updates: Record<string, string | null>) => withParams(pathname, searchParams, updates),
    [pathname, searchParams],
  );
  // Query last pushed: the router can take a moment to update ``searchParams``, and a second change in between
  // must build on the first. It is only trusted while ``searchParams`` is the object it was built from.
  const pending = useRef<{ source: URLSearchParams; params: URLSearchParams } | null>(null);
  // Query that the last action opening a faculty, a career or going back leads to. The focus follows only that
  // arrival, never a load, a redirect, a filter change or a URL that changed on its own ("back").
  const userNavigated = useRef<string | null>(null);
  const go = useCallback(
    (updates: Record<string, string | null>): string => {
      const base = pending.current?.source === searchParams ? pending.current.params : searchParams;
      const href = withParams(pathname, base, updates);
      const target = new URLSearchParams(href.includes('?') ? href.slice(href.indexOf('?') + 1) : '');
      pending.current = { source: searchParams, params: target };
      userNavigated.current = null;
      router.push(href);
      return target.toString();
    },
    [router, pathname, searchParams],
  );

  async function handleGenerate() {
    setSubmitting(true);
    setJobError(null);
    try {
      const created = await submitForecastJob({ cadence, series_codes: [series], horizon });
      setJob(created);
    } catch (error: unknown) {
      setJobError(errorText(error, 'No se pudo iniciar el pronóstico.'));
    } finally {
      setSubmitting(false);
    }
  }

  const seriesInfo = FORECAST_SERIES.find((item) => item.code === series) ?? FORECAST_SERIES[0];
  const programName = useCallback((ref: string) => (names[ref] ? `${names[ref]} (${ref})` : ref), [names]);
  const scopeNote = SCOPE_NOTE[scope];
  const jobRunning = job?.status === 'QUEUED' || job?.status === 'RUNNING';

  const rows = useMemo<RankingRow[]>(
    () => (view.level === 'faculties' ? rankingRows(groups, {}) : rankingRows(view.runs, { programName })),
    [view, groups, programName],
  );
  const aggregate = useMemo(
    () => (view.level === 'programs' && scope !== 'career' ? aggregateFaculty(view.runs) : null),
    [view, scope],
  );
  // The institution note counts the careers of every faculty listed.
  const facultiesNote = useMemo(() => {
    const parts = groups.map((group) => aggregateFaculty(group.programs));
    return aggregateNote(
      parts.reduce((sum, part) => sum + part.included, 0),
      parts.reduce((sum, part) => sum + part.total, 0),
    );
  }, [groups]);

  const crumbs = useMemo<Crumb[]>(() => {
    const list: Crumb[] = [];
    // Only the rector keeps the faculty in the URL; the dean and the director are fixed to their scope.
    const facultyCrumb: Crumb | null = view.faculty
      ? {
          label: view.faculty.name,
          updates:
            view.byFaculty
              ? { [FORECAST_PARAMS.faculty]: view.faculty.key, [FORECAST_PARAMS.program]: null }
              : { [FORECAST_PARAMS.program]: null },
        }
      : null;
    if (scope === 'global' || (scope === 'faculty' && view.byFaculty)) {
      list.push({ label: scope === 'global' ? 'Institución' : 'Mis facultades', updates: { [FORECAST_PARAMS.faculty]: null, [FORECAST_PARAMS.program]: null } });
      if (facultyCrumb && view.level !== 'faculties') list.push(facultyCrumb);
    } else if (scope === 'faculty') {
      // Without a faculty to name (the DW did not place the runs) the dean starts from "Mis carreras".
      list.push(facultyCrumb ?? { label: 'Mis carreras', updates: { [FORECAST_PARAMS.program]: null } });
    } else if (!view.singleProgram) {
      list.push({ label: 'Mis carreras', updates: { [FORECAST_PARAMS.program]: null } });
    }
    if (view.program) list.push({ label: programName(view.program.program_ref), updates: {} });
    return list;
  }, [scope, view, programName]);

  const facultyOptions = [
    { value: 'ALL', label: 'Todas las facultades' },
    ...groups.map((group) => ({ value: group.key, label: group.name })),
  ];
  // Only the rector filters by faculty; a dean with several faculties opens them from the list.
  const showFacultyFilter = scope === 'global' && groups.length > 0;
  const showProgramFilter = scope === 'career' && runs.length > 1;
  const noProjection = view.level === 'programs' && !view.runs.some((run) => run.points?.some((point) => point.kind === 'FORECAST'));

  const navigate = useCallback(
    (updates: Record<string, string | null>) => {
      const target = go(updates);
      userNavigated.current = target === searchParams.toString() ? null : target;
    },
    [go, searchParams],
  );
  const rowHref = useCallback((row: RankingRow) => hrefFor(rowUpdates(row)), [hrefFor]);
  const openRow = useCallback((row: RankingRow) => navigate(rowUpdates(row)), [navigate]);

  const levelLabel = view.level === 'faculties' ? 'facultad' : 'carrera';
  const noun = seriesInfo.noun;
  const rankingChartTitle = `Proyección de ${noun} por ${levelLabel}`;
  const rankingSummaryId = useId();

  // Title of the level on screen: it takes the focus after the user opens a level, and the live region reads it.
  const levelTitle =
    view.level === 'faculties'
      ? 'Facultades'
      : view.level === 'programs'
        ? view.faculty && scope !== 'career'
          ? view.faculty.id === null && view.faculty.name !== 'Sin facultad'
            ? view.faculty.name
            : `Carreras de ${view.faculty.name}`
          : 'Mis carreras'
        : `Detalle de ${view.program ? programName(view.program.program_ref) : ''}`;
  const levelCount =
    view.level === 'program'
      ? (view.program?.points?.length ?? 0)
      : view.level === 'faculties'
        ? groups.length
        : view.runs.length;
  const levelUnit =
    view.level === 'program'
      ? ['periodo', 'periodos']
      : view.level === 'faculties'
        ? ['facultad', 'facultades']
        : ['carrera', 'carreras'];
  const showLevel = !loading && !listError && runs.length > 0;
  // The detail is named with the catalog, so it waits for it instead of announcing the code and then the name.
  const namesPending = view.level === 'program' && catalog.status === 'loading';
  const announcement =
    !loading && !listError && !namesPending ? `${levelTitle}: ${levelCount} ${levelCount === 1 ? levelUnit[0] : levelUnit[1]}.` : '';

  const titleRef = useRef<HTMLHeadingElement>(null);
  const query = searchParams.toString();
  const previousQuery = useRef(query);
  useEffect(() => {
    const target = userNavigated.current;
    if (query !== previousQuery.current) {
      previousQuery.current = query;
      // The URL went somewhere the user did not ask for through the panel.
      if (query !== target) userNavigated.current = null;
    }
    if (target === null || query !== target || !showLevel) return;
    userNavigated.current = null;
    titleRef.current?.focus();
  }, [query, showLevel]);

  return (
    <PageContainer>
      <PageHeader
        eyebrow="Pronósticos"
        title="Pronóstico de postulaciones y matriculados"
        description="Proyección por facultad y carrera a partir de los periodos cerrados del almacén de datos, con bandas de predicción del 80 % y 95 % por carrera."
        breadcrumb={
          crumbs.length > 0 ? (
            <Breadcrumb>
              <BreadcrumbList>
                {crumbs.map((crumb, index) => (
                  <Fragment key={`${index}-${crumb.label}`}>
                    {index > 0 ? <BreadcrumbSeparator /> : null}
                    <BreadcrumbItem>
                      {index < crumbs.length - 1 ? (
                        <BreadcrumbLink
                          href={hrefFor(crumb.updates)}
                          onClick={(event) => {
                            if (!isPlainClick(event)) return;
                            event.preventDefault();
                            navigate(crumb.updates);
                          }}
                        >
                          {crumb.label}
                        </BreadcrumbLink>
                      ) : (
                        <BreadcrumbPage>{crumb.label}</BreadcrumbPage>
                      )}
                    </BreadcrumbItem>
                  </Fragment>
                ))}
              </BreadcrumbList>
            </Breadcrumb>
          ) : undefined
        }
        actions={
          canGenerate ? (
            <>
              <NativeSelect
                label="Horizonte"
                value={String(horizon)}
                onChange={(event) => setHorizon(Number(event.currentTarget.value))}
                options={HORIZONS.map((n) => ({ value: String(n), label: `${n} periodos` }))}
              />
              <button
                type="button"
                onClick={() => void handleGenerate()}
                disabled={submitting || jobRunning}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {jobRunning ? <RefreshCw aria-hidden="true" className="size-4 animate-spin" /> : <Play aria-hidden="true" className="size-4" />}
                {jobRunning ? 'Generando…' : 'Generar pronóstico'}
              </button>
            </>
          ) : undefined
        }
      />

      <FilterBar
        label="Filtros del pronóstico"
        aside={
          scopeNote ? (
            <>
              <ShieldCheck aria-hidden="true" />
              {scopeNote}
            </>
          ) : undefined
        }
      >
        <NativeSelect
          label="Serie"
          value={series}
          onChange={(event) => go({ [FORECAST_PARAMS.series]: parseSeries(event.currentTarget.value) })}
          options={FORECAST_SERIES.map((item) => ({ value: item.code, label: item.label }))}
        />
        <NativeSelect
          label="Cadencia"
          value={cadence}
          onChange={(event) => go({ [FORECAST_PARAMS.cadence]: parseCadence(event.currentTarget.value) })}
          options={[
            { value: 'ANUAL', label: 'Anual' },
            { value: 'SEMESTRAL', label: 'Semestral' },
          ]}
        />
        {showFacultyFilter ? (
          <NativeSelect
            label="Facultad"
            value={view.level === 'faculties' ? 'ALL' : (view.faculty?.key ?? 'ALL')}
            onChange={(event) => {
              const value = event.currentTarget.value;
              go({ [FORECAST_PARAMS.faculty]: value === 'ALL' ? null : value, [FORECAST_PARAMS.program]: null });
            }}
            options={facultyOptions}
          />
        ) : null}
        {showProgramFilter ? (
          <NativeSelect
            label="Programa"
            value={view.program?.program_ref ?? 'ALL'}
            onChange={(event) => {
              const value = event.currentTarget.value;
              go({ [FORECAST_PARAMS.program]: value === 'ALL' ? null : value });
            }}
            options={[
              { value: 'ALL', label: 'Todas mis carreras' },
              ...runs.map((run) => ({ value: run.program_ref, label: programName(run.program_ref) })),
            ]}
          />
        ) : null}
      </FilterBar>

      {jobError ? <StatusBanner title="Error al generar el pronóstico" description={jobError} /> : null}

      {job && job.status === 'SUCCEEDED' ? (
        <p role="status" className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-800 dark:text-emerald-200">
          Pronóstico actualizado para {seriesInfo.label.toLowerCase()} ({cadence.toLowerCase()}, horizonte {horizon}).
        </p>
      ) : null}

      <div role="status" aria-live="polite" aria-label="Estado de la vista" className="sr-only">
        {announcement}
      </div>

      {showLevel ? (
        <h2 ref={titleRef} tabIndex={-1} className="font-heading text-lg font-semibold tracking-tight outline-none focus-visible:ring-3 focus-visible:ring-ring/35">
          {levelTitle}
        </h2>
      ) : null}

      {listError ? (
        <StatusBanner title="No se pudieron cargar los pronósticos" description={listError} onRetry={() => setAttempt((n) => n + 1)} />
      ) : null}

      {loading ? (
        <p role="status" className="text-sm text-muted-foreground">
          Cargando pronósticos…
        </p>
      ) : null}

      {!loading && programs !== null && programs.length === 0 && !listError ? (
        <EmptyState
          title={`No hay pronósticos de ${noun} para tu alcance`}
          description="Los pronósticos se generan desde el portal de administración. Cuando exista uno para tus programas aparecerá aquí."
        />
      ) : null}

      {view.level === 'program' && view.program ? (
        <ForecastProgramDetail run={view.program} title={`${seriesInfo.label} de ${programName(view.program.program_ref)}`} cadence={cadence} />
      ) : null}

      {view.level !== 'program' && runs.length > 0 ? (
        <>
          {view.level === 'programs' && scope !== 'career' ? (
            aggregate && aggregate.points.length > 0 ? (
              <>
                <ForecastKpis points={aggregate.points} cadence={cadence} withBand={false} />
                <p className="text-xs text-muted-foreground">{aggregateNote(aggregate.included, aggregate.total)}</p>
                <ForecastChartData
                  kind="series"
                  title={`la suma de las carreras de ${view.faculty?.name ?? 'tu alcance'}`}
                  points={aggregate.points}
                  cadence={cadence}
                  withBands={false}
                  headingLevel={3}
                />
              </>
            ) : null
          ) : null}

          {noProjection ? (
            <EmptyState
              title={
                scope === 'career'
                  ? 'Ninguna de tus carreras tiene periodos pronosticados.'
                  : 'Ninguna carrera de esta facultad tiene periodos pronosticados.'
              }
              description="Genera el pronóstico o espera a que se publique el siguiente."
            />
          ) : (
            <ChartFrame
              title={rankingChartTitle}
              headingLevel={3}
              description={`${topLabel(Math.min(TOP_N, rows.length), view.level === 'faculties')} con mayor proyección del próximo periodo; la marca es el último valor observado.`}
              empty={rows.every((row) => row.projected === null) ? { title: 'Sin datos para graficar' } : undefined}
            >
              <ForecastRankingChart
                items={rows.map((row) => ({ label: row.label, projected: row.projected, lastObserved: row.lastObserved }))}
                limit={TOP_N}
                ariaLabel={rankingChartTitle}
                ariaDescribedBy={rankingSummaryId}
              />
              <p id={rankingSummaryId} className="sr-only">
                {rankingSummary(rows, levelLabel, TOP_N)}
              </p>
            </ChartFrame>
          )}

          {noProjection || rows.every((row) => row.projected === null && row.lastObserved === null) ? null : (
            <ForecastChartData kind="ranking" title={rankingChartTitle} rows={rows} limit={TOP_N} headingLevel={4} />
          )}

          <ForecastRankingTable
            rows={rows}
            cadence={cadence}
            header={view.level === 'faculties' ? 'Facultad' : 'Carrera'}
            caption={view.level === 'faculties' ? `Pronóstico de ${noun} por facultad` : `Pronóstico de ${noun} por carrera`}
            hrefFor={rowHref}
            onOpen={openRow}
          />

          {view.level === 'faculties' ? <p className="text-xs text-muted-foreground">{facultiesNote}</p> : null}
        </>
      ) : null}
    </PageContainer>
  );
}
