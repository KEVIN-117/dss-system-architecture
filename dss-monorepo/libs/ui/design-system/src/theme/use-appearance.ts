'use client';

import { useCallback, useEffect, useSyncExternalStore } from 'react';
import {
  APPEARANCE_CHANNEL,
  DEFAULT_MODE,
  DEFAULT_PALETTE,
  applyAppearance,
  isDarkPalette,
  isThemeMode,
  migrateLegacyAppearance,
  parseAppearance,
  prefersDarkScheme,
  resolveDark,
  writeAppearance,
  type DarkPalette,
  type ThemeMode,
} from './appearance';

export interface AppearanceSnapshot {
  mode: ThemeMode;
  palette: DarkPalette;
  prefersDark: boolean;
}

export interface UseAppearance {
  mode: ThemeMode;
  palette: DarkPalette;
  /** Whether the dark theme is currently in effect (resolves `system`). */
  isDark: boolean;
  setMode: (mode: ThemeMode) => void;
  setPalette: (palette: DarkPalette) => void;
}

const SERVER_SNAPSHOT: AppearanceSnapshot = {
  mode: DEFAULT_MODE,
  palette: DEFAULT_PALETTE,
  prefersDark: false,
};

const listeners = new Set<() => void>();
let snapshot: AppearanceSnapshot | undefined;
let channel: BroadcastChannel | undefined;
let mediaQuery: MediaQueryList | undefined;
let migrated = false;

function defaultModeFromDom(): ThemeMode {
  const value = document.documentElement.getAttribute('data-dss-default-mode');
  return isThemeMode(value) ? value : DEFAULT_MODE;
}

function readFromCookie(): AppearanceSnapshot {
  if (!migrated) {
    migrated = true;
    migrateLegacyAppearance();
  }
  const { mode, palette } = parseAppearance(
    document.cookie,
    defaultModeFromDom(),
  );
  return { mode, palette, prefersDark: prefersDarkScheme() };
}

function sameSnapshot(a: AppearanceSnapshot, b: AppearanceSnapshot): boolean {
  return (
    a.mode === b.mode && a.palette === b.palette && a.prefersDark === b.prefersDark
  );
}

/** Keeps the `<html>` element in sync and the transitional storage mirror. */
function commit(next: AppearanceSnapshot, mirrorLegacy: boolean): void {
  const changed = !snapshot || !sameSnapshot(snapshot, next);
  snapshot = changed ? next : snapshot;
  const dark = applyAppearance(next, undefined, next.prefersDark);
  if (mirrorLegacy) {
    // TODO(UI-102): remove. Transitional mirror so the portals' inline
    // `dss-theme-mode` scripts do not fight the cookie before they migrate.
    try {
      window.localStorage.setItem('dss-theme-mode', dark ? 'dark' : 'light');
    } catch {
      /* storage unavailable: the cookie remains the source of truth */
    }
  }
  if (changed) listeners.forEach((listener) => listener());
}

function refresh(): void {
  commit(readFromCookie(), true);
}

function onMessage(event: MessageEvent): void {
  const data = event.data as Partial<AppearanceSnapshot> | null;
  if (!data || !isThemeMode(data.mode) || !isDarkPalette(data.palette)) return;
  commit(
    { mode: data.mode, palette: data.palette, prefersDark: prefersDarkScheme() },
    false,
  );
}

function onVisibility(): void {
  if (document.visibilityState === 'visible') refresh();
}

function startListening(): void {
  window.addEventListener('focus', refresh);
  document.addEventListener('visibilitychange', onVisibility);
  if (typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel(APPEARANCE_CHANNEL);
    channel.addEventListener('message', onMessage);
  }
  if (typeof window.matchMedia === 'function') {
    mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    mediaQuery.addEventListener?.('change', refresh);
  }
  refresh();
}

function stopListening(): void {
  window.removeEventListener('focus', refresh);
  document.removeEventListener('visibilitychange', onVisibility);
  channel?.removeEventListener('message', onMessage);
  channel?.close();
  channel = undefined;
  mediaQuery?.removeEventListener?.('change', refresh);
  mediaQuery = undefined;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) startListening();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) stopListening();
  };
}

function getSnapshot(): AppearanceSnapshot {
  if (!snapshot) snapshot = readFromCookie();
  return snapshot;
}

function getServerSnapshot(): AppearanceSnapshot {
  return SERVER_SNAPSHOT;
}

function update(partial: { mode?: ThemeMode; palette?: DarkPalette }): void {
  const current = getSnapshot();
  const next: AppearanceSnapshot = {
    mode: partial.mode ?? current.mode,
    palette: partial.palette ?? current.palette,
    prefersDark: prefersDarkScheme(),
  };
  writeAppearance({ mode: next.mode, palette: next.palette });
  commit(next, true);
  channel?.postMessage({ mode: next.mode, palette: next.palette });
}

/** Test hook: forgets the cached state so the next read hits the cookie. */
export function resetAppearanceStore(): void {
  snapshot = undefined;
  migrated = false;
}

export function useAppearance(): UseAppearance {
  const state = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  // Portals have no init script until UI-102: make sure <html> mirrors the
  // cookie on mount even when no other listener has fired.
  useEffect(() => {
    refresh();
  }, []);
  const setMode = useCallback((mode: ThemeMode) => update({ mode }), []);
  const setPalette = useCallback(
    (palette: DarkPalette) => update({ palette }),
    [],
  );
  return {
    mode: state.mode,
    palette: state.palette,
    isDark: resolveDark(state.mode, state.prefersDark),
    setMode,
    setPalette,
  };
}
