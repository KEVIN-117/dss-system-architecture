import { serializeListQuery } from '@dss-monorepo/list-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { queryMlJobs, cancelMlJob } = vi.hoisted(() => ({ queryMlJobs: vi.fn(), cancelMlJob: vi.fn() }));

vi.mock('../../data-access/ml-studio', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../data-access/ml-studio')>()),
  queryMlJobs,
  cancelMlJob,
}));

vi.mock('next/navigation', async () => (await import('../../lib/navigation-mock')).navigationMock('/ml-jobs'));

import { MlJobsPage, jobSubject } from './MlJobsPage';
import { job } from './studio/test-fixtures';

const extraction = job({
  job_id: 'extract-1', job_kind: 'EXTRACT_DATASET', algorithm: '', status: 'RUNNING', model_candidate: null,
  params: { task_code: 'COURSE_FAILURE' },
});
const forecast = job({
  job_id: 'forecast-1', job_kind: 'FORECAST', algorithm: '', status: 'FAILED', model_candidate: null,
  params: { series_codes: ['ENROLLED_BY_PROGRAM'], cadence: 'SEMESTRAL' }, error: { title: 'DW_NOT_CONFIGURED' },
});

const jobsPage = (items = [extraction, job(), forecast], totalElements = items.length) => ({
  items,
  page: 0,
  size: 20,
  totalElements,
  totalPages: Math.ceil(totalElements / 20),
  sort: [{ field: 'createdAt', direction: 'desc' }],
});

/** The query string the page sent to the BFF in its latest call. */
const lastQuery = () => {
  const [query] = queryMlJobs.mock.calls.at(-1) as [Parameters<typeof serializeListQuery>[0]];
  return serializeListQuery(query);
};

beforeEach(() => {
  window.localStorage.clear();
  vi.clearAllMocks();
  queryMlJobs.mockResolvedValue(jobsPage());
});

