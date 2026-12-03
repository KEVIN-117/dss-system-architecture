'use client';

import * as React from 'react';
import Link from 'next/link';
import { Button, DataTable, MAX_PAGE_SIZE } from '@dss-monorepo/design-system';
import {
  Activity,
  ChevronRight,
  CircleCheck,
  CircleX,
  Database,
  RefreshCw,
} from 'lucide-react';

import {
  getDwClosureCapabilities,
  listEtlExecutions,
  queryEtlExecutions,
  type DwClosureCapabilities,
  type EtlExecutionSummary,
  type ExecutionKind,
  type ExecutionStatus,
} from '../data-access/dw-control';
import type { TableColumn } from '../lib/table-types';
import { useTableUrlState, type TableUrlStateOptions } from '@dss-monorepo/next-table-state';
import { numericFilter, useServerTable } from '../lib/use-server-table';
import {
  ACTIVE_STATUSES,
  KIND_LABEL,
  STATUS_META,
  dateLabel,
  durationLabel,
  formatNumber,
  relativeLabel,
} from './etl/etl-format';
import {
  AutoRefreshSwitch,
  CopyButton,
  KpiCard,
  StatusPill,
  useNow,
} from './etl/EtlUi';

const AUTO_REFRESH_SECONDS = 15;
const KINDS: ExecutionKind[] = ['HISTORICA', 'CIERRE_ACADEMICO', 'REPROCESO'];
const KIND_OPTIONS = KINDS.map((kind) => ({ value: kind, label: KIND_LABEL[kind] }));
const STATUS_OPTIONS = (Object.keys(STATUS_META) as ExecutionStatus[]).map((status) => ({
  value: status,
  label: STATUS_META[status].label,
}));
/** Column ids are the BFF names. Gestión, periodo and cierre are numbers: anything else is not sent. */
const EXECUTION_QUERY = {
  filters: {
    gestion: numericFilter('gestion'),
    periodo: numericFilter('periodo'),
    closureId: numericFilter('closureId'),
  },
};
/** Same as the BFF policy default (`GET /api/admin/dw/etl/executions`: most recently requested first). */
const EXECUTION_DEFAULTS: TableUrlStateOptions['defaults'] = {
  sorting: [{ id: 'requestedAt', desc: true }],
};
const getRunId = (execution: EtlExecutionSummary) => execution.runId;

/** Status shortcuts of the table, in the order of the old tabs; the counts come from the indicators. */
const QUICK_STATUSES = ['EN_EJECUCION', 'FALLIDA', 'EXITOSA', 'CANCELADA'] as const;
const QUICK_LABELS: Record<(typeof QUICK_STATUSES)[number], string> = {
  EN_EJECUCION: 'En ejecución',
  FALLIDA: 'Fallidas',
  EXITOSA: 'Exitosas',
  CANCELADA: 'Canceladas',
};

type Counts = {
  total: number;
  active: number;
  running: number;
  failed: number;
  succeeded: number;
  cancelled: number;
};

async function countByStatus(
  status: ExecutionStatus | undefined,
  signal: AbortSignal,
): Promise<number> {
  const page = await listEtlExecutions(
    { page: 0, size: 1, ...(status ? { status } : {}) },
    signal,
  );
  return page.totalElements;
}

