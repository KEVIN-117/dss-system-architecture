import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { QueryResult, SaikuConnection, SaikuCube } from '@dss-monorepo/olap-models';
import { MdxWorkbench } from './mdx-workbench';

const CUBE = {
  connection: 'c',
  catalog: 'Cat',
  schema: 'Sch',
  name: 'Cubo',
  uniqueName: 'c/Cubo',
  caption: 'Cubo',
} as unknown as SaikuCube;

const CONNECTIONS = [
  { name: 'c', catalogs: [{ name: 'Cat', schemas: [{ name: 'Sch', cubes: [CUBE] }] }] },
] as unknown as SaikuConnection[];

const RESULT = {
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
} as unknown as QueryResult;

beforeEach(() => {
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

/** Runs the query, clicks the data cell and waits for the cell detail to show. */
async function openCellDetail(canExport?: boolean) {
  render(
    <MdxWorkbench
      connections={CONNECTIONS}
      selectedCube={CUBE}
      initialMdx="SELECT FROM [Cubo]"
      onExecuteMdx={vi.fn().mockResolvedValue(RESULT)}
      onDrillthrough={vi.fn().mockResolvedValue({ columns: ['Estudiante'], rows: [['Zoila'], ['Álvaro']] })}
      canExport={canExport}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: /Ejecutar/ }));
  fireEvent.click(await screen.findByText('102'));
  await screen.findByRole('table', { name: 'Resultados de detalle de celda' });
}

describe('MdxWorkbench export permission (EXP-005)', () => {
  it('offers the CSV export of the cell detail by default', async () => {
    await openCellDetail();
    expect(screen.getByRole('button', { name: 'Exportar CSV' })).toBeTruthy();
  });

  it('hides the CSV export of the cell detail with canExport={false}', async () => {
    await openCellDetail(false);
    expect(screen.queryByRole('button', { name: 'Exportar CSV' })).toBeNull();
    expect(screen.getByRole('searchbox', { name: /Buscar en/ })).toBeTruthy();
  });
});
