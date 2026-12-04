'use client';

import Link from 'next/link';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { randomUuid } from '@dss-monorepo/academic-analytics/random-uuid';
import { useAuth } from '@dss-monorepo/auth';
import {
  DataTable,
  InsufficientPermission,
  type DataTableProps,
  type DataTableState,
  type DataTableUrlState,
} from '@dss-monorepo/design-system';

import { useTableUrlState } from '@dss-monorepo/next-table-state';
import { ObjectiveSelector } from './objective-selector';
import { describeResult, objectiveFor, type PredictionEventType } from './objectives';

/** Without the global scope (EXP-011) a row carries only student, program and class: the rest may be absent. */
type PredictionResult = {
  subject_ref: string;
  program_ref: string;
  closure_id?: string | number;
  predicted_class: 'POSITIVE_EVENT' | 'NEGATIVE_EVENT' | null;
  event_probability?: number | null;
  predicted_value?: number | null;
  prediction_interval?: Record<string, { lower: number; upper: number }> | null;
  model_id?: string;
  model_version?: string;
  generated_at?: string;
};

type Publication = {
  batch_id: string;
  status: 'QUEUED' | 'RUNNING' | 'PUBLISHED' | 'FAILED';
  program_ref: string;
  closure_id: string | number;
  model_id: string;
  model_version: string;
  result_count: number;
  /** Rows left after the search and filters; absent in older payloads (then `result_count`). */
  filtered_count?: number;
  result_offset?: number;
  result_limit?: number;
  has_more?: boolean;
  created_at: string;
  published_at?: string | null;
  error?: { detail?: string; code?: string } | null;
  results?: PredictionResult[];
};

type AcademicOptions = {
  programs: { program_ref: string; name: string; faculty_id: number }[];
  cuts: {
    program_ref: string;
    cut_id: string;
    academic_year: number;
    academic_period: number;
    cadence: string;
  }[];
};

type PredictionColumn = DataTableProps<PredictionResult>['columns'][number];

/** Fields prediction-service (and the BFF) can sort the results by. */
const SORTABLE_FIELDS = new Set(['event_probability', 'predicted_class', 'subject_ref', 'program_ref']);
/** The BFF accepts at most this many search characters. */
const MAX_SEARCH = 64;
const NO_TABLE_QUERY: Pick<DataTableState, 'sorting' | 'globalFilter' | 'columnFilters' | 'pageIndex'> = {
  sorting: [],
  globalFilter: '',
  columnFilters: [],
  pageIndex: 0,
};

/** Table state to the arguments of the `predictionPublication` query and of the CSV export. */
function resultQuery(state: DataTableUrlState) {
  const sort = state.sorting
    .filter((item) => SORTABLE_FIELDS.has(item.id))
    .slice(0, 3)
    .map((item) => ({ field: item.id, direction: item.desc ? ('DESC' as const) : ('ASC' as const) }));
  const q = state.globalFilter.trim().slice(0, MAX_SEARCH);
  const predictedClass = state.columnFilters
    .filter((filter) => filter.id === 'predicted_class' && typeof filter.value === 'string' && filter.value !== '')
    .map((filter) => filter.value as string);
  return {
    sort,
    q: q || undefined,
    predictedClass: predictedClass.length ? predictedClass : undefined,
  };
}

function queryKeyOf(state: DataTableUrlState): string {
  return JSON.stringify([state.sorting, state.globalFilter, state.columnFilters, state.pageIndex, state.pageSize]);
}

/** File name of a `Content-Disposition: attachment; filename="x.csv"` header. */
function dispositionFilename(header: string | null): string | null {
  if (!header) return null;
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (encoded) {
    try {
      return decodeURIComponent(encoded[1].trim());
    } catch {
      /* fall through to the plain filename */
    }
  }
  return /filename="?([^";]+)"?/i.exec(header)?.[1]?.trim() ?? null;
}

