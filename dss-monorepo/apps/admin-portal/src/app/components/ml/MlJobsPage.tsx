'use client';

import * as React from 'react';
import { Button, DataTable } from '@dss-monorepo/design-system';
import { ListChecks, RefreshCw, XCircle } from 'lucide-react';

import {
  cancelMlJob,
  isJobActive,
  queryMlJobs,
  type MlJob,
  type MlJobKind,
  type MlJobStatus,
} from '../../data-access/ml-studio';
import type { TableColumn } from '../../lib/table-types';
import { useTableUrlState, type TableUrlStateOptions } from '@dss-monorepo/next-table-state';
import { dayRangeFilter, useServerTable, type ListQueryOptions } from '../../lib/use-server-table';
import { algorithmName, dateTime } from './model-charts';
import { ErrorAlert, JOB_KIND_LABELS, JOB_STATUS_LABELS, JobStatusBadge, errorMessage, jobError } from './studio-ui';

const REFRESH_MS = 5000;
const KIND_OPTIONS = (Object.keys(JOB_KIND_LABELS) as MlJobKind[]).map((value) => ({ value, label: JOB_KIND_LABELS[value] }));
const STATUS_OPTIONS = (Object.keys(JOB_STATUS_LABELS) as MlJobStatus[]).map((value) => ({ value, label: JOB_STATUS_LABELS[value] }));
const QUICK_FILTERS = [{ columnId: 'status', label: 'Estado', options: STATUS_OPTIONS }];
/** prediction-service always answers newest first, so this is the only order the BFF accepts (`createdAt,desc`). */
/** Column ids are the BFF names except `operator` (`submitted_by`) and the creation range (`created_from`/`created_to`). */
const JOB_QUERY: ListQueryOptions = {
  filters: { operator: 'submitted_by', createdAt: dayRangeFilter('created_from', 'created_to') },
};
const JOB_DEFAULTS: TableUrlStateOptions['defaults'] = { pageSize: 20, sorting: [{ id: 'createdAt', desc: true }] };
/** prediction-service and the BFF list policy refuse a page above 200. */
const JOB_MAX_PAGE_SIZE = 200;

/** What a job worked on, in one line. */
export function jobSubject(job: MlJob): string {
  const params = job.params ?? {};
  if (job.job_kind === 'EXTRACT_DATASET') return String(params.task_code ?? 'Dataset');
  if (job.job_kind === 'FORECAST') {
    const series = Array.isArray(params.series_codes) && params.series_codes.length ? params.series_codes.join(', ') : 'Todas las series';
    return `${series} · ${String(params.cadence ?? '')}`;
  }
  return `${algorithmName(job.algorithm)} · ${job.dataset_ref}`;
}

function jobResult(job: MlJob): string {
  if (job.model_candidate) return `Modelo ${job.model_candidate.model_id}`;
  if (job.result_ref) return job.result_ref;
  return jobError(job) ?? '—';
}

const getJobId = (job: MlJob) => job.job_id;

/**
 * Global list of ML jobs (PRED-107): trainings, dataset extractions and forecasts of every operator,
 * read from prediction-service, so it no longer depends on the browser that launched them.
 */
