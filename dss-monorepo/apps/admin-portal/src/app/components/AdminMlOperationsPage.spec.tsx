import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  getAvailableDatasets: vi.fn(),
  getMlTrainingJob: vi.fn(),
  submitMlTrainingJob: vi.fn(),
  uploadCustomDataset: vi.fn(),
}));
vi.mock('../data-access/ml-operations', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../data-access/ml-operations')>()),
  ...api,
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children: ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

import { AdminMlOperationsPage } from './AdminMlOperationsPage';

const jobs = {
  'aaaaaaaa-0000-4000-8000-000000000001': {
    job_id: 'aaaaaaaa-0000-4000-8000-000000000001',
    dataset_ref: 'fixture:pred003_synthetic-v1',
    algorithm: 'random_forest',
    status: 'SUCCEEDED',
    created_at: '2026-11-20T10:00:00Z',
    model_candidate: { model_id: 'rf-1', version: 'v1' },
  },
  'bbbbbbbb-0000-4000-8000-000000000002': {
    job_id: 'bbbbbbbb-0000-4000-8000-000000000002',
    dataset_ref: 'custom:becas',
    algorithm: 'xgboost',
    status: 'FAILED',
    created_at: '2026-11-21T10:00:00Z',
    model_candidate: null,
    error: { title: 'Datos insuficientes' },
  },
} as const;

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.setItem('dss.admin.ml-operation-job-ids.v1', JSON.stringify(Object.keys(jobs)));
  api.getAvailableDatasets.mockResolvedValue([]);
  api.getMlTrainingJob.mockImplementation((id: keyof typeof jobs) => Promise.resolve(jobs[id]));
});

describe('AdminMlOperationsPage training requests', () => {
  it('shows 20 rows per page with the free size input (TBL-109)', async () => {
    render(<AdminMlOperationsPage />);
    const table0 = await screen.findByRole('table', { name: 'Procesos de entrenamiento iniciados en esta sesión' });
    const input0 = within(table0.closest('[data-slot="data-table"]') as HTMLElement).getByRole('combobox', {
      name: 'Filas por página',
    }) as HTMLInputElement;
    expect(input0.tagName).toBe('INPUT');
    expect(input0.value).toBe('20');
  });

  it('searches and sorts the session jobs', async () => {
    render(<AdminMlOperationsPage />);
    const table = await screen.findByRole('table', { name: 'Procesos de entrenamiento iniciados en esta sesión' });
    const rows = () => [...table.querySelectorAll('tbody tr')].map((row) => row.textContent ?? '');
    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(rows()[0]).toContain('rf-1 · v1');
    expect(rows()[1]).toContain('Datos insuficientes');

    fireEvent.click(within(table).getByRole('button', { name: /^Solicitud/ }));
    fireEvent.click(within(table).getByRole('button', { name: /^Solicitud/ }));
    expect(rows()[0]).toContain('Datos insuficientes');

    fireEvent.change(screen.getByLabelText('Buscar en Procesos de entrenamiento iniciados en esta sesión'), {
      target: { value: 'becas' },
    });
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(rows()[0]).toContain('custom:becas');
  });
});
