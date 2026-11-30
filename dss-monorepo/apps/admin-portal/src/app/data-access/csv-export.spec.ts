import { afterEach, describe, expect, it, vi } from 'vitest';

import { CsvExportError, downloadCsvExport, filenameFromDisposition, usersExportUrl } from './csv-export';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('export URLs', () => {
  it('carries the filters, search and order of the users table and never page or size', () => {
    const url = new URL(
      usersExportUrl({
        page: 3,
        size: 50,
        sort: [{ field: 'email', direction: 'desc' }],
        q: 'ana',
        filters: { role: 'DECANO', active: 'false' },
      }),
      'http://portal',
    );
    expect(url.pathname).toBe('/api/admin/users/export');
    expect(url.searchParams.get('q')).toBe('ana');
    expect(url.searchParams.get('role')).toBe('DECANO');
    expect(url.searchParams.get('active')).toBe('false');
    expect(url.searchParams.get('sort')).toBe('email,desc');
    expect(url.searchParams.has('page')).toBe(false);
    expect(url.searchParams.has('size')).toBe(false);
    expect(usersExportUrl({})).toMatch(/\/api\/admin\/users\/export$/);
  });
});

describe('filenameFromDisposition', () => {
  it('reads the server file name and falls back when absent', () => {
    expect(filenameFromDisposition('attachment; filename="usuarios-20261130-1200.csv"', 'x.csv')).toBe('usuarios-20261130-1200.csv');
    expect(filenameFromDisposition(null, 'usuarios.csv')).toBe('usuarios.csv');
  });
});

describe('downloadCsvExport', () => {
  it('downloads the blob through a temporary link named by the server', async () => {
    const response = new Response('﻿a\r\n', {
      status: 200,
      headers: { 'content-disposition': 'attachment; filename="auditoria-20261130-1200.csv"' },
    });
    const fetchMock = vi.fn().mockResolvedValue(response);
    vi.stubGlobal('fetch', fetchMock);
    const createObjectURL = vi.fn().mockReturnValue('blob:csv');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    await downloadCsvExport('/api/admin/iam/audit/export?actor=ana', 'auditoria.csv');

    expect(fetchMock).toHaveBeenCalledWith('/api/admin/iam/audit/export?actor=ana', expect.objectContaining({ credentials: 'include' }));
    expect(click).toHaveBeenCalledTimes(1);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:csv');
  });

  it.each([
    [422, { error: 'Export too large', detail: 'La exportación supera el máximo de 10000 filas; aplica más filtros.' }, 'La exportación supera el máximo de 10000 filas; aplica más filtros.'],
    [403, { error: 'Export forbidden' }, 'Tu cuenta no tiene permiso para exportar.'],
    [400, { error: 'Parámetros de consulta no válidos: Orden no válido.', code: 'INVALID_QUERY' }, 'Parámetros de consulta no válidos: Orden no válido.'],
  ])('rejects a %s with the server message', async (status, body, message) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status })));

    const failure = await downloadCsvExport('/x', 'x.csv').catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(CsvExportError);
    expect((failure as CsvExportError).message).toBe(message);
    expect((failure as CsvExportError).status).toBe(status);
  });

  it('falls back to a local message when the body is not JSON', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('boom', { status: 502 })));
    await expect(downloadCsvExport('/x', 'x.csv')).rejects.toThrow('No se pudo exportar el CSV (502).');
  });
});
