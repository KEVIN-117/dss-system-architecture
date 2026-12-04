'use client';

import * as React from 'react';
import {
  Badge,
  Button,
  DataTable,
  MAX_PAGE_SIZE,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  Textarea,
} from '@dss-monorepo/design-system';
import {
  CircleCheck,
  Eye,
  History,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  X,
} from 'lucide-react';

import {
  closeAcademicPeriod,
  createAcademicClosure,
  getAcademicClosure,
  getDwClosureCapabilities,
  queryAcademicClosureEvents,
  queryAcademicClosures,
  reopenAcademicPeriod,
  type AcademicClosure,
  type AcademicClosureEvent,
  type ClosureStatus,
  type DwClosureCapabilities,
} from '../data-access/dw-control';
import type { TableColumn } from '../lib/table-types';
import { useTableUrlState, type TableUrlStateOptions } from '@dss-monorepo/next-table-state';
import { numericFilter, useServerTable } from '../lib/use-server-table';

const STATUSES: ClosureStatus[] = [
  'PENDIENTE',
  'CERRADO',
  'REABIERTO',
  'PROCESADO',
];

type ActionMode = 'close' | 'reopen';

const STATUS_OPTIONS = STATUSES.map((status) => ({ value: status, label: status }));
const QUICK_FILTERS = [{ columnId: 'status', label: 'Estado', options: STATUS_OPTIONS }];
/** Column ids are the BFF names. Gestión and periodo are numbers: anything else is not sent. */
const CLOSURE_QUERY = {
  filters: { gestion: numericFilter('gestion'), periodo: numericFilter('periodo') },
};
/** Same as the BFF policy default (`GET /api/admin/dw/academic-closures`: newest period first). */
const CLOSURE_DEFAULTS: TableUrlStateOptions['defaults'] = {
  sorting: [{ id: 'gestion', desc: true }, { id: 'periodo', desc: true }],
};
/** Same as the BFF policy default of the events (`.../{id}/events`: newest first). */
const EVENT_DEFAULTS: TableUrlStateOptions['defaults'] = { sorting: [{ id: 'occurredAt', desc: true }] };
const EVENT_PREFIX = 'events.';
const getClosureId = (closure: AcademicClosure) => String(closure.closureId);
const getEventId = (event: AcademicClosureEvent) => String(event.eventId);

/**
 * Value for `<input type="datetime-local">`, which is read as local time. `toISOString()` would give UTC and, in
 * La Paz (UTC-4), turn "now" into a closure effective 4 h in the future that Hop refuses to load.
 */
