'use client';

import * as React from 'react';
import { Badge, DataTable, Loader, MAX_PAGE_SIZE } from '@dss-monorepo/design-system';
import { Trophy } from 'lucide-react';

import { getModelRegistry, type ModelSummary } from '../../../data-access/ml-operations';
import { compareModels, type MlJob, type ModelComparison } from '../../../data-access/ml-studio';
import type { TableColumn } from '../../../lib/table-types';
import {
  ConfusionMatrixChart,
  MetricsComparisonChart,
  algorithmName,
  decimal,
  isRegressionModel,
  percent,
} from '../model-charts';
import { ResidualsChart } from '../studio-charts';
import { ErrorAlert, Notice, Panel, errorMessage } from '../studio-ui';

/** Candidates produced by the study's succeeded jobs. */
export function studyCandidateIds(jobs: MlJob[]): string[] {
  return jobs
    .filter((job) => job.status === 'SUCCEEDED' && job.model_candidate?.model_id)
    .map((job) => job.model_candidate?.model_id as string);
}

const getModelId = (model: ModelSummary) => model.model_id;
const statusText = (model: ModelSummary) =>
  model.is_active ? 'Activo' : model.activatable ? 'Activable' : model.not_activatable_reason ?? 'No activable';

/** Candidates of the study with the metrics that decide between them; a radio picks the one to activate. */
function CandidatesTable({ models, regression, focusedId, recommended, onSelect }: {
  models: ModelSummary[];
  regression: boolean;
  focusedId: string | null;
  recommended: string | null;
  onSelect: (modelId: string) => void;
}) {
  const columns = React.useMemo<TableColumn<ModelSummary>[]>(() => {
    const metric = (
      id: string,
      label: string,
      read: (model: ModelSummary) => number | null | undefined,
      format: (value: number | null | undefined) => string,
      bold = false,
    ): TableColumn<ModelSummary> => ({
      id,
      accessorFn: (model) => read(model) ?? null,
      meta: { label, align: 'right', mobile: 'meta', csv: (model) => format(read(model)) },
      cell: ({ row }) => (
        <span className={`tabular-nums ${bold ? 'font-semibold' : ''}`}>{format(read(row.original))}</span>
      ),
    });
    return [
      {
        id: 'choose',
        meta: { label: 'Elegir', hideable: false, csv: false, mobile: 'action' },
        cell: ({ row }) => (
          <input
            type="radio"
            name="study-candidate"
            aria-label={`Elegir ${algorithmName(row.original.algorithm)}`}
            checked={row.original.model_id === focusedId}
            onChange={() => onSelect(row.original.model_id)}
            className="size-4 accent-primary"
          />
        ),
      },
      {
        id: 'algorithm',
        accessorFn: (model) => algorithmName(model.algorithm),
        meta: { label: 'Algoritmo', mobile: 'title' },
        cell: ({ row }) => (
          <>
            <span className="font-medium">{algorithmName(row.original.algorithm)}</span>
            {row.original.model_id === recommended && <Badge className="ml-2" variant="secondary">Recomendado</Badge>}
          </>
        ),
      },
      ...(regression
        ? [
            metric('rmseValidation', 'RMSE validación', (m) => m.validation.mean_rmse, decimal),
            metric('mae', 'MAE prueba', (m) => m.regression_metrics?.mae, decimal),
            metric('rmse', 'RMSE prueba', (m) => m.regression_metrics?.rmse, decimal, true),
            metric('r2', 'R² prueba', (m) => m.regression_metrics?.r2, decimal),
            metric('mape', 'MAPE', (m) => m.regression_metrics?.mape, percent),
          ]
        : [
            metric('recallValidation', 'Recall validación', (m) => m.validation.mean_recall, percent),
            metric('recall', 'Recall prueba', (m) => m.test_metrics.recall, percent, true),
            metric('precision', 'Precisión', (m) => m.test_metrics.precision, percent),
            metric('f1', 'F1-Score', (m) => m.test_metrics.f1_score, percent),
            metric('prAuc', 'PR-AUC', (m) => m.test_metrics.pr_auc, decimal),
          ]),
      {
        id: 'status',
        accessorFn: statusText,
        meta: { label: 'Estado', mobile: 'badge' },
        cell: ({ row }) => <span className="text-xs text-muted-foreground">{statusText(row.original)}</span>,
      },
    ];
  }, [regression, focusedId, recommended, onSelect]);

  return (
    <DataTable<ModelSummary>
      className="rounded-none border-0 shadow-none"
      caption="Candidatos del estudio"
      pageSizeMode="free"
      maxPageSize={MAX_PAGE_SIZE}
      pageSizeStorageKey="ml:studio-compare:candidates"
      columns={columns}
      data={models}
      getRowId={getModelId}
      search={false}
    />
  );
}

