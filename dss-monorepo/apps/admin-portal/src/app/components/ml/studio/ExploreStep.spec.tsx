import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getDatasetProfile, getDatasetSample } = vi.hoisted(() => ({
  getDatasetProfile: vi.fn(),
  getDatasetSample: vi.fn(),
}));

vi.mock('../../../data-access/ml-studio', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../data-access/ml-studio')>()),
  getDatasetProfile,
  getDatasetSample,
}));
// ECharts needs a canvas; the charts library covers rendering.
vi.mock('../studio-charts', () => ({
  CountBarChart: ({ ariaLabel }: { ariaLabel: string }) => <div data-testid="count-chart">{ariaLabel}</div>,
  HistogramChart: ({ ariaLabel }: { ariaLabel: string }) => <div data-testid="histogram">{ariaLabel}</div>,
  CorrelationChart: () => <div data-testid="correlation-chart" />,
}));

import { ExploreStep } from './ExploreStep';
import { PROFILE } from './test-fixtures';

beforeEach(() => {
  vi.clearAllMocks();
  getDatasetProfile.mockResolvedValue(PROFILE);
  getDatasetSample.mockResolvedValue({
    row_count: 1250,
    columns: ['student_ref', 'ppa_acumulado', 'next_gpa'],
    rows: [{ student_ref: 'a1b2', ppa_acumulado: 61.25, next_gpa: null }],
  });
});

describe('ExploreStep', () => {
  it('summarises the dataset profile and its warnings', async () => {
    render(<ExploreStep datasetRef="custom:gpa" />);

    expect(await screen.findByText(/^1\.?250$/)).toBeTruthy();
    expect(screen.getByText('2 periodos · 1 carreras')).toBeTruthy();
    expect(screen.getByText('Posible fuga del objetivo')).toBeTruthy();
    expect(screen.getByText('Histograma del objetivo')).toBeTruthy();
    expect(getDatasetProfile).toHaveBeenCalledWith('custom:gpa');
    expect(getDatasetSample).toHaveBeenCalledWith('custom:gpa', 20);
  });

  it('lists features and shows the histogram of the chosen one', async () => {
    render(<ExploreStep datasetRef="custom:gpa" />);

    expect(await screen.findByText('Histograma de ppa_acumulado')).toBeTruthy();
    expect(screen.getByText('20,0 %')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'materias_arrastradas' }));
    expect(screen.getByText('Sin distribución para esta variable.')).toBeTruthy();
  });

  it('shows a pseudonymised sample with placeholders for empty values', async () => {
    render(<ExploreStep datasetRef="custom:gpa" />);

    expect(await screen.findByText('a1b2')).toBeTruthy();
    expect(screen.getByText(/^1 de 1\.?250 filas\. Los identificadores están seudonimizados\.$/)).toBeTruthy();
  });

  it('shows 20 rows per page with the free size input (TBL-109)', async () => {
    render(<ExploreStep datasetRef="custom:gpa" />);
    const table0 = await screen.findByRole('table', { name: 'Estadísticas de las variables' });
    const input0 = within(table0.closest('[data-slot="data-table"]') as HTMLElement).getByRole('combobox', {
      name: 'Filas por página',
    }) as HTMLInputElement;
    expect(input0.tagName).toBe('INPUT');
    expect(input0.value).toBe('20');
    const table1 = await screen.findByRole('table', { name: 'Muestra de filas' });
    const input1 = within(table1.closest('[data-slot="data-table"]') as HTMLElement).getByRole('combobox', {
      name: 'Filas por página',
    }) as HTMLInputElement;
    expect(input1.tagName).toBe('INPUT');
    expect(input1.value).toBe('20');
  });

  it('searches and sorts the feature statistics', async () => {
    render(<ExploreStep datasetRef="custom:gpa" />);
    const table = await screen.findByRole('table', { name: 'Estadísticas de las variables' });
    const rows = () => [...table.querySelectorAll('tbody tr')].map((row) => row.textContent ?? '');
    const initial = rows();
    expect(initial.length).toBeGreaterThan(1);
    fireEvent.click(within(table).getByRole('button', { name: /^Variable/ }));
    fireEvent.click(within(table).getByRole('button', { name: /^Variable/ }));
    fireEvent.change(screen.getByLabelText('Buscar en Estadísticas de las variables'), { target: { value: 'materias' } });
    await waitFor(() => expect(rows()).toHaveLength(1));
  });

  it('searches and sorts the sample', async () => {
    getDatasetSample.mockResolvedValue({
      row_count: 3,
      columns: ['student_ref', 'ppa_acumulado'],
      rows: [
        { student_ref: 'a1b2', ppa_acumulado: 61.25 },
        { student_ref: 'c3d4', ppa_acumulado: 70 },
        { student_ref: 'e5f6', ppa_acumulado: 55 },
      ],
    });
    render(<ExploreStep datasetRef="custom:gpa" />);
    const table = await screen.findByRole('table', { name: 'Muestra de filas' });
    const refs = () => [...table.querySelectorAll('tbody tr')].map((row) => row.textContent ?? '');
    expect(refs()).toHaveLength(3);

    fireEvent.click(within(table).getByRole('button', { name: /^ppa_acumulado/ }));
    expect(refs()[0]).toContain('e5f6');
    fireEvent.click(within(table).getByRole('button', { name: /^ppa_acumulado/ }));
    expect(refs()[0]).toContain('c3d4');

    fireEvent.change(screen.getByLabelText('Buscar en Muestra de filas'), { target: { value: 'a1b' } });
    await waitFor(() => expect(refs()).toHaveLength(1));
  });

  it('reports a profile that cannot be read', async () => {
    getDatasetProfile.mockRejectedValue(new Error('El dataset no tiene perfil.'));
    render(<ExploreStep datasetRef="custom:gpa" />);

    expect((await screen.findByRole('alert')).textContent).toBe('El dataset no tiene perfil.');
  });
});