describe('MlJobsPage', () => {
  it('lists every kind of job with its subject and result', async () => {
    render(<MlJobsPage />);

    expect(await screen.findByText('COURSE_FAILURE')).toBeTruthy();
    expect(screen.getByRole('cell', { name: 'Extracción de datos' })).toBeTruthy();
    expect(screen.getByText('Modelo model-ridge')).toBeTruthy();
    expect(screen.getByText('DW_NOT_CONFIGURED')).toBeTruthy();
    expect(jobSubject(forecast)).toBe('ENROLLED_BY_PROGRAM · SEMESTRAL');
  });

  it('asks the server for the first page of 20, newest first, which is the only order it accepts', async () => {
    render(<MlJobsPage />);
    await screen.findByText('COURSE_FAILURE');

    expect(queryMlJobs).toHaveBeenCalledTimes(1);
    expect(queryMlJobs).toHaveBeenCalledWith(expect.objectContaining({ page: 0, size: 20 }), expect.any(AbortSignal));
    expect(lastQuery().getAll('sort')).toEqual(['createdAt,desc']);
    expect(lastQuery().has('q')).toBe(false);
  });

  it('shows the fixed newest-first order on Creado and has no export', async () => {
    render(<MlJobsPage />);
    await screen.findByText('COURSE_FAILURE');

    expect(screen.queryByRole('button', { name: /^Trabajo/ })).toBeNull();
    expect(screen.getByRole('columnheader', { name: /^Creado/ }).getAttribute('aria-sort')).toBe('descending');
    fireEvent.click(screen.getByRole('button', { name: /^Creado/ }));
    expect(screen.getByRole('columnheader', { name: /^Creado/ }).getAttribute('aria-sort')).toBe('descending');
    expect(screen.queryByRole('button', { name: 'Exportar CSV' })).toBeNull();
    expect(screen.queryByLabelText('Tipo de job')).toBeNull();
  });

  it('filters by kind and status on the server, with the column filters and the quick filter', async () => {
    render(<MlJobsPage />);
    await screen.findByText('COURSE_FAILURE');

    fireEvent.change(screen.getByLabelText('Filtrar por Tipo'), { target: { value: 'FORECAST' } });
    await waitFor(() => expect(lastQuery().get('kind')).toBe('FORECAST'));
    fireEvent.change(screen.getByLabelText('Filtrar por Estado'), { target: { value: 'FAILED' } });
    await waitFor(() => expect(lastQuery().get('status')).toBe('FAILED'));
    fireEvent.click(within(screen.getByRole('group', { name: 'Estado' })).getByRole('button', { name: 'En cola' }));

    await waitFor(() => expect(lastQuery().get('status')).toBe('QUEUED'));
    expect(lastQuery().get('kind')).toBe('FORECAST');
    expect(lastQuery().get('page')).toBe('0');
  });

  it('searches the subject on the server as q and goes back to the first page', async () => {
    render(<MlJobsPage />);
    await screen.findByText('COURSE_FAILURE');

    fireEvent.change(screen.getByLabelText('Buscar en Jobs de aprendizaje automático'), { target: { value: 'dropout' } });

    await waitFor(() => expect(lastQuery().get('q')).toBe('dropout'));
    expect(lastQuery().get('page')).toBe('0');
  });

  it('filters by operator as submitted_by on the server', async () => {
    render(<MlJobsPage />);
    await screen.findByText('COURSE_FAILURE');

    fireEvent.change(screen.getByLabelText('Filtrar por Operador'), { target: { value: 'ana' } });

    await waitFor(() => expect(lastQuery().get('submitted_by')).toBe('ana'));
    expect(lastQuery().has('operator')).toBe(false);
  });

  it('sends the creation range as local day boundaries with the last day included', async () => {
    render(<MlJobsPage />);
    await screen.findByText('COURSE_FAILURE');

    fireEvent.change(screen.getByLabelText('Filtrar por Creado: desde'), { target: { value: '2026-11-01' } });
    await waitFor(() => expect(lastQuery().get('created_from')).toBe(new Date(2026, 10, 1).toISOString()));
    fireEvent.change(screen.getByLabelText('Filtrar por Creado: hasta'), { target: { value: '2026-11-20' } });

    await waitFor(() => expect(lastQuery().get('created_to')).toBe(new Date(2026, 10, 21).toISOString()));
    expect(lastQuery().get('created_from')).toBe(new Date(2026, 10, 1).toISOString());
    expect(lastQuery().getAll('sort')).toEqual(['createdAt,desc']);
  });

  it('keeps the search, operator and range in the URL so a reload asks for the same page', async () => {
    const first = render(<MlJobsPage />);
    await screen.findByText('COURSE_FAILURE');
    fireEvent.change(screen.getByLabelText('Buscar en Jobs de aprendizaje automático'), { target: { value: 'dropout' } });
    fireEvent.change(screen.getByLabelText('Filtrar por Operador'), { target: { value: 'ana' } });
    fireEvent.change(screen.getByLabelText('Filtrar por Creado: desde'), { target: { value: '2026-11-01' } });
    await waitFor(() => expect(lastQuery().get('created_from')).not.toBeNull());
    await waitFor(() => expect(lastQuery().get('submitted_by')).toBe('ana'));
    await waitFor(() => expect(lastQuery().get('q')).toBe('dropout'));
    first.unmount();
    queryMlJobs.mockClear();

    render(<MlJobsPage />);

    await waitFor(() => expect(queryMlJobs).toHaveBeenCalled());
    expect(lastQuery().get('q')).toBe('dropout');
    expect(lastQuery().get('submitted_by')).toBe('ana');
    expect(lastQuery().get('created_from')).toBe(new Date(2026, 10, 1).toISOString());
  });

  it('pages through the jobs', async () => {
    queryMlJobs.mockResolvedValue(jobsPage([extraction, job(), forecast], 120));
    render(<MlJobsPage />);
    await screen.findByText('COURSE_FAILURE');

    fireEvent.click(screen.getByRole('button', { name: 'Página siguiente' }));

    await waitFor(() => expect(lastQuery().get('page')).toBe('1'));
    expect(lastQuery().get('size')).toBe('20');
  });

  it('offers a free page size with shortcuts up to 200 and adjusts 300 to 200 with the notice (C3)', async () => {
    render(<MlJobsPage />);
    await screen.findByText('COURSE_FAILURE');
    const input = screen.getByRole('combobox', { name: 'Filas por página' }) as HTMLInputElement;
    expect(input.tagName).toBe('INPUT');
    expect(input.value).toBe('20');
    fireEvent.mouseDown(input);
    const shortcuts = screen
      .getAllByRole('option')
      .map((option) => option.textContent ?? '')
      .filter((label) => /^\d+$/.test(label));
    expect(shortcuts).toEqual(['10', '20', '50', '100', '200']);

    fireEvent.change(input, { target: { value: '300' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => expect(lastQuery().get('size')).toBe('200'));
    expect(screen.getByText('Máximo 200 filas por página')).toBeTruthy();
  });

  it('keeps the rows on screen while the next page loads', async () => {
    queryMlJobs.mockResolvedValue(jobsPage([extraction, job(), forecast], 120));
    render(<MlJobsPage />);
    await screen.findByText('COURSE_FAILURE');
    let release: (value: unknown) => void = () => undefined;
    queryMlJobs.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));

    fireEvent.click(screen.getByRole('button', { name: 'Página siguiente' }));

    const table = screen.getByRole('table', { name: 'Jobs de aprendizaje automático' });
    await waitFor(() => expect(table.getAttribute('aria-busy')).toBe('true'));
    expect(screen.getByText('COURSE_FAILURE')).toBeTruthy();

    await act(async () => release(jobsPage([job({ job_id: 'later', params: {}, dataset_ref: 'custom:later' })], 120)));
    expect(await screen.findByText(/custom:later/)).toBeTruthy();
  });

  it('cancels only active jobs', async () => {
    cancelMlJob.mockResolvedValue({ ...extraction, status: 'CANCELLED' });
    render(<MlJobsPage />);

    const buttons = await screen.findAllByRole('button', { name: /Cancelar job/ });
    expect(buttons).toHaveLength(1);
    fireEvent.click(buttons[0]);

    await waitFor(() => expect(cancelMlJob).toHaveBeenCalledWith('extract-1'));
    expect(await screen.findByRole('cell', { name: 'Cancelado' })).toBeTruthy();
  });

  it('reports a failed cancellation without losing the list', async () => {
    cancelMlJob.mockRejectedValue(new Error('El job ya terminó.'));
    render(<MlJobsPage />);

    fireEvent.click(await screen.findByRole('button', { name: /Cancelar job/ }));

    expect((await screen.findByRole('alert')).textContent).toBe('El job ya terminó.');
    expect(screen.getByText('COURSE_FAILURE')).toBeTruthy();
  });

  it('reports a list that cannot be read and offers a retry', async () => {
    queryMlJobs.mockRejectedValueOnce(new Error('La sesión no es válida o venció.'));
    render(<MlJobsPage />);

    expect((await screen.findByRole('alert')).textContent).toContain('La sesión no es válida o venció.');
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('COURSE_FAILURE')).toBeTruthy();
    expect(queryMlJobs).toHaveBeenCalledTimes(2);
  });
});
