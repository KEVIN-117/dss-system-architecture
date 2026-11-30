import { beforeEach, describe, expect, it, vi } from 'vitest';

const { iamRequest } = vi.hoisted(() => ({ iamRequest: vi.fn() }));
vi.mock('./iam-users', () => ({ iamRequest }));

import { listClients } from './iam-clients';

const client = { clientId: 'portal-becas', name: 'Portal de becas', description: null, type: 'PUBLIC', enabled: true, system: false };

beforeEach(() => iamRequest.mockReset());

describe('listClients', () => {
  it('reads the BFF Page<T> and returns its items, asking for the largest page', async () => {
    iamRequest.mockResolvedValue({
      items: [client], page: 0, size: 200, totalElements: 1, totalPages: 1,
      sort: [{ field: 'clientId', direction: 'asc' }],
    });
    const signal = new AbortController().signal;

    await expect(listClients('', signal)).resolves.toEqual([client]);

    expect(iamRequest).toHaveBeenCalledWith(
      'GET', 'clients?size=200', 'No se pudieron cargar las aplicaciones', undefined, signal,
    );
  });

  it('sends the trimmed search as q', async () => {
    iamRequest.mockResolvedValue({ items: [], page: 0, size: 200, totalElements: 0, totalPages: 0, sort: [] });

    await expect(listClients('  becas ')).resolves.toEqual([]);

    expect(iamRequest.mock.calls[0][1]).toBe('clients?size=200&q=becas');
  });
});
