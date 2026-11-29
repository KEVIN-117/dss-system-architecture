import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthProvider, useAuth } from './AuthProvider';

const BFF = 'http://localhost:3006';
const USER_ID = '6acb7476-663d-4c94-b3bd-9e5ac6db7f31';
const profile = {
  id: USER_ID,
  username: 'maria',
  email: 'maria@uatf.edu.bo',
  firstName: 'Maria',
  lastName: 'Perez',
  isActive: true,
  academicContexts: [],
};
const heartbeat = {
  expiresAt: Date.now() + 1_800_000,
  absoluteExpiresAt: Date.now() + 36_000_000,
  idleTimeoutSeconds: 1800,
};

let permissions: string[];
let meStatus: number;
let refreshStatus: number;
let calls: string[];

function installFetch(): void {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation((url: string) => {
      calls.push(url.replace(BFF, ''));
      if (url.endsWith('/api/auth/me')) {
        return Promise.resolve(
          meStatus === 200
            ? new Response(
                JSON.stringify({ user: profile, roles: ['DIRECTOR'], permissions }),
                { status: 200 },
              )
            : new Response('expired', { status: meStatus }),
        );
      }
      return Promise.resolve(
        refreshStatus === 200
          ? new Response(JSON.stringify(heartbeat), { status: 200 })
          : new Response('expired', { status: refreshStatus }),
      );
    }),
  );
}

const meCalls = () => calls.filter((call) => call === '/api/auth/me').length;

let actions: ReturnType<typeof useAuth> | null = null;
function Probe() {
  const auth = useAuth();
  actions = auth;
  return (
    <p>
      {auth.isAuthenticated ? 'auth' : 'anon'}|{auth.permissions.join(',')}
    </p>
  );
}

async function flush(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
  });
}

async function renderProvider(): Promise<void> {
  render(
    <AuthProvider bffBaseUrl={BFF} sessionTimeout={false}>
      <Probe />
    </AuthProvider>,
  );
  await flush();
}

function showTab(): void {
  Object.defineProperty(document, 'visibilityState', {
    value: 'visible',
    configurable: true,
  });
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('AuthProvider permission refresh', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    permissions = ['analytics:read'];
    meStatus = 200;
    refreshStatus = 200;
    calls = [];
    actions = null;
    installFetch();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('refreshPermissions forces the renewal and then re-reads the session', async () => {
    await renderProvider();
    expect(screen.getByText('auth|analytics:read')).toBeTruthy();

    permissions = ['analytics:read', 'users:manage'];
    await act(async () => {
      await actions?.refreshPermissions();
    });

    expect(calls).toEqual([
      '/api/auth/me',
      '/api/auth/refresh?force=1',
      '/api/auth/me',
    ]);
    expect(screen.getByText('auth|analytics:read,users:manage')).toBeTruthy();
  });

  it('treats a 401 on the forced refresh as an expired session and rejects', async () => {
    await renderProvider();
    refreshStatus = 401;

    await act(async () => {
      await expect(actions?.refreshPermissions()).rejects.toMatchObject({
        status: 401,
      });
    });

    expect(screen.getByText('anon|')).toBeTruthy();
  });

  it('keeps the session and rejects on a non-401 failure', async () => {
    await renderProvider();
    refreshStatus = 503;

    await act(async () => {
      await expect(actions?.refreshPermissions()).rejects.toMatchObject({
        status: 503,
      });
    });

    expect(screen.getByText('auth|analytics:read')).toBeTruthy();
  });

  it('re-reads /me when the tab becomes visible, at most once per minute', async () => {
    await renderProvider();
    expect(meCalls()).toBe(1);

    // Too soon after the initial read.
    showTab();
    await flush();
    expect(meCalls()).toBe(1);

    permissions = ['analytics:read', 'users:manage'];
    vi.advanceTimersByTime(61_000);
    showTab();
    await flush();
    expect(meCalls()).toBe(2);
    expect(screen.getByText('auth|analytics:read,users:manage')).toBeTruthy();

    // Focus right after: throttled.
    window.dispatchEvent(new Event('focus'));
    await flush();
    expect(meCalls()).toBe(2);

    vi.advanceTimersByTime(61_000);
    window.dispatchEvent(new Event('focus'));
    await flush();
    expect(meCalls()).toBe(3);
    expect(calls.some((call) => call.includes('force'))).toBe(false);
  });

  it('treats a 401 on an automatic re-read as an expired session', async () => {
    await renderProvider();
    meStatus = 401;
    vi.advanceTimersByTime(61_000);

    window.dispatchEvent(new Event('focus'));
    await flush();

    expect(screen.getByText('anon|')).toBeTruthy();
  });

  it('keeps the current permissions when an automatic re-read fails transiently', async () => {
    await renderProvider();
    meStatus = 503;
    vi.advanceTimersByTime(61_000);

    window.dispatchEvent(new Event('focus'));
    await flush();

    expect(screen.getByText('auth|analytics:read')).toBeTruthy();
  });
});
