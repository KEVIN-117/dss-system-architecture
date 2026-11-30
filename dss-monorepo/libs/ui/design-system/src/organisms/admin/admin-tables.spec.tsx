import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminDatasources } from './admin-datasources';
import { AdminSchemas } from './admin-schemas';
import type { AdminDatasourceRecord, AdminSchemaRecord } from './types';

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
  Element.prototype.scrollIntoView ??= () => undefined;
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => undefined;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const schemas: AdminSchemaRecord[] = [
  { id: 'academic', name: 'Academic', path: '/datasources/Academic.xml', type: 'Mondrian' },
  { id: 'retention', name: 'Retention', path: '/datasources/Retention.xml', type: 'Mondrian' },
];

const datasources: AdminDatasourceRecord[] = [
  {
    id: 'ds1',
    name: 'DW principal',
    connectiontype: 'MONDRIAN',
    location: 'jdbc:postgresql://u:topsecret@db:5432/dw?password=hunter2',
    schemaName: 'academic.xml',
  },
  { id: 'ds2', name: 'Servidor XMLA', connectiontype: 'XMLA', location: 'https://olap/xmla' },
];

const noop = () => undefined;

describe('AdminSchemas', () => {
  const props = { schemas, onUpload: noop, onDelete: noop };

  it('renders the schemas in a DataTable with row actions', () => {
    const onView = vi.fn();
    const onDelete = vi.fn();
    render(<AdminSchemas {...props} onView={onView} onDelete={onDelete} />);
    expect(screen.getByRole('table', { name: 'Repositorio de esquemas' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Ruta en el repositorio' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ver Academic' }));
    expect(onView).toHaveBeenCalledWith(schemas[0]);
    expect(screen.getByRole('button', { name: 'Eliminar Retention' })).toBeTruthy();
  });

  it('shows the empty message and the load error with a retry', () => {
    const onRefresh = vi.fn();
    const { rerender } = render(<AdminSchemas {...props} schemas={[]} />);
    expect(screen.getByText('Aún no hay esquemas en el repositorio.')).toBeTruthy();
    rerender(<AdminSchemas {...props} schemas={[]} error="503" onRefresh={onRefresh} />);
    expect(screen.getByText('503')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(onRefresh).toHaveBeenCalled();
  });
});

describe('AdminDatasources', () => {
  const props = {
    datasources,
    onCreate: noop,
    onUpdate: noop,
    onDelete: noop,
    onReconnect: noop,
  };

  it('lists the connections with masked endpoints and never leaks credentials', () => {
    render(<AdminDatasources {...props} />);
    const table = screen.getByRole('table', { name: 'Fuentes registradas' });
    expect(within(table).getByText('DW principal')).toBeTruthy();
    expect(table.textContent).not.toContain('topsecret');
    expect(table.textContent).not.toContain('hunter2');
    expect(within(table).getByText('Sin esquema asociado')).toBeTruthy();
  });

  it('keeps edit, delete and reconnect actions per row', () => {
    render(<AdminDatasources {...props} />);
    expect(screen.getByRole('button', { name: 'Editar conexión DW principal' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Eliminar conexión DW principal' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Actualizar conexión DW principal' })).toBeTruthy();
  });
});
