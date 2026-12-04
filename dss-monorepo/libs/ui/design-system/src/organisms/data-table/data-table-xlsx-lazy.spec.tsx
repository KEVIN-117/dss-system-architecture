import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DataTable } from './data-table';
import { COLUMNS, ROWS, stubBrowserApis, type AuditRow } from './test-utils';

const library = vi.hoisted(() => ({ loads: 0, fail: false }));
vi.mock('write-excel-file/universal', async (importOriginal) => {
  library.loads += 1;
  if (library.fail) throw new Error('chunk not found');
  return importOriginal();
});

const downloads: string[] = [];
const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };

beforeEach(() => {
  stubBrowserApis();
  downloads.length = 0;
  URL.createObjectURL = () => 'blob:test';
  URL.revokeObjectURL = () => undefined;
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    downloads.push(this.download);
  });
});
afterEach(() => {
  cleanup();
  URL.createObjectURL = original.create;
  URL.revokeObjectURL = original.revoke;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Excel library loading', () => {
  it('is not loaded with the page, and a load failure is announced (C5, C6)', async () => {
    library.fail = true;
    render(
      <DataTable<AuditRow>
        caption="Registros"
        columns={COLUMNS}
        data={ROWS}
        getRowId={(r) => r.id}
        exportCsv={{ filename: 'auditoria.csv' }}
        exportXlsx
      />,
    );
    expect(library.loads).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }));
    expect(library.loads).toBe(0);

    const button = screen.getByRole('button', { name: 'Exportar Excel' }) as HTMLButtonElement;
    fireEvent.click(button);
    const alert = await screen.findByRole('alert');
    expect(library.loads).toBe(1);
    expect(alert.textContent).toBe(
      'No se pudo generar el archivo de Excel. Inténtalo de nuevo o recarga la página.',
    );
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-busy')).toBeNull();
    expect(downloads).toEqual(['auditoria.csv']);
  });
});
