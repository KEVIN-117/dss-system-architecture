'use client';

import { Suspense, useMemo } from 'react';

import { useAuth } from '@dss-monorepo/auth';
import { InsufficientPermission } from '@dss-monorepo/design-system';

import { describeResult, objectiveFor } from './objectives';
import { PredictionResultsTable, type PredictionColumn } from './prediction-results-table';
import { usePredictionResults } from './use-prediction-results';

const OBJECTIVE = objectiveFor('program_dropout');
/** Without the global scope the server rejects sorting by `event_probability` (422), so it is never sent. */
const SORTABLE_FIELDS = ['predicted_class', 'subject_ref', 'program_ref'];

const SELECT_CLASS =
  'block w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-60';

/**
 * Dropout risk list of the programs in the user's scope (EXP-006): student, program and risk level, filterable
 * and exportable. The table state lives in the URL (`useSearchParams`), which needs a Suspense boundary.
 */
export function StudentRiskList({ portalName }: { portalName: string }) {
  const { hasPermission } = useAuth();
  // Without the permission the content never mounts, so none of its effects asks for data.
  if (!hasPermission('prediction:results:read')) {
    return <InsufficientPermission portalName={portalName} />;
  }
  return (
    <Suspense fallback={null}>
      <StudentRiskContent />
    </Suspense>
  );
}

function StudentRiskContent() {
  const {
    programRef,
    cutId,
    academicOptions,
    availableCuts,
    optionsLoading,
    optionsFailed,
    publication,
    loading,
    message,
    exportError,
    canExport,
    tableState,
    onTableStateChange,
    pageSizeAdjusted,
    selectProgram,
    selectCut,
    readCurrent,
    exportPublication,
  } = usePredictionResults({ eventType: OBJECTIVE.eventType, sortableFields: SORTABLE_FIELDS });

  const noPrograms = !optionsLoading && !optionsFailed && academicOptions.programs.length === 0;
  const notice = noPrograms ? 'No hay carreras con cierres procesados dentro de tu ámbito académico.' : message;

  const columns = useMemo<PredictionColumn[]>(() => {
    const programName = new Map(academicOptions.programs.map((program) => [program.program_ref, program.name]));
    return [
      {
        id: 'subject_ref',
        accessorFn: (row) => row.subject_ref,
        meta: { label: 'Estudiante', mobile: 'title' },
        cell: ({ row }) => <span className="font-mono">{row.original.subject_ref}</span>,
      },
      {
        id: 'program_ref',
        accessorFn: (row) => programName.get(row.program_ref) || row.program_ref,
        meta: { label: 'Carrera', mobile: 'meta' },
      },
      {
        id: 'predicted_class',
        accessorFn: (row) => row.predicted_class ?? '',
        meta: {
          label: 'Nivel de riesgo',
          mobile: 'badge',
          csv: (row) => describeResult(row, OBJECTIVE).outcome,
          filter: {
            type: 'select' as const,
            options: [
              { value: 'POSITIVE_EVENT', label: OBJECTIVE.positiveLabel ?? 'Riesgo de deserción' },
              { value: 'NEGATIVE_EVENT', label: OBJECTIVE.negativeLabel ?? 'Sin riesgo previsto' },
            ],
          },
        },
        cell: ({ row }) => describeResult(row.original, OBJECTIVE).outcome,
      },
    ];
  }, [academicOptions.programs]);

  return (
    <div className="text-foreground">
      <div className="mx-auto max-w-7xl space-y-8">
        <header className="space-y-3">
          <p className="text-xs font-semibold uppercase tracking-[0.24em] text-primary">
            Predicciones · Analítica autorizada
          </p>
          <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">Estudiantes en riesgo</h1>
          <p className="max-w-3xl text-muted-foreground">
            {OBJECTIVE.description} Consulta la lista por carrera y cierre. Las predicciones apoyan la revisión
            académica y no reemplazan decisiones institucionales.
          </p>
        </header>

        <section
          className="grid gap-5 rounded-2xl border border-border bg-card p-6 md:grid-cols-[1fr_1fr_auto] md:items-end"
          aria-label="Filtros de la lista"
        >
          <label className="space-y-2 text-sm text-muted-foreground">
            Carrera
            <select
              className={SELECT_CLASS}
              value={programRef}
              onChange={(event) => selectProgram(event.target.value)}
              disabled={optionsLoading || academicOptions.programs.length === 0}
            >
              <option value="" disabled>
                {optionsLoading ? 'Cargando carreras…' : 'Selecciona una carrera'}
              </option>
              {academicOptions.programs.map((program) => (
                <option key={program.program_ref} value={program.program_ref}>
                  {program.name ? `${program.name} (${program.program_ref})` : program.program_ref}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-2 text-sm text-muted-foreground">
            Cierre académico
            <select
              className={SELECT_CLASS}
              value={cutId}
              onChange={(event) => selectCut(event.target.value)}
              disabled={optionsLoading || availableCuts.length === 0}
            >
              <option value="" disabled>
                {optionsLoading ? 'Cargando cierres…' : 'Selecciona un cierre'}
              </option>
              {availableCuts.map((cut) => (
                <option key={cut.cut_id} value={cut.cut_id}>
                  Cierre {cut.cut_id} · Gestión {cut.academic_year} · Período {cut.academic_period} (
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
        </section>

        {notice && (
          <p role="status" className="rounded-lg border border-border bg-card px-4 py-3 text-sm text-foreground">
            {loading ? 'Procesando… ' : ''}
            {notice}
          </p>
        )}

        {publication && publication.status !== 'PUBLISHED' && (
          <p role="status" className="rounded-lg border border-border bg-card px-4 py-3 text-sm text-foreground">
            La publicación de este cierre aún no está completa (estado {publication.status}). Solo se muestra la
            lista cuando está publicada.
          </p>
        )}

        {publication?.status === 'PUBLISHED' && (
          <section className="overflow-hidden rounded-2xl border border-border bg-card" aria-live="polite">
            <div className="border-b border-border px-5 py-4">
              <h2 className="font-semibold">Estudiantes del cierre {publication.closure_id}</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Publicado {publication.published_at ? new Date(publication.published_at).toLocaleString() : '—'}
              </p>
            </div>
            <PredictionResultsTable
              publication={publication}
              columns={columns}
              state={tableState}
              onStateChange={onTableStateChange}
              pageSizeAdjusted={pageSizeAdjusted}
              loading={loading}
              exportError={exportError}
              canExport={canExport}
              onExport={exportPublication}
            />
          </section>
        )}
      </div>
    </div>
  );
}
