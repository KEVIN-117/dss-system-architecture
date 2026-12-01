import { test, expect, type Page } from '@playwright/test';
// Shared browser-side mocks of both OLAP-107 specs (rector and director); they live in the workspace tools.
// eslint-disable-next-line @nx/enforce-module-boundaries
import {
  MATERIAS_MEASURES,
  MATERIAS_RANKING,
  TIME,
  mockRendimientoGraphql,
  mockSession,
  queryInputs,
} from '../../../tools/e2e-rendimiento-mocks';

/**
 * OLAP-107: guided report "Evaluación de materias" for a director. The BFF is not needed: auth and
 * GraphQL are answered in the browser (`page.route`), keyed by the GraphQL operation name.
 */
const PORTAL_ORIGIN = 'http://localhost:3003';

async function openMaterias(page: Page) {
  await mockSession(page, { portalOrigin: PORTAL_ORIGIN, username: 'director', roles: ['DIRECTOR'], permissions: ['portal:director'] });
  const captured = await mockRendimientoGraphql(page, {
    portalOrigin: PORTAL_ORIGIN,
    scope: { kind: 'career', facultyIds: [12], careerIds: ['025'] },
  });
  await page.goto('/reportes/rendimiento/materias');
  await expect(page.getByRole('heading', { name: 'Evaluación de materias', level: 1 })).toBeVisible({ timeout: 60_000 });
  // The header offers the periods of the gestión once the panel loaded them.
  await expect(page.getByLabel('Periodo académico')).toBeVisible({ timeout: 30_000 });
  return captured;
}

test('the director filters by periodo and sees the ranking of the materias of their carrera', async ({ page }) => {
  const captured = await openMaterias(page);

  // Rows for the director: carrera (drill into its materias) or the flat Materia ranking.
  await expect(page.getByLabel('Desglosar por').locator('option')).toHaveText(['Carrera y materia', 'Materia']);
  // Only Periodo-level members are listed: no Docente or Grupo through the member listing.
  const members = captured.filter((item) => item.operation === 'RendimientoMembers').map((item) => item.variables.dimension);
  expect(new Set(members)).toEqual(new Set(['Periodo']));

  await page.getByLabel('Periodo académico').selectOption('Periodo 1');
  await page.getByLabel('Desglosar por').selectOption({ label: 'Materia' });

  await expect(page.getByText('MAT102 — Álgebra').first()).toBeVisible({ timeout: 30_000 });
  const ranked = queryInputs(captured).filter((input) => input.rows[0]?.level === 'Materia').at(-1);
  expect(ranked).toBeDefined();
  expect(ranked?.filters).toEqual([
    expect.objectContaining({ dimension: 'Periodo', hierarchy: 'Gestión y periodo', level: 'Periodo', op: 'IN', members: [`${TIME}.[2024].[Periodo 1]`] }),
  ]);
  // Ranked by the headline measure so the 500-row cap keeps the top of the ranking.
  expect(ranked?.order).toEqual([{ by: 'Porcentaje de materias aprobadas', direction: 'ASC' }]);
  expect(ranked?.limit).toBe(500);
  expect(ranked?.measures.map((m) => m.name)).toContain('Inscripciones en materias');

  const table = page.getByRole('table', { name: /por materia/i });
  const rows = await table.getByRole('row').allTextContents();
  const order = MATERIAS_RANKING;
  const found = order.map((name) => rows.findIndex((text) => text.includes(name)));
  expect(found.every((index) => index >= 0)).toBe(true);
  expect([...found].sort((a, b) => a - b)).toEqual(found); // worst % first, the masked row last

  // The note about annual careers sits next to the periodo filter.
  await expect(page.getByText('Las carreras anuales registran toda la gestión en el periodo 1.').first()).toBeVisible();

  // Changing the gestión clears the periodo (it would not exist there).
  await page.getByLabel('Gestión académica').selectOption('2023');
  await expect(page.getByLabel('Periodo académico')).toHaveValue('');
});

test('"Explorar en Espacio OLAP" opens /analisis-olap with the report cube, measures and filters', async ({ page }) => {
  await openMaterias(page);
  await page.getByLabel('Periodo académico').selectOption('Periodo 1');
  await page.getByLabel('Desglosar por').selectOption({ label: 'Materia' });
  await expect(page.getByText('MAT102 — Álgebra').first()).toBeVisible({ timeout: 30_000 });

  await page.getByTestId('explore-olap').click();
  await expect(page).toHaveURL(/\/analisis-olap\?q=/, { timeout: 30_000 });

  const token = new URL(page.url()).searchParams.get('q') as string;
  const payload = JSON.parse(Buffer.from(token, 'base64url').toString('utf8')) as {
    v: number;
    view: { viewMode: string };
    q: {
      type: string;
      cube: { uniqueName: string; connection: string; catalog: string; schema: string; name: string };
      queryModel: {
        details: { measures: { name: string; uniqueName: string }[] };
        axes: Record<'ROWS' | 'FILTER', { hierarchies: { name: string; levels: Record<string, { selection?: { type: string; members: { uniqueName: string }[] } }> }[] }>;
      };
    };
  };
  expect(payload.v).toBe(1);
  expect(payload.view.viewMode).toBe('table');
  expect(payload.q.type).toBe('QUERYMODEL');
  expect(payload.q.cube).toMatchObject({
    uniqueName: '[uatf-dw].[UATF_DW].[UATF_DW].[Rendimiento académico]',
    connection: 'uatf-dw',
    catalog: 'UATF_DW',
    schema: 'UATF_DW',
    name: 'Rendimiento académico',
  });
  const model = payload.q.queryModel;
  expect(model.details.measures.map((m) => m.name)).toEqual(MATERIAS_MEASURES);
  expect(JSON.stringify(model)).not.toMatch(/Conteo de privacidad|Ámbito/);
  expect(model.axes.ROWS.hierarchies.map((h) => [h.name, Object.keys(h.levels)])).toEqual([['[Materia].[Nivel y materia]', ['Materia']]]);
  const [time] = model.axes.FILTER.hierarchies;
  expect(time.name).toBe(TIME);
  expect(time.levels['Gestión'].selection).toMatchObject({ type: 'INCLUSION', members: [{ uniqueName: `${TIME}.[2024]` }] });
  expect(time.levels['Periodo'].selection).toMatchObject({ type: 'INCLUSION', members: [{ uniqueName: `${TIME}.[2024].[Periodo 1]` }] });

  // The workspace itself opens (its OLAP REST calls are not part of this spec).
  await expect(page.getByRole('heading', { name: 'Consulta OLAP' })).toBeVisible({ timeout: 30_000 });
});
