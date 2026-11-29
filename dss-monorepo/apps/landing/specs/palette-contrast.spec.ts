import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const landingCss = readFileSync(
  resolve(import.meta.dirname, '../src/app/global.css'),
  'utf8',
);
const dsCss = readFileSync(
  resolve(
    import.meta.dirname,
    '../../../libs/ui/design-system/src/styles/globals.css',
  ),
  'utf8',
);

type Tokens = Record<string, string>;

/** Declarations of the first rule of `css` whose selector list starts with `selector`. */
function block(css: string, selector: string): Tokens {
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

const light = { ...block(dsCss, ':root {'), ...block(landingCss, ':root {') };
const pizarra = { ...light, ...block(dsCss, '.dark {'), ...block(landingCss, '.dark {') };
const indigo = {
  ...pizarra,
  ...block(dsCss, ".dark[data-palette='indigo'],"),
  ...block(landingCss, ".dark[data-palette='indigo'],"),
};

describe.each([
  ['light', light],
  ['pizarra', pizarra],
  ['indigo', indigo],
] as const)('landing palette %s', (name, tokens) => {
  const hex = (token: string) => {
    const value = tokens[token];
    if (!/^#[0-9a-f]{6}$/i.test(value ?? '')) {
      throw new Error(`${name}: ${token} is not a hex colour (${value})`);
    }
    return value;
  };

  it.each(['--uatf-accent', '--uatf-accent-strong', '--uatf-ribbon'])(
    '--uatf-on-accent on %s is >= 4.5:1',
    (bg) => {
      // The light ribbon (#d21f2b) is only used as a solid fill with white text.
      expect(ratio(hex('--uatf-on-accent'), hex(bg))).toBeGreaterThanOrEqual(4.5);
    },
  );

  it('--uatf-accent-text on --background is >= 4.5:1', () => {
    expect(ratio(hex('--uatf-accent-text'), hex('--background'))).toBeGreaterThanOrEqual(4.5);
  });
});
