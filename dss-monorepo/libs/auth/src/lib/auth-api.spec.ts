import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  AuthProfileError,
  fetchBffSession,
  forceRefreshBffSession,
  parseBffSessionResponse,
  refreshBffSession,
} from './auth-api';

const USER_ID = '6acb7476-663d-4c94-b3bd-9e5ac6db7f31';
const CONTEXT_ID = '7f4f3174-98f1-4d5a-a8c8-4f3e2022b2c3';

const profile = {
  id: USER_ID,
  username: 'maria',
  email: 'maria@uatf.edu.bo',
  firstName: 'María',
  lastName: 'Pérez',
  isActive: true,
  academicContexts: [{
    id: CONTEXT_ID,
    userId: USER_ID,
    facultyId: 3,
    careerId: 'INF',
  }],
};

describe('BFF session contract', () => {
  it('parses the authenticated profile and DSS roles returned by the BFF', () => {
    expect(parseBffSessionResponse({
      user: profile,
      roles: ['DIRECTOR'],
      permissions: ['analytics:read', 'analytics:career'],
    })).toEqual({
      user: profile,
      roles: ['DIRECTOR'],
      permissions: ['analytics:read', 'analytics:career'],
    });
  });

  it('drops roles outside the DSS vocabulary instead of failing', () => {
    expect(
      parseBffSessionResponse({ user: profile, roles: ['NOT_A_DSS_ROLE', 'DIRECTOR', 3], permissions: [] }).roles,
    ).toEqual(['DIRECTOR']);
  });

  it('rejects an invalid profile, envelope or role set', () => {
    expect(() => parseBffSessionResponse({ data: profile, roles: ['DIRECTOR'], permissions: [] })).toThrow(
      AuthProfileError,
    );
    expect(() => parseBffSessionResponse({ user: profile, roles: 'DIRECTOR', permissions: [] })).toThrow(
      AuthProfileError,
    );
    expect(() => parseBffSessionResponse({ user: { ...profile, academicContexts: [{}] }, roles: [], permissions: [] })).toThrow(
      AuthProfileError,
    );
  });

  it('reads the profile through the BFF cookie without sending a token from the UI', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({
        user: profile,
        roles: ['RECTOR'],
        permissions: ['analytics:read'],
      }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(fetchBffSession('http://localhost:3006/')).resolves.toEqual({
      user: profile,
      roles: ['RECTOR'],
      permissions: ['analytics:read'],
    });

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3006/api/auth/me',
      expect.objectContaining({
        method: 'GET',
        credentials: 'include',
        headers: { Accept: 'application/json' },
      }),
    );
    vi.unstubAllGlobals();
  });

  describe('session heartbeat', () => {
    const heartbeat = {
      expiresAt: 1_900_000_000_000,
      absoluteExpiresAt: 1_900_000_100_000,
      idleTimeoutSeconds: 1800,
    };

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('keeps the plain heartbeat free of the force flag', async () => {
      const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(heartbeat), { status: 200 }));
      vi.stubGlobal('fetch', fetchMock);

      await expect(refreshBffSession('http://localhost:3006')).resolves.toEqual(heartbeat);

      expect(fetchMock.mock.calls[0]?.[0]).toBe('http://localhost:3006/api/auth/refresh');
    });

    it('posts the forced refresh with the cookie and no caching', async () => {
      const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(heartbeat), { status: 200 }));
      vi.stubGlobal('fetch', fetchMock);

      await expect(forceRefreshBffSession('http://localhost:3006/')).resolves.toEqual(heartbeat);

      expect(fetchMock).toHaveBeenCalledWith(
        'http://localhost:3006/api/auth/refresh?force=1',
        expect.objectContaining({ method: 'POST', credentials: 'include', cache: 'no-store' }),
      );
    });

    it('maps a 401 to an AuthProfileError with the status', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('expired', { status: 401 })));

      await expect(forceRefreshBffSession('http://localhost:3006')).rejects.toMatchObject({
        name: 'AuthProfileError',
        status: 401,
      });
    });
  });
});
