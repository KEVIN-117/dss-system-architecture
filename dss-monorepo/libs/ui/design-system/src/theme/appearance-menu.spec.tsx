import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppearanceMenu } from './appearance-menu';
import { resetAppearanceStore } from './use-appearance';

const root = document.documentElement;

beforeEach(() => {
  for (const name of ['dss-theme', 'dss-palette']) {
    document.cookie = `${name}=; Path=/; Max-Age=0`;
  }
  window.localStorage.clear();
  root.className = '';
  root.removeAttribute('data-palette');
  resetAppearanceStore();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {
        /* noop */
      }
      unobserve() {
        /* noop */
      }
      disconnect() {
        /* noop */
      }
    },
  );
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  Element.prototype.scrollIntoView ??= () => undefined;
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => undefined;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function open() {
  const trigger = screen.getByRole('button', { name: 'Apariencia: elegir tema' });
  act(() => {
    fireEvent.keyDown(trigger, { key: 'Enter' });
  });
  return trigger;
}

describe('AppearanceMenu', () => {
  it('renders the four options with the current one checked', async () => {
    render(<AppearanceMenu />);
    open();
    const items = await screen.findAllByRole('menuitemradio');
    expect(items.map((item) => item.textContent)).toEqual([
      'Claro',
      'Oscuro · Pizarra',
      'Oscuro · Índigo',
      'Sistema',
    ]);
    expect(screen.getByRole('menuitemradio', { name: 'Oscuro · Pizarra' })).toHaveProperty(
      'ariaChecked',
      'true',
    );
  });

  it('selecting Oscuro · Índigo updates cookies and <html>', async () => {
    render(<AppearanceMenu />);
    open();
    fireEvent.click(await screen.findByRole('menuitemradio', { name: 'Oscuro · Índigo' }));
    expect(root.classList.contains('dark')).toBe(true);
    expect(root.dataset.palette).toBe('indigo');
    expect(document.cookie).toContain('dss-theme=dark');
    expect(document.cookie).toContain('dss-palette=indigo');
  });

  it('selecting Claro keeps the palette; Sistema stores system', async () => {
    document.cookie = 'dss-palette=indigo; Path=/';
    resetAppearanceStore();
    render(<AppearanceMenu />);
    open();
    fireEvent.click(await screen.findByRole('menuitemradio', { name: 'Claro' }));
    expect(root.classList.contains('dark')).toBe(false);
    expect(root.dataset.palette).toBe('indigo');
    expect(document.cookie).toContain('dss-theme=light');
    open();
    fireEvent.click(await screen.findByRole('menuitemradio', { name: 'Sistema' }));
    expect(document.cookie).toContain('dss-theme=system');
    expect(root.dataset.palette).toBe('indigo');
  });
});