export function AdminEtlExecutionsPage() {
  const [capabilities, setCapabilities] =
    React.useState<DwClosureCapabilities | null>(null);
  const [capabilityError, setCapabilityError] = React.useState<string | null>(
    null,
  );
  const [capabilityLoading, setCapabilityLoading] = React.useState(true);
  const [counts, setCounts] = React.useState<Counts | null>(null);
  const [autoRefresh, setAutoRefresh] = React.useState(true);
  const [rowsActive, setRowsActive] = React.useState(false);

  React.useEffect(() => {
    const controller = new AbortController();
    setCapabilityLoading(true);
    getDwClosureCapabilities(controller.signal)
      .then(setCapabilities)
      .catch((cause: unknown) => {
        if (!controller.signal.aborted)
          setCapabilityError(
            cause instanceof Error
              ? cause.message
              : 'No se pudo verificar el acceso.',
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setCapabilityLoading(false);
      });
    return () => controller.abort();
  }, []);

  const loadCounts = React.useCallback(async () => {
    const controller = new AbortController();
    try {
      const [total, requested, running, publishing, failed, succeeded, cancelled] =
        await Promise.all([
          countByStatus(undefined, controller.signal),
          countByStatus('SOLICITADA', controller.signal),
          countByStatus('EN_EJECUCION', controller.signal),
          countByStatus('PUBLICANDO', controller.signal),
          countByStatus('FALLIDA', controller.signal),
          countByStatus('EXITOSA', controller.signal),
          countByStatus('CANCELADA', controller.signal),
        ]);
      setCounts({
        total,
        active: requested + running + publishing,
        running,
        failed,
        succeeded,
        cancelled,
      });
    } catch {
      // Los indicadores son complementarios: la tabla informa del error.
      setCounts(null);
    }
  }, []);

  const canRead = capabilities?.canReadEtlExecutions === true;
  const hasActive = (counts?.active ?? 0) > 0 || rowsActive;

  // TBL-104: sorting, filters and paging run on the server; the table state lives in the URL.
  const tableUrlState = useTableUrlState({ defaults: EXECUTION_DEFAULTS, maxPageSize: MAX_PAGE_SIZE });
  const executions = useServerTable<EtlExecutionSummary>({
    state: tableUrlState.state,
    fetcher: queryEtlExecutions,
    ...EXECUTION_QUERY,
    enabled: canRead,
    pollMs: canRead && autoRefresh && hasActive ? AUTO_REFRESH_SECONDS * 1000 : null,
    fallbackError: 'No se pudieron cargar las ejecuciones.',
  });
  const { rows: items, loading, retry } = executions;

  React.useEffect(() => {
    setRowsActive(items.some((item) => ACTIVE_STATUSES.includes(item.status)));
  }, [items]);

  React.useEffect(() => {
    if (canRead) void loadCounts();
  }, [canRead, loadCounts]);

  React.useEffect(() => {
    if (!canRead || !autoRefresh || !hasActive) return;
    const id = window.setInterval(() => void loadCounts(), AUTO_REFRESH_SECONDS * 1000);
    return () => window.clearInterval(id);
  }, [canRead, autoRefresh, hasActive, loadCounts]);

  const now = useNow(hasActive);

  function refresh() {
    retry();
    void loadCounts();
  }

  const quickFilters = React.useMemo(() => {
    const counted: Record<(typeof QUICK_STATUSES)[number], number | undefined> = {
      EN_EJECUCION: counts?.running,
      FALLIDA: counts?.failed,
      EXITOSA: counts?.succeeded,
      CANCELADA: counts?.cancelled,
    };
    return [
      {
        columnId: 'status',
        label: 'Estado',
        options: QUICK_STATUSES.map((status) => ({
          value: status,
          label: QUICK_LABELS[status],
          count: counted[status],
        })),
      },
    ];
  }, [counts]);

  const columns = React.useMemo<TableColumn<EtlExecutionSummary>[]>(
    () => [
      {
        id: 'executionKind',
        accessorFn: (execution) => KIND_LABEL[execution.executionKind],
        meta: { label: 'Ejecución', mobile: 'title', filter: { type: 'select', options: KIND_OPTIONS } },
        cell: ({ row }) => {
          const execution = row.original;
          return (
            <div className="group">
              <div className="font-medium">{KIND_LABEL[execution.executionKind]}</div>
              <div className="flex items-center gap-1 text-xs text-muted-foreground">
                <span className="font-mono" title={execution.runId}>
                  {execution.runId.slice(0, 8)}…
                </span>
                <CopyButton
                  value={execution.runId}
                  label={`Copiar ID de ejecución ${execution.runId}`}
                  className="opacity-70 group-hover:opacity-100"
                />
              </div>
            </div>
          );
        },
      },
      {
        id: 'status',
        accessorFn: (execution) => execution.status,
        meta: { label: 'Estado', mobile: 'badge', filter: { type: 'select', options: STATUS_OPTIONS } },
        cell: ({ row }) => {
          const meta = STATUS_META[row.original.status];
          return <StatusPill tone={meta.tone} label={meta.label} size="sm" />;
        },
      },
      {
        id: 'gestion',
        accessorFn: (execution) => execution.requestedGestion ?? '',
        meta: { label: 'Gestión', mobile: 'meta', filter: { type: 'number', placeholder: 'Ej. 2026' } },
        cell: ({ row }) => <span className="tabular-nums">{row.original.requestedGestion ?? '—'}</span>,
      },
      {
        id: 'periodo',
        accessorFn: (execution) => execution.requestedPeriodo ?? '',
        meta: { label: 'Periodo', mobile: 'meta', filter: { type: 'number', placeholder: 'Ej. 1' } },
        cell: ({ row }) => (
          <span className="tabular-nums">
            {row.original.requestedPeriodo ? `P${row.original.requestedPeriodo}` : '—'}
          </span>
        ),
      },
      {
        id: 'closureId',
        accessorFn: (execution) => execution.closureId ?? '',
        enableSorting: false,
        meta: { label: 'Cierre', mobile: 'meta', filter: { type: 'number', placeholder: 'ID de cierre' } },
        cell: ({ row }) =>
          row.original.closureId ? (
            <span className="text-xs text-muted-foreground">Cierre #{row.original.closureId}</span>
          ) : (
            '—'
          ),
      },
      {
        id: 'requestedAt',
        accessorFn: (execution) => execution.requestedAt,
        meta: { label: 'Solicitada', mobile: 'meta' },
        cell: ({ row }) => (
          <time dateTime={row.original.requestedAt} title={dateLabel(row.original.requestedAt)}>
            {dateLabel(row.original.requestedAt)}
          </time>
        ),
      },
      {
        id: 'startedAt',
        accessorFn: (execution) => execution.startedAt ?? '',
        meta: { label: 'Inicio', mobile: 'meta' },
        cell: ({ row }) => {
          const execution = row.original;
          return (
            <>
              <time
                dateTime={execution.startedAt ?? execution.requestedAt}
                title={dateLabel(execution.startedAt ?? execution.requestedAt)}
              >
                {relativeLabel(execution.startedAt ?? execution.requestedAt, now)}
              </time>
              <div className="text-xs text-muted-foreground">
                {dateLabel(execution.startedAt ?? execution.requestedAt)}
              </div>
            </>
          );
        },
      },
      {
        id: 'duration',
        accessorFn: (execution) => durationLabel(execution.startedAt, execution.endedAt, now),
        enableSorting: false,
        meta: { label: 'Duración', mobile: 'meta' },
        cell: ({ row }) => {
          const execution = row.original;
          return (
            <span className="tabular-nums">
              {durationLabel(execution.startedAt, execution.endedAt, now)}
              {ACTIVE_STATUSES.includes(execution.status) && execution.startedAt && (
                <div className="text-xs text-muted-foreground">y contando</div>
              )}
            </span>
          );
        },
      },
      {
        id: 'requestedBy',
        accessorFn: (execution) => execution.requestedBy,
        enableSorting: false,
        meta: { label: 'Solicitado por', mobile: 'meta' },
        cell: ({ row }) => (
          <span className="block max-w-48 truncate" title={row.original.requestedBy}>
            {row.original.requestedBy}
          </span>
        ),
      },
      {
        id: 'actions',
        header: () => <span className="sr-only">Acciones</span>,
        enableSorting: false,
        meta: { label: 'Acciones', hideable: false, align: 'right', mobile: 'action' },
        cell: ({ row }) => (
          <div className="text-right">
            <Button asChild variant="outline" size="sm">
              <Link
                href={`/etl-executions/${encodeURIComponent(row.original.runId)}`}
                aria-label={`Ver detalle de la ejecución ${row.original.runId.slice(0, 8)}`}
              >
                Ver detalle
                <ChevronRight aria-hidden="true" className="ml-1 size-3.5" />
              </Link>
            </Button>
          </div>
        ),
      },
    ],
    [now],
  );

  if (capabilityLoading)
    return (
      <section aria-busy="true" className="p-6 text-sm text-muted-foreground">
        Verificando acceso a ejecuciones ETL…
      </section>
    );
  if (capabilityError)
    return (
      <section
        role="alert"
        className="m-6 rounded-md border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
      >
        {capabilityError}
      </section>
    );
  if (!canRead)
    return (
      <section className="m-6 rounded-md border border-border bg-card p-6">
        <h1 className="text-lg font-semibold">Acceso restringido</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Tu cuenta no tiene permiso para consultar ejecuciones ETL.
        </p>
      </section>
    );

  const finished = counts ? counts.succeeded + counts.failed : 0;
  const successRate =
    counts && finished > 0
      ? Math.round((counts.succeeded / finished) * 100)
      : null;

  return (
    <section className="space-y-6 p-4 md:p-6" aria-labelledby="etl-executions-title">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm text-muted-foreground">
            Administración · Data Warehouse
          </p>
          <h1 id="etl-executions-title" className="mt-1 text-2xl font-semibold">
            Ejecuciones ETL
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Monitorea las cargas del Data Warehouse: estado, avance por fases,
            métricas e incidencias. Vista de solo lectura.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          {hasActive && (
            <AutoRefreshSwitch
              checked={autoRefresh}
              onChange={setAutoRefresh}
              seconds={AUTO_REFRESH_SECONDS}
            />
          )}
          <Button variant="outline" disabled={loading} onClick={refresh}>
            <RefreshCw
              aria-hidden="true"
              className={`mr-2 size-4 ${loading ? 'motion-safe:animate-spin' : ''}`}
            />
            Actualizar
          </Button>
        </div>
      </header>

      {/* Indicadores */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Ejecuciones registradas"
          value={counts ? formatNumber(counts.total) : '—'}
          hint="Historial completo"
          icon={Database}
        />
        <KpiCard
          label="En curso"
          value={counts ? formatNumber(counts.active) : '—'}
          hint={counts?.active ? 'Solicitadas, en ejecución o publicando' : 'Ninguna carga activa'}
          icon={Activity}
          tone={counts?.active ? 'running' : 'neutral'}
        />
        <KpiCard
          label="Fallidas"
          value={counts ? formatNumber(counts.failed) : '—'}
          hint={counts?.failed ? 'Revisa sus incidencias' : 'Sin fallos registrados'}
          icon={CircleX}
          tone={counts?.failed ? 'danger' : 'neutral'}
        />
        <KpiCard
          label="Tasa de éxito"
          value={successRate === null ? '—' : `${successRate}%`}
          hint={counts ? `${formatNumber(counts.succeeded)} exitosas de ${formatNumber(finished)} finalizadas` : undefined}
          icon={CircleCheck}
          tone="success"
        >
          {successRate !== null && (
            <div
              role="progressbar"
              aria-label="Tasa de éxito"
              aria-valuenow={successRate}
              aria-valuemin={0}
              aria-valuemax={100}
              className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted"
            >
              <div className="h-full rounded-full bg-success" style={{ width: `${successRate}%` }} />
            </div>
          )}
        </KpiCard>
      </div>

      <DataTable<EtlExecutionSummary>
        {...tableUrlState}
        mode="server"
        pageSizeMode="free"
        caption="Historial de ejecuciones ETL"
        columns={columns}
        data={items}
        getRowId={getRunId}
        totalRows={executions.totalRows}
        loading={loading}
        error={executions.error}
        onRetry={retry}
        search={false}
        quickFilters={quickFilters}
        emptyMessage="No hay ejecuciones para mostrar"
      />
    </section>
  );
}
