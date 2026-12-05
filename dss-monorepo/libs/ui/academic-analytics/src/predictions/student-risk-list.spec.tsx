import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRouter, useSearchParams } from 'next/navigation';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { StudentRiskList } from './student-risk-list';

const auth = vi.hoisted(() => ({ permissions: new Set<string>() }));

vi.mock('@dss-monorepo/auth', () => ({
  useAuth: () => ({ hasPermission: (permission: string) => auth.permissions.has(permission) }),
}));
// The table state lives in the URL; this stands in for the Next router.
vi.mock('next/navigation', async () => (await import('./navigation-mock')).navigationMock('/riesgo'));

function json(payload: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => payload } as Response;
}

const OPTIONS = {
  programs: [
    { program_ref: 'P01', name: 'Ingeniería de Sistemas', faculty_id: 1 },
    { program_ref: 'P02', name: '', faculty_id: 1 },
  ],
  cuts: [
    { program_ref: 'P01', cut_id: '42', academic_year: 2026, academic_period: 1, cadence: 'SEMESTRAL' },
    { program_ref: 'P02', cut_id: '43', academic_year: 2026, academic_period: 1, cadence: 'SEMESTRAL' },
  ],
};

const publication = (overrides: Record<string, unknown> = {}) => ({
  batch_id: 'b1', status: 'PUBLISHED', program_ref: 'P01', closure_id: 42, model_id: 'm', model_version: 'v1',
  result_count: 2, result_offset: 0,
  results: [
    { subject_ref: '90001', program_ref: 'P01', predicted_class: 'POSITIVE_EVENT' },
    { subject_ref: '90002', program_ref: 'P02', predicted_class: 'NEGATIVE_EVENT' },
  ],
  ...overrides,
});

function mockServer(options: unknown = OPTIONS, publicationPayload: unknown = publication(), exportResponse?: Response) {
  vi.mocked(fetch).mockImplementation(async (input) => {
    const url = String(input);
    if (url.includes('/v1/academic-options')) return json(options);
    if (url.includes('/prediction-publications/export')) return exportResponse as Response;
    return json({ data: { predictionPublication: { publication: publicationPayload } } });
  });
}
const graphqlVariables = () =>
  vi.mocked(fetch).mock.calls
    .filter(([input]) => String(input).endsWith('/api/graphql'))
    .map(([, init]) => JSON.parse(String((init as RequestInit).body)).variables);

async function open(ui: ReactNode = <StudentRiskList portalName="Decanato" />) {
  render(ui);
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}
function UrlSort() {
  return <output data-testid="url-sort">{useSearchParams().get('sort')}</output>;
}
const consult = () => fireEvent.click(screen.getByRole('button', { name: 'Consultar' }));