export function toDateTimeLocal(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Same rule as ClosureStatus.canTransitionTo and transition_academic_period_closure: CERRADO or PROCESADO → REABIERTO. */
function canReopen(status: ClosureStatus): boolean {
  return status === 'CERRADO' || status === 'PROCESADO';
}

function formatDate(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : new Intl.DateTimeFormat('es-BO', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(date);
}

function periodLabel(periodo: number): string {
  return `Periodo ${periodo}`;
}

function statusVariant(
  status: ClosureStatus,
): React.ComponentProps<typeof Badge>['variant'] {
  if (status === 'CERRADO' || status === 'PROCESADO') return 'secondary';
  if (status === 'PENDIENTE') return 'outline';
  return 'default';
}

export function AdminAcademicClosuresPage() {
  const [capabilities, setCapabilities] =
    React.useState<DwClosureCapabilities | null>(null);
  const [capabilitiesLoading, setCapabilitiesLoading] = React.useState(true);
  const [capabilitiesError, setCapabilitiesError] = React.useState<
    string | null
  >(null);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [createGestion, setCreateGestion] = React.useState(
    String(new Date().getFullYear()),
  );
  const [createPeriodo, setCreatePeriodo] = React.useState('');
  const [createReason, setCreateReason] = React.useState('');
  const [creating, setCreating] = React.useState(false);
  const [createError, setCreateError] = React.useState<string | null>(null);
  const [action, setAction] = React.useState<{
    mode: ActionMode;
    closure: AcademicClosure;
  } | null>(null);
  const [actionReason, setActionReason] = React.useState('');
  const [effectiveAt, setEffectiveAt] = React.useState('');
  const [acting, setActing] = React.useState(false);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [detail, setDetail] = React.useState<AcademicClosure | null>(null);
  const [eventsVersion, setEventsVersion] = React.useState(0);
  const [detailLoading, setDetailLoading] = React.useState(false);
  const [detailError, setDetailError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const canRead = capabilities?.canReadClosures === true;

  // TBL-104: sorting, filters and paging of both tables run on the server; each table keeps its own URL keys.
  const tableUrlState = useTableUrlState({ defaults: CLOSURE_DEFAULTS, maxPageSize: MAX_PAGE_SIZE });
  const eventsUrlState = useTableUrlState({ prefix: EVENT_PREFIX, defaults: EVENT_DEFAULTS, maxPageSize: MAX_PAGE_SIZE });
  const closures = useServerTable<AcademicClosure>({
    state: tableUrlState.state,
    fetcher: queryAcademicClosures,
    ...CLOSURE_QUERY,
    enabled: canRead,
    fallbackError: 'No se pudieron cargar los cierres.',
  });

  const loadCapabilities = React.useCallback(async (signal?: AbortSignal) => {
    setCapabilitiesLoading(true);
    setCapabilitiesError(null);
    try {
      setCapabilities(await getDwClosureCapabilities(signal));
    } catch (cause) {
      if (signal?.aborted) return;
      setCapabilities(null);
      setCapabilitiesError(
        cause instanceof Error
          ? cause.message
          : 'No se pudieron verificar los permisos.',
      );
    } finally {
      if (!signal?.aborted) setCapabilitiesLoading(false);
    }
  }, []);

  React.useEffect(() => {
    const controller = new AbortController();
    void loadCapabilities(controller.signal);
    return () => controller.abort();
  }, [loadCapabilities]);

  const refresh = () => {
    setNotice(null);
    closures.retry();
  };

  /** Back to the first page of the history, as when it is opened for the first time; the page size stays. */
  const resetEvents = () =>
    eventsUrlState.onStateChange({
      pageIndex: 0,
      pageSize: eventsUrlState.state.pageSize,
      sorting: EVENT_DEFAULTS?.sorting ?? [],
      globalFilter: '',
      columnFilters: [],
      columnVisibility: {},
    });

  /** Reads the closure again; the history table reloads itself when it is mounted again (`eventsVersion`). */
  const loadDetail = async (closure: AcademicClosure) => {
    setDetailLoading(true);
    setDetailError(null);
    try {
      setDetail(await getAcademicClosure(closure.closureId));
    } catch (cause) {
      setDetailError(
        cause instanceof Error
          ? cause.message
          : 'No se pudo cargar el detalle.',
      );
    } finally {
      setDetailLoading(false);
    }
  };

  const openDetail = (closure: AcademicClosure) => {
    resetEvents();
    setDetail(closure);
    setEventsVersion((current) => current + 1);
    void loadDetail(closure);
  };

  const closeDetail = () => {
    setDetail(null);
    setDetailError(null);
    resetEvents();
  };

  const submitCreate = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const gestion = Number(createGestion);
    const periodo = Number(createPeriodo);
    const reason = createReason.trim();
    if (!Number.isInteger(gestion) || gestion < 2000 || gestion > 32767) {
      setCreateError('Ingresa una gestión válida.');
      return;
    }
    if (!Number.isInteger(periodo) || periodo < 1 || periodo > 32767) {
      setCreateError('Selecciona un periodo académico válido.');
      return;
    }
    if (reason.length < 3 || reason.length > 500) {
      setCreateError('El motivo debe tener entre 3 y 500 caracteres.');
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      await createAcademicClosure({ gestion, periodo, reason });
      setCreateOpen(false);
      setCreateReason('');
      setCreatePeriodo('');
      // Show the period just created: filter the table by its gestión, from the first page.
      tableUrlState.onStateChange({
        ...tableUrlState.state,
        pageIndex: 0,
        globalFilter: '',
        columnFilters: [{ id: 'gestion', value: String(gestion) }],
        columnVisibility: {},
      });
      closures.retry();
      setNotice(`Corte ${gestion} · ${periodLabel(periodo)} creado.`);
    } catch (cause) {
      setCreateError(
        cause instanceof Error ? cause.message : 'No se pudo crear el corte.',
      );
    } finally {
      setCreating(false);
    }
  };

  const submitAction = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!action) return;
    const reason = actionReason.trim();
    if (reason.length < 3 || reason.length > 500) {
      setActionError('El motivo debe tener entre 3 y 500 caracteres.');
      return;
    }
    if (action.mode === 'close' && !effectiveAt) {
      setActionError('Indica la fecha y hora efectiva del cierre.');
      return;
    }
    setActing(true);
    setActionError(null);
    try {
      if (action.mode === 'close') {
        await closeAcademicPeriod(action.closure.closureId, {
          effectiveAt: new Date(effectiveAt).toISOString(),
          reason,
        });
      } else {
        await reopenAcademicPeriod(action.closure.closureId, { reason });
      }
      setAction(null);
      setActionReason('');
      setEffectiveAt('');
      setNotice(
        action.mode === 'close'
          ? 'El cierre académico fue autorizado.'
          : 'El cierre académico fue reabierto.',
      );
      closures.retry();
      if (detail?.closureId === action.closure.closureId) {
        setEventsVersion((current) => current + 1);
        await loadDetail(action.closure);
      }
    } catch (cause) {
      setActionError(
        cause instanceof Error
          ? cause.message
          : 'No se pudo actualizar el cierre.',
      );
    } finally {
      setActing(false);
    }
  };

  const startAction = (mode: ActionMode, closure: AcademicClosure) => {
    setAction({ mode, closure });
    setActionReason('');
    setActionError(null);
    setEffectiveAt(toDateTimeLocal(new Date()));
  };

  // The cells call the latest handlers without making the columns change on every render.
  const handlers = React.useRef({ openDetail, startAction });
  React.useEffect(() => {
    handlers.current = { openDetail, startAction };
  });
  const canManage = capabilities?.canManageClosures === true;
  const columns = React.useMemo<TableColumn<AcademicClosure>[]>(
    () => [
      {
        id: 'gestion',
        accessorFn: (closure) => closure.gestion,
        meta: { label: 'Gestión', mobile: 'title', filter: { type: 'number', placeholder: 'Ej. 2026' } },
        cell: ({ row }) => (
          <>
            <span className="block font-medium">{row.original.gestion}</span>
            <span className="text-xs text-muted-foreground">Corte #{row.original.closureId}</span>
          </>
        ),
      },
      {
        id: 'periodo',
        accessorFn: (closure) => closure.periodo,
        meta: { label: 'Periodo', mobile: 'meta', filter: { type: 'number', placeholder: 'Ej. 1' } },
        cell: ({ row }) => periodLabel(row.original.periodo),
      },
      {
        id: 'status',
        accessorFn: (closure) => closure.status,
        meta: { label: 'Estado', mobile: 'badge', filter: { type: 'select', options: STATUS_OPTIONS } },
        cell: ({ row }) => <Badge variant={statusVariant(row.original.status)}>{row.original.status}</Badge>,
      },
      {
        id: 'effectiveAt',
        accessorFn: (closure) => closure.effectiveAt ?? '',
        meta: { label: 'Fecha efectiva', mobile: 'meta' },
        cell: ({ row }) => formatDate(row.original.effectiveAt),
      },
      {
        id: 'authorizedBySubject',
        accessorFn: (closure) => closure.authorizedBySubject ?? '',
        enableSorting: false,
        meta: { label: 'Autorizado por', mobile: 'meta' },
        cell: ({ row }) => (
          <span className="block max-w-48 truncate" title={row.original.authorizedBySubject ?? undefined}>
            {row.original.authorizedBySubject ?? '—'}
          </span>
        ),
      },
      {
        id: 'updatedAt',
        accessorFn: (closure) => closure.updatedAt,
        meta: { label: 'Actualizado', mobile: 'meta' },
        cell: ({ row }) => formatDate(row.original.updatedAt),
      },
      {
        id: 'actions',
        header: () => <span className="sr-only">Acciones</span>,
        enableSorting: false,
        meta: { label: 'Acciones', hideable: false, align: 'right', mobile: 'action' },
        cell: ({ row }) => {
          const closure = row.original;
          return (
            <div className="flex justify-end gap-1">
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Ver detalle del corte ${closure.gestion} periodo ${closure.periodo}`}
                onClick={() => handlers.current.openDetail(closure)}
              >
                <Eye aria-hidden="true" className="size-4" />
                <span className="sr-only">Ver detalle</span>
              </Button>
              {canManage &&
                (canReopen(closure.status) ? (
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={`Reabrir corte ${closure.gestion} periodo ${closure.periodo}`}
                    onClick={() => handlers.current.startAction('reopen', closure)}
                  >
                    <RotateCcw aria-hidden="true" className="size-4" />
                    Reabrir
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={`Autorizar cierre ${closure.gestion} periodo ${closure.periodo}`}
                    onClick={() => handlers.current.startAction('close', closure)}
                  >
                    <ShieldCheck aria-hidden="true" className="size-4" />
                    Cerrar
                  </Button>
                ))}
              {!canManage && closure.status === 'PROCESADO' && (
                <span className="pr-2 text-xs text-muted-foreground">Informativo</span>
              )}
            </div>
          );
        },
      },
    ],
    [canManage],
  );

  if (capabilitiesLoading) {
    return (
      <p
        className="py-12 text-center text-sm text-muted-foreground"
        role="status"
      >
        Verificando permisos de cierres…
      </p>
    );
  }
  if (capabilitiesError) {
    return (
      <section
        className="mx-auto max-w-3xl space-y-4"
        aria-labelledby="closures-title"
      >
        <h1 id="closures-title" className="text-2xl font-semibold">
          Cierres académicos
        </h1>
        <div
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
        >
          No se pudieron verificar tus permisos: {capabilitiesError}
        </div>
        <Button variant="outline" onClick={() => void loadCapabilities()}>
          <RefreshCw aria-hidden="true" className="size-4" />
          Reintentar
        </Button>
      </section>
    );
  }
  if (!capabilities?.canReadClosures) {
    return (
      <section
        className="mx-auto max-w-3xl space-y-3"
        aria-labelledby="closures-title"
      >
        <h1 id="closures-title" className="text-2xl font-semibold">
          Cierres académicos
        </h1>
        <div
          className="rounded-lg border border-border bg-card p-5"
          role="status"
        >
          <p className="font-medium">
            No tienes permiso para consultar cierres académicos.
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            Solicita el permiso dw:closure:read a un administrador del portal.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-6" aria-labelledby="closures-title">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-sm font-medium text-muted-foreground">
            Administración · Data Warehouse
          </p>
          <h1
            id="closures-title"
            className="text-2xl font-semibold tracking-tight"
          >
            Cierres académicos
          </h1>
          <p className="max-w-2xl text-sm text-muted-foreground">
            Gestiona cortes del calendario académico y consulta quién autorizó
            cada transición.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={refresh} disabled={closures.loading}>
            <RefreshCw
              aria-hidden="true"
              className={`size-4 ${closures.loading ? 'animate-spin' : ''}`}
            />
            Actualizar
          </Button>
          {capabilities.canManageClosures && (
            <Button
              onClick={() => {
                setCreateError(null);
                setCreateOpen(true);
              }}
            >
              <Plus aria-hidden="true" className="size-4" />
              Crear corte
            </Button>
          )}
        </div>
      </header>

      {notice && (
        <div
          className="flex items-start justify-between gap-3 rounded-lg border border-border bg-muted/30 px-4 py-3 text-sm"
          role="status"
        >
          <span className="flex items-center gap-2">
            <CircleCheck aria-hidden="true" className="size-4 text-primary" />
            {notice}
          </span>
          <button
            type="button"
            aria-label="Cerrar aviso"
            className="rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => setNotice(null)}
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        </div>
      )}

      <DataTable<AcademicClosure>
        {...tableUrlState}
        mode="server"
        pageSizeMode="free"
        caption="Calendario de cierres"
        columns={columns}
        data={closures.rows}
        getRowId={getClosureId}
        totalRows={closures.totalRows}
        loading={closures.loading}
        error={closures.error}
        onRetry={closures.retry}
        search={false}
        quickFilters={QUICK_FILTERS}
        emptyMessage="Aún no hay cortes académicos"
      />

      <Sheet
        open={detail !== null}
        onOpenChange={(open) => {
          if (!open) closeDetail();
        }}
      >
        <SheetContent
          side="right"
          showCloseButton
          className="w-full overflow-y-auto sm:max-w-xl"
        >
          <SheetHeader className="border-b border-border px-6 pt-6">
            <SheetTitle>Detalle del cierre</SheetTitle>
            <SheetDescription>
              {detail
                ? `${detail.gestion} · ${periodLabel(detail.periodo)} · Corte #${detail.closureId}`
                : 'Detalle e historial de auditoría.'}
            </SheetDescription>
          </SheetHeader>
          {detail && (
            <div className="space-y-6 px-6 pb-4">
              {detailLoading && (
                <p className="text-sm text-muted-foreground" role="status">
                  Cargando detalle e historial…
                </p>
              )}
              {detailError && (
                <p
                  role="alert"
                  className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
                >
                  {detailError}
                </p>
              )}
              {!detailError && (
                <>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-4 rounded-lg border border-border bg-muted/20 p-4 text-sm">
                    <div>
                      <dt className="text-muted-foreground">Estado actual</dt>
                      <dd className="mt-1">
                        <Badge variant={statusVariant(detail.status)}>
                          {detail.status}
                        </Badge>
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Versión</dt>
                      <dd className="mt-1 font-medium">{detail.version}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Fecha efectiva</dt>
                      <dd className="mt-1 font-medium">
                        {formatDate(detail.effectiveAt)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Procesado</dt>
                      <dd className="mt-1 font-medium">
                        {formatDate(detail.processedAt)}
                      </dd>
                    </div>
                    <div className="col-span-2">
                      <dt className="text-muted-foreground">
                        Motivo de creación
                      </dt>
                      <dd className="mt-1 whitespace-pre-wrap">
                        {detail.closureReason || '—'}
                      </dd>
                    </div>
                    <div className="col-span-2">
                      <dt className="text-muted-foreground">Creado por</dt>
                      <dd className="mt-1 break-all font-medium">
                        {detail.createdBySubject}
                      </dd>
                    </div>
                    <div className="col-span-2">
                      <dt className="text-muted-foreground">Autorizado por</dt>
                      <dd className="mt-1 break-all font-medium">
                        {detail.authorizedBySubject ?? '—'}
                      </dd>
                    </div>
                    {detail.processedRunId && (
                      <div className="col-span-2">
                        <dt className="text-muted-foreground">Ejecución ETL</dt>
                        <dd className="mt-1 break-all font-medium">
                          {detail.processedRunId}
                        </dd>
                      </div>
                    )}
                  </dl>
                  <ClosureHistory
                    key={`${detail.closureId}-${eventsVersion}`}
                    closureId={detail.closureId}
                    tableUrlState={eventsUrlState}
                  />
                  {capabilities.canManageClosures && (
                    <div className="flex flex-wrap gap-2 border-t border-border pt-4">
                      {canReopen(detail.status) ? (
                        <Button
                          variant="outline"
                          onClick={() => startAction('reopen', detail)}
                        >
                          <RotateCcw aria-hidden="true" className="size-4" />
                          Reabrir cierre
                        </Button>
                      ) : (
                        <Button
                          variant="outline"
                          onClick={() => startAction('close', detail)}
                        >
                          <ShieldCheck aria-hidden="true" className="size-4" />
                          Autorizar cierre
                        </Button>
                      )}
                    </div>
                  )}
                  {detail.status === 'PROCESADO' && (
                    <p className="flex items-center gap-2 rounded-md bg-muted/30 p-3 text-sm text-muted-foreground">
                      <CircleCheck aria-hidden="true" className="size-4" />
                      {capabilities.canManageClosures
                        ? 'El corte ya se cargó en el DW. Para reprocesarlo, reábrelo y vuelve a cerrarlo.'
                        : 'El corte fue procesado y se muestra únicamente como referencia.'}
                    </p>
                  )}
                </>
              )}
            </div>
          )}
          <SheetFooter className="border-t border-border px-6 pb-6">
            <Button variant="outline" onClick={closeDetail}>
              Cerrar detalle
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>

      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          if (!creating) setCreateOpen(open);
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Crear corte académico</DialogTitle>
            <DialogDescription>
              Registra el periodo y el motivo. El nuevo corte iniciará en estado
              PENDIENTE.
            </DialogDescription>
          </DialogHeader>
          <form
            id="create-academic-closure"
            onSubmit={(event) => void submitCreate(event)}
            className="space-y-4"
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="create-closure-gestion"
                  className="text-sm font-medium"
                >
                  Gestión <span aria-hidden="true">*</span>
                </label>
                <Input
                  id="create-closure-gestion"
                  required
                  type="number"
                  min="2000"
                  max="32767"
                  value={createGestion}
                  onChange={(event) => setCreateGestion(event.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor="create-closure-period"
                  className="text-sm font-medium"
                >
                  Periodo <span aria-hidden="true">*</span>
                </label>
                <Input
                  id="create-closure-period"
                  required
                  type="number"
                  min="1"
                  max="32767"
                  value={createPeriodo}
                  onChange={(event) => setCreatePeriodo(event.target.value)}
                  placeholder="Ej. 1"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <label
                htmlFor="create-closure-reason"
                className="text-sm font-medium"
              >
                Motivo de creación <span aria-hidden="true">*</span>
              </label>
              <Textarea
                id="create-closure-reason"
                required
                minLength={3}
                maxLength={500}
                rows={4}
                value={createReason}
                onChange={(event) => setCreateReason(event.target.value)}
                placeholder="Describe por qué se registra este corte."
              />
              <p className="text-xs text-muted-foreground">
                {createReason.trim().length}/500 caracteres
              </p>
            </div>
            {createError && (
              <p
                role="alert"
                className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
              >
                {createError}
              </p>
            )}
          </form>
          <DialogFooter>
            <Button
              variant="outline"
              type="button"
              disabled={creating}
              onClick={() => setCreateOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              form="create-academic-closure"
              loading={creating}
            >
              Crear corte
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={action !== null}
        onOpenChange={(open) => {
          if (!open && !acting) setAction(null);
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {action?.mode === 'close'
                ? 'Autorizar cierre académico'
                : 'Reabrir cierre académico'}
            </DialogTitle>
            <DialogDescription>
              {action
                ? `${action.closure.gestion} · ${periodLabel(action.closure.periodo)} · Corte #${action.closure.closureId}`
                : 'Confirma el cambio de estado.'}{' '}
              Indica un motivo para dejar constancia en el historial de
              auditoría.
            </DialogDescription>
          </DialogHeader>
          {action?.mode === 'reopen' &&
            action.closure.status === 'PROCESADO' && (
              <p className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
                Este corte ya se cargó en el DW. Reabrirlo no borra lo
                publicado: los datos actuales se mantienen hasta que vuelvas a
                cerrarlo y se ejecute el reproceso desde el Panel ETL.
              </p>
            )}
          {action?.mode === 'close' && (
            <div className="space-y-1.5">
              <label
                htmlFor="closure-effective-at"
                className="text-sm font-medium"
              >
                Fecha efectiva <span aria-hidden="true">*</span>
              </label>
              <Input
                id="closure-effective-at"
                type="datetime-local"
                required
                value={effectiveAt}
                onChange={(event) => setEffectiveAt(event.target.value)}
                aria-describedby="closure-effective-at-hint"
              />
              <p
                id="closure-effective-at-hint"
                className={
                  effectiveAt && new Date(effectiveAt).getTime() > Date.now()
                    ? 'text-xs text-amber-700 dark:text-amber-400'
                    : 'text-xs text-muted-foreground'
                }
              >
                {effectiveAt && new Date(effectiveAt).getTime() > Date.now()
                  ? 'La fecha está en el futuro: el periodo no se podrá cargar en el DW hasta esa hora.'
                  : 'Hora local de tu equipo. El periodo se puede cargar en el DW desde esta fecha.'}
              </p>
            </div>
          )}
          <form
            id="closure-action-form"
            onSubmit={(event) => void submitAction(event)}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <label
                htmlFor="closure-action-reason"
                className="text-sm font-medium"
              >
                Motivo <span aria-hidden="true">*</span>
              </label>
              <Textarea
                id="closure-action-reason"
                required
                minLength={3}
                maxLength={500}
                rows={4}
                value={actionReason}
                onChange={(event) => setActionReason(event.target.value)}
                placeholder={
                  action?.mode === 'close'
                    ? 'Motivo de la autorización del cierre.'
                    : 'Motivo para reabrir este cierre.'
                }
              />
              <p className="text-xs text-muted-foreground">
                {actionReason.trim().length}/500 caracteres
              </p>
            </div>
            {actionError && (
              <p
                role="alert"
                className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
              >
                {actionError}
              </p>
            )}
          </form>
          <DialogFooter>
            <Button
              variant="outline"
              type="button"
              disabled={acting}
              onClick={() => setAction(null)}
            >
              Cancelar
            </Button>
            <Button type="submit" form="closure-action-form" loading={acting}>
              {action?.mode === 'close'
                ? 'Confirmar cierre'
                : 'Confirmar reapertura'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

type EventsUrlState = ReturnType<typeof useTableUrlState>;

const EVENT_COLUMNS: TableColumn<AcademicClosureEvent>[] = [
  {
    id: 'occurredAt',
    accessorFn: (entry) => entry.occurredAt,
    meta: { label: 'Fecha', mobile: 'title' },
    cell: ({ row }) => <span className="whitespace-nowrap text-xs">{formatDate(row.original.occurredAt)}</span>,
  },
  {
    id: 'fromStatus',
    accessorFn: (entry) => entry.fromStatus ?? '',
    meta: { label: 'Desde', mobile: 'meta' },
    cell: ({ row }) => <Badge variant="outline">{row.original.fromStatus ?? 'INICIO'}</Badge>,
  },
  {
    id: 'toStatus',
    accessorFn: (entry) => entry.toStatus,
    meta: { label: 'Hacia', mobile: 'badge' },
    cell: ({ row }) => <Badge variant={statusVariant(row.original.toStatus)}>{row.original.toStatus}</Badge>,
  },
  {
    id: 'actorSubject',
    accessorFn: (entry) => entry.actorSubject,
    meta: { label: 'Actor', mobile: 'meta' },
    cell: ({ row }) => <span className="break-all text-xs">{row.original.actorSubject}</span>,
  },
  {
    id: 'reason',
    accessorFn: (entry) => entry.reason,
    enableSorting: false,
    meta: { label: 'Motivo', mobile: 'meta' },
    cell: ({ row }) => (
      <span className="block min-w-40 text-sm">
        {row.original.reason}
        {row.original.runId && (
          <span className="mt-1 block break-all text-xs text-muted-foreground">Ejecución: {row.original.runId}</span>
        )}
      </span>
    ),
  },
];

/** Audit history of one closure (server mode, `events.*` keys in the URL); mounted again to reload it. */
function ClosureHistory({ closureId, tableUrlState }: { closureId: number; tableUrlState: EventsUrlState }) {
  const events = useServerTable<AcademicClosureEvent>({
    state: tableUrlState.state,
    fetcher: (query, signal) => queryAcademicClosureEvents(closureId, query, signal),
    fallbackError: 'No se pudo cargar el historial.',
  });
  return (
    <section aria-labelledby="closure-history-title" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 id="closure-history-title" className="flex items-center gap-2 font-medium">
          <History aria-hidden="true" className="size-4" />
          Historial de auditoría
        </h2>
        <span className="text-xs text-muted-foreground">{events.totalRows} eventos</span>
      </div>
      <DataTable<AcademicClosureEvent>
        {...tableUrlState}
        mode="server"
        pageSizeMode="free"
        caption="Eventos del cierre"
        columns={EVENT_COLUMNS}
        data={events.rows}
        getRowId={getEventId}
        totalRows={events.totalRows}
        loading={events.loading}
        error={events.error}
        onRetry={events.retry}
        search={false}
        showColumnFilters={false}
        emptyMessage="Aún no hay eventos registrados."
      />
    </section>
  );
}
