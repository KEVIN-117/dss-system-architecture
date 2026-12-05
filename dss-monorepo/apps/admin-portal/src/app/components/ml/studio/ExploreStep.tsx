'use client';

import * as React from 'react';
import { DataTable, Loader, MAX_PAGE_SIZE } from '@dss-monorepo/design-system';
import { AlertTriangle } from 'lucide-react';

import {
  getDatasetProfile,
  getDatasetSample,
  type DatasetProfile,
  type DatasetSample,
  type FeatureProfile,
} from '../../../data-access/ml-studio';
import type { TableColumn } from '../../../lib/table-types';
import { classLabel, decimal, percent } from '../model-charts';
import { CorrelationChart, CountBarChart, HistogramChart } from '../studio-charts';
import { ErrorAlert, Kpi, Notice, Panel, errorMessage } from '../studio-ui';

const numberFormat = new Intl.NumberFormat('es-BO');

const WARNING_TITLES: Record<string, string> = {
  POSSIBLE_LEAKAGE: 'Posible fuga del objetivo',
  HIGH_MISSING: 'Muchos faltantes',
  CONSTANT_FEATURE: 'Variable constante',
  FEW_ROWS: 'Pocas filas',
  SINGLE_PERIOD: 'Un solo periodo',
  SINGLE_CLASS: 'Una sola clase',
  CLASS_IMBALANCE: 'Clases desbalanceadas',
};