describe('StudentRiskList (EXP-006)', () => {
  beforeEach(() => {
    auth.permissions.clear();
    auth.permissions.add('prediction:results:read');
    vi.stubEnv('NEXT_PUBLIC_BFF_URL', 'http://bff.test');
    vi.stubGlobal('fetch', vi.fn());
    vi.stubGlobal('ResizeObserver', class {
      observe() { /* noop */ }
      unobserve() { /* noop */ }
      disconnect() { /* noop */ }
    });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('without prediction:results:read shows the denial with the portal name and requests nothing (C3)', async () => {
    auth.permissions.clear();
    auth.permissions.add('prediction:export');
    mockServer();
    await open(<StudentRiskList portalName="Dirección de carrera" />);

    expect(screen.getByRole('alert').textContent).toContain('Dirección de carrera');
    expect(screen.queryByRole('button', { name: 'Consultar' })).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('offers only the programs the server returns and lists student, program and risk level (C1, C2)', async () => {
    mockServer();
    await open();

    const programs = within(screen.getByLabelText('Carrera')).getAllByRole('option').map((option) => option.textContent);
    expect(programs.slice(1)).toEqual(['Ingeniería de Sistemas (P01)', 'P02']);
    consult();

    expect(await screen.findByText('90001')).toBeTruthy();
    const headers = screen.getAllByRole('columnheader').map((header) => header.textContent?.trim());
    expect(headers.slice(0, 3)).toEqual(['Estudiante', 'Carrera', 'Nivel de riesgo']);
    expect(headers.join('|')).not.toMatch(/Probabilidad|Generada/);
    const body = document.querySelector('tbody') as HTMLElement;
    expect(within(body).getByText('Ingeniería de Sistemas')).toBeTruthy();
    expect(within(body).getByText('P02')).toBeTruthy();
    expect(within(body).getByText('Riesgo de deserción')).toBeTruthy();
    expect(within(body).getByText('Sin riesgo previsto')).toBeTruthy();
    expect(graphqlVariables().at(-1)).toMatchObject({ programRef: 'P01', cutId: '42', eventType: 'program_dropout' });
  });

  it('filters by risk level through the query', async () => {
    mockServer();
    await open();
    consult();
    await screen.findByText('90001');

    fireEvent.change(screen.getByRole('combobox', { name: 'Filtrar por Nivel de riesgo' }), {
      target: { value: 'POSITIVE_EVENT' },
    });

    await waitFor(() => expect(graphqlVariables().at(-1).predictedClass).toEqual(['POSITIVE_EVENT']));
  });

  it('never sends the probability sort, even when the URL asks for it', async () => {
    mockServer();
    useRouter().replace('/riesgo?sort=event_probability.desc');
    await open(
      <>
        <StudentRiskList portalName="Decanato" />
        <UrlSort />
      </>,
    );
    expect(screen.getByTestId('url-sort').textContent).toBe('event_probability.desc');
    consult();
    await screen.findByText('90001');

    expect(graphqlVariables().every((variables) => variables.sort.length === 0)).toBe(true);
    expect(screen.queryByRole('button', { name: /Probabilidad/ })).toBeNull();
  });

  it('hides the export buttons without prediction:export (C4)', async () => {
    mockServer();
    await open();
    consult();
    await screen.findByText('90001');

    expect(screen.queryByRole('button', { name: 'Exportar CSV' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Exportar Excel' })).toBeNull();
  });

  it('exports with the filter applied when the user has prediction:export (C4)', async () => {
    auth.permissions.add('prediction:export');
    mockServer(OPTIONS, publication(), {
      ok: true, status: 200, blob: async () => new Blob(['a']), headers: new Headers(),
    } as Response);
    const originalUrl = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    await open();
    consult();
    await screen.findByText('90001');
    fireEvent.change(screen.getByRole('combobox', { name: 'Filtrar por Nivel de riesgo' }), {
      target: { value: 'POSITIVE_EVENT' },
    });
    await waitFor(() => expect(graphqlVariables().at(-1).predictedClass).toEqual(['POSITIVE_EVENT']));

    fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }));

    await waitFor(() => expect(click).toHaveBeenCalled());
    const call = vi.mocked(fetch).mock.calls.find(([input]) => String(input).includes('/prediction-publications/export'));
    const url = new URL(String(call?.[0]));
    expect(url.searchParams.get('program_ref')).toBe('P01');
    expect(url.searchParams.get('event_type')).toBe('program_dropout');
    expect(url.searchParams.getAll('predicted_class')).toEqual(['POSITIVE_EVENT']);
    URL.createObjectURL = originalUrl.create;
    URL.revokeObjectURL = originalUrl.revoke;
  });

  it('tells when there are no programs in scope', async () => {
    mockServer({ programs: [], cuts: [] });
    await open();

    expect(screen.getByRole('status').textContent).toContain('No hay carreras');
    expect((screen.getByRole('button', { name: 'Consultar' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('tells when there is no publication', async () => {
    mockServer(OPTIONS, null);
    await open();
    consult();

    expect((await screen.findByRole('status')).textContent).toContain('No hay una publicación');
  });

  it('tells when the publication is not PUBLISHED', async () => {
    mockServer(OPTIONS, publication({ status: 'RUNNING', results: [] }));
    await open();
    consult();

    expect((await screen.findByRole('status')).textContent).toContain('RUNNING');
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('tells when the query fails', async () => {
    vi.mocked(fetch).mockImplementation(async (input) =>
      String(input).includes('/v1/academic-options')
        ? json(OPTIONS)
        : json({ errors: [{ message: 'Falla del servidor' }] }, 500),
    );
    await open();
    consult();

    expect((await screen.findByRole('status')).textContent).toContain('Falla del servidor');
  });

  it('explains in Spanish when the requested page is out of range (BAD_USER_INPUT)', async () => {
    vi.mocked(fetch).mockImplementation(async (input) =>
      String(input).includes('/v1/academic-options')
        ? json(OPTIONS)
        : json({
            errors: [{ message: 'Offset must be between 0 and 25000', extensions: { code: 'BAD_USER_INPUT' } }],
          }),
    );
    await open();
    consult();

    const status = await screen.findByRole('status');
    expect(status.textContent).toContain(
      'La página pedida está fuera del rango que se puede consultar. Vuelve a la primera página o ajusta los filtros.',
    );
    expect(status.textContent).not.toContain('Offset must be');
  });
});

describe('StudentRiskList page size (TBL-109)', () => {
  const limits = () => graphqlVariables().map((variables) => variables.limit);
  const chooseSize = (size: string) => {
    const input = screen.getByRole('combobox', { name: 'Filas por página' });
    fireEvent.change(input, { target: { value: size } });
    fireEvent.keyDown(input, { key: 'Enter' });
  };

  beforeEach(() => {
    auth.permissions.clear();
    auth.permissions.add('prediction:results:read');
    window.localStorage.clear();
    vi.stubEnv('NEXT_PUBLIC_BFF_URL', 'http://bff.test');
    vi.stubGlobal('fetch', vi.fn());
    vi.stubGlobal('ResizeObserver', class {
      observe() { /* noop */ }
      unobserve() { /* noop */ }
      disconnect() { /* noop */ }
    });
  });
  afterEach(() => {
    cleanup();
    window.localStorage.clear();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('asks for 20 rows without ?size= and offers the free input with shortcuts up to 500 (C2)', async () => {
    mockServer();
    await open();
    consult();
    await screen.findByText('90001');

    expect(limits().at(-1)).toBe(20);
    const input = screen.getByRole('combobox', { name: 'Filas por página' }) as HTMLInputElement;
    expect(input.tagName).toBe('INPUT');
    expect(input.value).toBe('20');
    fireEvent.mouseDown(input);
    const shortcuts = screen
      .getAllByRole('option')
      .map((option) => option.textContent ?? '')
      .filter((label) => /^\d+$/.test(label));
    expect(shortcuts).toEqual(['10', '20', '50', '100', '200', '500']);
  });

  it('adjusts ?size=9999 to 500 and says so', async () => {
    mockServer();
    useRouter().replace('/riesgo?size=9999');
    await open();
    consult();
    await screen.findByText('90001');

    expect(limits().at(-1)).toBe(500);
    expect(screen.getByText('Máximo 500 filas por página')).toBeTruthy();
  });

  it('remembers 100 for /riesgo without ?size= and lets ?size=10 win without changing it (C6)', async () => {
    mockServer();
    await open();
    consult();
    await screen.findByText('90001');
    chooseSize('100');
    await waitFor(() => expect(limits().at(-1)).toBe(100));
    expect(window.localStorage.getItem('dss:table-size:/riesgo:')).toBe('100');
    cleanup();

    useRouter().replace('/riesgo');
    await open();
    consult();
    await screen.findByText('90001');
    await waitFor(() => expect(limits().at(-1)).toBe(100));
    expect((screen.getByRole('combobox', { name: 'Filas por página' }) as HTMLInputElement).value).toBe('100');
    cleanup();

    useRouter().replace('/riesgo?size=10');
    await open();
    consult();
    await screen.findByText('90001');
    await waitFor(() => expect(limits().at(-1)).toBe(10));
    expect(window.localStorage.getItem('dss:table-size:/riesgo:')).toBe('100');
  });
});
