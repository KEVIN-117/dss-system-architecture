import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ForecastRankingChart, type ForecastRankingItem } from './forecast-ranking-chart';

type Factory = (theme: Record<string, unknown>, width: number, height: number) => Record<string, unknown>;

const captured = vi.hoisted(() => ({ option: null as Record<string, unknown> | null }));

vi.mock('./base-chart', () => ({
  BaseChart: ({ option, empty, ariaLabel }: { option: Factory; empty?: boolean; ariaLabel?: string }) => {
    const theme = {
      chartColors: ['#111', '#222', '#333'],
      mutedForeground: '#666',
      gridLine: '#ddd',
      alpha: (color: string, opacity: number) => `${color}/${opacity}`,
    };
    captured.option = option(theme, 800, 380);
    return (
      <pre data-testid="base-chart" data-empty={String(Boolean(empty))} aria-label={ariaLabel}>
        {JSON.stringify(option(theme, 800, 380))}
      </pre>
    );
  },
}));

afterEach(cleanup);

const items = (count: number): ForecastRankingItem[] =>
  Array.from({ length: count }, (_, index) => ({
    label: `Facultad ${index + 1}`,
    projected: 1000 - index * 10,
    lastObserved: 900 - index * 10,
  }));

interface Option {
  yAxis: { data: string[] };
  series: Array<{ name: string; type: string; data: unknown[] }>;
}

const readOption = (): Option => JSON.parse(screen.getByTestId('base-chart').textContent ?? '{}') as Option;

describe('ForecastRankingChart', () => {
  it('draws at most N bars', () => {
    render(<ForecastRankingChart items={items(12)} limit={10} />);

    const option = readOption();
    const bars = option.series.find((entry) => entry.type === 'bar');
    expect(bars?.data).toHaveLength(10);
    expect(option.yAxis.data).toHaveLength(10);
    expect(option.series.find((entry) => entry.type === 'scatter')?.data).toHaveLength(10);

    // The first ten items, the largest on top: the category axis grows from the bottom.
    const first = items(12).slice(0, 10);
    expect(option.yAxis.data).toEqual(first.map((item) => item.label).reverse());
    expect(bars?.data).toEqual(first.map((item) => item.projected).reverse());
    expect(option.yAxis.data).not.toContain('Facultad 11');
    expect(option.yAxis.data).not.toContain('Facultad 12');
  });

  it('keeps every item when there are fewer than N', () => {
    render(<ForecastRankingChart items={items(3)} />);

    expect(readOption().yAxis.data).toEqual(['Facultad 3', 'Facultad 2', 'Facultad 1']);
  });

  it('escapes the labels in the tooltip, which ECharts inserts as HTML', () => {
    const hostile = '<img src=x onerror=alert(1)>';
    render(<ForecastRankingChart items={[{ label: hostile, projected: 10, lastObserved: 8 }]} />);

    const tooltip = captured.option?.['tooltip'] as { formatter: (params: unknown) => string };
    const html = tooltip.formatter([{ dataIndex: 0 }]);

    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('marks the chart empty without items', () => {
    render(<ForecastRankingChart items={[]} />);

    expect(screen.getByTestId('base-chart').getAttribute('data-empty')).toBe('true');
  });
});
