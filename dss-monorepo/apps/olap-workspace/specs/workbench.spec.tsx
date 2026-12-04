import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import WorkbenchPage from '../src/app/(workspace)/workbench/page';

const mocks = vi.hoisted(() => ({ permissions: new Set<string>() }));

vi.mock('@dss-monorepo/auth', () => ({
  useAuth: () => ({
    user: { username: 'decano' },
    hasPermission: (permission: string) => mocks.permissions.has(permission),
  }),
}));

vi.mock('@dss-monorepo/charts', () => ({ SaikuChart: () => null }));

vi.mock('@dss-monorepo/olap-data-access', () => {
  const cube = {
    connection: 'c',
    catalog: 'Cat',
    schema: 'Sch',
    name: 'Cubo',
    uniqueName: 'c/Cubo',
    caption: 'Cubo',
  };
  return {
    listOlapConnections: vi.fn().mockResolvedValue([
      { name: 'c', catalogs: [{ name: 'Cat', schemas: [{ name: 'Sch', cubes: [cube] }] }] },
    ]),
    executeMdxQuery: vi.fn().mockResolvedValue({
      query: { name: 'Q1' },
      cellset: [
        [
          { value: 'Facultad', type: 'ROW_HEADER_HEADER' },
          { value: 'Inscripciones', type: 'COLUMN_HEADER' },
        ],
        [
          { value: 'Tecnología', type: 'ROW_HEADER' },
          { value: '102', type: 'DATA_CELL', properties: { raw: '102' } },
        ],
      ],
    }),
    previewSqlQuery: vi.fn().mockResolvedValue({ sql: 'SELECT 1' }),
    drillthrough: vi.fn().mockResolvedValue({
      cellset: [[{ value: 'Estudiante' }], [{ value: 'Zoila' }], [{ value: 'Álvaro' }]],
    }),
  };
});

const WAIT = { timeout: 15_000 };

beforeEach(() => {
  mocks.permissions = new Set();
  // The history of the workbench lives in localStorage; each test gets an empty in-memory one.
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
    clear: () => store.clear(),
  });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {
        /* noop */
      }
      unobserve() {
        /* noop */
      }
      disconnect() {
        /* noop */
      }
    },
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Waits for the cube to load, runs the query and opens the detail of the data cell. */
async function openCellDetail() {
  render(<WorkbenchPage />);
  await screen.findByText('FROM [Cubo]', undefined, WAIT);
  fireEvent.click(screen.getByRole('button', { name: /Ejecutar/ }));
  fireEvent.click(await screen.findByText('102', undefined, WAIT));
  await screen.findByRole('table', { name: 'Resultados de detalle de celda' }, WAIT);
}

describe('Workbench page export permission (EXP-010)', () => {
  it('hides "Exportar CSV" in the cell detail without reports:export', async () => {
    await openCellDetail();
    expect(screen.queryByRole('button', { name: 'Exportar CSV' })).toBeNull();
  }, 30_000);

  it('shows "Exportar CSV" in the cell detail with reports:export', async () => {
    mocks.permissions = new Set(['reports:export']);
    await openCellDetail();
    expect(screen.getByRole('button', { name: 'Exportar CSV' })).toBeTruthy();
  }, 30_000);
});
