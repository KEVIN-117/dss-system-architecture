import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ForecastBandChart, forecastPeriodLabel, type ForecastBandPoint } from './forecast-band-chart';

type Factory = (theme: Record<string, unknown>, width: number, height: number) => Record<string, unknown>;

// Render the ECharts option instead of a canvas, so the spec checks what the chart is told to draw.
vi.mock('./base-chart', () => ({
  BaseChart: ({
    option,
    empty,
    ariaLabel,
    ariaDescribedBy,
  }: {
    option: Factory;
    empty?: boolean;
    ariaLabel?: string;
    ariaDescribedBy?: string;
  }) => {
    const theme = {
      chartColors: ['#111', '#222'], mutedForeground: '#666', gridLine: '#ddd',
      alpha: (color: string, opacity: number) => `${color}/${opacity}`,
    };
    return <pre data-testid="chart" data-empty={String(Boolean(empty))} aria-label={ariaLabel} aria-describedby={ariaDescribedBy}>{JSON.stringify(option(theme, 800, 340))}</pre>;
  },
}));

afterEach(cleanup);

interface DrawnSeries {
  name: string;
  data: unknown[];
  stack?: string;
  areaStyle?: unknown;
  lineStyle?: { opacity?: number; width?: number };
}

interface DrawnOption {
  legend: { data: string[] };
  series: DrawnSeries[];
  xAxis: { data?: string[] };
}

function drawn(): DrawnOption {
  return JSON.parse(screen.getByTestId('chart').textContent ?? '{}');
}

describe('ForecastBandChart', () => {
  it('joins history and projection and stacks the prediction bands', () => {
    const points: ForecastBandPoint[] = [
      { year: 2025, period: 1, kind: 'HISTORY', horizon: null, value: 100, interval: null },
      { year: 2025, period: 2, kind: 'HISTORY', horizon: null, value: 110, interval: null },
      { year: 2026, period: 1, kind: 'FORECAST', horizon: 1, value: 120,
        interval: { '0.8': { lower: 112, upper: 128 }, '0.95': { lower: 105, upper: 135 } } },
    ];
    render(<ForecastBandChart points={points} cadence="SEMESTRAL" />);

    // The band is the stacked area; its edges share the name but are not stacked.
    const series = Object.fromEntries(drawn().series.filter((item) => item.stack || !/^Banda/.test(item.name)).map((item) => [item.name, item.data]));
    expect(drawn().xAxis.data).toEqual(['2025-1', '2025-2', '2026-1']);
    expect(series['Histórico (línea continua)']).toEqual([100, 110, null]);
    // The projection starts at the last observed point so both lines join.
    expect(series['Proyección (línea discontinua)']).toEqual([null, 110, 120]);
    expect(series['Banda 95 % base']).toEqual([null, null, 105]);
    expect(series['Banda 95 %']).toEqual([null, null, 30]);
    expect(series['Banda 80 %']).toEqual([null, null, 16]);
  });

  it('names history and projection with text and outlines the bands', () => {
    const points: ForecastBandPoint[] = [
      { year: 2025, period: 1, kind: 'HISTORY', horizon: null, value: 100, interval: null },
      { year: 2026, period: 1, kind: 'FORECAST', horizon: 1, value: 120,
        interval: { '0.8': { lower: 112, upper: 128 }, '0.95': { lower: 105, upper: 135 } } },
    ];
    render(<ForecastBandChart points={points} cadence="SEMESTRAL" ariaLabel="Serie de SIS" ariaDescribedBy="resumen" />);

    const option = drawn();
    expect(option.legend.data).toEqual(
      expect.arrayContaining(['Histórico (línea continua)', 'Proyección (línea discontinua)']),
    );
    const names = option.series.map((item) => item.name);
    expect(names).toContain('Histórico (línea continua)');
    expect(names).toContain('Proyección (línea discontinua)');
    // Each band has two edge lines, visible and thin, named like their band so the legend hides them together.
    for (const band of ['Banda 95 %', 'Banda 80 %']) {
      const edges = option.series.filter((item) => item.name === band && !item.stack);
      expect(edges).toHaveLength(2);
      expect(edges.every((item) => (item.lineStyle?.opacity ?? 0) > 0 && (item.lineStyle?.width ?? 0) > 0 && (item.lineStyle?.width ?? 0) <= 1)).toBe(true);
      expect(option.series.filter((item) => item.name === band && item.stack && item.areaStyle)).toHaveLength(1);
    }
    expect(option.legend.data.filter((name) => name.startsWith('Banda'))).toEqual(['Banda 95 %', 'Banda 80 %']);
    const chart = screen.getByTestId('chart');
    expect(chart.getAttribute('aria-label')).toBe('Serie de SIS');
    expect(chart.getAttribute('aria-describedby')).toBe('resumen');
  });

  it('labels annual and semester periods and flags an empty series', () => {
    expect(forecastPeriodLabel({ year: 2026, period: 1 }, 'ANUAL')).toBe('2026');
    expect(forecastPeriodLabel({ year: 2026, period: 2 }, 'SEMESTRAL')).toBe('2026-2');
    render(<ForecastBandChart points={[]} cadence="ANUAL" />);
    expect(screen.getByTestId('chart').getAttribute('data-empty')).toBe('true');
  });
});