/** Step 3: exploratory profile (aggregates only) and a pseudonymised sample of the dataset. */
export function ExploreStep({ datasetRef }: { datasetRef: string }) {
  const [profile, setProfile] = React.useState<DatasetProfile | null>(null);
  const [sample, setSample] = React.useState<DatasetSample | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [focused, setFocused] = React.useState<string | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    setProfile(null);
    setSample(null);
    setError(null);
    Promise.all([getDatasetProfile(datasetRef), getDatasetSample(datasetRef, 20)])
      .then(([nextProfile, nextSample]) => {
        if (cancelled) return;
        setProfile(nextProfile);
        setSample(nextSample);
        setFocused(nextProfile.target_correlations[0]?.field ?? nextProfile.features[0]?.name ?? null);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(errorMessage(cause, 'No se pudo leer el perfil del dataset.'));
      });
    return () => {
      cancelled = true;
    };
  }, [datasetRef]);

  if (error) return <ErrorAlert message={error} />;
  if (!profile) return <Loader text="Leyendo el perfil del dataset…" fullScreen={false} className="py-16" />;

  const target = profile.target;
  const focusedFeature = profile.features.find((feature) => feature.name === focused) ?? null;
  const periods = profile.coverage.rows_by_period ?? [];
  const programs = profile.coverage.rows_by_program ?? [];

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Filas" value={numberFormat.format(profile.row_count)} hint={`${periods.length} periodos · ${programs.length} carreras`} />
        <Kpi label="Variables" value={profile.feature_count} />
        {target.kind === 'classification' ? (
          <Kpi
            label="Balance de clases"
            value={decimal(target.imbalance_ratio, 2)}
            hint={target.smote_recommended ? 'Se aplicará SMOTE en entrenamiento' : 'Minoritaria ÷ mayoritaria'}
          />
        ) : (
          <Kpi
            label="Objetivo (media)"
            value={decimal(target.summary.mean, 2)}
            hint={`Desv. ${decimal(target.summary.std, 2)} · rango ${decimal(target.summary.min, 1)}–${decimal(target.summary.max, 1)}`}
          />
        )}
        <Kpi label="Avisos" value={profile.warnings.length} hint={profile.warnings.length ? 'Revísalos antes de entrenar' : 'Sin observaciones'} />
      </div>

      {profile.warnings.length > 0 && (
        <section aria-labelledby="warnings-title" className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/5 p-5">
          <h2 id="warnings-title" className="flex items-center gap-2 font-semibold">
            <AlertTriangle aria-hidden="true" className="size-4 text-amber-600 dark:text-amber-400" /> Avisos del perfil
          </h2>
          <ul className="space-y-1 text-sm">
            {profile.warnings.map((warning, index) => (
              <li key={`${warning.code}-${warning.field ?? index}`}>
                <span className="font-medium">{WARNING_TITLES[warning.code] ?? warning.code}</span>
                {warning.field && <span className="font-mono text-xs"> · {warning.field}</span>}: {warning.message}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title="Distribución del objetivo" description={target.field ? `Campo ${target.field}` : undefined}>
          {target.kind === 'classification' ? (
            <CountBarChart
              ariaLabel="Filas por clase del objetivo"
              items={target.classes.map((item) => ({ key: classLabel(item.class_name), count: item.count }))}
            />
          ) : (
            <HistogramChart summary={target.summary} ariaLabel="Histograma del objetivo" />
          )}
        </Panel>
        <Panel title="Filas por periodo" description="La partición temporal entrena con los periodos antiguos y prueba con los más recientes.">
          <CountBarChart ariaLabel="Filas por periodo académico" items={periods} />
        </Panel>
        <Panel title="Correlación con el objetivo" description="Correlación de Pearson; un valor cercano a ±1 puede indicar fuga.">
          <CorrelationChart correlations={profile.target_correlations} />
        </Panel>
        <Panel
          title={focusedFeature ? `Variable: ${focusedFeature.name}` : 'Variable'}
          description="Elige una variable en la tabla para ver su histograma."
        >
          {focusedFeature?.summary ? (
            <HistogramChart summary={focusedFeature.summary} ariaLabel={`Histograma de ${focusedFeature.name}`} />
          ) : focusedFeature?.top_values ? (
            <CountBarChart
              ariaLabel={`Valores más frecuentes de ${focusedFeature.name}`}
              items={focusedFeature.top_values.map((item) => ({ key: item.value, count: item.count }))}
              horizontal
            />
          ) : (
            <p className="text-sm text-muted-foreground">Sin distribución para esta variable.</p>
          )}
        </Panel>
      </div>

      <FeatureTable features={profile.features} focused={focused} onFocus={setFocused} />

      {sample && <SampleTable sample={sample} />}
    </div>
  );
}

const getFeatureId = (feature: FeatureProfile) => feature.name;

function FeatureTable({
  features,
  focused,
  onFocus,
}: {
  features: FeatureProfile[];
  focused: string | null;
  onFocus: (name: string) => void;
}) {
  const columns = React.useMemo<TableColumn<FeatureProfile>[]>(
    () => [
      {
        id: 'name',
        accessorFn: (feature) => feature.name,
        meta: { label: 'Variable', mobile: 'title' },
        cell: ({ row }) => (
          <button
            type="button"
            aria-pressed={row.original.name === focused}
            className={`text-left font-mono text-xs hover:underline ${row.original.name === focused ? 'font-semibold text-primary' : ''}`}
            onClick={() => onFocus(row.original.name)}
          >
            {row.original.name}
          </button>
        ),
      },
      {
        id: 'type',
        accessorFn: (feature) => feature.logical_type,
        meta: { label: 'Tipo', mobile: 'badge' },
        cell: ({ row }) => <span className="text-muted-foreground">{row.original.logical_type}</span>,
      },
      {
        id: 'missing',
        accessorFn: (feature) => feature.missing_ratio ?? null,
        meta: { label: 'Faltantes', align: 'right', mobile: 'meta', searchText: (feature) => percent(feature.missing_ratio) },
        cell: ({ row }) => <span className="tabular-nums">{percent(row.original.missing_ratio)}</span>,
      },
      {
        id: 'mean',
        accessorFn: (feature) => feature.summary?.mean ?? null,
        meta: { label: 'Media', align: 'right', mobile: 'meta' },
        cell: ({ row }) => <span className="tabular-nums">{decimal(row.original.summary?.mean, 2)}</span>,
      },
      {
        id: 'std',
        accessorFn: (feature) => feature.summary?.std ?? null,
        meta: { label: 'Desv.', align: 'right', mobile: 'meta' },
        cell: ({ row }) => <span className="tabular-nums">{decimal(row.original.summary?.std, 2)}</span>,
      },
      {
        id: 'range',
        accessorFn: (feature) => feature.summary?.min ?? null,
        meta: { label: 'Mín – Máx', align: 'right', mobile: 'meta' },
        cell: ({ row }) => {
          const summary = row.original.summary;
          return (
            <span className="tabular-nums">
              {summary ? `${decimal(summary.min, 1)} – ${decimal(summary.max, 1)}` : '—'}
            </span>
          );
        },
      },
      {
        id: 'correlation',
        accessorFn: (feature) => feature.target_correlation ?? null,
        meta: { label: 'Correlación', align: 'right', mobile: 'meta' },
        cell: ({ row }) => <span className="tabular-nums">{decimal(row.original.target_correlation, 2)}</span>,
      },
    ],
    [focused, onFocus],
  );

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card" aria-labelledby="features-title">
      <h2 id="features-title" className="border-b border-border p-5 font-semibold">Variables</h2>
      <DataTable<FeatureProfile>
        className="rounded-none border-0 shadow-none"
        caption="Estadísticas de las variables"
        pageSizeMode="free"
        maxPageSize={MAX_PAGE_SIZE}
        pageSizeStorageKey="ml:studio-explore:features"
        columns={columns}
        data={features}
        getRowId={getFeatureId}
        search={{ placeholder: 'Buscar variable' }}
        showColumnFilters={false}
      />
    </section>
  );
}

interface SampleRow {
  index: number;
  values: Record<string, unknown>;
}
const getSampleRowId = (row: SampleRow) => String(row.index);

/** The dataset's columns are only known at run time, so the column definitions are built from them. */
function SampleGrid({ sample }: { sample: DatasetSample }) {
  const rows = React.useMemo<SampleRow[]>(
    () => sample.rows.map((values, index) => ({ index, values })),
    [sample.rows],
  );
  const columns = React.useMemo<TableColumn<SampleRow>[]>(
    () =>
      sample.columns.map((name, position) => ({
        id: name,
        accessorFn: (row: SampleRow) => {
          const value = row.values[name];
          return typeof value === 'number' ? value : value == null ? '' : String(value);
        },
        meta: {
          label: name,
          mobile: position === 0 ? 'title' : 'meta',
          searchText: (row: SampleRow) => cell(row.values[name]),
          csv: (row: SampleRow) => cell(row.values[name]),
        },
        cell: ({ row }) => (
          <span className="whitespace-nowrap font-mono text-xs tabular-nums">{cell(row.original.values[name])}</span>
        ),
      })),
    [sample.columns],
  );
  return (
    <DataTable<SampleRow>
      className="rounded-none border-0 shadow-none"
      caption="Muestra de filas"
      pageSizeMode="free"
      maxPageSize={MAX_PAGE_SIZE}
      pageSizeStorageKey="ml:studio-explore:sample"
      columns={columns}
      data={rows}
      getRowId={getSampleRowId}
      search={{ placeholder: 'Buscar en la muestra' }}
      showColumnFilters={false}
    />
  );
}

function SampleTable({ sample }: { sample: DatasetSample }) {
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card" aria-labelledby="sample-title">
      <div className="border-b border-border p-5">
        <h2 id="sample-title" className="font-semibold">Muestra de filas</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {sample.rows.length} de {numberFormat.format(sample.row_count)} filas. Los identificadores están seudonimizados.
        </p>
      </div>
      {sample.rows.length === 0 ? (
        <div className="p-5"><Notice>El dataset no tiene filas.</Notice></div>
      ) : (
        <SampleGrid sample={sample} />
      )}
    </section>
  );
}

function cell(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : decimal(value, 3);
  return String(value);
}
