'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { useAuth } from '@dss-monorepo/auth';
import { MAX_PAGE_SIZE, type DataTableState, type DataTableUrlState } from '@dss-monorepo/design-system';
import { useTableUrlState } from '@dss-monorepo/next-table-state';

import type { PredictionEventType } from './objectives';

/** Without the global scope (EXP-011) a row carries only student, program and class: the rest may be absent. */
export type PredictionResult = {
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

export type Publication = {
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

export type AcademicOptions = {
  programs: { program_ref: string; name: string; faculty_id: number }[];
  cuts: {
    program_ref: string;
    cut_id: string;
    academic_year: number;
    academic_period: number;
    cadence: string;
  }[];
};

/** Fields prediction-service (and the BFF) can sort the results by. */
export const ALL_SORTABLE_FIELDS: readonly string[] = ['event_probability', 'predicted_class', 'subject_ref', 'program_ref'];
/** The BFF accepts at most this many search characters. */
const MAX_SEARCH = 64;
const PAGE_OUT_OF_RANGE_MESSAGE =
  'La página pedida está fuera del rango que se puede consultar. Vuelve a la primera página o ajusta los filtros.';

type GraphqlPayload = {
  errors?: Array<{ message?: string; extensions?: { code?: string } }>;
  data?: { predictionPublication?: { publication?: Publication | null } };
};
const NO_TABLE_QUERY: Pick<DataTableState, 'sorting' | 'globalFilter' | 'columnFilters' | 'pageIndex'> = {
  sorting: [],
  globalFilter: '',
  columnFilters: [],
  pageIndex: 0,
};

/** Table state to the arguments of the `predictionPublication` query and of the CSV export. */
function resultQuery(state: DataTableUrlState, sortable: ReadonlySet<string>) {
  const sort = state.sorting
    .filter((item) => sortable.has(item.id))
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

export function predictionBffUrl(path: string): string {
  const base = process.env.NEXT_PUBLIC_BFF_URL?.replace(/\/$/, '');
  if (!base) throw new Error('El BFF no está configurado.');
  return `${base}/api/prediction/${path.replace(/^\//, '')}`;
}

export type UsePredictionResultsOptions = {
  eventType: PredictionEventType;
  /** Sort fields the screen may send; without the global scope `event_probability` is rejected (422). Default: all. */
  sortableFields?: readonly string[];
};

/**
 * Programs and closures in scope, the published results of the selected one (read with the URL table state)
 * and their CSV or Excel export. The table state lives in the URL, so the caller needs a Suspense boundary.
 */
export function usePredictionResults({ eventType, sortableFields = ALL_SORTABLE_FIELDS }: UsePredictionResultsOptions) {
  const [programRef, setProgramRef] = useState('');
  const [cutId, setCutId] = useState('');
  const [academicOptions, setAcademicOptions] = useState<AcademicOptions>({
    programs: [],
    cuts: [],
  });
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [optionsFailed, setOptionsFailed] = useState(false);
  const [publication, setPublication] = useState<Publication | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [exportError, setExportError] = useState('');
  const { hasPermission } = useAuth();
  const canExport = hasPermission('prediction:export');
  // Sort, search, filter and page of the results table live in the URL; the server applies them.
  const {
    state: tableState,
    onStateChange: onTableStateChange,
    pageSizeAdjusted,
  } = useTableUrlState({ maxPageSize: MAX_PAGE_SIZE });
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
        if (!cancelled) {
          setOptionsFailed(true);
          setMessage(
            error instanceof Error
              ? error.message
              : 'No se pudieron cargar los programas autorizados.',
          );
        }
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

  /** Another program (with its first cut) or cut: the table and the publication start again. */
  const selectProgram = useCallback(
    (nextProgram: string) => {
      setProgramRef(nextProgram);
      setCutId(academicOptions.cuts.find((cut) => cut.program_ref === nextProgram)?.cut_id ?? '');
      setPublication(null);
      resetTable();
      setMessage('');
    },
    [academicOptions.cuts, resetTable],
  );
  const selectCut = useCallback(
    (nextCut: string) => {
      setCutId(nextCut);
      setPublication(null);
      resetTable();
      setMessage('');
    },
    [resetTable],
  );

  const sortableKey = sortableFields.join(',');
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
        const { sort, q, predictedClass } = resultQuery(requested, new Set(sortableKey.split(',')));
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
        const payload: GraphqlPayload = await response.json();
        if (seq !== requestSeq.current) return;
        const firstError = payload.errors?.[0];
        if (!response.ok || payload.errors?.length)
          throw new Error(
            firstError?.extensions?.code === 'BAD_USER_INPUT'
              ? PAGE_OUT_OF_RANGE_MESSAGE
              : (firstError?.message ?? 'No se pudo consultar la publicación.'),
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
    [programRef, cutId, eventType, sortableKey],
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
        const { sort, q, predictedClass } = resultQuery(requested, new Set(sortableKey.split(',')));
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
    [programRef, cutId, eventType, sortableKey],
  );

  return {
    programRef,
    cutId,
    academicOptions,
    availableCuts,
    optionsLoading,
    optionsFailed,
    publication,
    setPublication,
    loading,
    setLoading,
    message,
    setMessage,
    exportError,
    canExport,
    tableState,
    onTableStateChange,
    pageSizeAdjusted,
    resetTable,
    selectProgram,
    selectCut,
    readCurrent,
    exportPublication,
  };
}