/**
 * Step 5: candidates of the study side by side. The recommendation comes from validation metrics
 * (prediction-service /v1/models/compare); test metrics are shown for information only.
 */
export function CompareStep({
  jobs,
  selectedModelId,
  onSelect,
}: {
  jobs: MlJob[];
  selectedModelId: string | null;
  onSelect: (modelId: string) => void;
}) {
  const candidateIds = studyCandidateIds(jobs);
  const idsKey = candidateIds.join(',');
  const [models, setModels] = React.useState<ModelSummary[] | null>(null);
  const [comparison, setComparison] = React.useState<ModelComparison | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [comparisonError, setComparisonError] = React.useState<string | null>(null);

  React.useEffect(() => {
    const ids = idsKey ? idsKey.split(',') : [];
    let cancelled = false;
    setError(null);
    setComparisonError(null);
    setComparison(null);
    if (ids.length === 0) {
      setModels([]);
      return undefined;
    }
    getModelRegistry()
      .then((snapshot) => {
        if (!cancelled) setModels(snapshot.models.filter((model) => ids.includes(model.model_id)));
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(errorMessage(cause, 'No se pudo leer el registro de modelos.'));
      });
    if (ids.length >= 2) {
      compareModels(ids)
        .then((result) => {
          if (!cancelled) setComparison(result);
        })
        .catch((cause: unknown) => {
          if (!cancelled) setComparisonError(errorMessage(cause, 'No se pudo comparar los candidatos.'));
        });
    }
    return () => {
      cancelled = true;
    };
  }, [idsKey]);

  const recommended = comparison?.selected_candidate_by_validation ?? (candidateIds.length === 1 ? candidateIds[0] : null);
  React.useEffect(() => {
    if (!selectedModelId && recommended) onSelect(recommended);
  }, [selectedModelId, recommended, onSelect]);

  if (error) return <ErrorAlert message={error} />;
  if (candidateIds.length === 0) {
    return <Notice>Ningún entrenamiento del estudio terminó con éxito. Vuelve al paso anterior para reintentar.</Notice>;
  }
  if (!models) return <Loader text="Cargando candidatos…" fullScreen={false} className="py-16" />;

  const regression = models.some(isRegressionModel);
  const focused = models.find((model) => model.model_id === selectedModelId) ?? models[0] ?? null;

  return (
    <div className="space-y-6">
      {comparison && (
        <div
          className={`rounded-xl border p-4 text-sm ${
            comparison.decision_status === 'APTO' ? 'border-emerald-500/40 bg-emerald-500/5' : 'border-amber-500/40 bg-amber-500/5'
          }`}
        >
          <p className="flex items-center gap-2 font-semibold">
            <Trophy aria-hidden="true" className="size-4" />
            {comparison.decision_status === 'APTO' ? 'Hay un candidato recomendado' : 'Evidencia insuficiente para recomendar'}
          </p>
          <p className="mt-1 text-muted-foreground">{comparison.decision_reason}</p>
          <p className="mt-1 text-xs text-muted-foreground">Regla: {comparison.selection_rule}</p>
        </div>
      )}
      <ErrorAlert message={comparisonError} />

      <section className="overflow-hidden rounded-xl border border-border bg-card" aria-labelledby="study-candidates-title">
        <div className="border-b border-border p-5">
          <h2 id="study-candidates-title" className="font-semibold">Candidatos del estudio</h2>
          <p className="mt-1 text-sm text-muted-foreground">Elige el candidato que pasará al paso de activación.</p>
        </div>
        <CandidatesTable
          models={models}
          regression={regression}
          focusedId={focused?.model_id ?? null}
          recommended={recommended}
          onSelect={onSelect}
        />
      </section>

      {focused && (
        <div className="grid gap-6 xl:grid-cols-2">
          {regression ? (
            <Panel
              title={`Residuos · ${algorithmName(focused.algorithm)}`}
              description="Error de la prueba final por tramo del valor real. Un sesgo positivo indica que el modelo sobreestima."
            >
              <ResidualsChart metrics={focused.regression_metrics} unit={focused.target_unit} />
            </Panel>
          ) : (
            <>
              <Panel title="Métricas de la prueba final" description="Recall, precisión, F1, PR-AUC y ROC-AUC de cada candidato.">
                <MetricsComparisonChart models={models} />
              </Panel>
              <Panel title={`Matriz de confusión · ${algorithmName(focused.algorithm)}`} description="Filas reales, columnas predichas.">
                <ConfusionMatrixChart model={focused} />
              </Panel>
            </>
          )}
        </div>
      )}
    </div>
  );
}
