import { beforeEach, describe, expect, it } from 'vitest';
import { getAppearanceInitScript } from './init-script';

function run(script: string) {
  // eslint-disable-next-line no-new-func
  new Function(script)();
}

function setMatchMedia(dark: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: dark && query.includes('dark'),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
}

const root = document.documentElement;
beforeEach(() => {
  for (const name of ['dss-theme', 'dss-palette']) {
    document.cookie = `${name}=; Path=/; Max-Age=0`;
  }
  window.localStorage.clear();
  root.className = '';
  root.removeAttribute('data-palette');
  root.removeAttribute('data-theme');
  root.style.colorScheme = '';
  setMatchMedia(false);
});

describe('getAppearanceInitScript', () => {
  it('returns a self-contained IIFE', () => {
    const script = getAppearanceInitScript({ defaultMode: 'dark' });
    expect(script.startsWith('(function(){')).toBe(true);
    expect(script).not.toMatch(/\bimport\b|\brequire\b/);
  });
  it('defaults to dark + pizarra with no cookie', () => {
    run(getAppearanceInitScript({ defaultMode: 'dark' }));
    expect(root.classList.contains('dark')).toBe(true);
    expect(root.dataset.palette).toBe('pizarra');
    expect(root.style.colorScheme).toBe('dark');
  });
  it('applies cookie state', () => {
    document.cookie = 'dss-theme=dark; Path=/';
    document.cookie = 'dss-palette=indigo; Path=/';
    run(getAppearanceInitScript({ defaultMode: 'system' }));
    expect(root.classList.contains('dark')).toBe(true);
    expect(root.dataset.palette).toBe('indigo');
  });
  it('light mode removes dark and sets color-scheme light', () => {
    root.classList.add('dark');
    document.cookie = 'dss-theme=light; Path=/';
    run(getAppearanceInitScript({ defaultMode: 'dark' }));
    expect(root.classList.contains('dark')).toBe(false);
    expect(root.style.colorScheme).toBe('light');
    expect(root.dataset.palette).toBe('pizarra');
  });
  it('resolves system with prefers-color-scheme', () => {
    document.cookie = 'dss-theme=system; Path=/';
    setMatchMedia(true);
    run(getAppearanceInitScript({ defaultMode: 'dark' }));
    expect(root.classList.contains('dark')).toBe(true);
    setMatchMedia(false);
    run(getAppearanceInitScript({ defaultMode: 'dark' }));
    expect(root.classList.contains('dark')).toBe(false);
  });
  it('uses the default mode when there is no cookie (landing: system)', () => {
    setMatchMedia(false);
    run(getAppearanceInitScript({ defaultMode: 'system' }));
    expect(root.classList.contains('dark')).toBe(false);
    expect(root.getAttribute('data-dss-default-mode')).toBe('system');
  });
  it('migrates a legacy key to the cookie once', () => {
    window.localStorage.setItem('dss-docs-theme', 'light');
    run(getAppearanceInitScript({ defaultMode: 'dark' }));
    expect(root.classList.contains('dark')).toBe(false);
    expect(document.cookie).toContain('dss-theme=light');
  });
  it('ignores invalid cookie values and keeps data-theme untouched', () => {
    root.setAttribute('data-theme', 'decano');
    document.cookie = 'dss-theme=foo; Path=/';
    document.cookie = 'dss-palette=bar; Path=/';
    run(getAppearanceInitScript({ defaultMode: 'dark' }));
    expect(root.dataset.palette).toBe('pizarra');
    expect(root.classList.contains('dark')).toBe(true);
    expect(root.dataset.theme).toBe('decano');
  });
  it('adds Domain only for a hostname', () => {
    expect(getAppearanceInitScript({ cookieDomain: 'dss.example.com' })).toContain(
      'Domain=dss.example.com',
    );
    expect(getAppearanceInitScript({ cookieDomain: '10.0.0.5' })).not.toContain('Domain');
  });
});
