import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { serializeListQuery } from '@dss-monorepo/list-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ listAudit: vi.fn() }));
const { useHasPermission } = vi.hoisted(() => ({ useHasPermission: vi.fn() }));
const { downloadCsvExport } = vi.hoisted(() => ({ downloadCsvExport: vi.fn() }));
vi.mock('@dss-monorepo/rbac', () => ({ useHasPermission }));
vi.mock('next/navigation', async () => (await import('../lib/navigation-mock')).navigationMock('/audit'));
vi.mock('../data-access/csv-export', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../data-access/csv-export')>()),
  downloadCsvExport,
}));
vi.mock('../data-access/iam-audit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../data-access/iam-audit')>()),
  ...api,
}));

import * as navigation from 'next/navigation';
import { AUDIT_ACTIONS, auditDiff, auditExportUrl, type AuditEntry } from '../data-access/iam-audit';
import { AdminAuditPage } from './AdminAuditPage';

const entry = (overrides: Partial<AuditEntry> = {}): AuditEntry => ({
  id: '0b6f8c1e-1a2b-4c3d-8e9f-001122334455',
  occurredAt: '2026-11-20T14:30:00Z',
  actor: { keycloakId: 'kc-1', username: 'ana.admin', ipAddress: '10.0.0.5' },
  action: 'ROLE_UPDATED',
  targetType: 'ROLE',
  targetId: 'AUDITOR',
  before: { description: 'Auditor', portal: null },
  after: { description: 'Auditor externo', portal: null },
  outcome: 'SUCCESS',
  failureReason: null,
  completedAt: '2026-11-20T14:30:01Z',
  ...overrides,
});

const page = (items: AuditEntry[], totalElements = items.length, number = 0) => ({
  items, page: number, size: 20, totalElements, totalPages: Math.ceil(totalElements / 20), sort: [],
});

const firstPage = () => page([
  entry(),
  entry({
    id: '0b6f8c1e-1a2b-4c3d-8e9f-001122334456',
    action: 'CLIENT_SECRET_ROTATED',
    targetType: 'CLIENT',
    targetId: 'portal-becas',
    before: null,
    after: { secret: '[REDACTED]' },
    outcome: 'FAILURE',
    failureReason: 'Keycloak no respondió',
    actor: { username: null, keycloakId: null },
  }),
], 45);

/** The query string the page sent to the BFF in its latest call. */
const lastQuery = () => {
  const [query] = api.listAudit.mock.calls.at(-1) as [Parameters<typeof serializeListQuery>[0]];
  return serializeListQuery(query);
};

const SIZE_KEY = 'dss:table-size:/audit:';

beforeEach(() => {
  window.localStorage.clear();
  vi.clearAllMocks();
  useHasPermission.mockReturnValue(false);
  downloadCsvExport.mockResolvedValue(undefined);
  api.listAudit.mockResolvedValue(firstPage());
});

describe('auditDiff', () => {
  it('merges keys and flags the changed ones', () => {
    expect(auditDiff({ a: 1, b: [1] }, { b: [1], c: 'x' })).toEqual([
      { key: 'a', before: 1, after: undefined, changed: true },
      { key: 'b', before: [1], after: [1], changed: false },
      { key: 'c', before: undefined, after: 'x', changed: true },
    ]);
  });
});

describe('auditExportUrl', () => {
  it('carries the search, filters and order of the table, without page or size', () => {
    const url = auditExportUrl({
      page: 2,
      size: 50,
      sort: [{ field: 'actor', direction: 'asc' }],
      q: 'ana',
      filters: { targetType: 'ROLE', from: '2026-11-01T04:00:00.000Z' },
    });
    const params = new URL(url, 'http://portal').searchParams;

    expect(new URL(url, 'http://portal').pathname).toBe('/api/admin/iam/audit/export');
    expect(params.get('q')).toBe('ana');
    expect(params.get('targetType')).toBe('ROLE');
    expect(params.get('from')).toBe('2026-11-01T04:00:00.000Z');
    expect(params.get('sort')).toBe('actor,asc');
    expect(params.has('page')).toBe(false);
    expect(params.has('size')).toBe(false);
    expect(AUDIT_ACTIONS['USERS_EXPORTED']).toBe('Usuarios exportados');
    expect(AUDIT_ACTIONS['AUDIT_EXPORTED']).toBe('Auditoría exportada');
  });
});

