import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getModelRegistry } = vi.hoisted(() => ({ getModelRegistry: vi.fn() }));
vi.mock('../data-access/ml-operations', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../data-access/ml-operations')>()),
  getModelRegistry,
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children: ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

import { AdminModelRegistryPage } from './AdminModelRegistryPage';

const SCOPE = 'COURSE_ABANDONMENT|SEMESTRAL';
const pointer = (version: string, activatedAt: string) => ({
  model_id: 'm1',
  version,
  artifact_digest: 'sha256:abc',
  activated_at: activatedAt,
  approved_by: 'admin.dss',
  activation_kind: 'ADMIN_ACTIVATION',
});

beforeEach(() => {
  vi.clearAllMocks();
  getModelRegistry.mockResolvedValue({
    models: [],
    active_by_scope: { [SCOPE]: pointer('v2', '2026-11-20T10:00:00Z') },
    events: [
      { action: 'ACTIVATE', scope_key: SCOPE, previous: null, active: pointer('v1', '2026-11-10T10:00:00Z'), approved_by: 'admin.dss', reason: 'Primer modelo' },
      { action: 'DEACTIVATE', scope_key: SCOPE, previous: pointer('v1', '2026-11-10T10:00:00Z'), active: null, approved_by: 'soporte.ti', reason: 'Deriva detectada', at: '2026-11-15T10:00:00Z' },
      { action: 'ROLLBACK', scope_key: SCOPE, previous: pointer('v2', '2026-11-20T10:00:00Z'), active: pointer('v1', '2026-11-21T10:00:00Z'), approved_by: 'admin.dss', reason: 'Volver a v1', at: '2026-11-21T10:00:00Z' },
    ],
  });
});

describe('AdminModelRegistryPage history', () => {
  it('shows 20 rows per page with the free size input (TBL-109)', async () => {
    render(<AdminModelRegistryPage />);
    const table0 = await screen.findByRole('table', { name: 'Historial de cambios de modelo' });
    const input0 = within(table0.closest('[data-slot="data-table"]') as HTMLElement).getByRole('combobox', {
      name: 'Filas por página',
    }) as HTMLInputElement;
    expect(input0.tagName).toBe('INPUT');
    expect(input0.value).toBe('20');
  });

  it('lists the events newest first and searches and sorts them', async () => {
    render(<AdminModelRegistryPage />);
    const table = await screen.findByRole('table', { name: 'Historial de cambios de modelo' });
    const rows = () => [...table.querySelectorAll('tbody tr')].map((row) => row.textContent ?? '');
    await waitFor(() => expect(rows()).toHaveLength(3));
    expect(rows()[0]).toContain('Volver a v1');

    fireEvent.click(within(table).getByRole('button', { name: /^Operador/ }));
    expect(rows()[0]).toContain('admin.dss');
    fireEvent.click(within(table).getByRole('button', { name: /^Operador/ }));
    expect(rows()[0]).toContain('soporte.ti');

    fireEvent.change(screen.getByLabelText('Buscar en Historial de cambios de modelo'), { target: { value: 'deriva' } });
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(rows()[0]).toContain('Deriva detectada');
  });
});
