import { expect, test, type Page, type Route } from '@playwright/test';

/**
 * "Actualizar permisos": a permission granted after login reaches the open portal without a reload. The BFF is
 * mocked at the network boundary, so `/api/auth/me` returns an extra permission once the forced refresh was sent.
 */

const ADMIN = {
  id: '6acb7476-663d-4c94-b3bd-9e5ac6db7f31',
  username: 'ana.admin',
  email: 'ana.admin@uatf.edu.bo',
  firstName: 'Ana',
  lastName: 'Admin',
  isActive: true,
  academicContexts: [],
};

function originOf(baseURL: string | undefined): string {
  return new URL(baseURL ?? 'http://localhost:3001').origin;
}

async function answer(route: Route, origin: string, status: number, body?: unknown) {
  const cors = {
    'access-control-allow-origin': origin,
    'access-control-allow-credentials': 'true',
    'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'access-control-allow-headers': 'Content-Type, Accept, Authorization',
  };
  if (route.request().method() === 'OPTIONS') {
    await route.fulfill({ status: 204, headers: cors });
    return;
  }
  await route.fulfill({
    status,
    headers: cors,
    contentType: 'application/json',
    body: body === undefined ? '' : JSON.stringify(body),
  });
}

async function mockBff(page: Page, origin: string) {
  const state = { permissions: ['portal:admin', 'iam:users:read'], forcedRefreshes: 0 };

  // The glob form of this route would not match the `?force=1` query, so match on the parsed URL.
  await page.route(
    (url) => url.pathname === '/api/auth/refresh',
    (route) => {
      if (new URL(route.request().url()).searchParams.get('force') === '1') {
        state.forcedRefreshes += 1;
        // An administrator granted audit access after the user signed in.
        state.permissions = ['portal:admin', 'iam:users:read', 'iam:audit:read'];
      }
      return answer(route, origin, 200, {
        expiresAt: Date.now() + 30 * 60_000,
        absoluteExpiresAt: Date.now() + 10 * 60 * 60_000,
        idleTimeoutSeconds: 1800,
      });
    },
  );
  // Repeated reads (tab focus, heartbeat) are expected and must be harmless.
  await page.route('**/api/auth/me', (route) =>
    answer(route, origin, 200, { user: ADMIN, roles: ['SUPERADMIN'], permissions: state.permissions }),
  );
  await page.route('**/api/admin/**', (route) => answer(route, origin, 200, []));

  return state;
}

test('"Actualizar permisos" shows a newly granted permission without reloading', async ({ page, baseURL }) => {
  const bff = await mockBff(page, originOf(baseURL));

  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Usuarios' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('link', { name: 'Auditoría' })).toHaveCount(0);

  await page.getByRole('button', { name: /^Cuenta de/ }).click();
  await page.getByRole('button', { name: 'Actualizar permisos' }).click();

  await expect(page.getByText('Permisos actualizados')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Auditoría' })).toBeVisible();
  expect(bff.forcedRefreshes).toBe(1);
});
