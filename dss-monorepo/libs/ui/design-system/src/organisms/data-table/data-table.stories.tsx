import * as React from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ColumnDef } from '@tanstack/react-table';
import { FileSearch } from 'lucide-react';
import { Badge } from '../../atoms/badge';
import { Button } from '../../atoms/button';
import { DataTable } from './data-table';
import { HighlightText } from './highlight';
import { normalizeText } from './filters';
import type { DataTableClientProps, DataTableDateRange, DataTableState } from './types';

/* -------------------------------------------------------------------------- */
/* Sample data: 137 audit entries from a seeded generator (always the same).  */
/* -------------------------------------------------------------------------- */

interface AuditEntry {
  id: string;
  at: Date;
  actor: string | null;
  action: string;
  type: 'USER' | 'ROLE' | 'PERMISSION' | 'CLIENT';
  target: string | null;
  outcome: 'SUCCESS' | 'FAILURE' | 'PENDING';
}

const ACTIONS: Record<string, string> = {
  USER_CREATED: 'Usuario creado',
  USER_UPDATED: 'Usuario actualizado',
  USER_ROLES_REPLACED: 'Roles de usuario reemplazados',
  USER_TEMPORARY_PASSWORD_SET: 'Contraseña temporal generada',
  USERS_RESYNCED: 'Usuarios resincronizados',
  ROLE_CREATED: 'Rol creado',
  ROLE_UPDATED: 'Rol actualizado',
  ROLE_PERMISSIONS_REPLACED: 'Permisos de rol reemplazados',
  PERMISSION_CREATED: 'Permiso creado',
  CLIENT_UPDATED: 'Aplicación actualizada',
  CLIENT_SECRET_ROTATED: 'Secreto rotado',
};
const TYPES = { USER: 'Usuario', ROLE: 'Rol', PERMISSION: 'Permiso', CLIENT: 'Aplicación' };
const OUTCOMES = { SUCCESS: 'Correcto', FAILURE: 'Fallido', PENDING: 'Pendiente' };
const TARGETS = {
  USER: ['m.quispe', 'j.mamani', 'r.flores', 'a.choque', 'l.condori', 'd.vargas'],
  ROLE: ['DECANO', 'DIRECTOR_CARRERA', 'VICERRECTOR', 'RECTOR', 'ANALISTA_DW'],
  PERMISSION: ['olap:read', 'olap:write', 'prediction:train', 'dw:etl:run'],
  CLIENT: ['rector-dashboard', 'admin-portal', 'olap-workspace', 'bff'],
};
const ACTORS = ['admin.dss', 'm.quispe', 'soporte.ti', 'r.flores'];

function buildEntries(): AuditEntry[] {
  let seed = 20261130;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pick = <T,>(list: T[]): T => list[Math.floor(rnd() * list.length)];
  const keys = Object.keys(ACTIONS);
  let time = Date.UTC(2026, 10, 30, 21, 40);
  return Array.from({ length: 137 }, (_, i) => {
    time -= Math.floor(rnd() * 5.2 * 3600e3) + 60e3;
    const action = pick(keys);
    const type = action.startsWith('USER')
      ? 'USER'
      : action.startsWith('ROLE')
        ? 'ROLE'
        : action.startsWith('PERM')
          ? 'PERMISSION'
          : 'CLIENT';
    const r = rnd();
    const system = action === 'USERS_RESYNCED';
    return {
      id: `a${1000 + i}`,
      at: new Date(time),
      actor: system ? null : pick(ACTORS),
      action,
      type,
      target: system ? null : pick(TARGETS[type]),
      outcome: r < 0.08 ? 'FAILURE' : r < 0.13 ? 'PENDING' : 'SUCCESS',
    } satisfies AuditEntry;
  });
}

const ENTRIES = buildEntries();
const fmt = (d: Date) => d.toLocaleString('es-BO', { dateStyle: 'short', timeStyle: 'short' });
const actorName = (e: AuditEntry) => e.actor ?? 'Sistema';

