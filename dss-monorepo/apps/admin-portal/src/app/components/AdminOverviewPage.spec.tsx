import { render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  listAdminUsers,
  getDwClosureCapabilities,
  listAcademicClosures,
  listEtlExecutions,
  listOlapDatasources,
  listOlapSchemas,
} = vi.hoisted(() => ({
  listAdminUsers: vi.fn(),
  getDwClosureCapabilities: vi.fn(),
  listAcademicClosures: vi.fn(),
  listEtlExecutions: vi.fn(),
  listOlapDatasources: vi.fn(),
  listOlapSchemas: vi.fn(),
}));

vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

vi.mock('../data-access/auth-admin', () => ({
  listAdminUsers,
}));

vi.mock('../data-access/dw-control', () => ({
  getDwClosureCapabilities,
  listAcademicClosures,
  listEtlExecutions,
}));

vi.mock('../data-access/olap-admin', () => ({
  listOlapDatasources,
  listOlapSchemas,
}));

import { AdminOverviewPage } from './AdminOverviewPage';

function getDwCard(): HTMLElement {
  const card = screen
    .getByText('Servicio de control del almacén de datos')
    .closest('[data-slot="card"]');
  if (!(card instanceof HTMLElement)) {
    throw new Error('DW service card not found');
  }
  return card;
}

beforeEach(() => {
  vi.clearAllMocks();
  listAdminUsers.mockResolvedValue({
    items: [],
    page: 0,
    size: 1,
    totalElements: 12,
    totalPages: 12,
    sort: [],
  });
  listOlapDatasources.mockResolvedValue([{}]);
  listOlapSchemas.mockResolvedValue([{}, {}]);
  getDwClosureCapabilities.mockResolvedValue({
    canReadClosures: true,
    canManageClosures: false,
    canReadEtlExecutions: true,
  });
  listAcademicClosures.mockResolvedValue({
    items: [],
    page: 0,
    size: 5,
    totalElements: 3,
    totalPages: 1,
  });
  listEtlExecutions.mockResolvedValue({
    items: [],
    page: 0,
    size: 5,
    totalElements: 5,
    totalPages: 1,
  });
});

describe('AdminOverviewPage', () => {
  it('shows closure and execution counts when both are available', async () => {
    render(<AdminOverviewPage />);

    expect(await screen.findByText('3 cierres · 5 ejecuciones')).toBeTruthy();
  });

  it('keeps zero counts visible when both endpoints return 0', async () => {
    listAcademicClosures.mockResolvedValueOnce({
      items: [],
      page: 0,
      size: 5,
      totalElements: 0,
      totalPages: 0,
    });
    listEtlExecutions.mockResolvedValueOnce({
      items: [],
      page: 0,
      size: 5,
      totalElements: 0,
      totalPages: 0,
    });

    render(<AdminOverviewPage />);

    expect(await screen.findByText('0 cierres · 0 ejecuciones')).toBeTruthy();
  });

  it('omits closure count without showing a dash when closures are unavailable', async () => {
    getDwClosureCapabilities.mockResolvedValueOnce({
      canReadClosures: false,
      canManageClosures: false,
      canReadEtlExecutions: true,
    });

    render(<AdminOverviewPage />);

    expect(await screen.findByText('5 ejecuciones')).toBeTruthy();
    const dwCard = getDwCard();
    expect(within(dwCard).queryByText(/—/)).toBeNull();
    expect(within(dwCard).queryByText(/·/)).toBeNull();
  });

  it('omits closure count when totalElements is empty even if the closures query succeeds', async () => {
    listAcademicClosures.mockResolvedValueOnce({
      items: [],
      page: 0,
      size: 5,
      totalElements: undefined as unknown as number,
      totalPages: 0,
    });

    render(<AdminOverviewPage />);

    expect(await screen.findByText('5 ejecuciones')).toBeTruthy();
    const dwCard = getDwCard();
    expect(dwCard.querySelector('p.text-xl')?.textContent).toBe('5 ejecuciones');
    expect(within(dwCard).queryByText(/—/)).toBeNull();
  });

  it('omits execution count without showing a dash when executions are unavailable', async () => {
    getDwClosureCapabilities.mockResolvedValueOnce({
      canReadClosures: true,
      canManageClosures: false,
      canReadEtlExecutions: false,
    });

    render(<AdminOverviewPage />);

    expect(await screen.findByText('3 cierres')).toBeTruthy();
    const dwCard = getDwCard();
    expect(within(dwCard).queryByText(/—/)).toBeNull();
    expect(within(dwCard).queryByText(/·/)).toBeNull();
  });

  it('shows nothing for DW metrics when neither closure nor execution counts are available', async () => {
    getDwClosureCapabilities.mockResolvedValueOnce({
      canReadClosures: false,
      canManageClosures: false,
      canReadEtlExecutions: false,
    });

    render(<AdminOverviewPage />);

    expect(
      await screen.findByText('El servicio no habilitó lectura de cierres.'),
    ).toBeTruthy();
    const dwCard = getDwCard();
    expect(within(dwCard).queryByText(/—/)).toBeNull();
    expect(dwCard.querySelector('p.text-xl')).toBeNull();
  });
});
