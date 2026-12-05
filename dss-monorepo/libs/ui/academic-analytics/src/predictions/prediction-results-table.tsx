'use client';

import {
  DataTable,
  MAX_PAGE_SIZE,
  type DataTableProps,
  type DataTableState,
  type DataTableUrlState,
} from '@dss-monorepo/design-system';

import { describeResult, type PredictionObjective } from './objectives';
import type { Publication, PredictionResult } from './use-prediction-results';

export type PredictionColumn = DataTableProps<PredictionResult>['columns'][number];

/** Local date and time, or a dash when the row has none (or an unreadable one). */
function formatGenerated(value: string | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

/** Columns of the rector's table: student, program, outcome, probability (or interval) and generation date. */
export function rectorColumns(objective: PredictionObjective): PredictionColumn[] {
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
}

export type PredictionResultsTableProps = {
  publication: Publication;
  columns: PredictionColumn[];
  state: DataTableUrlState;
  onStateChange: (state: DataTableState) => void;
  /** Set when the URL page size was clamped, so the table says so. */
  pageSizeAdjusted?: DataTableProps<PredictionResult>['pageSizeAdjusted'];
  loading: boolean;
  exportError: string;
  /** Without `prediction:export` the export buttons are not offered. */
  canExport: boolean;
  onExport: (state: DataTableState, format: 'csv' | 'xlsx') => Promise<void>;
};

/** Server-side table of a published batch; the sort, search, filter and page go to the server. */
export function PredictionResultsTable({
  publication,
  columns,
  state,
  onStateChange,
  pageSizeAdjusted,
  loading,
  exportError,
  canExport,
  onExport,
}: PredictionResultsTableProps) {
  if (publication.result_count === 0) {
    return (
      <p className="p-6 text-sm text-muted-foreground">
        El lote está completo, pero no contiene perfiles elegibles para este corte.
      </p>
    );
  }
  return (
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
        state={state}
        onStateChange={onStateChange}
        pageSizeAdjusted={pageSizeAdjusted}
        totalRows={publication.filtered_count ?? publication.result_count}
        loading={loading}
        pageSizeMode="free"
        maxPageSize={MAX_PAGE_SIZE}
        search={{ placeholder: 'Buscar estudiante', label: 'Buscar estudiante' }}
        exportCsv={canExport ? { filename: 'predicciones', onServerExport: (next) => onExport(next, 'csv') } : false}
        exportXlsx={canExport ? { onServerExport: (next) => onExport(next, 'xlsx') } : false}
        emptyMessage="Esta publicación no tiene resultados."
      />
    </>
  );
}
