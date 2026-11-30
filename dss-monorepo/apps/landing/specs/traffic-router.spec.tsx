import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const authMock = vi.hoisted(() => ({
  useAuth: vi.fn(),
}));

vi.mock('@dss-monorepo/auth', () => authMock);
vi.mock('@dss-monorepo/design-system', () => ({
  AccessDenied: ({ portalName }: { portalName: string }) => (
    <div role="alert">Acceso no autorizado {portalName}</div>
  ),
  Card: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  CardHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  CardTitle: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  CardDescription: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('../src/components/auth/portal-return', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/components/auth/portal-return')>()),
  PORTAL_URLS: {
    admin: 'http://localhost:3001/',
    rector: 'http://localhost:3004/',
    decano: 'http://localhost:3002/',
    director: undefined,
  },
}));

import {
  resolvePortalUrl,
  TrafficRouter,
} from '../src/components/auth/TrafficRouter';

function session(permissions: string[]) {
  authMock.useAuth.mockReturnValue({
    isAuthenticated: true,
    isInitialized: true,
    isLoading: false,
    user: { roles: [] },
    permissions,
    error: null,
  });
}

describe('TrafficRouter', () => {
  const replace = vi.fn();

  beforeEach(() => {
    authMock.useAuth.mockReset();
    replace.mockReset();
    vi.stubGlobal('location', {
      origin: 'http://localhost:3000',
      href: 'http://localhost:3000/',
      search: '',
      replace,
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('accepts only configured absolute HTTP(S) portal URLs', () => {
    expect(
      resolvePortalUrl('rector', { rector: 'https://rector.example.edu/' }),
    ).toBe('https://rector.example.edu/');
    expect(resolvePortalUrl('rector', { rector: '/relative' })).toBeNull();
    expect(
      resolvePortalUrl('rector', { rector: 'javascript:alert(1)' }),
    ).toBeNull();
    expect(resolvePortalUrl('rector', {})).toBeNull();
  });

  it('asks for login when the BFF has no authenticated session', () => {
    authMock.useAuth.mockReturnValue({
      isAuthenticated: false,
      isInitialized: true,
      isLoading: false,
      user: null,
      error: null,
    });

    render(<TrafficRouter />);

    expect(
      screen
        .getByRole('link', { name: 'Volver al inicio de sesión' })
        .getAttribute('href'),
    ).toBe('/login');
  });

  it('shows access denied when the session holds no portal:* permission', () => {
    session(['analytics:read']);

    render(<TrafficRouter />);

    expect(screen.getByRole('alert').textContent).toContain(
      'Acceso no autorizado',
    );
    expect(replace).not.toHaveBeenCalled();
  });

  it('redirects to the only app the session can enter', () => {
    session(['portal:admin', 'iam:users:read']);

    render(<TrafficRouter />);

    expect(replace).toHaveBeenCalledWith('http://localhost:3001/');
  });

  it('reports a missing URL for the only app', () => {
    session(['portal:director']);

    render(<TrafficRouter />);

    expect(replace).not.toHaveBeenCalled();
    expect(
      screen.getByRole('heading', { name: 'No se pudo abrir tu portal' }),
    ).toBeTruthy();
  });

  it('offers a selector with one card per app when there are several', () => {
    session(['portal:rector', 'portal:decano']);

    render(<TrafficRouter />);

    expect(replace).not.toHaveBeenCalled();
    expect(
      screen.getByRole('heading', { name: 'Elige a qué aplicación entrar' }),
    ).toBeTruthy();
    expect(
      screen.getByRole('link', { name: /Dashboard rector/ }).getAttribute('href'),
    ).toBe('http://localhost:3004/');
    expect(
      screen.getByRole('link', { name: /Dashboard decano/ }).getAttribute('href'),
    ).toBe('http://localhost:3002/');
  });

  it('shows an app without a configured URL as a disabled row, not a link', () => {
    session(['portal:rector', 'portal:director']);

    render(<TrafficRouter />);

    expect(screen.queryByRole('link', { name: /Dashboard director/ })).toBeNull();
    expect(screen.getByText(/Dashboard director/)).toBeTruthy();
    expect(screen.getByText('Sin URL')).toBeTruthy();
  });

  it('reopens a returnTo that belongs to one of the user apps', () => {
    session(['portal:rector', 'portal:decano']);
    window.location.search = `?returnTo=${encodeURIComponent('http://localhost:3002/reportes')}`;

    render(<TrafficRouter />);

    expect(replace).toHaveBeenCalledWith('http://localhost:3002/reportes');
  });

  it('ignores a returnTo into an app the user does not have', () => {
    session(['portal:rector', 'portal:decano']);
    window.location.search = `?returnTo=${encodeURIComponent('http://localhost:3001/usuarios')}`;

    render(<TrafficRouter />);

    expect(replace).not.toHaveBeenCalled();
    expect(
      screen.getByRole('heading', { name: 'Elige a qué aplicación entrar' }),
    ).toBeTruthy();
  });

  it('waits for the BFF session before making a routing decision', () => {
    authMock.useAuth.mockReturnValue({
      isAuthenticated: false,
      isInitialized: false,
      isLoading: true,
      user: null,
      error: null,
    });

    render(<TrafficRouter />);

    expect(
      screen.getByRole('heading', { name: 'Verificando sesión' }),
    ).toBeTruthy();
  });
});
