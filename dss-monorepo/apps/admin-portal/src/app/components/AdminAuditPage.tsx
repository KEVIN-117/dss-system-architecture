'use client';

import * as React from 'react';
import {
  Badge,
  Button,
  DataTable,
  MAX_PAGE_SIZE,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  type DataTableState,
} from '@dss-monorepo/design-system';
import { FileSearch, RefreshCw } from 'lucide-react';
import { useHasPermission } from '@dss-monorepo/rbac';
import { downloadCsvExport } from '../data-access/csv-export';
import {
  AUDIT_ACTIONS,
  OUTCOMES,
  TARGET_TYPES,
  auditDiff,
  auditExportUrl,
  listAudit,
  type AuditEntry,
  type AuditOutcome,
} from '../data-access/iam-audit';
import type { TableColumn } from '../lib/table-types';
import { useTableUrlState } from '@dss-monorepo/next-table-state';
import { buildListQuery, dayRangeFilter, useServerTable, type ListQueryOptions } from '../lib/use-server-table';

/** Same as the BFF policy default (`GET /api/admin/iam/audit`: newest first). */
const AUDIT_DEFAULTS = { sorting: [{ id: 'occurredAt', desc: true }] };
/** Column ids are the BFF names; only the date range needs translating (`from`/`to` as instants). */
const AUDIT_QUERY: ListQueryOptions = { filters: { occurredAt: dayRangeFilter('from', 'to') } };
const ACTION_OPTIONS = Object.entries(AUDIT_ACTIONS).map(([value, label]) => ({ value, label }));
const TARGET_TYPE_OPTIONS = Object.entries(TARGET_TYPES).map(([value, label]) => ({ value, label }));
const OUTCOME_OPTIONS = Object.entries(OUTCOMES).map(([value, label]) => ({ value, label }));
const QUICK_FILTERS = [{ columnId: 'outcome', label: 'Resultado', options: OUTCOME_OPTIONS }];
const getEntryId = (entry: AuditEntry) => entry.id;

const formatDate = (value: string | null | undefined) =>
  value ? new Date(value).toLocaleString('es-BO', { dateStyle: 'short', timeStyle: 'medium' }) : '—';

const actorName = (entry: AuditEntry) => entry.actor?.username || entry.actor?.keycloakId || 'Sistema';

const actionLabel = (action: string) => AUDIT_ACTIONS[action] ?? action;

function OutcomeBadge({ outcome }: { outcome: AuditOutcome }) {
  const tone = outcome === 'FAILURE' ? 'text-destructive' : outcome === 'PENDING' ? 'text-amber-700 dark:text-amber-400' : '';
  return <Badge variant={outcome === 'SUCCESS' ? 'secondary' : 'outline'} className={tone}>{OUTCOMES[outcome] ?? outcome}</Badge>;
}

/**
 * Administrative audit (IAM-018): who changed what in IAM, when and with what result. Read-only; the
 * detail shows the state before and after each change, with secrets already redacted by auth-service.
 * TBL-104: sorting, filters, search and paging run on the server and live in the URL.
 */
export function AdminAuditPage() {
  const [selected, setSelected] = React.useState<AuditEntry | null>(null);
  const canExport = useHasPermission('iam:audit:export');
  const [exportError, setExportError] = React.useState<string | null>(null);

  const tableUrlState = useTableUrlState({ defaults: AUDIT_DEFAULTS, maxPageSize: MAX_PAGE_SIZE });
  const { rows, totalRows, loading, error, retry } = useServerTable<AuditEntry>({
    state: tableUrlState.state,
    fetcher: listAudit,
    ...AUDIT_QUERY,
    fallbackError: 'No se pudo cargar la auditoría.',
  });

  // TBL-103.4: the server exports every row matching the search, filters and order of the table, not just this page.
  const exportAudit = async (state: DataTableState) => {
    setExportError(null);
    try {
      await downloadCsvExport(auditExportUrl(buildListQuery(state, AUDIT_QUERY)), 'auditoria.csv');
    } catch (cause) {
      setExportError(cause instanceof Error ? cause.message : 'No se pudo exportar el CSV.');
    }
  };

  const columns = React.useMemo<TableColumn<AuditEntry>[]>(
    () => [
      {
        id: 'occurredAt',
        accessorFn: (entry) => entry.occurredAt,
        meta: { label: 'Fecha', mobile: 'title', filter: { type: 'date-range' } },
        cell: ({ row }) => <span className="whitespace-nowrap text-sm">{formatDate(row.original.occurredAt)}</span>,
      },
      {
        id: 'actor',
        accessorFn: actorName,
        meta: { label: 'Actor', mobile: 'meta', filter: { type: 'text', placeholder: 'Usuario exacto' } },
        cell: ({ row }) => <span className="font-mono text-xs">{actorName(row.original)}</span>,
      },
      {
        id: 'action',
        accessorFn: (entry) => entry.action,
        meta: { label: 'Acción', mobile: 'meta', filter: { type: 'select', options: ACTION_OPTIONS } },
        cell: ({ row }) => <span className="text-sm">{actionLabel(row.original.action)}</span>,
      },
      {
        id: 'targetType',
        accessorFn: (entry) => entry.targetType,
        enableSorting: false,
        meta: { label: 'Tipo de objetivo', mobile: 'meta', filter: { type: 'select', options: TARGET_TYPE_OPTIONS } },
        cell: ({ row }) => (
          <span className="text-sm text-muted-foreground">{TARGET_TYPES[row.original.targetType] ?? row.original.targetType}</span>
        ),
      },
      {
        id: 'targetId',
        accessorFn: (entry) => entry.targetId ?? '',
        enableSorting: false,
        meta: { label: 'Objetivo', mobile: 'meta', filter: { type: 'text', placeholder: 'Id o nombre exacto' } },
        cell: ({ row }) => <span className="font-mono text-xs">{row.original.targetId ?? '—'}</span>,
      },
      {
        id: 'outcome',
        accessorFn: (entry) => entry.outcome,
        meta: { label: 'Resultado', mobile: 'badge', filter: { type: 'select', options: OUTCOME_OPTIONS } },
        cell: ({ row }) => <OutcomeBadge outcome={row.original.outcome} />,
      },
      {
        id: 'detail',
        header: () => <span className="sr-only">Detalle</span>,
        enableSorting: false,
        meta: { label: 'Detalle', hideable: false, align: 'right', mobile: 'action' },
        cell: ({ row }) => (
          <div className="flex justify-end">
            <Button
              variant="ghost"
              size="sm"
              aria-label={`Ver detalle: ${actionLabel(row.original.action)} ${row.original.targetId ?? ''}`.trim()}
              onClick={() => setSelected(row.original)}
            >
              <FileSearch aria-hidden="true" className="size-4" />
            </Button>
          </div>
        ),
      },
    ],
    [],
  );

  return (
    <section className="space-y-6" aria-labelledby="admin-audit-title">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-sm font-medium text-muted-foreground">Administración · servicio de autenticación</p>
          <h1 id="admin-audit-title" className="text-2xl font-semibold tracking-tight">Auditoría</h1>
          <p className="max-w-2xl text-sm text-muted-foreground">
            Cambios administrativos sobre usuarios, roles, permisos y aplicaciones, del más reciente al más antiguo.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={retry} disabled={loading}>
            <RefreshCw aria-hidden="true" className="size-4" />
            Actualizar
          </Button>
        </div>
      </header>

      {exportError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          <p>{exportError}</p>
          <Button variant="ghost" size="sm" onClick={() => setExportError(null)}>Cerrar aviso</Button>
        </div>
      )}

      <DataTable<AuditEntry>
        {...tableUrlState}
        mode="server"
        pageSizeMode="free"
        caption="Registros de auditoría"
        columns={columns}
        data={rows}
        getRowId={getEntryId}
        totalRows={totalRows}
        loading={loading}
        error={error}
        onRetry={retry}
        search={{ placeholder: 'Buscar en la auditoría' }}
        quickFilters={QUICK_FILTERS}
        exportCsv={
          canExport
            ? { filename: 'auditoria', onServerExport: (state) => exportAudit(state) }
            : false
        }
        emptyMessage="No hay registros que coincidan con estos filtros."
      />

      <AuditDetailSheet entry={selected} onClose={() => setSelected(null)} />
    </section>
  );
}