const TONE = {
  SUCCESS: { variant: 'secondary', className: '' },
  FAILURE: { variant: 'outline', className: 'border-destructive/45 text-destructive' },
  PENDING: { variant: 'outline', className: 'border-warning/45 text-warning' },
} as const;

const columns: ColumnDef<AuditEntry>[] = [
  {
    id: 'at',
    accessorFn: (e) => e.at,
    meta: { label: 'Fecha', filter: { type: 'date-range' }, mobile: 'meta', csv: (e) => e.at.toISOString() },
    cell: ({ row }) => <span className="whitespace-nowrap tabular-nums">{fmt(row.original.at)}</span>,
  },
  {
    id: 'actor',
    accessorFn: actorName,
    meta: { label: 'Actor', filter: { type: 'text', placeholder: 'Filtrar actor' }, mobile: 'meta' },
    cell: ({ row }) => (
      <span className="font-mono text-[13px]">
        <HighlightText text={actorName(row.original)} columnId="actor" />
      </span>
    ),
  },
  {
    id: 'action',
    accessorFn: (e) => ACTIONS[e.action],
    meta: {
      label: 'Acción',
      mobile: 'title',
      filter: {
        type: 'select',
        options: Object.values(ACTIONS).map((label) => ({ value: label, label })),
      },
    },
    cell: ({ row }) => <HighlightText text={ACTIONS[row.original.action]} />,
  },
  {
    id: 'target',
    accessorFn: (e) => e.target ?? '',
    enableSorting: false,
    meta: { label: 'Objetivo', filter: { type: 'text', placeholder: 'Filtrar objetivo' }, mobile: 'meta' },
    cell: ({ row }) => (
      <span className="flex flex-col">
        <span className="text-xs text-muted-foreground">{TYPES[row.original.type]}</span>
        <span className="font-mono text-[13px]">
          {row.original.target ? <HighlightText text={row.original.target} columnId="target" /> : '—'}
        </span>
      </span>
    ),
  },
  {
    id: 'outcome',
    accessorFn: (e) => e.outcome,
    meta: {
      label: 'Resultado',
      mobile: 'badge',
      filter: { type: 'select', options: Object.entries(OUTCOMES).map(([value, label]) => ({ value, label })) },
      csv: (e) => OUTCOMES[e.outcome],
    },
    cell: ({ row }) => {
      const tone = TONE[row.original.outcome];
      return (
        <Badge variant={tone.variant} className={tone.className}>
          {OUTCOMES[row.original.outcome]}
        </Badge>
      );
    },
  },
  {
    id: 'detail',
    header: () => <span className="sr-only">Detalle</span>,
    meta: { label: 'Detalle', hideable: false, csv: false, align: 'right', mobile: 'action' },
    cell: ({ row }) => (
      <Button
        type="button"
        variant="ghost"
        size="icon-lg"
        aria-label={`Ver detalle: ${ACTIONS[row.original.action]} ${row.original.target ?? ''}`.trim()}
      >
        <FileSearch aria-hidden="true" />
      </Button>
    ),
  },
];

const getRowId = (e: AuditEntry) => e.id;
const defaultState = { sorting: [{ id: 'at', desc: true }] };
const quickFilters = [
  {
    columnId: 'outcome',
    label: 'Resultado',
    options: Object.entries(OUTCOMES).map(([value, label]) => ({ value, label })),
  },
];

/* -------------------------------------------------------------------------- */
/* Server simulation: filters, sorts and pages after a 300 ms "network" wait. */
/* -------------------------------------------------------------------------- */

