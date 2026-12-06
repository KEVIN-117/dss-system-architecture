'use client';

import { useId } from 'react';
import { ForecastBandChart, forecastPeriodLabel, type ForecastBandPoint } from '@dss-monorepo/charts';
import { ChartFrame, KpiCard } from '@dss-monorepo/design-system/page';

import { ForecastChartData } from './forecast-chart-data';
import { forecastHighlights, seriesSummary, type ForecastCadence, type ProgramForecast } from './forecast-data';
import { NO_VALUE, decimal, integer, percent } from './forecast-format';

/** Model kinds chosen by Prediction Service backtesting (forecasting/models.py MODEL_KINDS). */
const MODEL_LABEL: Record<string, string> = {
  linear_trend: 'Tendencia lineal',
  linear_trend_lag: 'Tendencia lineal con rezago',
  seasonal_naive: 'Estacional ingenuo',
};

export interface ForecastKpisProps {
  points: ForecastBandPoint[];
  cadence: ForecastCadence;
  /** Model line of a single career; an aggregate has none. */
  modelKind?: string;
  /** An aggregate has no band, so the projection card shows none. */
  withBand: boolean;
}

/** Last observed value, next projected value and number of projected periods of a series. */
export function ForecastKpis({ points, cadence, modelKind, withBand }: ForecastKpisProps) {
  const { lastObserved, nextProjected } = forecastHighlights(points);
  const band80 = withBand ? nextProjected?.interval?.['0.8'] : undefined;
  return (
    <section aria-label="Indicadores del pronóstico" className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
      <KpiCard
        label={`Último periodo observado${lastObserved ? ` (${forecastPeriodLabel(lastObserved, cadence)})` : ''}`}
        value={lastObserved?.value}
        format={integer}
      />
      <KpiCard
        label={`Proyección${nextProjected ? ` ${forecastPeriodLabel(nextProjected, cadence)}` : ''}`}
        value={nextProjected?.value}
        format={integer}
        detail={band80 ? `Banda 80 %: ${integer(band80.lower)} – ${integer(band80.upper)}` : undefined}
      />
      <KpiCard
        label="Periodos proyectados"
        value={points.filter((point) => point.kind === 'FORECAST').length || null}
        format={integer}
        detail={modelKind ? `Modelo: ${MODEL_LABEL[modelKind] ?? modelKind}` : undefined}
      />
    </section>
  );
}

export interface ForecastProgramDetailProps {
  run: ProgramForecast;
  title: string;
  cadence: ForecastCadence;
}

/** Detail of one career: indicators, history and projection with bands, and the backtest of the model. */
export function ForecastProgramDetail({ run, title, cadence }: ForecastProgramDetailProps) {
  const points = run.points ?? [];
  const backtest = run.backtest?.selected;
  const evaluated = backtest && (backtest.folds ?? 0) > 0 ? backtest : null;
  const hasProjection = points.some((point) => point.kind === 'FORECAST');
  const summaryId = useId();

  return (
    <>
      <ForecastKpis points={points} cadence={cadence} modelKind={run.model_kind} withBand />

      {hasProjection ? null : (
        <p role="status" className="rounded-lg border border-border bg-card/50 px-4 py-2.5 text-sm text-muted-foreground">
          Esta carrera no tiene periodos proyectados.
        </p>
      )}

      <ChartFrame
        title={title}
        headingLevel={3}
        description="Línea continua: histórico. Línea discontinua: proyección. Las bandas muestran el rango probable."
        empty={points.length === 0 ? { title: 'Sin datos para graficar' } : undefined}
      >
        <ForecastBandChart points={points} cadence={cadence} ariaLabel={title} ariaDescribedBy={summaryId} />
        <p id={summaryId} className="sr-only">
          {seriesSummary(points, cadence)}
        </p>
      </ChartFrame>

      {points.length > 0 ? <ForecastChartData kind="series" title={title} points={points} cadence={cadence} withBands headingLevel={4} /> : null}

      <section aria-label="Evaluación retrospectiva" className="rounded-xl border border-border bg-card/50 p-4 text-sm">
        {evaluated ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <p className="text-xs text-muted-foreground">MAE (backtest)</p>
              <p className="font-semibold">{evaluated.mae != null ? decimal(evaluated.mae) : NO_VALUE}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">RMSE (backtest)</p>
              <p className="font-semibold">{evaluated.rmse != null ? decimal(evaluated.rmse) : NO_VALUE}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">MAPE</p>
              <p className="font-semibold">{evaluated.mape != null ? percent(evaluated.mape) : NO_VALUE}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Cortes evaluados</p>
              <p className="font-semibold">{integer(evaluated.folds ?? 0)}</p>
            </div>
          </div>
        ) : (
          <p className="text-muted-foreground">Sin cortes evaluados para calcular el error del backtest.</p>
        )}
      </section>

      <p className="text-xs leading-5 text-muted-foreground">
        Un pronóstico es una estimación estadística basada en los periodos cerrados; no considera cambios de oferta,
        cupos ni normativa que aún no se reflejen en los datos.
        {run.created_at ? ` Generado el ${new Date(run.created_at).toLocaleString('es-BO')}.` : ''}
      </p>
    </>
  );
}
