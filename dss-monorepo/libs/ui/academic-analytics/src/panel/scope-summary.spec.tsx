import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AcademicScopeProvider } from './academic-scope';
import { FacultySummaryDashboard } from './scope-summary';

const mocks = vi.hoisted(() => ({ permissions: new Set<string>() }));

vi.mock('@dss-monorepo/auth', () => ({
  useAuth: () => ({
    user: { username: 'decano' },
    hasPermission: (p: string) => mocks.permissions.has(p),
  }),
}));

vi.mock('@dss-monorepo/charts', () => ({ TrendLineChart: () => null }));

vi.mock('./rendimiento-data', async (importOriginal) => {
  const original = await importOriginal<typeof import('./rendimiento-data')>();
  return {
    ...original,
    assertViewerScope: vi.fn().mockResolvedValue(undefined),
    yearMembers: vi.fn().mockResolvedValue([{ name: '2024', uniqueName: '[Gestión].[2024]', caption: '2024' }]),
    // One row per call: the unit, then either the gestión or the detail (career), with every measure filled.
    queryCube: vi.fn(async (_cube: string, measures: string[], axes: { level: string }[]) => [
      {
        [axes[0].level]: 'Ingeniería',
        [axes[1].level]: axes[1].level === 'Gestión' ? '2024' : 'Sistemas',
        ...Object.fromEntries(measures.map((name) => [name, 10])),
      },
    ]),
  };
});

beforeEach(() => {
  mocks.permissions = new Set(['reports:export']);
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
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const renderDashboard = () =>
  render(
    <AcademicScopeProvider roleLabel="Decano">
      <FacultySummaryDashboard />
    </AcademicScopeProvider>,
  );

/** The first render is slow on CI: wait for the data by text (cheap) with more than the default second. */
const waitForDetails = () => screen.findByText('Sistemas', {}, { timeout: 10_000 });

describe('FacultySummaryDashboard export permission (EXP-005)', () => {
  it('offers CSV and Excel for the details table with reports:export (C5)', async () => {
    renderDashboard();
    await waitForDetails();
    expect(screen.getByRole('button', { name: 'Exportar CSV' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Exportar Excel' })).toBeTruthy();
  }, 15_000);

  it('hides both buttons without it and keeps the table (C3)', async () => {
    mocks.permissions = new Set(['analytics:read']);
    renderDashboard();
    await waitForDetails();
    expect(screen.queryByRole('button', { name: 'Exportar CSV' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Exportar Excel' })).toBeNull();
    expect(screen.getByRole('searchbox')).toBeTruthy();
  }, 15_000);
});

describe('FacultySummaryDashboard page size (TBL-109)', () => {
  it('shows the details table with 20 rows per page and the free size input (C1)', async () => {
    renderDashboard();
    await waitForDetails();
    const input = screen.getByRole('combobox', { name: 'Filas por página' }) as HTMLInputElement;
    expect(input.tagName).toBe('INPUT');
    expect(input.value).toBe('20');
  }, 15_000);
});