function queryEntries(s: DataTableState) {
  const q = normalizeText(s.globalFilter.trim());
  let rows = ENTRIES.filter((e) => {
    if (q && ![actorName(e), ACTIONS[e.action], e.target ?? ''].some((v) => normalizeText(v).includes(q))) {
      return false;
    }
    return s.columnFilters.every(({ id, value }) => {
      if (id === 'at') {
        const { from, to } = value as DataTableDateRange;
        const day = 86400e3;
        if (from && e.at.getTime() < new Date(`${from}T00:00`).getTime()) return false;
        if (to && e.at.getTime() >= new Date(`${to}T00:00`).getTime() + day) return false;
        return true;
      }
      if (id === 'actor') return normalizeText(actorName(e)).includes(normalizeText(value));
      if (id === 'target') return normalizeText(e.target).includes(normalizeText(value));
      if (id === 'action') return ACTIONS[e.action] === value;
      if (id === 'outcome') return e.outcome === value;
      return true;
    });
  });
  const sort = s.sorting[0];
  if (sort) {
    const get = (e: AuditEntry) =>
      sort.id === 'at' ? e.at.getTime() : sort.id === 'actor' ? actorName(e) : sort.id === 'action' ? ACTIONS[e.action] : e.outcome;
    rows = [...rows].sort((a, b) => (get(a) < get(b) ? -1 : get(a) > get(b) ? 1 : 0) * (sort.desc ? -1 : 1));
  }
  return { total: rows.length, items: rows.slice(s.pageIndex * s.pageSize, (s.pageIndex + 1) * s.pageSize) };
}

