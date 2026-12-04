import { vi } from 'vitest';
import type { ColumnDef } from '@tanstack/react-table';
import { HighlightText } from './highlight';
import type { DataTableClientProps, DataTableExportCsv, DataTableServerXlsxExport } from './types';

/**
 * Props for the `setup` helpers of the specs. They deliberately accept combinations the compiler rejects in
 * `DataTable` (`true` in server mode, the handler object in client mode) to check that the button stays hidden.
 */
export type LooseDataTableProps<T> = Partial<Omit<DataTableClientProps<T>, 'mode' | 'exportCsv' | 'exportXlsx'>> & {
  mode?: 'client' | 'server';
  exportCsv?: DataTableExportCsv;
  exportXlsx?: boolean | DataTableServerXlsxExport;
};

export interface AuditRow {
  id: string;
  at: Date;
  actor: string;
  action: string;
  outcome: 'SUCCESS' | 'FAILURE';
}

const ACTORS = ['admin.dss', 'm.quispe', 'soporte.ti'];
const ACTIONS = ['Usuario creado', 'Contraseña temporal', 'Rol actualizado'];

/** 45 deterministic rows: one per day from 2026-01-01; every 5th fails. */
export const ROWS: AuditRow[] = Array.from({ length: 45 }, (_, i) => ({
  id: `a${i}`,
  at: new Date(2026, 0, 1 + i, 12),
  actor: ACTORS[i % 3],
  action: ACTIONS[i % 3],
  outcome: i % 5 === 0 ? 'FAILURE' : 'SUCCESS',
}));

export const OUTCOMES = [
  { value: 'SUCCESS', label: 'Correcto' },
  { value: 'FAILURE', label: 'Fallido' },
];

export const COLUMNS: ColumnDef<AuditRow>[] = [
  {
    id: 'at',
    accessorKey: 'at',
    meta: { label: 'Fecha', filter: { type: 'date-range' }, csv: (r) => r.at.toISOString() },
    cell: ({ getValue }) => (getValue() as Date).toLocaleDateString('es-BO'),
  },
  {
    id: 'actor',
    accessorKey: 'actor',
    meta: { label: 'Actor', filter: { type: 'text' }, mobile: 'meta' },
    cell: ({ row }) => <HighlightText text={row.original.actor} columnId="actor" />,
  },
  {
    id: 'action',
    accessorKey: 'action',
    meta: { label: 'Acción', mobile: 'title' },
    cell: ({ row }) => <HighlightText text={row.original.action} />,
  },
  {
    id: 'outcome',
    accessorKey: 'outcome',
    meta: { label: 'Resultado', filter: { type: 'select', options: OUTCOMES }, mobile: 'badge' },
  },
  {
    id: 'detail',
    header: 'Detalle',
    meta: { label: 'Detalle', hideable: false, csv: false, mobile: 'action' },
    cell: () => <button type="button">Ver</button>,
  },
];

export function stubBrowserApis() {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {
        /* noop */
      }
      unobserve() {
        /* noop */
      }
      disconnect() {
        /* noop */
      }
    },
  );
  Element.prototype.scrollIntoView ??= () => undefined;
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => undefined;
}
