'use client';

import { BaseChart } from './base-chart';
import type { ChartOptionFactory } from '../core/types';
import { escapeHtml } from '../saiku/sparkline';

/** One bar of the comparison: the projection of the next period and the last observed value as a mark. */
export interface ForecastRankingItem {
  label: string;
  projected: number | null;
  lastObserved: number | null;
}

export interface ForecastRankingChartProps {
  items: ForecastRankingItem[];
  /** How many bars to draw, taken in the order received (the largest first). */
  limit?: number;
  height?: number;
  ariaLabel?: string;
  ariaDescribedBy?: string;
}

const integer = (value: number) => new Intl.NumberFormat('es-BO', { maximumFractionDigits: 0 }).format(value);

/** Horizontal bars with the projection of the next period of the top N rows, and the last observed value as a mark. */
export function ForecastRankingChart({
  items,
  limit = 10,
  height,
  ariaLabel = 'Comparación de la proyección del próximo periodo y del último valor observado',
  ariaDescribedBy,
}: ForecastRankingChartProps) {
  // The category axis grows from the bottom, so the first item goes last to appear on top.
  const shown = items.slice(0, Math.max(limit, 0)).reverse();
  const labels = shown.map((item) => item.label);
  const chartHeight = height ?? Math.max(180, shown.length * 34 + 70);

  const option: ChartOptionFactory = (theme) => ({
    backgroundColor: 'transparent',
    color: theme.chartColors,
    aria: { enabled: true },
    grid: { left: 8, right: 24, top: 36, bottom: 8, containLabel: true },
    legend: { top: 0, data: ['Proyección', 'Último observado'], textStyle: { color: theme.mutedForeground } },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (params: unknown) => {
        const first = (Array.isArray(params) ? params[0] : params) as { dataIndex?: number } | undefined;
        const item = shown[first?.dataIndex ?? 0];
        if (!item) return '';
        return [
          escapeHtml(item.label),
          `Proyección: ${item.projected === null ? '—' : integer(item.projected)}`,
          `Último observado: ${item.lastObserved === null ? '—' : integer(item.lastObserved)}`,
        ].join('<br/>');
      },
    },
    xAxis: {
      type: 'value',
      min: 0,
      axisLabel: { color: theme.mutedForeground, formatter: (value: number) => integer(value) },
      splitLine: { lineStyle: { color: theme.gridLine } },
    },
    yAxis: {
      type: 'category',
      data: labels,
      axisLabel: { color: theme.mutedForeground, width: 180, overflow: 'truncate' },
      axisLine: { lineStyle: { color: theme.gridLine } },
    },
    series: [
      {
        name: 'Proyección',
        type: 'bar' as const,
        data: shown.map((item) => item.projected),
        barMaxWidth: 22,
        itemStyle: { color: theme.chartColors[1] ?? theme.chartColors[0] },
      },
      {
        name: 'Último observado',
        type: 'scatter' as const,
        symbol: 'diamond',
        symbolSize: 11,
        z: 3,
        itemStyle: { color: theme.chartColors[0], borderColor: theme.mutedForeground, borderWidth: 1 },
        data: shown.map((item, index) => (item.lastObserved === null ? [null, labels[index]] : [item.lastObserved, labels[index]])),
      },
    ],
  });

  return <BaseChart height={chartHeight} ariaLabel={ariaLabel} ariaDescribedBy={ariaDescribedBy} empty={shown.length === 0} option={option} />;
}