function renderValue(value: unknown) {
  if (value === undefined) return <span className="text-muted-foreground">—</span>;
  if (value === null) return <span className="text-muted-foreground">null</span>;
  if (typeof value === 'object') {
    return <pre className="whitespace-pre-wrap break-all font-mono text-xs">{JSON.stringify(value, null, 2)}</pre>;
  }
  return <span className="break-all font-mono text-xs">{String(value)}</span>;
}

function AuditDetailSheet({ entry, onClose }: { entry: AuditEntry | null; onClose: () => void }) {
  const rows = entry ? auditDiff(entry.before, entry.after) : [];
  return (
    <Sheet open={entry !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-2xl">
        <SheetHeader className="border-b border-border px-6 pt-6">
          <SheetTitle>Detalle de auditoría</SheetTitle>
          <SheetDescription>{entry ? `${actionLabel(entry.action)} · ${entry.action}` : ''}</SheetDescription>
        </SheetHeader>
        {entry && (
          <div className="space-y-6 px-6 py-4">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-muted-foreground">Fecha</dt>
              <dd>{formatDate(entry.occurredAt)}</dd>
              <dt className="text-muted-foreground">Completado</dt>
              <dd>{formatDate(entry.completedAt)}</dd>
              <dt className="text-muted-foreground">Actor</dt>
              <dd className="font-mono text-xs">
                {actorName(entry)}
                {entry.actor?.ipAddress && <span className="text-muted-foreground"> · {entry.actor.ipAddress}</span>}
              </dd>
              <dt className="text-muted-foreground">Objetivo</dt>
              <dd>
                {TARGET_TYPES[entry.targetType] ?? entry.targetType}{' '}
                <span className="font-mono text-xs">{entry.targetId ?? '—'}</span>
              </dd>
              <dt className="text-muted-foreground">Resultado</dt>
              <dd><OutcomeBadge outcome={entry.outcome} /></dd>
              {entry.failureReason && (
                <>
                  <dt className="text-muted-foreground">Motivo</dt>
                  <dd className="text-destructive">{entry.failureReason}</dd>
                </>
              )}
            </dl>

            <section aria-labelledby="audit-diff-title" className="space-y-2">
              <h3 id="audit-diff-title" className="text-sm font-semibold">Antes y después</h3>
              {rows.length === 0 ? (
                <p className="text-sm text-muted-foreground">Esta operación no registró estado.</p>
              ) : (
                <Table aria-label="Cambios registrados">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Campo</TableHead>
                      <TableHead>Antes</TableHead>
                      <TableHead>Después</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((row) => (
                      <TableRow key={row.key} data-changed={row.changed} className={row.changed ? 'bg-amber-500/10' : ''}>
                        <TableCell className="align-top font-mono text-xs">
                          {row.key}
                          {row.changed && <span className="sr-only"> (cambió)</span>}
                        </TableCell>
                        <TableCell className="align-top">{renderValue(row.before)}</TableCell>
                        <TableCell className="align-top">{renderValue(row.after)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </section>
          </div>
        )}
        <SheetFooter className="border-t border-border px-6 pb-6">
          <Button variant="outline" onClick={onClose}>Cerrar</Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
