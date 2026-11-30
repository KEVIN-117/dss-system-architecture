import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(
  resolve(import.meta.dirname, '../styles/globals.css'),
  'utf8',
);

type Tokens = Record<string, string>;

/** Declarations of the first rule whose selector list starts with `selector`. */
function block(selectorStart: string): Tokens {
  const start = css.indexOf(`\n${selectorStart}`);
  if (start === -1) throw new Error(`Selector not found: ${selectorStart}`);
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  const tokens: Tokens = {};
  for (const match of css.slice(open + 1, close).matchAll(/(--[\w-]+):\s*([^;]+);/g)) {
    tokens[match[1]] = match[2].trim();
  }
  return tokens;
}

const root = block(':root {');
const pizarra = { ...block('.dark {') };
const indigo = {
  ...pizarra,
  ...block(".dark[data-palette='indigo'],"),
};
const inverse = {
  pizarra: { ...block(':root {') },
  indigo: { ...block(':root {'), ...block("[data-palette='indigo'] {") },
};
const roles = {
  admin: block(".dark[data-theme='superadmin'],"),
  rector: block(".dark[data-theme='rector'],"),
  decano: block(".dark[data-theme='decano'],"),
  director: block(".dark[data-theme='director'],"),
};

function value(tokens: Tokens, name: string): string {
  let raw = tokens[name] ?? root[name];
  const ref = /^var\((--[\w-]+)\)$/.exec(raw ?? '');
  if (ref) raw = tokens[ref[1]] ?? root[ref[1]];
  if (!raw || !/^#[0-9a-f]{6}$/i.test(raw)) {
    throw new Error(`Token ${name} is not a resolvable hex colour: ${raw}`);
  }
  return raw;
}