export function MlJobsPage() {
  const [cancelError, setCancelError] = React.useState<string | null>(null);
  const [cancelling, setCancelling] = React.useState<string | null>(null);

  // TBL-104: the jobs are paged and filtered by the server; the table state lives in the URL.
  const tableUrlState = useTableUrlState({ defaults: JOB_DEFAULTS, maxPageSize: JOB_MAX_PAGE_SIZE });
  const { rows: jobs, totalRows, loading, error, retry, setRows: setJobs } = useServerTable<MlJob>({
    state: tableUrlState.state,
    fetcher: queryMlJobs,
    ...JOB_QUERY,
    fallbackError: 'No se pudo listar los jobs.',
    pollMs: REFRESH_MS,
    pollWhen: (rows) => rows.some(isJobActive),
  });

  async function cancel(job: MlJob) {
    setCancelling(job.job_id);
    setCancelError(null);
    try {
      const updated = await cancelMlJob(job.job_id);
      setJobs((current) => current.map((item) => (item.job_id === updated.job_id ? updated : item)));
    } catch (cause) {
      setCancelError(errorMessage(cause, 'No se pudo cancelar el job.'));
    } finally {
      setCancelling(null);
    }
  }

  const columns = React.useMemo<TableColumn<MlJob>[]>(
    () => [
      {
        id: 'kind',
        accessorFn: (job) => job.job_kind ?? 'TRAIN',
        enableSorting: false,
        meta: { label: 'Tipo', mobile: 'badge', filter: { type: 'select', options: KIND_OPTIONS } },
        cell: ({ row }) => <span className="font-medium">{JOB_KIND_LABELS[row.original.job_kind ?? 'TRAIN']}</span>,
      },
      {
        id: 'subject',
        accessorFn: jobSubject,
        enableSorting: false,
        meta: { label: 'Trabajo', mobile: 'title' },
        cell: ({ row }) => (
          <span className="block max-w-72 truncate" title={jobSubject(row.original)}>
            {jobSubject(row.original)}
          </span>
        ),
      },
      {
        id: 'status',
        accessorFn: (job) => job.status,
        enableSorting: false,
        meta: { label: 'Estado', mobile: 'badge', filter: { type: 'select', options: STATUS_OPTIONS } },
        cell: ({ row }) => <JobStatusBadge status={row.original.status} />,
      },
      {
        id: 'createdAt',
        accessorFn: (job) => job.created_at,
        // The service only answers newest first: the header shows the order but cannot change it.
        meta: { label: 'Creado', mobile: 'meta', sortDirections: ['desc'], filter: { type: 'date-range' } },
        cell: ({ row }) => <span className="text-muted-foreground">{dateTime(row.original.created_at)}</span>,
      },
      {
        id: 'operator',
        accessorFn: (job) => job.submitted_by ?? '',
        enableSorting: false,
        meta: { label: 'Operador', mobile: 'meta', filter: { type: 'text', placeholder: 'Filtrar operador' } },
        cell: ({ row }) => <span className="text-muted-foreground">{row.original.submitted_by}</span>,
      },
      {
        id: 'result',
        accessorFn: jobResult,
        enableSorting: false,
        meta: { label: 'Resultado', mobile: 'meta' },
        cell: ({ row }) => (
          <span
            className={`block max-w-72 truncate font-mono text-xs ${row.original.status === 'FAILED' ? 'text-destructive' : ''}`}
            title={jobResult(row.original)}
          >
            {jobResult(row.original)}
          </span>
        ),
      },
      {
        id: 'actions',
        header: () => <span className="sr-only">Acciones</span>,
        meta: { label: 'Acciones', hideable: false, align: 'right', mobile: 'action' },
        cell: ({ row }) =>
          isJobActive(row.original) ? (
            <Button
              size="sm"
              variant="outline"
              aria-label={`Cancelar job ${row.original.job_id}`}
              disabled={cancelling === row.original.job_id}
              onClick={() => void cancel(row.original)}
            >
              <XCircle aria-hidden="true" className="mr-1.5 size-4" /> Cancelar
            </Button>
          ) : null,
      },
    ],
    // `cancel` only uses state setters and `cancelMlJob`.
    [cancelling],
  );

  return (
    <section className="mx-auto w-full max-w-7xl space-y-7 p-5 sm:p-7" aria-labelledby="ml-jobs-title">
      <header className="flex flex-wrap items-end justify-between gap-5 border-b border-border pb-6">
        <div>
          <p className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-primary">
            <ListChecks aria-hidden="true" className="size-4" /> DSS · aprendizaje automático
          </p>
          <h1 id="ml-jobs-title" className="text-3xl font-semibold tracking-tight">Jobs ML</h1>
          <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
            Extracciones, entrenamientos y pronósticos de todos los operadores. Los jobs en cola o en ejecución se pueden
            cancelar; la lista se actualiza sola mientras haya alguno activo.
          </p>
        </div>
        <Button variant="outline" onClick={retry} disabled={loading}>
          <RefreshCw aria-hidden="true" className="mr-2 size-4" /> Actualizar
        </Button>
      </header>

      <ErrorAlert message={cancelError} />

      <DataTable<MlJob>
        {...tableUrlState}
        mode="server"
        caption="Jobs de aprendizaje automático"
        columns={columns}
        data={jobs}
        getRowId={getJobId}
        totalRows={totalRows}
        loading={loading}
        error={error}
        onRetry={retry}
        search={{ placeholder: 'Buscar por trabajo, conjunto de datos o algoritmo' }}
        quickFilters={QUICK_FILTERS}
        pageSizeMode="free"
        maxPageSize={JOB_MAX_PAGE_SIZE}
        emptyMessage="No hay jobs con estos filtros."
      />
    </section>
  );
}