/** The in-memory router of the `next/navigation` mock above. */
const router = navigation as unknown as {
  useRouter: () => { replace: (url: string) => void };
  currentQuery: () => string;
};

describe('AdminAuditPage', () => {
  it('takes any page size the user types and keeps it in the URL', async () => {
    render(<AdminAuditPage />);
    await screen.findByText('ana.admin');

    const size = screen.getByLabelText('Filas por página');
    expect(size.tagName).toBe('INPUT');
    fireEvent.change(size, { target: { value: '37' } });
    fireEvent.keyDown(size, { key: 'Enter' });

    await waitFor(() => expect(api.listAudit).toHaveBeenLastCalledWith(
      expect.objectContaining({ size: 37 }), expect.any(AbortSignal)));
    expect(lastQuery().get('size')).toBe('37');
    expect(router.currentQuery()).toContain('size=37');
  });

  it('opens with the size remembered for the table and asks the server for it once', async () => {
    window.localStorage.setItem(SIZE_KEY, '37');
    render(<AdminAuditPage />);
    await screen.findByText('ana.admin');

    expect(api.listAudit).toHaveBeenCalledTimes(1);
    expect(api.listAudit).toHaveBeenCalledWith(expect.objectContaining({ size: 37 }), expect.any(AbortSignal));
    expect((screen.getByLabelText('Filas por página') as HTMLInputElement).value).toBe('37');
  });

  it('prefers the size in the URL and keeps it while paging, without touching the remembered one', async () => {
    window.localStorage.setItem(SIZE_KEY, '37');
    router.useRouter().replace('/audit?size=20');
    render(<AdminAuditPage />);
    await screen.findByText('ana.admin');
    expect(lastQuery().get('size')).toBe('20');

    fireEvent.click(screen.getByRole('button', { name: 'Página siguiente' }));
    await waitFor(() => expect(lastQuery().get('page')).toBe('1'));
    expect(lastQuery().get('size')).toBe('20');
    fireEvent.click(screen.getByRole('button', { name: 'Fecha' }));
    await waitFor(() => expect(lastQuery().getAll('sort')).toEqual(['occurredAt,asc']));
    expect(lastQuery().get('size')).toBe('20');
    expect(window.localStorage.getItem(SIZE_KEY)).toBe('37');
  });

  it('goes to the default size and remembers it when it is picked over another remembered size', async () => {
    window.localStorage.setItem(SIZE_KEY, '37');
    render(<AdminAuditPage />);
    await screen.findByText('ana.admin');

    const size = screen.getByLabelText('Filas por página');
    fireEvent.change(size, { target: { value: '20' } });
    fireEvent.keyDown(size, { key: 'Enter' });

    await waitFor(() => expect(lastQuery().get('size')).toBe('20'));
    expect(window.localStorage.getItem(SIZE_KEY)).toBe('20');
  });

  it('remembers the size typed by the user', async () => {
    render(<AdminAuditPage />);
    await screen.findByText('ana.admin');

    const size = screen.getByLabelText('Filas por página');
    fireEvent.change(size, { target: { value: '37' } });
    fireEvent.blur(size);

    await waitFor(() => expect(lastQuery().get('size')).toBe('37'));
    expect(window.localStorage.getItem(SIZE_KEY)).toBe('37');
  });

  it.each(['abc', '0', '9999'])('ignores the stored size %j', async (stored) => {
    window.localStorage.setItem(SIZE_KEY, stored);
    render(<AdminAuditPage />);
    await screen.findByText('ana.admin');

    expect(lastQuery().get('size')).toBe('20');
    expect(screen.queryByRole('status', { name: /Máximo|Mínimo/ })).toBeNull();
    expect(screen.queryByText(/Máximo \d+ filas|Mínimo 1 fila/)).toBeNull();
  });

  it('offers the shortcuts and a pick changes the size once, back on the first page', async () => {
    render(<AdminAuditPage />);
    await screen.findByText('ana.admin');
    fireEvent.click(screen.getByRole('button', { name: 'Página siguiente' }));
    await waitFor(() => expect(lastQuery().get('page')).toBe('1'));
    const calls = api.listAudit.mock.calls.length;

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Filas por página' }));
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['10', '20', '50', '100', '200', '500']);
    fireEvent.click(screen.getByRole('option', { name: '100' }));

    await waitFor(() => expect(lastQuery().get('size')).toBe('100'));
    expect(lastQuery().get('page')).toBe('0');
    expect(api.listAudit).toHaveBeenCalledTimes(calls + 1);
    expect(window.localStorage.getItem(SIZE_KEY)).toBe('100');
  });

  it('adjusts an oversized size typed in the control and never sends it', async () => {
    render(<AdminAuditPage />);
    await screen.findByText('ana.admin');

    const size = screen.getByLabelText('Filas por página');
    fireEvent.change(size, { target: { value: '1000' } });
    fireEvent.blur(size);

    await waitFor(() => expect(lastQuery().get('size')).toBe('500'));
    expect(screen.getByText('Máximo 500 filas por página')).toBeTruthy();
    for (const [query] of api.listAudit.mock.calls as [{ size: number }][]) {
      expect(query.size).toBeLessThanOrEqual(500);
    }
  });

  it('adjusts /audit?size=99999 to 500 with the notice and rewrites the URL', async () => {
    router.useRouter().replace('/audit?size=99999');
    render(<AdminAuditPage />);
    await screen.findByText('ana.admin');

    await waitFor(() => expect(screen.getByText('Máximo 500 filas por página')).toBeTruthy());
    expect(api.listAudit).not.toHaveBeenCalledWith(expect.objectContaining({ size: 99999 }), expect.anything());
    expect(lastQuery().get('size')).toBe('500');
    expect(router.currentQuery()).toContain('size=500');
  });

  it('lists entries with readable labels from the page the server returned', async () => {
    render(<AdminAuditPage />);
    const table = await screen.findByRole('table', { name: 'Registros de auditoría' });
    const rows = within(table).getAllByRole('row').filter((row) => row.closest('tbody'));

    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('ana.admin');
    expect(rows[0].textContent).toContain('Rol actualizado');
    expect(rows[0].textContent).toContain('Correcto');
    expect(rows[1].textContent).toContain('Sistema');
    expect(rows[1].textContent).toContain('Fallido');
    expect(screen.getByText('Mostrando 1–20 de 45')).toBeTruthy();
  });

  it('asks the server for the first page, newest first', async () => {
    render(<AdminAuditPage />);
    await screen.findByText('ana.admin');

    expect(api.listAudit).toHaveBeenCalledTimes(1);
    expect(api.listAudit).toHaveBeenCalledWith(expect.objectContaining({ page: 0, size: 20 }), expect.any(AbortSignal));
    const params = lastQuery();
    expect(params.get('page')).toBe('0');
    expect(params.get('size')).toBe('20');
    expect(params.get('sort')).toBe('occurredAt,desc');
    expect(params.has('q')).toBe(false);
  });

  it('sorts on the server: the date flips its direction, another column replaces it', async () => {
    render(<AdminAuditPage />);
    await screen.findByText('ana.admin');

    fireEvent.click(screen.getByRole('button', { name: 'Fecha' }));
    await waitFor(() => expect(lastQuery().getAll('sort')).toEqual(['occurredAt,asc']));

    fireEvent.click(screen.getByRole('button', { name: 'Actor' }));
    await waitFor(() => expect(lastQuery().getAll('sort')).toEqual(['actor,asc']));
    expect(lastQuery().get('page')).toBe('0');
  });

  it('does not offer sorting by the columns the BFF cannot sort', async () => {
    render(<AdminAuditPage />);
    await screen.findByText('ana.admin');

    expect(screen.queryByRole('button', { name: 'Objetivo' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Tipo de objetivo' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Resultado' })).toBeTruthy();
  });

  it('filters by column and goes back to the first page', async () => {
    render(<AdminAuditPage />);
    await screen.findByText('ana.admin');
    fireEvent.click(screen.getByRole('button', { name: 'Página siguiente' }));
    await waitFor(() => expect(lastQuery().get('page')).toBe('1'));

    fireEvent.change(screen.getByLabelText('Filtrar por Acción'), { target: { value: 'CLIENT_SECRET_ROTATED' } });
    await waitFor(() => expect(lastQuery().get('action')).toBe('CLIENT_SECRET_ROTATED'));
    expect(lastQuery().get('page')).toBe('0');

    fireEvent.change(screen.getByLabelText('Filtrar por Tipo de objetivo'), { target: { value: 'CLIENT' } });
    await waitFor(() => expect(lastQuery().get('targetType')).toBe('CLIENT'));
    expect(lastQuery().get('action')).toBe('CLIENT_SECRET_ROTATED');
  });

  it('sends a text filter once the user stops typing', async () => {
    render(<AdminAuditPage />);
    await screen.findByText('ana.admin');

    fireEvent.change(screen.getByLabelText('Filtrar por Actor'), { target: { value: 'ana.admin' } });

    await waitFor(() => expect(lastQuery().get('actor')).toBe('ana.admin'));
  });

  it('filters by outcome with the quick filter', async () => {
    render(<AdminAuditPage />);
    await screen.findByText('ana.admin');

    fireEvent.click(within(screen.getByRole('group', { name: 'Resultado' })).getByRole('button', { name: 'Fallido' }));

    await waitFor(() => expect(lastQuery().get('outcome')).toBe('FAILURE'));
  });

  it('sends the date range as local day boundaries with the last day included', async () => {
    render(<AdminAuditPage />);
    await screen.findByText('ana.admin');

    fireEvent.change(screen.getByLabelText('Filtrar por Fecha: desde'), { target: { value: '2026-11-01' } });
    await waitFor(() => expect(lastQuery().get('from')).toBe(new Date(2026, 10, 1).toISOString()));
    fireEvent.change(screen.getByLabelText('Filtrar por Fecha: hasta'), { target: { value: '2026-11-20' } });

    await waitFor(() => expect(lastQuery().get('to')).toBe(new Date(2026, 10, 21).toISOString()));
    expect(lastQuery().get('from')).toBe(new Date(2026, 10, 1).toISOString());
  });

  it('searches on the server', async () => {
    render(<AdminAuditPage />);
    await screen.findByText('ana.admin');

    fireEvent.change(screen.getByLabelText('Buscar en Registros de auditoría'), { target: { value: 'rotado' } });

    await waitFor(() => expect(lastQuery().get('q')).toBe('rotado'));
    expect(lastQuery().get('page')).toBe('0');
  });

  it('pages through the results', async () => {
    render(<AdminAuditPage />);
    await screen.findByText('ana.admin');

    fireEvent.click(screen.getByRole('button', { name: 'Página siguiente' }));
    await waitFor(() => expect(lastQuery().get('page')).toBe('1'));

    fireEvent.click(screen.getByRole('button', { name: 'Página 3' }));
    await waitFor(() => expect(lastQuery().get('page')).toBe('2'));
  });

  it('keeps the rows on screen, dimmed, while the next page loads', async () => {
    render(<AdminAuditPage />);
    await screen.findByText('ana.admin');
    let release: (value: unknown) => void = () => undefined;
    api.listAudit.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));

    fireEvent.click(screen.getByRole('button', { name: 'Página siguiente' }));

    const table = screen.getByRole('table', { name: 'Registros de auditoría' });
    await waitFor(() => expect(table.getAttribute('aria-busy')).toBe('true'));
    expect(screen.getByText('ana.admin')).toBeTruthy();
    expect(table.querySelector('tbody')?.getAttribute('data-refetching')).toBe('true');

    await act(async () => release(page([entry({ actor: { username: 'luis.rector' } })], 45, 1)));

    expect(await screen.findByText('luis.rector')).toBeTruthy();
    expect(table.getAttribute('aria-busy')).toBeNull();
  });

  it('shows before and after in the detail, highlighting changes', async () => {
    render(<AdminAuditPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Ver detalle: Rol actualizado AUDITOR' }));
    const sheet = await screen.findByRole('dialog', { name: 'Detalle de auditoría' });
    const rows = within(within(sheet).getByRole('table', { name: 'Cambios registrados' })).getAllByRole('row').slice(1);

    expect(rows[0].textContent).toContain('description');
    expect(rows[0].textContent).toContain('(cambió)');
    expect(rows[0].textContent).toContain('Auditor externo');
    expect(rows[1].textContent).not.toContain('(cambió)');
    expect(sheet.textContent).toContain('10.0.0.5');
  });

  it('shows the failure reason and redacted values', async () => {
    render(<AdminAuditPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Ver detalle: Secreto rotado portal-becas' }));
    const sheet = await screen.findByRole('dialog', { name: 'Detalle de auditoría' });

    expect(sheet.textContent).toContain('Keycloak no respondió');
    expect(sheet.textContent).toContain('[REDACTED]');
  });

  it('offers a retry when the service fails', async () => {
    api.listAudit.mockRejectedValueOnce(new Error('Auditoría no disponible'));
    render(<AdminAuditPage />);

    expect((await screen.findByRole('alert')).textContent).toContain('Auditoría no disponible');
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('ana.admin')).toBeTruthy();
    expect(api.listAudit).toHaveBeenCalledTimes(2);
  });

  it('no longer has the standalone filter form', async () => {
    render(<AdminAuditPage />);
    await screen.findByText('ana.admin');

    expect(screen.queryByRole('form', { name: 'Filtros de auditoría' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Filtrar' })).toBeNull();
  });

  describe('CSV export (TBL-103.4, single entry point in the table)', () => {
    it('is hidden without iam:audit:export', async () => {
      render(<AdminAuditPage />);
      await screen.findByText('Mostrando 1–20 de 45');

      expect(screen.queryByRole('button', { name: 'Exportar CSV' })).toBeNull();
      expect(useHasPermission).toHaveBeenCalledWith('iam:audit:export');
    });

    it('is shown with the permission, once, and downloads with the current state, without page or size', async () => {
      useHasPermission.mockReturnValue(true);
      render(<AdminAuditPage />);
      await screen.findByText('Mostrando 1–20 de 45');
      fireEvent.change(screen.getByLabelText('Filtrar por Resultado'), { target: { value: 'FAILURE' } });
      fireEvent.change(screen.getByLabelText('Filtrar por Fecha: desde'), { target: { value: '2026-11-01' } });
      fireEvent.click(screen.getByRole('button', { name: 'Fecha' }));
      await waitFor(() => expect(lastQuery().get('sort')).toBe('occurredAt,asc'));
      fireEvent.click(screen.getByRole('button', { name: 'Página siguiente' }));
      await waitFor(() => expect(lastQuery().get('page')).toBe('1'));

      expect(screen.getAllByRole('button', { name: 'Exportar CSV' })).toHaveLength(1);
      fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }));

      await waitFor(() => expect(downloadCsvExport).toHaveBeenCalledTimes(1));
      const [url, filename] = downloadCsvExport.mock.calls[0] as [string, string];
      const parsed = new URL(url, 'http://portal');
      expect(parsed.pathname).toBe('/api/admin/iam/audit/export');
      expect(parsed.searchParams.get('outcome')).toBe('FAILURE');
      expect(parsed.searchParams.get('from')).toBe(new Date(2026, 10, 1).toISOString());
      expect(parsed.searchParams.get('sort')).toBe('occurredAt,asc');
      expect(parsed.searchParams.has('page')).toBe(false);
      expect(parsed.searchParams.has('size')).toBe(false);
      expect(filename).toBe('auditoria.csv');
    });

    it('shows the server message when the export is refused', async () => {
      useHasPermission.mockReturnValue(true);
      downloadCsvExport.mockRejectedValue(new Error('La exportación supera el máximo de 10000 filas; aplica más filtros.'));
      render(<AdminAuditPage />);
      await screen.findByText('Mostrando 1–20 de 45');

      fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }));

      expect((await screen.findByRole('alert')).textContent).toContain('aplica más filtros');
    });
  });
});