/** Local date and time, or a dash when the row has none (or an unreadable one). */
function formatGenerated(value: string | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

function predictionBffUrl(path: string): string {
  const base = process.env.NEXT_PUBLIC_BFF_URL?.replace(/\/$/, '');
  if (!base) throw new Error('El BFF no está configurado.');
  return `${base}/api/prediction/${path.replace(/^\//, '')}`;
}

/** The table state lives in the URL (`useSearchParams`), which needs a Suspense boundary. */
export default function PredictionsPage() {
  const { hasPermission } = useAuth();
  // EXP-011: without the permission the content never mounts, so none of its effects asks for data.
  if (!hasPermission('prediction:results:read')) {
    return <InsufficientPermission portalName="Rectoría" />;
  }
  return (
    <Suspense fallback={null}>
      <PredictionsContent />
    </Suspense>
  );
}

function PredictionsContent() {
  const [eventType, setEventType] = useState<PredictionEventType>('program_dropout');
  const objective = objectiveFor(eventType);
  const [programRef, setProgramRef] = useState('');
  const [cutId, setCutId] = useState('');
  const [academicOptions, setAcademicOptions] = useState<AcademicOptions>({
    programs: [],
    cuts: [],
  });
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [publication, setPublication] = useState<Publication | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [exportError, setExportError] = useState('');
  const { hasPermission } = useAuth();
  const canExport = hasPermission('prediction:export');
  // Sort, search, filter and page of the results table live in the URL; the server applies them.
  const { state: tableState, onStateChange: onTableStateChange } = useTableUrlState();
  const queryKey = queryKeyOf(tableState);
  /** Query of the rows on screen, so a change of the table state is told apart from our own reads. */
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const requestSeq = useRef(0);

  /** A new objective, program or cut starts the table again. */
  const resetTable = useCallback(() => {
    onTableStateChange({ ...NO_TABLE_QUERY, pageSize: tableState.pageSize, columnVisibility: {} });
    setLoadedKey(null);
    setExportError('');
  }, [onTableStateChange, tableState.pageSize]);

  useEffect(() => {
    let cancelled = false;
    const loadOptions = async () => {
      setOptionsLoading(true);
      try {
        const response = await fetch(predictionBffUrl('v1/academic-options'), {
          credentials: 'include',
          cache: 'no-store',
        });
        const payload = await response.json();
        if (!response.ok)
          throw new Error(
            payload.detail ??
              payload.error ??
              'No se pudieron cargar los programas autorizados.',
          );
        const rawOptions = payload as Partial<AcademicOptions> | null;
        const options: AcademicOptions = {
          programs: Array.isArray(rawOptions?.programs)
            ? rawOptions.programs
            : [],
          cuts: Array.isArray(rawOptions?.cuts) ? rawOptions.cuts : [],
        };
        if (cancelled) return;
        setAcademicOptions(options);
        const initialProgram = options.programs[0]?.program_ref ?? '';
        const initialCut =
          options.cuts.find((cut) => cut.program_ref === initialProgram)
            ?.cut_id ?? '';
        setProgramRef(initialProgram);
        setCutId(initialCut);
        if (!initialProgram)
          setMessage(
            'No hay programas con cierres procesados dentro de tu ámbito académico.',
          );
      } catch (error) {
        if (!cancelled)
          setMessage(
            error instanceof Error
              ? error.message
              : 'No se pudieron cargar los programas autorizados.',
          );
      } finally {
        if (!cancelled) setOptionsLoading(false);
      }
    };
    void loadOptions();
    return () => {
      cancelled = true;
    };
  }, []);

  const availableCuts = academicOptions.cuts.filter(
    (cut) => cut.program_ref === programRef,
  );

  const readCurrent = useCallback(
    async (requested: DataTableUrlState, keepMessage = false) => {
      if (!programRef.trim() || !cutId.trim()) return;
      const seq = ++requestSeq.current;
      setLoadedKey(queryKeyOf(requested));
      setLoading(true);
      if (!keepMessage) setMessage('');
      try {
        const bffBaseUrl = process.env.NEXT_PUBLIC_BFF_URL?.replace(/\/$/, '');
        if (!bffBaseUrl) throw new Error('El BFF no está configurado.');
        const { sort, q, predictedClass } = resultQuery(requested);
        const response = await fetch(`${bffBaseUrl}/api/graphql`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          cache: 'no-store',
          body: JSON.stringify({
            query: `query PredictionPublication($programRef: String!, $cutId: String!, $limit: Int, $offset: Int, $eventType: String, $sort: [PredictionResultSortInput!], $q: String, $predictedClass: [String!]) {
            predictionPublication(programRef: $programRef, cutId: $cutId, limit: $limit, offset: $offset, eventType: $eventType, sort: $sort, q: $q, predictedClass: $predictedClass) { publication }
          }`,
            variables: {
              programRef: programRef.trim(),
              cutId: cutId.trim(),
              limit: requested.pageSize,
              offset: requested.pageIndex * requested.pageSize,
              eventType,
              sort,
              q,
              predictedClass,
            },
          }),
        });
        const payload = await response.json();
        if (seq !== requestSeq.current) return;
        if (!response.ok || payload.errors?.length)
          throw new Error(
            payload.errors?.[0]?.message ??
              'No se pudo consultar la publicación.',
          );
        const result = payload.data?.predictionPublication?.publication ?? null;
        setPublication(result);
        if (!result)
          setMessage(
            'No hay una publicación completa para este programa y corte.',
          );
      } catch (error) {
        if (seq !== requestSeq.current) return;
        setMessage(
          error instanceof Error
            ? error.message
            : 'Error al consultar las predicciones.',
        );
      } finally {
        if (seq === requestSeq.current) setLoading(false);
      }
    },
    [programRef, cutId, eventType],
  );

  // Another sort, search, filter or page of the table: read it from the server.
  useEffect(() => {
    if (publication?.status !== 'PUBLISHED' || loading || loadedKey === queryKey) return;
    void readCurrent(tableState, true);
  }, [publication?.status, loading, loadedKey, queryKey, readCurrent, tableState]);

  /** CSV or Excel of the whole filtered publication (not just this page), through the BFF export route. */
  const exportPublication = useCallback(
    async (requested: DataTableState, format: 'csv' | 'xlsx') => {
      setExportError('');
      try {
        const { sort, q, predictedClass } = resultQuery(requested);
        const params = new URLSearchParams({ program_ref: programRef.trim(), cut_id: cutId.trim(), event_type: eventType });
        for (const item of sort) params.append('sort', `${item.field},${item.direction === 'DESC' ? 'desc' : 'asc'}`);
        if (q) params.set('q', q);
        for (const value of predictedClass ?? []) params.append('predicted_class', value);
        if (format === 'xlsx') params.set('format', format);
        const response = await fetch(predictionBffUrl(`v1/prediction-publications/export?${params}`), {
          credentials: 'include',
          cache: 'no-store',
        });
        if (!response.ok) {
          let detail = '';
          try {
            const problem = await response.json();
            detail = problem?.detail ?? problem?.error ?? '';
          } catch {
            /* the body is not JSON */
          }
          throw new Error(
            detail ||
              (response.status === 403
                ? 'No tienes permiso para exportar estas predicciones.'
                : 'No se pudo exportar la publicación.'),
          );
        }
        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download =
          dispositionFilename(response.headers.get('Content-Disposition')) ?? `predicciones-${programRef.trim()}.${format}`;
        anchor.style.display = 'none';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        URL.revokeObjectURL(url);
      } catch (error) {
        setExportError(error instanceof Error ? error.message : 'No se pudo exportar la publicación.');
      }
    },
    [programRef, cutId, eventType],
  );

  const columns = useMemo<PredictionColumn[]>(() => {
    const classification = objective.kind === 'classification';
    return [
      {
        id: 'subject_ref',
        accessorFn: (row) => row.subject_ref,
        meta: { label: 'Estudiante', mobile: 'title' },
        cell: ({ row }) => <span className="font-mono">{row.original.subject_ref}</span>,
      },
      {
        id: 'program_ref',
        accessorFn: (row) => row.program_ref,
        meta: { label: 'Programa', mobile: 'meta' },
      },
      {
        id: 'predicted_class',
        accessorFn: (row) => row.predicted_class ?? '',
        enableSorting: classification,
        meta: {
          label: classification ? 'Resultado' : 'PPA proyectado',
          mobile: 'badge',
          csv: (row) => describeResult(row, objective).outcome,
          ...(classification
            ? {
                filter: {
                  type: 'select' as const,
                  options: [
                    { value: 'POSITIVE_EVENT', label: objective.positiveLabel ?? 'Evento previsto' },
                    { value: 'NEGATIVE_EVENT', label: objective.negativeLabel ?? 'Sin evento previsto' },
                  ],
                },
              }
            : {}),
        },
        cell: ({ row }) => describeResult(row.original, objective).outcome,
      },
      {
        id: 'event_probability',
        accessorFn: (row) => row.event_probability ?? undefined,
        enableSorting: classification,
        meta: {
          label: classification ? 'Probabilidad' : 'Intervalo',
          mobile: 'meta',
          csv: (row) => describeResult(row, objective).detail,
        },
        cell: ({ row }) => describeResult(row.original, objective).detail,
      },
      {
        id: 'generated_at',
        accessorFn: (row) => row.generated_at,
        enableSorting: false,
        meta: { label: 'Generada', mobile: 'meta', csv: (row) => row.generated_at ?? '—' },
        cell: ({ row }) => (
          <span className="text-muted-foreground">{formatGenerated(row.original.generated_at)}</span>
        ),
      },
    ];
  }, [objective]);

  const submitBatch = async () => {
    if (!programRef.trim() || !cutId.trim()) {
      setMessage(
        'Indica el programa y el identificador de un cierre procesado.',
      );
      return;
    }
    setLoading(true);
    setMessage('');
    try {
      const response = await fetch(predictionBffUrl('v1/prediction-batches'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': randomUuid(),
        },
        credentials: 'include',
        body: JSON.stringify({
          contract_version: '1.0',
          event_type: eventType,
          program_ref: programRef.trim(),
          academic_cut: { cut_id: cutId.trim() },
        }),
      });
      const payload = await response.json();
      if (!response.ok)
        throw new Error(
          payload.detail ?? payload.error ?? 'No se pudo iniciar el cálculo.',
        );
      setPublication(payload as Publication);
      setMessage(
        'Cálculo encolado. La publicación aparecerá cuando el lote termine por completo.',
      );
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'Error al iniciar el cálculo.',
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!publication || !['QUEUED', 'RUNNING'].includes(publication.status))
      return;
    const timer = window.setInterval(async () => {
      try {
        const response = await fetch(
          predictionBffUrl(`v1/prediction-batches/${publication.batch_id}`),
          { credentials: 'include', cache: 'no-store' },
        );
        const payload = await response.json();
        if (response.ok) {
          setPublication(payload as Publication);
          if (payload.status === 'PUBLISHED')
            setMessage('Lote completo y publicado.');
          if (payload.status === 'FAILED')
            setMessage(
              payload.error?.detail ??
                'El cálculo falló; no se publicó un lote parcial.',
            );
        }
      } catch {
        setMessage(
          'No se pudo actualizar el estado del lote. Intenta consultar nuevamente.',
        );
      }
    }, 3000);
    return () => window.clearInterval(timer);
  }, [publication]);

  return (
    <div className="text-foreground">
      <div className="mx-auto max-w-7xl space-y-8">
        <header className="space-y-3">
          <Link className="text-sm text-primary hover:underline" href="/">
            ← Panel institucional
          </Link>
          <p className="text-xs font-semibold uppercase tracking-[0.24em] text-primary">
            Predicciones · Analítica autorizada
          </p>
          <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">
            {objective.title}
          </h1>
          <p className="max-w-3xl text-muted-foreground">
            {objective.description} Consulta una publicación completa por
            programa y cierre. Las predicciones apoyan la revisión académica y
            no reemplazan decisiones institucionales.
          </p>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <ObjectiveSelector
              value={eventType}
              disabled={loading}
              onChange={(next) => {
                setEventType(next);
                setPublication(null);
                resetTable();
                setMessage('');
              }}
            />
            <Link
              className="text-sm text-primary hover:underline"
              href="/predictions/pronosticos"
            >
              Ver pronóstico de postulaciones y matriculados →
            </Link>
          </div>
        </header>

        <section
          className="grid gap-5 rounded-2xl border border-border bg-card p-6 md:grid-cols-[1fr_1fr_auto_auto] md:items-end"
          aria-label="Filtros de publicación"
        >
          <label className="space-y-2 text-sm text-muted-foreground">
            Programa
            <select
              className="block w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-60"
              value={programRef}
              onChange={(event) => {
                const nextProgram = event.target.value;
                setProgramRef(nextProgram);
                setCutId(
                  academicOptions.cuts.find(
                    (cut) => cut.program_ref === nextProgram,
                  )?.cut_id ?? '',
                );
                setPublication(null);
                resetTable();
                setMessage('');
              }}
              disabled={optionsLoading || academicOptions.programs.length === 0}
            >
              <option value="" disabled>
                {optionsLoading
                  ? 'Cargando programas…'
                  : 'Selecciona un programa'}
              </option>
              {academicOptions.programs.map((program) => (
                <option key={program.program_ref} value={program.program_ref}>
                  {program.name} ({program.program_ref})
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-2 text-sm text-muted-foreground">
            Cierre académico
            <select
              className="block w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-60"
              value={cutId}
              onChange={(event) => {
                setCutId(event.target.value);
                setPublication(null);
                resetTable();
                setMessage('');
              }}
              disabled={optionsLoading || availableCuts.length === 0}
            >
              <option value="" disabled>
                {optionsLoading ? 'Cargando cierres…' : 'Selecciona un cierre'}
              </option>
              {availableCuts.map((cut) => (
                <option key={cut.cut_id} value={cut.cut_id}>
                  Cierre {cut.cut_id} · Gestión {cut.academic_year} · Período{' '}
                  {cut.academic_period} (
                  {cut.cadence === 'ANUAL' ? 'Anual' : 'Semestral'})
                </option>
              ))}
            </select>
          </label>
          <button
            className="rounded-lg border border-border px-4 py-2 font-medium hover:bg-muted disabled:opacity-50"
            onClick={() => void readCurrent(tableState)}
            disabled={loading || optionsLoading || !programRef || !cutId}
          >
            Consultar
          </button>
          <button
            className="rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            onClick={submitBatch}
            disabled={loading || optionsLoading || !programRef || !cutId}
          >
            Calcular y publicar
          </button>
        </section>

        {message && (
          <p
            role="status"
            className="rounded-lg border border-border bg-card px-4 py-3 text-sm text-foreground"
          >
            {loading ? 'Procesando… ' : ''}
            {message}
          </p>
        )}

        {publication && (
          <section className="space-y-5" aria-live="polite">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Metric label="Estado del lote" value={publication.status} />
              <Metric
                label="Estudiantes publicados"
                value={
                  publication.status === 'PUBLISHED'
                    ? String(publication.result_count)
                    : '—'
                }
              />
              <Metric label="Corte" value={String(publication.closure_id)} />
              <Metric
                label="Modelo"
                value={`${publication.model_id} · ${publication.model_version}`}
              />
            </div>
            {publication.status === 'PUBLISHED' && (
              <div className="overflow-hidden rounded-2xl border border-border bg-card">
                <div className="border-b border-border px-5 py-4">
                  <h2 className="font-semibold">Resultados del lote</h2>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Publicado{' '}
                    {publication.published_at
                      ? new Date(publication.published_at).toLocaleString()
                      : '—'}{' '}
                    · lote {publication.batch_id}
                  </p>
                </div>
                {publication.result_count === 0 ? (
                  <p className="p-6 text-sm text-muted-foreground">
                    El lote está completo, pero no contiene perfiles elegibles
                    para este corte.
                  </p>
                ) : (
                  <>
                    {exportError && (
                      <p
                        role="alert"
                        className="mx-5 mt-4 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
                      >
                        {exportError}
                      </p>
                    )}
                    <DataTable<PredictionResult>
                      mode="server"
                      className="rounded-none border-0 shadow-none"
                      caption="Resultados del lote de predicciones"
                      columns={columns}
                      data={publication.results ?? []}
                      getRowId={(row) => `${row.subject_ref}:${row.program_ref}`}
                      state={tableState}
                      onStateChange={onTableStateChange}
                      totalRows={publication.filtered_count ?? publication.result_count}
                      loading={loading}
                      search={{ placeholder: 'Buscar estudiante', label: 'Buscar estudiante' }}
                      exportCsv={
                        canExport
                          ? { filename: 'predicciones', onServerExport: (next) => exportPublication(next, 'csv') }
                          : false
                      }
                      exportXlsx={
                        canExport ? { onServerExport: (next) => exportPublication(next, 'xlsx') } : false
                      }
                      emptyMessage="Esta publicación no tiene resultados."
                    />
                  </>
                )}
              </div>
            )}
            {publication.status === 'FAILED' && (
              <p className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
                El lote falló y no se considera una publicación completa.
                Referencia: {publication.batch_id}
              </p>
            )}
          </section>
        )}

        <p className="text-xs leading-5 text-muted-foreground">
          La ejecución con Faker valida integración y controles de acceso; no
          demuestra calidad predictiva institucional ni autoriza el uso
          operativo de un modelo.
        </p>
      </div>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border bg-card px-5 py-4">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <p className="mt-2 truncate text-lg font-semibold">{value}</p>
    </div>
  );
}
