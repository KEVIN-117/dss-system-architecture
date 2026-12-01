import type { Page } from '@playwright/test';

/**
 * Browser-side mocks for the OLAP-107 E2E specs (rector and director): the portal talks to the BFF
 * cross-origin, so every answer carries the CORS headers and OPTIONS is answered too. No BFF or OLAP
 * service is needed. GraphQL is keyed by the operation name written in the query text.
 */
export const BFF_ORIGIN = process.env['NEXT_PUBLIC_BFF_URL']?.replace(/\/$/, '') ?? 'http://localhost:3006';

export const CUBE = {
  cubeId: 'uatf-dw/UATF_DW/UATF_DW/Rendimiento académico',
  cubeName: 'Rendimiento académico',
  connectionName: 'uatf-dw',
  catalog: 'UATF_DW',
  schema: 'UATF_DW',
};
export const TIME = '[Periodo].[Gestión y periodo]';
const GESTIONES = ['2022', '2023', '2024'];
const PERIODOS: Record<string, string[]> = { '2023': ['Periodo 1'], '2024': ['Periodo 1', 'Periodo 2'] };

/** The measures of the "materias" guided report, in the order it shows them. */
export const MATERIAS_MEASURES = [
  'Inscripciones en materias',
  'Materias aprobadas',
  'Materias reprobadas',
  'Materias sin nota',
  'Porcentaje de materias aprobadas',
  'Porcentaje de materias reprobadas',
  'Porcentaje de materias sin nota',
];

export const measureRow = (label: Record<string, string>, enrolled: number, approved: number | null) => ({
  ...label,
  'Inscripciones en materias': enrolled,
  'Materias aprobadas': approved === null ? null : Math.round(enrolled * approved),
  'Materias reprobadas': approved === null ? null : Math.round(enrolled * (1 - approved)),
  'Materias sin nota': approved === null ? null : 0,
  'Porcentaje de materias aprobadas': approved,
  'Porcentaje de materias reprobadas': approved === null ? null : 1 - approved,
  'Porcentaje de materias sin nota': approved === null ? null : 0,
});

/** What the BFF answers for the Materia ranking of 2024 / Periodo 1, deliberately unsorted: the panel ranks it. */
/** Worst % aprobadas first (OLAP-107 decision); the masked row stays last. */
export const MATERIAS_RANKING = ['FIS100 — Física I', 'MAT102 — Álgebra', 'INF201 — Programación', 'QMC100 — Química'];
const MATERIAS_2024_P1 = [
  measureRow({ Materia: 'MAT102 — Álgebra' }, 120, 0.61),
  measureRow({ Materia: 'INF201 — Programación' }, 90, 0.92),
  measureRow({ Materia: 'FIS100 — Física I' }, 60, 0.4),
  measureRow({ Materia: 'QMC100 — Química' }, 3, null), // fewer than 5 students: masked by the BFF
];

function cors(origin: string) {
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-credentials': 'true',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'Content-Type, Accept, Authorization',
  };
}

/** Answers `/api/auth/refresh` and `/api/auth/me` like an authenticated session of the given role. */
export async function mockSession(
  page: Page,
  { portalOrigin, username, roles, permissions }: { portalOrigin: string; username: string; roles: string[]; permissions: string[] },
) {
  const answer = (path: string, body: unknown) =>
    page.route(`**${path}`, async (route) => {
      const origin = route.request().headers()['origin'] ?? portalOrigin;
      if (route.request().method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: cors(origin) });
        return;
      }
      await route.fulfill({ status: 200, contentType: 'application/json', headers: cors(origin), body: JSON.stringify(body) });
    });
  await answer('/api/auth/refresh', {
    expiresAt: Date.now() + 30 * 60_000,
    absoluteExpiresAt: Date.now() + 10 * 60 * 60_000,
    idleTimeoutSeconds: 1800,
  });
  await answer('/api/auth/me', {
    user: {
      id: '6acb7476-663d-4c94-b3bd-9e5ac6db7f31',
      username,
      email: `${username}@uatf.edu.bo`,
      firstName: 'Cuenta',
      lastName: 'Prueba',
      isActive: true,
      academicContexts: [],
    },
    roles,
    permissions,
  });
}

export interface CapturedOperation {
  operation: string;
  variables: Record<string, unknown>;
}

export interface CapturedInput {
  rows: { level: string }[];
  filters: { dimension: string; hierarchy: string; level: string; op: string; members: string[] }[];
  order?: { by: string; direction: string }[];
  measures: { name: string }[];
  limit: number;
}

export const queryInputs = (captured: CapturedOperation[]): CapturedInput[] =>
  captured.filter((item) => item.operation === 'RendimientoQuery').map((item) => item.variables.input as CapturedInput);

