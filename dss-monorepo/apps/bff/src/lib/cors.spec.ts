import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BffConfigurationError } from './bff-config';
import { withCors } from './cors';

const ALLOWED = 'https://admin.example.edu';

function requestFrom(origin?: string): Request {
  return new Request('https://bff.example.edu/api/export', {
    headers: origin ? { origin } : {},
  });
}

beforeEach(() => {
  vi.stubEnv('BFF_ALLOWED_ORIGINS', `http://localhost:3001, ${ALLOWED}`);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('withCors', () => {
  it('adds the CORS headers, and exposes Content-Disposition, for an allowed origin', () => {
    const response = withCors(requestFrom(ALLOWED), new Response('x'));

    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(ALLOWED);
    expect(response.headers.get('Access-Control-Allow-Credentials')).toBe('true');
    expect(response.headers.get('Access-Control-Expose-Headers')).toBe('Content-Disposition');
    expect(response.headers.get('Vary')).toBe('Origin');
  });

  it('echoes the origin that made the request, not the first one configured', () => {
    const response = withCors(requestFrom('http://localhost:3001'), new Response('x'));

    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:3001');
  });

  it('returns the same response object', () => {
    const response = new Response('x');

    expect(withCors(requestFrom(ALLOWED), response)).toBe(response);
  });

  it('leaves the response untouched for an origin that is not allowed', () => {
    const response = withCors(requestFrom('https://evil.example.com'), new Response('x'));

    expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(response.headers.get('Access-Control-Allow-Credentials')).toBeNull();
    expect(response.headers.get('Access-Control-Expose-Headers')).toBeNull();
    expect(response.headers.get('Vary')).toBeNull();
  });

  it('leaves the response untouched when the request has no Origin header', () => {
    const response = withCors(requestFrom(), new Response('x'));

    expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(response.headers.get('Vary')).toBeNull();
  });

  it('fails when no portal origin is configured, as the rest of the BFF does', () => {
    vi.stubEnv('BFF_ALLOWED_ORIGINS', '');

    expect(() => withCors(requestFrom(ALLOWED), new Response('x'))).toThrow(BffConfigurationError);
  });
});
