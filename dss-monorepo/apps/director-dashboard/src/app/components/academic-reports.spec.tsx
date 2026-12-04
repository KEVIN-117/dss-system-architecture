import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AcademicReports } from '@dss-monorepo/academic-analytics';

const mocks = vi.hoisted(() => ({ permissions: new Set<string>() }));
vi.mock('@dss-monorepo/auth', () => ({
  useAuth: () => ({ user: { username: 'director' }, hasPermission: (p: string) => mocks.permissions.has(p) }),
}));
vi.mock('@dss-monorepo/charts', () => ({ AcademicBarChart: () => null, TrendLineChart: () => null }));
const names = ['Inscripciones en materias', 'Inscripciones con resultado', 'Materias aprobadas', 'Materias reprobadas', 'Inscripciones repetidas', 'Inscripciones abandonadas', 'Nota promedio'];
const schema = { measures: Object.fromEntries(names.map((name) => [name, { name }])), dimensions: {
  period: { name: 'Periodo', hierarchies: { period: { name: 'Gestión y periodo', levels: { year: { name: 'Gestión' } } } } },
  program: { name: 'Programa', hierarchies: { program: { name: 'Facultad y carrera', levels: { career: { name: 'Carrera' } } } } },
} };
let requests: Array<{query: string; variables?: Record<string, unknown>}>;
let kind = 'career';
/** Adds a row whose measures the BFF masked (k-anonymity delivers them as null). */
let withMasked = false;
beforeEach(() => {
  mocks.permissions = new Set(['reports:export']);
  requests = []; kind = 'career'; withMasked = false; vi.stubEnv('NEXT_PUBLIC_BFF_URL', 'http://localhost:3006');
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)); requests.push(body);
    if (body.query.includes('DirectorAnalyticsViewer')) return Response.json({ data: { viewer: { academicScope: { kind, careerIds: kind === 'career' ? ['AGR'] : [], facultyIds: kind === 'faculty' ? ['FAC-1'] : [] } } } });
    if (body.query.includes('DirectorAnalyticsCubes')) return Response.json({ data: { olapCubes: [{ cubeId: 'dw/catalog/schema/Rendimiento académico', cubeName: 'Rendimiento académico' }] } });
    if (body.query.includes('DirectorAnalyticsSchema')) return Response.json({ data: { olapCubeSchema: schema } });
    return Response.json({ data: { analyticQuery: { data: [{ 'Gestión': '2024', Carrera: 'Agronomía', 'Inscripciones en materias': 45 }, { 'Gestión': '2023', Carrera: 'Medicina', 'Inscripciones en materias': 30 }, ...(withMasked ? [{ 'Gestión': '2022', Carrera: 'Minas', 'Inscripciones en materias': null }] : [])] } } });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
describe('academic reports', () => {
  it.each([['career'], ['faculty'], ['global']] as const)('loads only the selected cube for %s scope and filters its rows', async (scope) => {
    kind = scope; render(<AcademicReports section="performance" scope={scope} />);
    await screen.findByText('Agronomía');
    expect(screen.getByText('Medicina')).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Agronomía' } });
    await waitFor(() => expect(screen.queryByText('Medicina')).toBeNull());
    const calls = requests.filter((r) => r.query.includes('DirectorAnalyticsReport'));
    expect(calls).toHaveLength(1);
    const input = calls[0].variables?.input as { cubeId: string; filters?: unknown };
    expect(input.cubeId).toContain('Rendimiento académico');
    expect(input.filters).toBeUndefined();
  });
  it('keeps the caption and column labels and renders masked cells as a dash', async () => {
    withMasked = true;
    render(<AcademicReports section="performance" scope="career" />);
    await screen.findByText('Agronomía');
    expect(screen.getByRole('table', { name: 'Rendimiento académico por gestión' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Tasa de reprobación' })).toBeTruthy();
    const minas = screen.getByText('Minas').closest('tr') as HTMLElement;
    expect(within(minas).getAllByText('—').length).toBeGreaterThan(0);
  });
  it('sorts measures with the masked row last in both directions', async () => {
    withMasked = true;
    render(<AcademicReports section="performance" scope="career" />);
    await screen.findByText('Agronomía');
    const careers = () =>
      within(document.querySelector('tbody') as HTMLElement)
        .getAllByRole('row')
        .map((row) => within(row).getAllByRole('cell')[1].textContent);
    const header = screen.getByRole('columnheader', { name: 'Inscripciones' });
    const button = within(header).getByRole('button', { name: 'Inscripciones' });
    fireEvent.click(button);
    expect(careers()).toEqual(['Medicina', 'Agronomía', 'Minas']);
    fireEvent.click(button);
    expect(careers()).toEqual(['Agronomía', 'Medicina', 'Minas']);
  });
  it('exports the dash, never a number, for the masked cell', async () => {
    withMasked = true;
    const blobs: Blob[] = [];
    URL.createObjectURL = vi.fn((blob: Blob) => { blobs.push(blob); return 'blob:x'; });
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    render(<AcademicReports section="performance" scope="career" />);
    await screen.findByText('Agronomía');
    fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }));
    const text = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsText(blobs[0]);
    });
    const lines = text.replace('\uFEFF', '').trim().split('\r\n');
    expect(lines[0]).toBe('Gestión,Carrera,Inscripciones,Inscripciones con resultado,Promedio final,Aprobados,Reprobados,Tasa de reprobación');
    expect(lines).toContain('2022,Minas,—,—,—,—,—,—');
    expect(lines).toContain('2024,Agronomía,45,—,—,—,—,—');
    click.mockRestore();
  });
  it('shows the export buttons only with reports:export (C3, C5)', async () => {
    render(<AcademicReports section="performance" scope="career" />);
    await screen.findByText('Agronomía');
    expect(screen.getByRole('button', { name: 'Exportar CSV' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Exportar Excel' })).toBeTruthy();
    cleanup();
    mocks.permissions = new Set(['analytics:read']);
    render(<AcademicReports section="performance" scope="career" />);
    await screen.findByText('Agronomía');
    expect(screen.queryByRole('button', { name: 'Exportar CSV' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Exportar Excel' })).toBeNull();
    expect(screen.getByRole('searchbox')).toBeTruthy();
  });
  it('fails closed when the session scope differs', async () => {
    kind = 'global'; render(<AcademicReports section="performance" scope="career" />);
    await screen.findByRole('alert');
    await waitFor(() => expect(requests).toHaveLength(1));
  });
});
