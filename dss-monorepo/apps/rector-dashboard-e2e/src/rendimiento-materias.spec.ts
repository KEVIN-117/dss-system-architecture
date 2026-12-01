import { test, expect, type Page } from '@playwright/test';
// Shared browser-side mocks of both OLAP-107 specs (rector and director); they live in the workspace tools.
// eslint-disable-next-line @nx/enforce-module-boundaries
import {
  MATERIAS_RANKING,
  TIME,
  mockOlapDiscovery,
  mockRendimientoGraphql,
  mockSession,
  queryInputs,
} from '../../../tools/e2e-rendimiento-mocks';

/**
 * OLAP-107 for the rector: Facultad › Carrera stays and the Materia ranking is one switch away, the
 * periodo filter narrows it, and the OLAP workspace (opened from the report) offers the docente preset.
 * Auth, GraphQL and the Saiku discovery are answered in the browser: no BFF or OLAP service is needed.
 */
const PORTAL_ORIGIN = 'http://localhost:3004';

async function openMaterias(page: Page) {
  await mockSession(page, { portalOrigin: PORTAL_ORIGIN, username: 'rector', roles: ['RECTOR'], permissions: ['portal:rector'] });
  const captured = await mockRendimientoGraphql(page, {
    portalOrigin: PORTAL_ORIGIN,
    scope: { kind: 'global', facultyIds: [], careerIds: [] },
  });
  await mockOlapDiscovery(page, { portalOrigin: PORTAL_ORIGIN });
  await page.goto('/reportes/rendimiento/materias');
  await expect(page.getByRole('heading', { name: 'Evaluación de materias', level: 1 })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByLabel('Periodo académico')).toBeVisible({ timeout: 30_000 });
  return captured;
}

test('the rector keeps facultad y carrera, filters by periodo and switches to the materia ranking', async ({ page }) => {
  const captured = await openMaterias(page);

  await expect(page.getByLabel('Desglosar por').locator('option')).toHaveText(['Facultad y carrera', 'Materia']);
  await expect(page.getByText('Facultad de Tecnología').first()).toBeVisible({ timeout: 30_000 });

  await page.getByLabel('Periodo académico').selectOption('Periodo 1');
  await page.getByLabel('Desglosar por').selectOption({ label: 'Materia' });
  await expect(page.getByText('MAT102 — Álgebra').first()).toBeVisible({ timeout: 30_000 });

  const ranked = queryInputs(captured).filter((input) => input.rows[0]?.level === 'Materia').at(-1);
  expect(ranked?.filters).toEqual([
    expect.objectContaining({ level: 'Periodo', op: 'IN', members: [`${TIME}.[2024].[Periodo 1]`] }),
  ]);
  expect(ranked?.order).toEqual([{ by: 'Porcentaje de materias aprobadas', direction: 'ASC' }]);

  const rows = await page.getByRole('table', { name: /por materia/i }).getByRole('row').allTextContents();
  const found = MATERIAS_RANKING.map((name) => rows.findIndex((text) => text.includes(name)));
  expect(found.every((index) => index >= 0)).toBe(true);
  expect([...found].sort((a, b) => a - b)).toEqual(found);
});

test('the report opens the OLAP workspace, where the docente preset is listed', async ({ page }) => {
  await openMaterias(page);
  await page.getByLabel('Periodo académico').selectOption('Periodo 1');
  await page.getByTestId('explore-olap').click();
  await expect(page).toHaveURL(/\/analisis-olap\?q=/, { timeout: 30_000 });

  const presets = page.getByLabel('Plantillas');
  await expect(presets).toBeVisible({ timeout: 60_000 });
  const option = presets.locator('option', { hasText: 'Reprobación por docente, carrera y materia' });
  await expect(option).toHaveCount(1);
  await expect(option).toBeEnabled();
});
