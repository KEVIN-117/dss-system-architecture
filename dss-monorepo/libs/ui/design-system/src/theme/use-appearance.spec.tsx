import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetAppearanceStore, useAppearance } from './use-appearance';

type Listener = (event: { matches?: boolean; data?: unknown }) => void;

let mediaListeners: Listener[];
let prefersDark: boolean;
let channels: FakeChannel[];

class FakeChannel {
  listeners: Listener[] = [];
  posted: unknown[] = [];
  closed = false;
  constructor(public name: string) {
    channels.push(this);
  }
  addEventListener(_: string, l: Listener) {
    this.listeners.push(l);
  }
  removeEventListener() {
    /* noop */
  }
  postMessage(data: unknown) {
    this.posted.push(data);
  }
  close() {
    this.closed = true;
  }
}

function Probe() {
  const { mode, palette, isDark, setMode, setPalette } = useAppearance();
  return (
    <div>
      <output data-testid="state">{`${mode}|${palette}|${isDark}`}</output>
      <button onClick={() => setMode('light')}>light</button>
      <button onClick={() => setMode('system')}>system</button>
      <button onClick={() => setPalette('indigo')}>indigo</button>
    </div>
  );
}
const state = () => screen.getByTestId('state').textContent;
const root = document.documentElement;

beforeEach(() => {
  for (const name of ['dss-theme', 'dss-palette']) {
    document.cookie = `${name}=; Path=/; Max-Age=0`;
  }
  window.localStorage.clear();
  root.className = '';
  root.removeAttribute('data-palette');
  root.removeAttribute('data-dss-default-mode');
  resetAppearanceStore();
  mediaListeners = [];
  channels = [];
  prefersDark = false;
  vi.stubGlobal('BroadcastChannel', FakeChannel);
  window.matchMedia = ((query: string) => ({
    get matches() {
      return prefersDark && query.includes('prefers-color-scheme');
    },
    media: query,
    addEventListener: (_: string, l: Listener) => mediaListeners.push(l),
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('useAppearance', () => {
  it('applies the cookie state to <html> on mount (default dark + pizarra)', () => {
    render(<Probe />);
    expect(state()).toBe('dark|pizarra|true');
    expect(root.classList.contains('dark')).toBe(true);
    expect(root.dataset.palette).toBe('pizarra');
  });

  it('setMode / setPalette write cookies, update <html>, broadcast and mirror localStorage', () => {
    render(<Probe />);
    act(() => screen.getByText('light').click());
    expect(state()).toBe('light|pizarra|false');
    expect(root.classList.contains('dark')).toBe(false);
    expect(document.cookie).toContain('dss-theme=light');
    // TODO(UI-102) transitional mirror
    expect(window.localStorage.getItem('dss-theme-mode')).toBe('light');
    act(() => screen.getByText('indigo').click());
    expect(root.dataset.palette).toBe('indigo');
    expect(document.cookie).toContain('dss-palette=indigo');
    expect(channels[0].posted.at(-1)).toEqual({ mode: 'light', palette: 'indigo' });
  });

  it('follows prefers-color-scheme live when mode is system', () => {
    render(<Probe />);
    act(() => screen.getByText('system').click());
    expect(state()).toBe('system|pizarra|false');
    prefersDark = true;
    act(() => mediaListeners.forEach((l) => l({ matches: true })));
    expect(state()).toBe('system|pizarra|true');
    expect(root.classList.contains('dark')).toBe(true);
    expect(root.style.colorScheme).toBe('dark');
  });

  it('adopts state broadcast by another tab', () => {
    render(<Probe />);
    act(() =>
      channels[0].listeners.forEach((l) =>
        l({ data: { mode: 'light', palette: 'indigo' } }),
      ),
    );
    expect(state()).toBe('light|indigo|false');
    expect(root.dataset.palette).toBe('indigo');
    act(() => channels[0].listeners.forEach((l) => l({ data: { mode: 'x' } })));
    expect(state()).toBe('light|indigo|false');
  });

  it('re-reads the cookie on focus (state written by another port)', () => {
    render(<Probe />);
    document.cookie = 'dss-theme=light; Path=/';
    document.cookie = 'dss-palette=indigo; Path=/';
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(state()).toBe('light|indigo|false');
  });

  it('uses the init script default mode when no cookie exists', () => {
    root.setAttribute('data-dss-default-mode', 'light');
    render(<Probe />);
    expect(state()).toBe('light|pizarra|false');
  });
});
