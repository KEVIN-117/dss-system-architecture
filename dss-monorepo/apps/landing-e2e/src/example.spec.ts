import { expect, test, type Page } from '@playwright/test';

test('renders the public landing page', async ({ page }) => {
  // The landing follows the system colour scheme unless the visitor picked one.
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');

  await expect(
    page.getByRole('heading', { level: 1, name: /datos que deciden/i }),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Ingresar', exact: true }),
  ).toHaveAttribute('href', '/login');
  await expect(page.locator('html')).toHaveClass(/\bdark\b/);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dsa');
});

test('presents the SSO login entry point without collecting credentials', async ({
  page,
}) => {
  await mockUnauthenticatedSession(page);
  await page.goto('/login');

  await expect(
    page
      .getByText('Dirección de Servicios Académicos', { exact: true })
      .first(),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: /iniciar sesión/i }),
  ).toBeVisible();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
});

test('shows access denied when the session has no portal:* permission', async ({
  page,
}) => {
  await mockBffSession(page, {
    user: {
      id: '123e4567-e89b-42d3-a456-426614174000',
      username: 'without-role',
      email: 'without-role@example.edu',
      firstName: 'Without',
      lastName: 'Role',
      isActive: true,
      academicContexts: [],
    },
    roles: [],
    permissions: ['analytics:read'],
  });

  await page.goto('/auth/callback');

  await expect(
    page.getByRole('alert').filter({ hasText: 'Acceso no autorizado' }).first(),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: /cerrar sesión/i }),
  ).toHaveAttribute('href', /\/api\/auth\/logout$/);
});

test('sends a read-only admin session (portal:admin + iam:*:read) to the admin portal', async ({
  page,
}) => {
  const adminUrl = process.env.NEXT_PUBLIC_ADMIN_PORTAL_URL ?? 'http://localhost:3001';
  await page.route(`${new URL(adminUrl).origin}/**`, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: '<!DOCTYPE html><html><head><title>Admin portal</title></head><body><h1>Admin portal</h1></body></html>',
    }),
  );
  await mockBffSession(page, sessionWith([], [
    'portal:admin',
    'iam:users:read',
    'iam:roles:read',
    'iam:audit:read',
  ]));

  await page.goto('/auth/callback');

  await expect(page).toHaveURL(new RegExp(`^${new URL(adminUrl).origin}`), {
    timeout: 30_000,
  });
});

test('lets a session with portal:rector and portal:decano choose the application', async ({
  page,
}) => {
  await mockBffSession(page, sessionWith(['RECTOR'], ['portal:rector', 'portal:decano']));

  await page.goto('/auth/callback');

  await expect(
    page.getByRole('heading', { name: 'Elige a qué aplicación entrar' }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: /Dashboard rector/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Dashboard decano/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Dashboard director/ })).toHaveCount(0);

  // Let the panel rise and the rows fade in before capturing.
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
        .map((a) => a.finished),
    ),
  );
  await page.screenshot({ path: 'test-output/app-selector.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('link', { name: /Dashboard rector/ })).toBeVisible();
  await page.screenshot({
    path: 'test-output/app-selector-mobile.png',
    fullPage: true,
  });
});

test('returns to login when the BFF has no authenticated session', async ({
  page,
}) => {
  const bffUrl = getBffUrl();
  await page.route(`${bffUrl}/api/auth/me`, (route) =>
    route.fulfill({
      status: 401,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'unauthorized' }),
    }),
  );

  await page.goto('/auth/callback');

  await expect(
    page.getByRole('heading', {
      name: /no se pudo completar el inicio de sesión/i,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: /volver al inicio de sesión/i }),
  ).toHaveAttribute('href', '/login');
});

function sessionWith(roles: string[], permissions: string[]) {
  return {
    user: {
      id: '123e4567-e89b-42d3-a456-426614174000',
      username: 'pepe',
      email: 'pepe@example.edu',
      firstName: 'Pepe',
      lastName: 'Lector',
      isActive: true,
      academicContexts: [],
    },
    roles,
    permissions,
  };
}

async function mockBffSession(page: Page, body: Record<string, unknown>) {
  const bffUrl = getBffUrl();
  await page.route(`${bffUrl}/api/auth/me`, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(body),
    }),
  );
  // Keep the idle-session heartbeat from reaching the real BFF (401 would log out).
  await page.route(`${bffUrl}/api/auth/refresh`, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        expiresAt: Date.now() + 3_600_000,
        absoluteExpiresAt: Date.now() + 7_200_000,
        idleTimeoutSeconds: 1800,
      }),
    }),
  );
}

async function mockUnauthenticatedSession(page: Page) {
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      status: 401,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'unauthorized' }),
    }),
  );
}

function getBffUrl() {
  return (process.env.NEXT_PUBLIC_BFF_URL ?? 'http://localhost:3006').replace(
    /\/$/,
    '',
  );
}