/** Answers every GraphQL operation of the guided report and records what the panel asked. */
export async function mockRendimientoGraphql(
  page: Page,
  { portalOrigin, scope }: { portalOrigin: string; scope: { kind: 'global' | 'faculty' | 'career'; facultyIds: number[]; careerIds: string[] } },
): Promise<CapturedOperation[]> {
  const captured: CapturedOperation[] = [];
  await page.route('**/api/graphql', async (route) => {
    const request = route.request();
    const origin = request.headers()['origin'] ?? portalOrigin;
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: cors(origin) });
      return;
    }
    const { query, variables = {} } = request.postDataJSON() as { query: string; variables?: Record<string, unknown> };
    const operation = /\b(?:query|mutation)\s+(\w+)/.exec(query)?.[1] ?? '';
    captured.push({ operation, variables });
    const reply = (data: unknown) =>
      route.fulfill({ status: 200, contentType: 'application/json', headers: cors(origin), body: JSON.stringify({ data }) });

    switch (operation) {
      case 'AnalyticsPanelViewer':
        return reply({ viewer: { academicScope: scope } });
      case 'RendimientoCubes':
        return reply({ olapCubes: [CUBE] });
      case 'RendimientoMembers': {
        if (variables['level'] === 'Gestión')
          return reply({ olapCubeMembers: GESTIONES.map((year) => ({ name: year, caption: year, uniqueName: `${TIME}.[${year}]` })) });
        if (variables['level'] === 'Periodo')
          return reply({
            olapCubeMembers: Object.entries(PERIODOS).flatMap(([year, periods]) =>
              periods.map((name) => ({ name, caption: name, uniqueName: `${TIME}.[${year}].[${name}]` })),
            ),
          });
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          headers: cors(origin),
          body: JSON.stringify({ errors: [{ message: 'not allowed', extensions: { code: 'MEMBER_LISTING_FORBIDDEN' } }] }),
        });
      }
      case 'RendimientoQuery': {
        const input = variables['input'] as CapturedInput;
        const level = input.rows[0]?.level;
        if (level === 'Gestión')
          return reply({ analyticQuery: { data: [measureRow({ Gestión: '2023' }, 900, 0.7), measureRow({ Gestión: '2024' }, 1000, 0.75)] } });
        if (level === 'Materia') return reply({ analyticQuery: { data: MATERIAS_2024_P1 } });
        if (level === 'Facultad')
          return reply({ analyticQuery: { data: [measureRow({ Facultad: 'Facultad de Tecnología' }, 700, 0.7), measureRow({ Facultad: 'Facultad de Derecho' }, 300, 0.8)] } });
        if (level === 'Carrera' && input.rows.length === 1)
          return reply({ analyticQuery: { data: [measureRow({ Carrera: 'Ingeniería de Sistemas' }, 273, 0.73)] } });
        return reply({ analyticQuery: { data: [] } });
      }
      default:
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          headers: cors(origin),
          body: JSON.stringify({ errors: [{ message: `Operation ${operation} is not mocked` }] }),
        });
    }
  });
  return captured;
}

const level = (dimension: string, hierarchy: string, name: string) => ({
  name,
  uniqueName: `[${dimension}].[${hierarchy}].[${name}]`,
  caption: name,
});
const hierarchy = (dimension: string, name: string, levels: string[]) => ({
  name,
  uniqueName: `[${dimension}].[${name}]`,
  caption: name,
  levels: ['(All)', ...levels].map((item) => level(dimension, name, item)),
});
const dimension = (name: string, hierarchies: ReturnType<typeof hierarchy>[]) => ({
  name,
  uniqueName: `[${name}]`,
  caption: name,
  hierarchies,
});

/** Saiku discovery of the "Rendimiento académico" cube, as the OLAP workspace reads it through the BFF. */
export async function mockOlapDiscovery(page: Page, { portalOrigin }: { portalOrigin: string }) {
  const cube = {
    uniqueName: '[uatf-dw].[UATF_DW].[UATF_DW].[Rendimiento académico]',
    name: 'Rendimiento académico',
    caption: 'Rendimiento académico',
    connection: 'uatf-dw',
    catalog: 'UATF_DW',
    schema: 'UATF_DW',
  };
  const measures = [...MATERIAS_MEASURES, 'Estudiantes reprobados', 'Tasa de reprobación', 'Paralelos'].map((name) => ({
    name,
    uniqueName: `[Measures].[${name}]`,
    caption: name,
  }));
  const metadata = {
    dimensions: [
      dimension('Periodo', [hierarchy('Periodo', 'Gestión y periodo', ['Gestión', 'Periodo'])]),
      dimension('Programa', [hierarchy('Programa', 'Facultad y carrera', ['Facultad', 'Carrera'])]),
      dimension('Materia', [
        hierarchy('Materia', 'Facultad, carrera y ciclo', ['Facultad', 'Carrera que dicta', 'Ciclo', 'Materia']),
        hierarchy('Materia', 'Nivel y materia', ['Nivel', 'Materia']),
      ]),
      dimension('Grupo', [hierarchy('Grupo', 'Grupo', ['Grupo'])]),
      dimension('Docente', [hierarchy('Docente', 'Docente', ['Docente'])]),
    ],
    measures,
  };
  const json = (route: Parameters<Parameters<Page['route']>[1]>[0], body: unknown) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: cors(route.request().headers()['origin'] ?? portalOrigin),
      body: JSON.stringify(body),
    });
  await page.route('**/api/olap/rest/saiku/**', async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: cors(request.headers()['origin'] ?? portalOrigin) });
      return;
    }
    const path = decodeURIComponent(new URL(request.url()).pathname);
    if (path.endsWith('/metadata')) return json(route, metadata);
    if (path.endsWith('/discover'))
      return json(route, [{ name: 'uatf-dw', catalogs: [{ name: 'UATF_DW', schemas: [{ name: 'UATF_DW', cubes: [cube] }] }] }]);
    if (path.endsWith('/query/execute')) return json(route, { cellset: [], height: 0, width: 0, status: 'OK' });
    return json(route, []);
  });
}
