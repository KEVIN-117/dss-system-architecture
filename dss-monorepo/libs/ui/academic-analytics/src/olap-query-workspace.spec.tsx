import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { OlapQueryWorkspace } from './olap-query-workspace';

const mocks = vi.hoisted(() => ({
  permissions: new Set<string>(),
  getLevelMembers: vi.fn(),
}));

const CUBE = {
  connection: 'c',
  catalog: 'Other',
  schema: 'Other',
  name: 'Cubo',
  uniqueName: 'c/Cubo',
  caption: 'Cubo',
};

vi.mock('@dss-monorepo/auth', () => ({
  useAuth: () => ({
    user: { username: 'rector' },
    hasPermission: (p: string) => mocks.permissions.has(p),
  }),
}));

vi.mock('@dss-monorepo/charts', () => ({
  CHART_TYPES: [],
  SaikuChart: () => null,
}));

vi.mock('@dss-monorepo/olap-data-access', () => {
  const axis = (location: string) => ({
    location,
    mdx: null,
    filters: [],
    sortOrder: null,
    sortEvaluationLiteral: null,
    hierarchizeMode: null,
    hierarchies: [],
    nonEmpty: true,
  });
  return {
    drillthrough: vi.fn(),
    executeQuery: vi.fn(),
    getQueryMdx: vi.fn(),
    deserializeQueryFromHash: () => null,
    serializeQueryToHash: () => 'x',
    getLevelMembers: mocks.getLevelMembers,
    listOlapConnections: async () => [
      { catalogs: [{ schemas: [{ cubes: [CUBE] }] }] },
    ],
    getCubeMetadata: async () => ({
      measures: [],
      dimensions: [
        {
          name: 'Programa',
          uniqueName: '[Programa]',
          caption: 'Programa',
          hierarchies: [
            {
              name: 'Programa',
              uniqueName: '[Programa]',
              caption: 'Programa',
              levels: [
                { name: 'Carrera', uniqueName: '[Programa].[Carrera]', caption: 'Carrera' },
              ],
            },
          ],
        },
      ],
    }),
    newQuery: (cube: unknown) => ({
      name: 'q',
      cube,
      queryType: 'OLAP',
      type: 'QUERYMODEL',
      queryModel: {
        axes: {
          FILTER: axis('FILTER'),
          COLUMNS: axis('COLUMNS'),
          ROWS: axis('ROWS'),
          PAGES: axis('PAGES'),
        },
        details: { axis: 'COLUMNS', location: 'TOP', measures: [] },
      },
    }),
  };
});

// Light stand-ins: they expose just the props the workspace wires up.
vi.mock('@dss-monorepo/design-system', () => ({
  Button: ({ children, ...p }: React.ComponentProps<'button'>) => (
    <button {...p}>{children}</button>
  ),
  Select: () => null,
  DrillthroughResultModal: () => null,
  FilterModal: () => null,
  LimitModal: () => null,
  MDXModal: () => null,
  OrderModal: () => null,
  CubePicker: ({ onCubeChange }: { onCubeChange: (c: unknown) => void }) => (
    <button onClick={() => onCubeChange(CUBE)}>elegir-cubo</button>
  ),
  DimensionList: ({
    onOpenMemberFilter,
  }: {
    onOpenMemberFilter: (d: string, h: string, l?: string, c?: string) => void;
  }) => (
    <button
      onClick={() =>
        onOpenMemberFilter('[Programa]', '[Programa]', '[Programa].[Carrera]', 'Carrera')
      }
    >
      filtrar-miembros
    </button>
  ),
  QueryCanvas: ({
    axes,
    onOpenFilterModal,
  }: {
    axes: Record<string, { id: string }[]>;
    onOpenFilterModal?: (a: string) => void;
  }) => (
    <div>
      <p data-testid="filter-axis">{axes.FILTER.map((i) => i.id).join(',')}</p>
      {onOpenFilterModal && <button>Filtro avanzado</button>}
    </div>
  ),
  CellsetTable: ({ onDrillthrough }: { onDrillthrough?: unknown }) => (
    <div>{onDrillthrough ? 'drill-on' : 'drill-off'}</div>
  ),
  MemberSelectionModal: ({
    open,
    error,
    members,
    loading,
    onSearch,
    truncatedAt,
    onApply,
  }: {
    open: boolean;
    error?: string;
    members: { uniqueName: string }[];
    loading?: boolean;
    onSearch?: (q: string) => void;
    truncatedAt?: number;
    onApply: (s: string[], t: 'INCLUSION' | 'EXCLUSION') => void;
  }) =>
    open ? (
      <div>
        {error && <p role="alert">{error}</p>}
        <p data-testid="members">{members.map((m) => m.uniqueName).join(',')}</p>
        <p data-testid="loading">{String(Boolean(loading))}</p>
        <p data-testid="truncated">{String(truncatedAt)}</p>
        <button onClick={() => onSearch?.('a')}>buscar-a</button>
        <button onClick={() => onSearch?.('b')}>buscar-b</button>
        <button onClick={() => onApply(['[Programa].[Carrera].[SIS]'], 'INCLUSION')}>
          aplicar
        </button>
      </div>
    ) : null,
}));

