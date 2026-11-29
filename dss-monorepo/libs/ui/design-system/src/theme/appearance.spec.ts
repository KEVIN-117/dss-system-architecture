import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyAppearance,
  migrateLegacyAppearance,
  normalizeCookieDomain,
  parseAppearance,
  resolveDark,
  serializeCookie,
  writeAppearance,
} from './appearance';

function clearCookies() {
  for (const name of ['dss-theme', 'dss-palette']) {
    document.cookie = `${name}=; Path=/; Max-Age=0`;
  }
}

beforeEach(() => {
  clearCookies();
  window.localStorage.clear();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('parseAppearance', () => {
  it('defaults to dark + pizarra without cookies', () => {
    expect(parseAppearance('')).toEqual({ mode: 'dark', palette: 'pizarra' });
    expect(parseAppearance(undefined)).toEqual({ mode: 'dark', palette: 'pizarra' });
  });
  it('honours the default mode parameter', () => {
    expect(parseAppearance('', 'system').mode).toBe('system');
  });
  it('reads valid values among other cookies', () => {
    expect(
      parseAppearance('a=1; dss-theme=light; dss-palette=indigo; b=2'),
    ).toEqual({ mode: 'light', palette: 'indigo' });
    expect(parseAppearance('dss-theme=system').mode).toBe('system');
  });
  it('ignores invalid values', () => {
    expect(parseAppearance('dss-theme=blue; dss-palette=neon')).toEqual({
      mode: 'dark',
      palette: 'pizarra',
    });
    expect(parseAppearance('dss-theme=%E0%A4%A; dss-palette=')).toEqual({
      mode: 'dark',
      palette: 'pizarra',
    });
  });
});

describe('serializeCookie', () => {
  it('is host-only, Lax, one year, not Secure/HttpOnly by default', () => {
    const cookie = serializeCookie('dss-theme', 'dark');
    expect(cookie).toBe('dss-theme=dark; Path=/; Max-Age=31536000; SameSite=Lax');
    expect(cookie).not.toMatch(/Secure|HttpOnly|Domain/i);
  });
  it('adds Domain only for hostnames', () => {
    expect(serializeCookie('dss-theme', 'dark', 'dss.example.edu.bo')).toContain(
      '; Domain=dss.example.edu.bo',
    );
    expect(serializeCookie('dss-theme', 'dark', '.example.com')).toContain(
      '; Domain=example.com',
    );
  });
  it.each(['192.168.1.10', '10.0.0.1', '::1', '[2001:db8::1]', 'localhost', 'host:3000', '', 'bad domain'])(
    'never adds Domain for %j',
    (domain) => {
      expect(serializeCookie('dss-theme', 'dark', domain)).not.toContain('Domain');
    },
  );
  it('reads NEXT_PUBLIC_DSS_COOKIE_DOMAIN and rejects an IP from it', () => {
    vi.stubEnv('NEXT_PUBLIC_DSS_COOKIE_DOMAIN', 'dss.example.edu.bo');
    expect(serializeCookie('dss-palette', 'indigo')).toContain('Domain=dss.example.edu.bo');
    vi.stubEnv('NEXT_PUBLIC_DSS_COOKIE_DOMAIN', '203.0.113.7');
    expect(serializeCookie('dss-palette', 'indigo')).not.toContain('Domain');
    vi.stubEnv('NEXT_PUBLIC_DSS_COOKIE_DOMAIN', '');
    expect(serializeCookie('dss-palette', 'indigo')).not.toContain('Domain');
  });
  it('normalizeCookieDomain trims and validates', () => {
    expect(normalizeCookieDomain(' Example.COM ')).toBe('Example.COM');
    expect(normalizeCookieDomain('1.2.3.4')).toBeUndefined();
    expect(normalizeCookieDomain(undefined)).toBeUndefined();
  });
});

describe('writeAppearance / resolveDark / applyAppearance', () => {
  it('writes both cookies readable by parseAppearance', () => {
    writeAppearance({ mode: 'light', palette: 'indigo' });
    expect(parseAppearance(document.cookie)).toEqual({
      mode: 'light',
      palette: 'indigo',
    });
  });
  it('resolves system with the OS preference', () => {
    expect(resolveDark('system', true)).toBe(true);
    expect(resolveDark('system', false)).toBe(false);
    expect(resolveDark('light', true)).toBe(false);
    expect(resolveDark('dark', false)).toBe(true);
  });
  it('toggles class, data-palette and colorScheme and leaves data-theme alone', () => {
    const root = document.createElement('html');
    root.setAttribute('data-theme', 'rector');
    applyAppearance({ mode: 'dark', palette: 'indigo' }, root, false);
    expect(root.classList.contains('dark')).toBe(true);
    expect(root.dataset.palette).toBe('indigo');
    expect(root.style.colorScheme).toBe('dark');
    expect(root.dataset.theme).toBe('rector');
    applyAppearance({ mode: 'light', palette: 'pizarra' }, root, true);
    expect(root.classList.contains('dark')).toBe(false);
    expect(root.dataset.palette).toBe('pizarra');
    expect(root.style.colorScheme).toBe('light');
    applyAppearance({ mode: 'system', palette: 'pizarra' }, root, true);
    expect(root.classList.contains('dark')).toBe(true);
  });
});

describe('legacy migration', () => {
  it('adopts the first legacy key when no cookie exists', () => {
    window.localStorage.setItem('uatf-landing-theme', 'light');
    expect(migrateLegacyAppearance()).toBe('light');
    expect(parseAppearance(document.cookie).mode).toBe('light');
  });
  it.each(['dss-theme-mode', 'uatf-landing-theme', 'dss-docs-theme'])(
    'reads %s',
    (key) => {
      window.localStorage.setItem(key, 'dark');
      expect(migrateLegacyAppearance()).toBe('dark');
    },
  );
  it('does nothing when the cookie already exists or values are invalid', () => {
    document.cookie = 'dss-theme=system; Path=/';
    window.localStorage.setItem('dss-theme-mode', 'light');
    expect(migrateLegacyAppearance()).toBeUndefined();
    expect(parseAppearance(document.cookie).mode).toBe('system');
    clearCookies();
    window.localStorage.setItem('dss-theme-mode', 'purple');
    expect(migrateLegacyAppearance()).toBeUndefined();
    expect(document.cookie).not.toContain('dss-theme');
  });
});