function ServerDemo() {
  const [state, setState] = React.useState<DataTableState>({
    pageIndex: 0,
    pageSize: 20,
    sorting: defaultState.sorting,
    globalFilter: '',
    columnFilters: [],
    columnVisibility: {},
  });
  const [result, setResult] = React.useState<{ items: AuditEntry[]; total: number }>({ items: [], total: 0 });
  const [loading, setLoading] = React.useState(true);
  const [tries, setTries] = React.useState(0);

  React.useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(() => {
      if (cancelled) return;
      setResult(queryEntries(state));
      setLoading(false);
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [state, tries]);

  return (
    <DataTable<AuditEntry>
      mode="server"
      caption="Registros de auditoría"
      columns={columns}
      data={result.items}
      totalRows={result.total}
      getRowId={getRowId}
      state={state}
      onStateChange={setState}
      loading={loading}
      onRetry={() => setTries((n) => n + 1)}
      search={{ placeholder: 'Buscar por actor, acción u objetivo' }}
      quickFilters={quickFilters}
      exportCsv={{ filename: 'auditoria', onServerExport: () => window.alert('La exportación la hace el servidor.') }}
    />
  );
}

const meta: Meta<DataTableClientProps<AuditEntry>> = {
  title: 'Organisms/DataTable',
  component: DataTable<AuditEntry>,
  parameters: { layout: 'padded' },
  args: {
    caption: 'Registros de auditoría',
    columns,
    data: ENTRIES,
    getRowId,
    defaultState,
    search: { placeholder: 'Buscar por actor, acción u objetivo' },
  },
};

export default meta;
type Story = StoryObj<typeof meta>;

/** Filters, sorts and pages in memory. CSV exports every filtered row. */
export const ClientMode: Story = {
  args: { exportCsv: { filename: 'auditoria' } },
};

/** Each change asks a fake server (300 ms latency); previous rows dim while waiting. */
export const ServerModeSimulated: Story = {
  render: () => <ServerDemo />,
};

/** Free page size that this browser remembers for the table (`pageSizeStorageKey`), also for tables without URL state. */
export const RememberedFreePageSize: Story = {
  args: { pageSizeMode: 'free', maxPageSize: 500, pageSizeStorageKey: 'storybook:audit' },
};

export const WithQuickFilters: Story = {
  args: { quickFilters },
};

export const Loading: Story = {
  args: { loading: true },
};

export const Empty: Story = {
  args: { data: [], emptyMessage: 'Todavía no hay registros de auditoría' },
};

export const Error: Story = {
  args: { data: [], error: 'El servicio de autenticación no respondió.', onRetry: () => undefined },
};

/** Below 640 px each row becomes a card and column filters are hidden. */
export const Mobile: Story = {
  args: { quickFilters },
  globals: { viewport: { value: 'mobile1', isRotated: false } },
};

interface ClosureRow {
  id: string;
  gestion: number;
  periodo: number;
  estudiantes: number;
}
const CLOSURES: ClosureRow[] = Array.from({ length: 24 }, (_, i) => ({
  id: `c${i}`,
  gestion: 2023 + Math.floor(i / 8),
  periodo: (i % 2) + 1,
  estudiantes: 800 + ((i * 137) % 400),
}));
const closureColumns: ColumnDef<ClosureRow>[] = [
  {
    id: 'gestion',
    accessorKey: 'gestion',
    meta: { label: 'Gestión', filter: { type: 'number' }, sortDirections: ['desc'] },
  },
  { id: 'periodo', accessorKey: 'periodo', meta: { label: 'Periodo', filter: { type: 'number' } } },
  {
    id: 'estudiantes',
    accessorKey: 'estudiantes',
    meta: { label: 'Estudiantes', align: 'right', searchable: false },
  },
];

/** `filter: { type: 'number' }` keeps only digits; `sortDirections: ['desc']` fixes Gestión to descending. */
export const NumericFilterAndSingleSort: Story = {
  render: () => (
    <DataTable<ClosureRow>
      caption="Cierres académicos"
      columns={closureColumns}
      data={CLOSURES}
      getRowId={(r) => r.id}
      defaultState={{ sorting: [{ id: 'gestion', desc: true }] }}
      search={{ placeholder: 'Buscar por gestión o periodo' }}
    />
  ),
};

/** `onServerExport` returns a promise: the button shows a spinner and `aria-busy` until it settles. */
export const ExportBusyState: Story = {
  render: () => (
    <DataTable<ClosureRow>
      mode="server"
      caption="Cierres académicos"
      columns={closureColumns}
      data={CLOSURES.slice(0, 10)}
      totalRows={CLOSURES.length}
      getRowId={(r) => r.id}
      exportCsv={{
        filename: 'cierres',
        onServerExport: () => new Promise((resolve) => setTimeout(resolve, 2000)),
      }}
    />
  ),
};

/** `exportXlsx` adds "Exportar Excel" (here, server mode with a handler; in client mode `true` builds the file); while one export runs, the other button is disabled. */
export const ExportCsvAndExcel: Story = {
  render: () => (
    <DataTable<ClosureRow>
      mode="server"
      caption="Cierres académicos"
      columns={closureColumns}
      data={CLOSURES.slice(0, 10)}
      totalRows={CLOSURES.length}
      getRowId={(r) => r.id}
      exportCsv={{
        filename: 'cierres',
        onServerExport: () => new Promise((resolve) => setTimeout(resolve, 2000)),
      }}
      exportXlsx={{ onServerExport: () => new Promise((resolve) => setTimeout(resolve, 2000)) }}
    />
  ),
};

/** Sticky header inside a bounded scroll area, a real `<tfoot>` and no pagination for a single page. */
export const StickyHeaderFooter: Story = {
  render: () => (
    <DataTable<ClosureRow>
      caption="Cierres académicos"
      columns={closureColumns}
      data={CLOSURES}
      getRowId={(r) => r.id}
      stickyHeader
      maxHeight="16rem"
      pageSizeOptions={[50]}
      defaultState={{ pageSize: 50 }}
      hidePaginationWhenSinglePage
      footer={
        <tr>
          <td colSpan={3} className="px-3 py-2.5 text-sm">
            Referencia: {CLOSURES.reduce((sum, r) => sum + r.estudiantes, 0)} estudiantes en total
          </td>
        </tr>
      }
    />
  ),
};