async function openWorkspace() {
  render(<OlapQueryWorkspace />);
  fireEvent.click(await screen.findByText('elegir-cubo'));
  return screen.findByText('filtrar-miembros');
}

describe('OlapQueryWorkspace', () => {
  beforeEach(() => {
    mocks.permissions = new Set();
    mocks.getLevelMembers.mockReset();
  });
  afterEach(cleanup);

  it('applies a member selection on a hierarchy that is on no axis by adding it to FILTER', async () => {
    mocks.getLevelMembers.mockResolvedValue([
      { name: 'SIS', uniqueName: '[Programa].[Carrera].[SIS]', caption: 'Sistemas' },
    ]);
    fireEvent.click(await openWorkspace());
    fireEvent.click(await screen.findByText('aplicar'));
    await waitFor(() =>
      expect(screen.getByTestId('filter-axis').textContent).toBe('[Programa]'),
    );
    expect(mocks.getLevelMembers).toHaveBeenCalledWith(
      'rector',
      expect.objectContaining({ name: 'Cubo' }),
      'Programa',
      'Programa',
      'Carrera',
      { limit: 500 },
    );
  });

  it('shows the error when the level members cannot be loaded', async () => {
    mocks.getLevelMembers.mockRejectedValue(new Error('403'));
    fireEvent.click(await openWorkspace());
    expect((await screen.findByRole('alert')).textContent).toContain('403');
  });

  it('hides admin-only actions without olap:admin', async () => {
    await openWorkspace();
    expect(screen.queryByText('Ver MDX')).toBeNull();
    expect(screen.queryByText('Filtro avanzado')).toBeNull();
    expect(screen.getByText('drill-off')).toBeTruthy();
  });

  it('shows admin-only actions with olap:admin', async () => {
    mocks.permissions = new Set(['olap:admin']);
    await openWorkspace();
    expect(screen.getByText('Ver MDX')).toBeTruthy();
    expect(screen.getByText('Filtro avanzado')).toBeTruthy();
    expect(screen.getByText('drill-on')).toBeTruthy();
  });

  it('keeps only the latest members response when requests resolve out of order', async () => {
    const member = (n: string) => [{ name: n, uniqueName: n, caption: n }];
    let resolveOpen!: (v: unknown) => void;
    let resolveA!: (v: unknown) => void;
    let resolveB!: (v: unknown) => void;
    mocks.getLevelMembers
      .mockImplementationOnce(() => new Promise((r) => (resolveOpen = r)))
      .mockImplementationOnce(() => new Promise((r) => (resolveA = r)))
      .mockImplementationOnce(() => new Promise((r) => (resolveB = r)));
    fireEvent.click(await openWorkspace());
    fireEvent.click(await screen.findByText('buscar-a'));
    fireEvent.click(screen.getByText('buscar-b'));
    resolveB(member('B'));
    await waitFor(() => expect(screen.getByTestId('members').textContent).toBe('B'));
    expect(screen.getByTestId('loading').textContent).toBe('false');
    resolveA(member('A'));
    resolveOpen(member('OPEN'));
    await Promise.resolve();
    await Promise.resolve();
    expect(screen.getByTestId('members').textContent).toBe('B');
    expect(screen.getByTestId('loading').textContent).toBe('false');
    expect(mocks.getLevelMembers).toHaveBeenLastCalledWith(
      'rector',
      expect.anything(),
      'Programa',
      'Programa',
      'Carrera',
      { q: 'b', limit: 200 },
    );
  });

  it('reports truncation when the list reaches the limit', async () => {
    mocks.getLevelMembers.mockResolvedValue([]);
    fireEvent.click(await openWorkspace());
    await waitFor(() => expect(screen.getByTestId('truncated').textContent).toBe('500'));
  });
});
