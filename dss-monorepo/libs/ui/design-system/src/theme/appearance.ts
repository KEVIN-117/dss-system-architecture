/**
 * Appearance engine: light/dark/system mode plus the dark palette.
 *
 * Framework-free and SSR-safe (every DOM access is guarded). State lives in two
 * host-only cookies so every app served from the same host (any port) shares
 * it. The DOM contract is `<html class="dark" data-palette="pizarra|indigo">`;
 * `data-theme` is reserved for role accents and is never touched here.
 */

export type ThemeMode = 'light' | 'dark' | 'system';
export type DarkPalette = 'pizarra' | 'indigo';

export interface AppearanceState {
  mode: ThemeMode;
  palette: DarkPalette;
}

export const THEME_COOKIE = 'dss-theme';
export const PALETTE_COOKIE = 'dss-palette';
export const APPEARANCE_CHANNEL = 'dss-appearance';
export const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export const DEFAULT_MODE: ThemeMode = 'dark';
export const DEFAULT_PALETTE: DarkPalette = 'pizarra';

export const THEME_MODES: readonly ThemeMode[] = ['light', 'dark', 'system'];

export const DARK_PALETTES: ReadonlyArray<{
  value: DarkPalette;
  label: string;
}> = [
  { value: 'pizarra', label: 'Pizarra' },
  { value: 'indigo', label: 'Índigo' },
];

/** Legacy localStorage keys, one per former per-app mechanism. */
export const LEGACY_STORAGE_KEYS = [
  'dss-theme-mode',
  'uatf-landing-theme',
  'dss-docs-theme',
] as const;

export function isThemeMode(value: unknown): value is ThemeMode {
  return value === 'light' || value === 'dark' || value === 'system';
}

export function isDarkPalette(value: unknown): value is DarkPalette {
  return value === 'pizarra' || value === 'indigo';
}

function readCookie(header: string, name: string): string | undefined {
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    if (part.slice(0, index).trim() !== name) continue;
    const raw = part.slice(index + 1).trim();
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return undefined;
}

/** True when a cookie with a valid `dss-theme` value is present. */
export function hasThemeCookie(cookieHeader: string | null | undefined): boolean {
  return isThemeMode(readCookie(cookieHeader ?? '', THEME_COOKIE));
}

/** Parses a `Cookie`/`document.cookie` header; invalid values fall back. */
export function parseAppearance(
  cookieHeader: string | null | undefined,
  defaultMode: ThemeMode = DEFAULT_MODE,
): AppearanceState {
  const header = cookieHeader ?? '';
  const mode = readCookie(header, THEME_COOKIE);
  const palette = readCookie(header, PALETTE_COOKIE);
  return {
    mode: isThemeMode(mode) ? mode : defaultMode,
    palette: isDarkPalette(palette) ? palette : DEFAULT_PALETTE,
  };
}

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
const HOSTNAME =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/i;

/**
 * Returns the cookie `Domain` only for a real hostname. IPs (v4/v6), ports,
 * bare labels and anything malformed yield `undefined` (host-only cookie).
 */
export function normalizeCookieDomain(
  raw: string | null | undefined,
): string | undefined {
  const value = (raw ?? '').trim().replace(/^\./, '');
  if (!value || value.includes(':') || IPV4.test(value)) return undefined;
  return HOSTNAME.test(value) ? value : undefined;
}

/** Reads NEXT_PUBLIC_DSS_COOKIE_DOMAIN (inlined by Next; absent elsewhere). */
export function configuredCookieDomain(): string | undefined {
  try {
    return normalizeCookieDomain(process.env.NEXT_PUBLIC_DSS_COOKIE_DOMAIN);
  } catch {
    return undefined;
  }
}

/**
 * Builds one `Set-Cookie`-style string. Never `HttpOnly` (client reads it),
 * never `Secure` (production is plain HTTP) and no `Domain` unless given a
 * valid hostname.
 */
export function serializeCookie(
  name: string,
  value: string,
  domain: string | undefined = configuredCookieDomain(),
): string {
  const safeDomain = normalizeCookieDomain(domain);
  return [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    `Max-Age=${COOKIE_MAX_AGE}`,
    'SameSite=Lax',
    ...(safeDomain ? [`Domain=${safeDomain}`] : []),
  ].join('; ');
}

export function readAppearance(
  defaultMode: ThemeMode = DEFAULT_MODE,
): AppearanceState {
  if (typeof document === 'undefined') {
    return { mode: defaultMode, palette: DEFAULT_PALETTE };
  }
  return parseAppearance(document.cookie, defaultMode);
}

/** Persists the given fields to cookies. No-op without a document. */
export function writeAppearance(partial: Partial<AppearanceState>): void {
  if (typeof document === 'undefined') return;
  if (partial.mode && isThemeMode(partial.mode)) {
    document.cookie = serializeCookie(THEME_COOKIE, partial.mode);
  }
  if (partial.palette && isDarkPalette(partial.palette)) {
    document.cookie = serializeCookie(PALETTE_COOKIE, partial.palette);
  }
}

export function resolveDark(mode: ThemeMode, prefersDark: boolean): boolean {
  return mode === 'system' ? prefersDark : mode === 'dark';
}

export function prefersDarkScheme(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  );
}

/** Toggles `.dark`, sets `data-palette` (always) and `color-scheme`. */
export function applyAppearance(
  state: AppearanceState,
  root: HTMLElement | undefined = typeof document === 'undefined'
    ? undefined
    : document.documentElement,
  prefersDark: boolean = prefersDarkScheme(),
): boolean {
  if (!root) return resolveDark(state.mode, prefersDark);
  const dark = resolveDark(state.mode, prefersDark);
  root.classList.toggle('dark', dark);
  root.setAttribute('data-palette', state.palette);
  root.style.colorScheme = dark ? 'dark' : 'light';
  return dark;
}

/**
 * Maps a legacy localStorage value to a mode: `light`/`dark`/`system`
 * (and `auto`/`os` spellings). Anything else is ignored.
 */
export function legacyToMode(value: string | null): ThemeMode | undefined {
  if (value === 'light' || value === 'dark' || value === 'system') return value;
  if (value === 'auto' || value === 'os') return 'system';
  return undefined;
}

/**
 * One-shot migration: when no `dss-theme` cookie exists, adopt the first valid
 * legacy localStorage value and persist it as a cookie. Returns the migrated
 * mode, if any.
 */
export function migrateLegacyAppearance(
  storage: Pick<Storage, 'getItem'> | undefined = safeStorage(),
): ThemeMode | undefined {
  if (typeof document === 'undefined' || !storage) return undefined;
  if (hasThemeCookie(document.cookie)) return undefined;
  for (const key of LEGACY_STORAGE_KEYS) {
    let value: string | null = null;
    try {
      value = storage.getItem(key);
    } catch {
      continue;
    }
    const mode = legacyToMode(value);
    if (mode) {
      writeAppearance({ mode });
      return mode;
    }
  }
  return undefined;
}

function safeStorage(): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}