type Rgb = [number, number, number];
function rgb(hex: string): Rgb {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
}
function linear(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
function luminance(color: Rgb): number {
  const [r, g, b] = color.map(linear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function ratioRgb(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
const ratio = (a: string, b: string) => ratioRgb(rgb(a), rgb(b));
function blend(top: string, alpha: number, bottom: string): Rgb {
  const t = rgb(top);
  const b = rgb(bottom);
  return t.map((c, i) => c * alpha + b[i] * (1 - alpha)) as Rgb;
}

function expectRatio(
  palette: string,
  tokens: Tokens,
  fg: string,
  bg: string,
  min: number,
) {
  const actual = ratio(value(tokens, fg), value(tokens, bg));
  expect(
    actual,
    `${palette}: ${fg} ${value(tokens, fg)} on ${bg} ${value(tokens, bg)} = ${actual.toFixed(2)}:1, needs >= ${min}:1`,
  ).toBeGreaterThanOrEqual(min);
}

const palettes = { pizarra, indigo } as const;

describe.each(Object.entries(palettes))('dark palette %s contrast', (name, tokens) => {
  const text: Array<[string, string]> = [
    ['--foreground', '--background'],
    ['--foreground', '--card'],
    ['--card-foreground', '--card'],
    ['--popover-foreground', '--popover'],
    ['--muted-foreground', '--background'],
    ['--muted-foreground', '--card'],
    ['--muted-foreground', '--muted'],
    ['--primary-foreground', '--primary'],
    ['--sidebar-primary-foreground', '--sidebar-primary'],
    ['--secondary-foreground', '--secondary'],
    ['--accent-foreground', '--accent'],
    ['--sidebar-foreground', '--sidebar'],
    ['--sidebar-accent-foreground', '--sidebar-accent'],
    ['--destructive', '--card'],
    ['--warning', '--card'],
    ['--success', '--card'],
    ['--info', '--card'],
  ];
  it.each(text)('text %s on %s is >= 4.5:1', (fg, bg) => {
    expectRatio(name, tokens, fg, bg, 4.5);
  });

  it('keeps the destructive button/badge pair (text over a 10-20% tint) >= 4.5:1', () => {
    for (const surface of ['--card', '--background']) {
      // Button/Badge use bg-destructive/10..20 (dark hover tops out at 20%).
      for (const alpha of [0.1, 0.15, 0.2]) {
        const bg = blend(value(tokens, '--destructive'), alpha, value(tokens, surface));
        const actual = ratioRgb(rgb(value(tokens, '--destructive')), bg);
        expect(
          actual,
          `${name}: --destructive text on destructive/${alpha * 100} over ${surface} = ${actual.toFixed(2)}:1`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it.each([
    ['--ring', '--background'],
    ['--ring', '--card'],
    ['--sidebar-ring', '--sidebar'],
  ])('focus ring %s on %s is >= 3:1', (fg, bg) => {
    expectRatio(name, tokens, fg, bg, 3);
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8])('--chart-%i on --card is >= 3:1', (slot) => {
    expectRatio(name, tokens, `--chart-${slot}`, '--card', 3);
  });

  describe.each(Object.entries(roles))('role %s', (role, accent) => {
    const merged = { ...tokens, ...accent };
    it('text on the accent is >= 8:1', () => {
      expectRatio(`${name}/${role}`, merged, '--primary-foreground', '--primary', 8);
      expectRatio(
        `${name}/${role}`,
        merged,
        '--sidebar-primary-foreground',
        '--sidebar-primary',
        8,
      );
    });
    it('accent and ring are >= 6:1 on background and card', () => {
      for (const fg of ['--role-accent', '--primary', '--ring']) {
        for (const bg of ['--background', '--card']) {
          expectRatio(`${name}/${role}`, merged, fg, bg, 6);
        }
      }
    });
  });
});

describe.each(Object.entries(inverse))('inverse surface %s', (name, tokens) => {
  it.each([['--inverse-foreground'], ['--inverse-muted-foreground']])(
    'text %s on --inverse is >= 4.5:1',
    (fg) => {
      expectRatio(name, tokens, fg, '--inverse', 4.5);
    },
  );

  it('keeps the gateway accent and error colour readable on --inverse', () => {
    expectRatio(name, tokens, '--inverse-accent', '--inverse', 4.5);
    expectRatio(name, tokens, '--inverse-destructive', '--inverse', 4.5);
  });
});

/* ---- Chart adjacency (see the comment above --chart-1 in globals.css) ---- */

const PROTAN = [
  [0.152286, 1.052583, -0.204868],
  [0.114503, 0.786281, 0.099216],
  [-0.003882, -0.048116, 1.051998],
];
const DEUTAN = [
  [0.367322, 0.860646, -0.227968],
  [0.280085, 0.672501, 0.047413],
  [-0.01182, 0.04294, 0.968881],
];
function simulate(color: Rgb, matrix: number[][]): Rgb {
  const lin = color.map(linear);
  return matrix.map((row) =>
    Math.min(1, Math.max(0, row[0] * lin[0] + row[1] * lin[1] + row[2] * lin[2])),
  ) as Rgb;
}
function oklab([r, g, b]: Rgb): Rgb {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
function deltaE(a: string, b: string, matrix?: number[][]): number {
  const [ca, cb] = [rgb(a), rgb(b)].map((c) =>
    matrix ? simulate(c, matrix) : c.map(linear),
  ) as [Rgb, Rgb];
  const [x, y] = [oklab(ca), oklab(cb)];
  return 100 * Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

describe('dark chart slot adjacency', () => {
  const slots = Array.from({ length: 8 }, (_, i) => value(pizarra, `--chart-${i + 1}`));
  it('uses the same chart slots in both palettes', () => {
    for (let i = 1; i <= 8; i += 1) {
      expect(value(indigo, `--chart-${i}`)).toBe(value(pizarra, `--chart-${i}`));
    }
  });
  it.each(Array.from({ length: 7 }, (_, i) => i))(
    'slots %i and next are distinguishable',
    (i) => {
      const [a, b] = [slots[i], slots[i + 1]];
      const label = `--chart-${i + 1} ${a} vs --chart-${i + 2} ${b}`;
      expect(deltaE(a, b), `${label} normal`).toBeGreaterThanOrEqual(15);
      expect(deltaE(a, b, PROTAN), `${label} protan`).toBeGreaterThanOrEqual(8);
      expect(deltaE(a, b, DEUTAN), `${label} deutan`).toBeGreaterThanOrEqual(8);
    },
  );
});
