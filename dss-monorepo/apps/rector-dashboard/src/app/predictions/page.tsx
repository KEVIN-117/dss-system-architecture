'use client';

import Link from 'next/link';

import { Suspense, useEffect, useMemo, useState } from 'react';

import {
  PredictionResultsTable,
  predictionBffUrl,
  rectorColumns,
  usePredictionResults,
  objectiveFor,
  type Publication,
  type PredictionEventType,
} from '@dss-monorepo/academic-analytics/predictions';
import { randomUuid } from '@dss-monorepo/academic-analytics/random-uuid';
import { useAuth } from '@dss-monorepo/auth';
import { InsufficientPermission } from '@dss-monorepo/design-system';

import { ObjectiveSelector } from './objective-selector';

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
  const {
    programRef,
    cutId,
    academicOptions,
    availableCuts,
    optionsLoading,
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
  } = usePredictionResults({ eventType });

  const columns = useMemo(() => rectorColumns(objective), [objective]);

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
              onChange={(event) => selectProgram(event.target.value)}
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
              onChange={(event) => selectCut(event.target.value)}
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
