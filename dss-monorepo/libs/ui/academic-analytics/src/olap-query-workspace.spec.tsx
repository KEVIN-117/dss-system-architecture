import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { OlapQueryWorkspace } from './olap-query-workspace';

const mocks = vi.hoisted(() => ({
  permissions: new Set<string>(),
  getLevelMembers: vi.fn(),
  timeMembers: vi.fn(),
  executeQuery: vi.fn(),
}));

const CUBE = {
  connection: 'c',
  catalog: 'Other',
  schema: 'Other',
  name: 'Cubo',
  uniqueName: 'c/Cubo',
  caption: 'Cubo',
};
const OTHER_CUBE = { ...CUBE, name: 'Otro', uniqueName: 'c/Otro', caption: 'Otro' };

const TIME = '[Periodo].[Gestión y periodo]';
const FCC = '[Materia].[Facultad, carrera y ciclo]';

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

vi.mock('@dss-monorepo/olap-data-access', async () => {
  const { realDimensions, realMeasures } = await import('./olap-test-fixtures');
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
    executeQuery: mocks.executeQuery,
    getQueryMdx: vi.fn(),
    deserializeQueryFromHash: () => null,
    serializeQueryToHash: () => 'x',
    // The time bar loads its Gestión/Periodo members through the same API.
    getLevelMembers: (...args: unknown[]) =>
      args[2] === 'Periodo' ? mocks.timeMembers(...args) : mocks.getLevelMembers(...args),
    listOlapConnections: async () => [
      { catalogs: [{ schemas: [{ cubes: [CUBE, OTHER_CUBE] }] }] },
    ],
    getCubeMetadata: async () => ({
      measures: realMeasures(),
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
        ...realDimensions(),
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
vi.mock('@dss-monorepo/design-system', async (importOriginal) => {
  const { neutralizeFormula } = await importOriginal<typeof import('@dss-monorepo/design-system')>();
  return {
  // The real function: the export must be protected by what the design system ships.
  neutralizeFormula,
  Button: ({ children, ...p }: React.ComponentProps<'button'>) => (
    <button {...p}>{children}</button>
  ),
  Select: ({ children, ...p }: React.ComponentProps<'select'>) => (
    <select {...p}>{children}</select>
  ),
  Breadcrumb: ({ children }: { children: React.ReactNode }) => (
    <nav aria-label="Ruta de navegación">{children}</nav>
  ),
  BreadcrumbList: ({ children }: { children: React.ReactNode }) => <ol>{children}</ol>,
  BreadcrumbItem: ({ children }: { children: React.ReactNode }) => <li>{children}</li>,
  BreadcrumbLink: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  BreadcrumbPage: ({ children }: { children: React.ReactNode }) => (
    <span aria-current="page">{children}</span>
  ),
  BreadcrumbSeparator: () => <li aria-hidden="true">›</li>,
  DrillthroughResultModal: ({ canExport }: { canExport?: boolean }) => (
    <div>{`detalle-exporta-${String(canExport)}`}</div>
  ),
  FilterModal: () => null,
  MDXModal: () => null,
  OrderModal: () => null,
  TopBottomCountModal: ({
    open,
    allowMdx,
    onSave,
  }: {
    open: boolean;
    allowMdx?: boolean;
    onSave: (expression: string) => void;
  }) =>
    open ? (
      <div>
        <p data-testid="topbottom-mdx">{String(allowMdx)}</p>
        <button onClick={() => onSave('5, [Measures].[Tasa de reprobación]')}>guardar-top</button>
      </div>
    ) : null,
  CubePicker: ({ onCubeChange }: { onCubeChange: (c: unknown) => void }) => (
    <>
      <button onClick={() => onCubeChange(CUBE)}>elegir-cubo</button>
      <button onClick={() => onCubeChange(OTHER_CUBE)}>elegir-otro-cubo</button>
    </>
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
    onOpenLimitModal,
    onToggleNonEmpty,
  }: {
    axes: Record<string, { id: string }[]>;
    onOpenFilterModal?: (a: string) => void;
    onOpenLimitModal?: (a: string) => void;
    onToggleNonEmpty?: (value: boolean) => void;
  }) => (
    <div>
      <p data-testid="filter-axis">{axes.FILTER.map((i) => i.id).join(',')}</p>
      <p data-testid="rows-axis">{axes.ROWS.map((i) => i.id).join(',')}</p>
      {onOpenFilterModal && <button>Filtro avanzado</button>}
      <button onClick={() => onOpenLimitModal?.('ROWS')}>abrir-topbottom</button>
      <button onClick={() => onToggleNonEmpty?.(false)}>sin-vacios</button>
    </div>
  ),
  CellsetTable: ({
    result,
    onDrillthrough,
    onMemberClick,
    getMemberState,
  }: {
    result?: { cellset: { value: string }[][] } | null;
    onDrillthrough?: unknown;
    onMemberClick?: (cell: unknown) => void;
    getMemberState?: (cell: unknown) => string;
  }) => {
    const level = (name: string) => ({
      value: `m-${name}`,
      type: 'ROW_HEADER',
      properties: {
        uniquename: `${FCC}.[m-${name}]`,
        level: `${FCC}.[${name}]`,
        hierarchy: FCC,
        dimension: 'Materia',
      },
    });
    return (
      <div>
        <div>{onDrillthrough ? 'drill-on' : 'drill-off'}</div>
        <p data-testid="result-first">{result?.cellset?.[0]?.[0]?.value ?? ''}</p>
        <p data-testid="result-rows">{result?.cellset?.length ?? 0}</p>
        {onMemberClick &&
          ['Facultad', 'Carrera que dicta', 'Ciclo', 'Materia'].map((name) => (
            <button
              key={name}
              data-state={getMemberState?.(level(name))}
              onClick={() => onMemberClick(level(name))}
            >
              {`miembro-${name}`}
            </button>
          ))}
      </div>
    );
  },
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
  };
});

const cellsetOf = (label: string) => ({
  cellset: [[{ value: label, type: 'ROW_HEADER_HEADER' }], [{ value: 'x', type: 'ROW_HEADER' }]],
});

async function openWorkspace() {
  render(<OlapQueryWorkspace />);
  fireEvent.click(await screen.findByText('elegir-cubo'));
  return screen.findByText('filtrar-miembros');
}

/** The ThinQuery sent by the n-th (default: last) executeQuery call. */
function sentQuery(index = -1) {
  const calls = mocks.executeQuery.mock.calls;
  return calls.at(index)?.[0] as {
    queryModel: {
      details: { measures: { name: string }[] };
      axes: Record<
        'ROWS' | 'FILTER' | 'COLUMNS',
        {
          hierarchies: { name: string; levels: Record<string, { selection?: { members: { uniqueName: string }[] } }> }[];
          filters: unknown[];
          nonEmpty: boolean;
        }
      >;
    };
  };
}

async function applyPreset(id: string) {
  const select = await screen.findByLabelText('Plantillas');
  await waitFor(() => expect(select).toHaveProperty('disabled', false));
  fireEvent.change(select, { target: { value: id } });
}

describe('OlapQueryWorkspace', () => {
  beforeEach(() => {
    mocks.permissions = new Set(['reports:export']);
    mocks.getLevelMembers.mockReset();
    mocks.timeMembers.mockReset();
    mocks.timeMembers.mockResolvedValue([]);
    mocks.executeQuery.mockReset();
    mocks.executeQuery.mockResolvedValue(cellsetOf('R'));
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

  it('keeps only the latest query result when executions resolve out of order', async () => {
    let resolveFirst!: (v: unknown) => void;
    mocks.executeQuery
      .mockImplementationOnce(() => new Promise((r) => (resolveFirst = r)))
      .mockResolvedValueOnce(cellsetOf('SEGUNDA'));
    await openWorkspace();
    await applyPreset('evolucion-tasa-reprobacion');
    await waitFor(() => expect(mocks.executeQuery).toHaveBeenCalledTimes(1));
    await applyPreset('variacion-gestion-anterior');
    await waitFor(() => expect(screen.getByTestId('result-first').textContent).toBe('SEGUNDA'));
    resolveFirst(cellsetOf('PRIMERA'));
    await Promise.resolve();
    await Promise.resolve();
    expect(screen.getByTestId('result-first').textContent).toBe('SEGUNDA');
  });

  describe('presets', () => {
    it('applies a preset and runs it, with role-agnostic availability', async () => {
      await openWorkspace();
      await applyPreset('evolucion-tasa-reprobacion');
      await waitFor(() => expect(mocks.executeQuery).toHaveBeenCalledTimes(1));
      expect(sentQuery().queryModel.axes.ROWS.hierarchies.map((h) => h.name)).toEqual([TIME]);
      const options = within(screen.getByLabelText('Plantillas')).getAllByRole('option');
      expect(options.filter((o) => !(o as HTMLOptionElement).disabled)).toHaveLength(7);
      expect(options.map((o) => o.textContent)).toContain('Reprobación por docente, carrera y materia');
    });

    it('runs Reprobación por docente, carrera y materia with Docente, Carrera and Materia on ROWS', async () => {
      await openWorkspace();
      await applyPreset('reprobacion-docente-carrera-materia');
      await waitFor(() => expect(mocks.executeQuery).toHaveBeenCalledTimes(1));
      const model = sentQuery().queryModel;
      expect(model.axes.ROWS.hierarchies.map((h) => h.name)).toEqual([
        '[Docente].[Docente]',
        '[Programa].[Facultad y carrera]',
        '[Materia].[Nivel y materia]',
      ]);
      expect(model.details.measures.map((m) => m.name)).toContain('Paralelos');
    });

    it('opens the member picker for Una materia por grupo and runs after applying', async () => {
      mocks.getLevelMembers.mockResolvedValue([
        { name: 'M', uniqueName: '[Programa].[Carrera].[SIS]', caption: 'M' },
      ]);
      await openWorkspace();
      await applyPreset('materia-por-grupo');
      expect(mocks.executeQuery).not.toHaveBeenCalled();
      fireEvent.click(await screen.findByText('aplicar'));
      await waitFor(() => expect(mocks.executeQuery).toHaveBeenCalledTimes(1));
      expect(sentQuery().queryModel.axes.ROWS.hierarchies.map((h) => h.name)).toEqual(['[Grupo].[Grupo]']);
    });

    it('hides rows under the minimum inscripciones after running Materias con mayor tasa', async () => {
      await openWorkspace();
      await applyPreset('materias-mayor-tasa');
      const input = (await screen.findByLabelText('Mínimo de inscripciones')) as HTMLInputElement;
      expect(input.value).toBe('30');
      expect(sentQuery().queryModel.axes.ROWS.hierarchies[0].name).toBe('[Materia].[Nivel y materia]');
    });
  });

  describe('drill by clicking', () => {
    async function reprobadosPreset() {
      await openWorkspace();
      await applyPreset('reprobados-por-gestion');
      await waitFor(() => expect(mocks.executeQuery).toHaveBeenCalledTimes(1));
      await screen.findByText('miembro-Facultad');
    }
    const levelsOf = (call = -1) =>
      Object.keys(
        sentQuery(call).queryModel.axes.ROWS.hierarchies.find((h) => h.name === FCC)?.levels ?? {},
      );

    it('drills a member down, updates the ThinQuery and shows breadcrumbs that go back up', async () => {
      await reprobadosPreset();
      expect(screen.getByText('miembro-Facultad').getAttribute('data-state')).toBe('expand');
      fireEvent.click(screen.getByText('miembro-Facultad'));
      await waitFor(() => expect(mocks.executeQuery).toHaveBeenCalledTimes(2));
      expect(levelsOf()).toEqual(['Facultad', 'Carrera que dicta']);
      const selection = sentQuery().queryModel.axes.ROWS.hierarchies.find((h) => h.name === FCC)
        ?.levels['Facultad'].selection;
      expect(selection?.members.map((m) => m.uniqueName)).toEqual([`${FCC}.[m-Facultad]`]);
      const nav = screen.getByRole('navigation', { name: 'Ruta de navegación' });
      expect(within(nav).getByText('Inicio')).toBeTruthy();
      expect(within(nav).getByText('m-Facultad').getAttribute('aria-current')).toBe('page');

      fireEvent.click(within(nav).getByText('Inicio'));
      await waitFor(() => expect(mocks.executeQuery).toHaveBeenCalledTimes(3));
      expect(levelsOf()).toEqual(['Facultad']);
      expect(screen.queryByRole('navigation', { name: 'Ruta de navegación' })).toBeNull();
    });

    it('collapses an expanded member with a second click', async () => {
      await reprobadosPreset();
      fireEvent.click(screen.getByText('miembro-Facultad'));
      await waitFor(() => expect(mocks.executeQuery).toHaveBeenCalledTimes(2));
      expect(screen.getByText('miembro-Facultad').getAttribute('data-state')).toBe('collapse');
      fireEvent.click(screen.getByText('miembro-Facultad'));
      await waitFor(() => expect(mocks.executeQuery).toHaveBeenCalledTimes(3));
      expect(levelsOf()).toEqual(['Facultad']);
      expect(
        sentQuery().queryModel.axes.ROWS.hierarchies.find((h) => h.name === FCC)?.levels['Facultad'].selection,
      ).toBeUndefined();
      expect(screen.queryByRole('navigation', { name: 'Ruta de navegación' })).toBeNull();
    });

    it('goes Facultad > Carrera > Ciclo > Materia > Grupo with clicks only', async () => {
      await reprobadosPreset();
      let calls = 1;
      for (const level of ['Facultad', 'Carrera que dicta', 'Ciclo']) {
        fireEvent.click(await screen.findByText(`miembro-${level}`));
        calls += 1;
        await waitFor(() => expect(mocks.executeQuery).toHaveBeenCalledTimes(calls));
      }
      expect(levelsOf()).toEqual(['Facultad', 'Carrera que dicta', 'Ciclo', 'Materia']);
      // Materia is the deepest level of its hierarchy: the next click offers "Ver por Grupo".
      fireEvent.click(screen.getByText('miembro-Materia'));
      expect(mocks.executeQuery).toHaveBeenCalledTimes(calls);
      fireEvent.click(await screen.findByText('Ver por Grupo'));
      await waitFor(() => expect(mocks.executeQuery).toHaveBeenCalledTimes(calls + 1));
      const axes = sentQuery().queryModel.axes;
      expect(axes.ROWS.hierarchies.map((h) => h.name)).toEqual([TIME, '[Grupo].[Grupo]']);
      expect(axes.FILTER.hierarchies.map((h) => h.name)).toEqual([FCC]);
      expect(Object.keys(axes.FILTER.hierarchies[0].levels)).toEqual(['Materia']);
      const nav = screen.getByRole('navigation', { name: 'Ruta de navegación' });
      expect(within(nav).getByText('Grupo de m-Materia')).toBeTruthy();
    });
  });

  describe('time bar', () => {
    const year = (y: number) => ({ name: String(y), uniqueName: `${TIME}.[${y}]`, caption: String(y) });
    const period = (y: number, n: number) => ({
      name: `Periodo ${n}`,
      uniqueName: `${TIME}.[${y}].[Periodo ${n}]`,
      caption: `Periodo ${n}`,
    });
    beforeEach(() => {
      mocks.timeMembers.mockImplementation(async (...args: unknown[]) =>
        args[4] === 'Gestión' ? [year(2024), year(2025)] : [period(2025, 1), period(2025, 2)],
      );
    });

    async function pickGestion2025() {
      await openWorkspace();
      const from = await screen.findByLabelText('Gestión desde');
      await waitFor(() => expect(from).toHaveProperty('disabled', false));
      fireEvent.change(from, { target: { value: `${TIME}.[2025]` } });
      await waitFor(() => expect(screen.getByTestId('filter-axis').textContent).toBe(TIME));
    }

    it('is shown when the cube has the Gestión y periodo hierarchy and writes to FILTER', async () => {
      await pickGestion2025();
      expect(screen.getByLabelText('Periodo')).toBeTruthy();
    });

    it('survives a "no vacíos" toggle without wiping the query', async () => {
      await pickGestion2025();
      fireEvent.click(screen.getByText('sin-vacios'));
      await waitFor(() => expect(screen.getByTestId('filter-axis').textContent).toBe(TIME));
      expect((screen.getByLabelText('Gestión desde') as HTMLSelectElement).value).toBe(`${TIME}.[2025]`);
    });

    it('is re-applied when a preset replaces the query, writing to ROWS if the hierarchy is there', async () => {
      await pickGestion2025();
      await applyPreset('variacion-gestion-anterior');
      await waitFor(() => expect(mocks.executeQuery).toHaveBeenCalledTimes(1));
      const axes = sentQuery().queryModel.axes;
      expect(axes.FILTER.hierarchies).toEqual([]);
      expect(axes.ROWS.hierarchies[0].levels['Gestión'].selection?.members.map((m) => m.uniqueName)).toEqual([
        `${TIME}.[2025]`,
      ]);
      expect((screen.getByLabelText('Gestión desde') as HTMLSelectElement).value).toBe(`${TIME}.[2025]`);
      // And a preset without the time hierarchy on an axis falls back to FILTER.
      await applyPreset('materias-mayor-tasa');
      await waitFor(() => expect(mocks.executeQuery).toHaveBeenCalledTimes(2));
      expect(sentQuery().queryModel.axes.FILTER.hierarchies.map((h) => h.name)).toEqual([TIME]);
    });

    it('is kept per cube: another cube starts empty and the first one is remembered', async () => {
      await pickGestion2025();
      fireEvent.click(screen.getByText('elegir-otro-cubo'));
      await waitFor(() => expect(screen.getByTestId('filter-axis').textContent).toBe(''));
      expect((screen.getByLabelText('Gestión desde') as HTMLSelectElement).value).toBe('');
      fireEvent.click(screen.getByText('elegir-cubo'));
      await waitFor(() => expect(screen.getByTestId('filter-axis').textContent).toBe(TIME));
      expect((screen.getByLabelText('Gestión desde') as HTMLSelectElement).value).toBe(`${TIME}.[2025]`);
    });
  });

  describe('Top/Bottom N', () => {
    async function openTopBottom() {
      await openWorkspace();
      await applyPreset('evolucion-tasa-reprobacion');
      await waitFor(() => expect(mocks.executeQuery).toHaveBeenCalledTimes(1));
      fireEvent.click(await screen.findByText('abrir-topbottom'));
    }

    it('replaces the limit modal and saves the BFF contract for portal users (no MDX tab)', async () => {
      await openTopBottom();
      expect(screen.getByTestId('topbottom-mdx').textContent).toBe('false');
      fireEvent.click(screen.getByText('guardar-top'));
      await waitFor(() => expect(mocks.executeQuery).toHaveBeenCalledTimes(2));
      expect(sentQuery().queryModel.axes.ROWS.filters).toEqual([
        { filterType: 'TopCount', count: 5, measure: '[Measures].[Tasa de reprobación]' },
      ]);
    });

    it('sends the native Saiku filter for olap:admin, who also keeps the MDX tab', async () => {
      mocks.permissions = new Set(['olap:admin']);
      await openTopBottom();
      expect(screen.getByTestId('topbottom-mdx').textContent).toBe('true');
      fireEvent.click(screen.getByText('guardar-top'));
      await waitFor(() => expect(mocks.executeQuery).toHaveBeenCalledTimes(2));
      expect(sentQuery().queryModel.axes.ROWS.filters).toEqual([
        {
          flavour: 'N',
          operator: null,
          function: 'TopCount',
          expressions: ['5', '[Measures].[Tasa de reprobación]'],
        },
      ]);
    });
  });

  describe('export permission (EXP-005)', () => {
    it('C4: hides the CSV button of the analysis and the cell detail export without reports:export', async () => {
      mocks.permissions = new Set(['analytics:read']);
      await openWorkspace();
      await applyPreset('evolucion-tasa-reprobacion');
      expect(await screen.findByTestId('result-rows')).toBeTruthy();
      expect(screen.queryByTitle('Exportar a CSV')).toBeNull();
      expect(screen.getByText('detalle-exporta-false')).toBeTruthy();
    });

    it('C5: shows both with reports:export', async () => {
      await openWorkspace();
      await applyPreset('evolucion-tasa-reprobacion');
      expect(await screen.findByTitle('Exportar a CSV')).toBeTruthy();
      expect(screen.getByText('detalle-exporta-true')).toBeTruthy();
    });

    it('does not grant the export to olap:admin alone', async () => {
      mocks.permissions = new Set(['olap:admin']);
      await openWorkspace();
      await applyPreset('evolucion-tasa-reprobacion');
      expect(await screen.findByTestId('result-rows')).toBeTruthy();
      expect(screen.queryByTitle('Exportar a CSV')).toBeNull();
    });
  });

  describe('CSV export', () => {
    const cell = (value: string, type = 'DATA_CELL') => ({ value, type });

    /** Runs a preset, clicks "Exportar a CSV" and returns the exported Blob and anchor. */
    async function exportCsv(cellset: { value: string; type: string }[][]) {
      mocks.executeQuery.mockResolvedValue({ cellset });
      const blobs: Blob[] = [];
      URL.createObjectURL = vi.fn((blob: Blob) => {
        blobs.push(blob);
        return 'blob:x';
      });
      URL.revokeObjectURL = vi.fn();
      let download = '';
      const click = vi
        .spyOn(HTMLAnchorElement.prototype, 'click')
        .mockImplementation(function (this: HTMLAnchorElement) {
          download = this.download;
        });
      await openWorkspace();
      await applyPreset('evolucion-tasa-reprobacion');
      fireEvent.click(await screen.findByTitle('Exportar a CSV'));
      click.mockRestore();
      expect(blobs).toHaveLength(1);
      // jsdom's Blob has no arrayBuffer(); FileReader keeps the raw bytes, BOM included.
      const bytes = await new Promise<Uint8Array>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
        reader.readAsArrayBuffer(blobs[0]);
      });
      return {
        blob: blobs[0],
        download,
        hasBom: bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf,
        // TextDecoder drops the BOM by default; keeping it makes a lost BOM visible.
        text: new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes),
      };
    }

    it('C1: neutralizes a label that looks like a formula, keeping the quote doubling', async () => {
      const { text } = await exportCsv([[cell('=HYPERLINK("http://x")', 'COLUMN_HEADER')]]);
      expect(text.replace('﻿', '')).toBe('"\'=HYPERLINK(""http://x"")"');
    });

    it('C2: prefixes every formula trigger, in headers and values alike', async () => {
      const triggers = ['=1', '+A1', '-1+1', '@SUM(A1)', '\tx', '\rx'];
      const { text } = await exportCsv([
        triggers.map((value) => cell(value, 'COLUMN_HEADER')),
        triggers.map((value) => cell(value)),
      ]);
      const expected = triggers.map((value) => `"'${value}"`).join(',');
      expect(text.replace('﻿', '')).toBe(`${expected}\r\n${expected}`);
    });

    it('C3: leaves signed numbers untouched and neutralizes signed non-numbers', async () => {
      const { text } = await exportCsv([
        [cell('-12.5'), cell('+1,234'), cell('-3.5%'), cell('-1+1'), cell('+A1')],
      ]);
      expect(text.replace('﻿', '')).toBe('"-12.5","+1,234","-3.5%","\'-1+1","\'+A1"');
    });

    it('C4: keeps separator, quotes, BOM, CRLF without a trailing one and file name', async () => {
      const { text, hasBom, download, blob } = await exportCsv([
        [cell('Carrera', 'COLUMN_HEADER'), cell('Dice "hola", ok', 'COLUMN_HEADER')],
        [cell('Sistemas', 'ROW_HEADER'), cell('1,234')],
      ]);
      expect(hasBom).toBe(true);
      expect(text.startsWith('﻿')).toBe(true);
      expect(text.slice(1)).toBe('"Carrera","Dice ""hola"", ok"\r\n"Sistemas","1,234"');
      expect(text.endsWith('\r\n')).toBe(false);
      expect(blob.type).toBe('text/csv;charset=utf-8;');
      expect(download).toMatch(/^saiku-analisis-\d{4}-\d{2}-\d{2}\.csv$/);
    });
  });
});
