import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(import.meta.dirname, '../src/app/global.css'), 'utf8');

type Tokens = Record<string, string>;

/** Declarations of the first rule of `css` whose selector list starts with `selector`. */
function block(selector: string): Tokens {
  const start = css.indexOf(`\n${selector}`);
  if (start === -1) throw new Error(`Selector not found: ${selector}`);
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  const tokens: Tokens = {};
  for (const m of css.slice(open + 1, close).matchAll(/(--[\w-]+):\s*([^;]+);/g)) {
    tokens[m[1]] = m[2].trim();
  }
  return tokens;
}

const channel = (c: number) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => channel(parseInt(hex.slice(i, i + 2), 16)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function ratio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const light = block(':root {');
const pizarra = { ...light, ...block('.dark {') };
const indigo = { ...pizarra, ...block(".dark[data-palette='indigo'],") };

describe.each([
  ['light', light],
  ['pizarra', pizarra],
  ['indigo', indigo],
] as const)('docs-portal palette %s', (name, tokens) => {
  const hex = (token: string) => {
    const value = tokens[token];
    if (!/^#[0-9a-f]{6}$/i.test(value ?? '')) {
      throw new Error(`${name}: ${token} is not a hex colour (${value})`);
    }
    return value;
  };

  it.each(['--dp-bg', '--dp-bg-subtle'])('ink, text and muted on %s', (bg) => {
    expect(ratio(hex('--dp-ink'), hex(bg))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(hex('--dp-text'), hex(bg))).toBeGreaterThanOrEqual(7);
    expect(ratio(hex('--dp-muted'), hex(bg))).toBeGreaterThanOrEqual(4.5);
  });

  it('accent-ink on accent is >= 4.5:1', () => {
    expect(ratio(hex('--dp-accent-ink'), hex('--dp-accent'))).toBeGreaterThanOrEqual(4.5);
  });

  it('accent on bg is >= 4.5:1', () => {
    expect(ratio(hex('--dp-accent'), hex('--dp-bg'))).toBeGreaterThanOrEqual(4.5);
  });

  it('code-ink on code-bg is >= 7:1', () => {
    expect(ratio(hex('--dp-code-ink'), hex('--dp-code-bg'))).toBeGreaterThanOrEqual(7);
  });

  it.each(['get', 'post', 'put', 'delete'])('%s chip text on its background is >= 4.5:1', (method) => {
    expect(ratio(hex(`--dp-${method}`), hex(`--dp-${method}-bg`))).toBeGreaterThanOrEqual(4.5);
  });

  it('text on the warning background is >= 4.5:1', () => {
    expect(ratio(hex('--dp-text'), hex('--dp-warning-bg'))).toBeGreaterThanOrEqual(4.5);
  });

  it('focus on bg is >= 3:1', () => {
    expect(ratio(hex('--dp-focus'), hex('--dp-bg'))).toBeGreaterThanOrEqual(3);
  });
});
