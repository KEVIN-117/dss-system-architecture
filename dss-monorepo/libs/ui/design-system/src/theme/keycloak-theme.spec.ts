// @vitest-environment jsdom
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';

/**
 * Guard for the Keycloak login theme (infra/keycloak/themes/dss/login). Its
 * palette variables duplicate the Design System tokens; this spec fails when
 * they drift apart.
 */
const loginDir = resolve(
  import.meta.dirname,
  '../../../../../../infra/keycloak/themes/dss/login/resources',
);
const cssPath = resolve(loginDir, 'css/dss-login.css');
const jsPath = resolve(loginDir, 'js/dss-appearance.js');
const themeExists = existsSync(cssPath) && existsSync(jsPath);

const globals = readFileSync(resolve(import.meta.dirname, '../styles/globals.css'), 'utf8');

type Tokens = Record<string, string>;

function declarations(css: string, selectorStart: string): Tokens {
  const start = css.indexOf(selectorStart);
  if (start === -1) throw new Error(`Selector not found: ${selectorStart}`);
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  const tokens: Tokens = {};
  for (const m of css.slice(open + 1, close).matchAll(/(--[\w-]+):\s*([^;]+);/g)) {
    tokens[m[1]] = m[2].trim().toLowerCase();
  }
  return tokens;
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
/** Opaque colour of `fg` over `bg` at `alpha`. */
function mix(fg: string, bg: string, alpha: number): string {
  const ch = (h: string, i: number) => parseInt(h.slice(i, i + 2), 16);
  return `#${[1, 3, 5]
    .map((i) =>
      Math.round(ch(fg, i) * alpha + ch(bg, i) * (1 - alpha))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

describe.skipIf(!themeExists)('Keycloak login theme palette', () => {
  const css = themeExists ? readFileSync(cssPath, 'utf8') : '';
  const dsPizarra = declarations(globals, '.dark {');
  const dsIndigo = declarations(globals, ".dark[data-palette='indigo'],");
  const dsInverse = {
    pizarra: declarations(globals, '\n:root {'),
    indigo: declarations(globals, "[data-palette='indigo'] {"),
  };
  const kc = {
    pizarra: declarations(css, ':root,'),
    indigo: declarations(css, "html[data-palette='indigo'] {"),
  };
  const shared = [
    'background',
    'card',
    'foreground',
    'muted-foreground',
    'border',
    'primary',
    'primary-foreground',
    'destructive',
  ];

  it.each(shared)('Pizarra %s matches the design system', (token) => {
    expect(kc.pizarra[`--dss-${token}`]).toBe(dsPizarra[`--${token}`]);
  });

  it.each(shared)('Indigo %s matches the design system', (token) => {
    expect(kc.indigo[`--dss-${token}`]).toBe(dsIndigo[`--${token}`]);
  });

  it.each(['pizarra', 'indigo'] as const)('%s extra tokens match the design system', (name) => {
    const ds = name === 'pizarra' ? dsPizarra : dsIndigo;
    for (const token of ['popover', 'ring', 'warning', 'success']) {
      expect(kc[name][`--dss-${token}`]).toBe(ds[`--${token}`]);
    }
  });

  it('inverse-accent matches the design system in both palettes', () => {
    expect(kc.pizarra['--dss-inverse-accent']).toBe(dsInverse.pizarra['--inverse-accent']);
    expect(kc.indigo['--dss-inverse-accent']).toBe(dsInverse.indigo['--inverse-accent']);
  });

  it('contains no raw colours outside the palette blocks', () => {
    const body = css.slice(css.indexOf("html[data-palette='indigo'] {"));
    const afterPalettes = body.slice(body.indexOf('}') + 1);
    expect(afterPalettes).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i);
  });

  describe.each(['pizarra', 'indigo'] as const)('%s contrast (WCAG AA)', (name) => {
    const t = kc[name];
    const card = mix(t['--dss-card'], t['--dss-background'], 0.88);

    it('foreground and muted-foreground on the card', () => {
      expect(contrast(t['--dss-foreground'], t['--dss-card'])).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t['--dss-muted-foreground'], t['--dss-card'])).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t['--dss-foreground'], card)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t['--dss-muted-foreground'], card)).toBeGreaterThanOrEqual(4.5);
    });

    it('links (primary) on the card', () => {
      expect(contrast(t['--dss-primary'], t['--dss-card'])).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t['--dss-primary'], card)).toBeGreaterThanOrEqual(4.5);
    });

    it('primary button text over the whole gradient', () => {
      for (const end of ['--dss-primary', '--dss-inverse-accent']) {
        expect(contrast(t['--dss-primary-foreground'], t[end])).toBeGreaterThanOrEqual(4.5);
      }
    });

    it('alert text on its tinted card', () => {
      for (const token of ['destructive', 'warning', 'success', 'primary']) {
        const tint = mix(t[`--dss-${token}`], t['--dss-card'], 0.08);
        expect(contrast(t[`--dss-${token}`], tint)).toBeGreaterThanOrEqual(4.5);
      }
    });
  });
});

describe.skipIf(!themeExists)('dss-appearance.js', () => {
  const source = themeExists ? readFileSync(jsPath, 'utf8') : '';
  const root = document.documentElement;
  // eslint-disable-next-line no-new-func
  const run = () => new Function(source)();

  beforeEach(() => {
    document.cookie = 'dss-palette=; Path=/; Max-Age=0';
    root.removeAttribute('data-palette');
    root.style.colorScheme = '';
  });

  it('sets indigo from the cookie', () => {
    document.cookie = 'dss-palette=indigo; Path=/';
    run();
    expect(root.getAttribute('data-palette')).toBe('indigo');
    expect(root.style.colorScheme).toBe('dark');
  });

  it('sets pizarra from the cookie', () => {
    document.cookie = 'other=1; Path=/';
    document.cookie = 'dss-palette=pizarra; Path=/';
    run();
    expect(root.getAttribute('data-palette')).toBe('pizarra');
  });

  it('defaults to pizarra without cookie', () => {
    run();
    expect(root.getAttribute('data-palette')).toBe('pizarra');
    expect(root.style.colorScheme).toBe('dark');
  });

  it('falls back to pizarra on garbage', () => {
    document.cookie = 'dss-palette=%E0%A4%A; Path=/';
    run();
    expect(root.getAttribute('data-palette')).toBe('pizarra');
    document.cookie = 'dss-palette=neon; Path=/';
    run();
    expect(root.getAttribute('data-palette')).toBe('pizarra');
  });
});
