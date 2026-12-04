import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { serializeListQuery } from '@dss-monorepo/list-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({
  getAcademicCatalog: vi.fn(),
  queryAdminUsers: vi.fn(),
  replaceAdminUserContexts: vi.fn(),
}));
const iam = vi.hoisted(() => ({
  createIamUser: vi.fn(),
  getIamUserPermissions: vi.fn(),
  getIamUserRoles: vi.fn(),
  listIamPermissions: vi.fn(),
  listIamRoles: vi.fn(),
  replaceIamUserPermissions: vi.fn(),
  replaceIamUserRoles: vi.fn(),
  sendIamActionsEmail: vi.fn(),
  setIamUserEnabled: vi.fn(),
}));
const { useHasPermission } = vi.hoisted(() => ({ useHasPermission: vi.fn() }));
const { downloadCsvExport } = vi.hoisted(() => ({ downloadCsvExport: vi.fn() }));

vi.mock('../data-access/auth-admin', () => auth);
vi.mock('../data-access/iam-users', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../data-access/iam-users')>()),
  ...iam,
}));
vi.mock('@dss-monorepo/rbac', () => ({ useHasPermission }));
vi.mock('next/navigation', async () => (await import('../lib/navigation-mock')).navigationMock('/users'));
vi.mock('../data-access/csv-export', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../data-access/csv-export')>()),
  downloadCsvExport,
}));

import * as navigation from 'next/navigation';
import { AdminUsersPage } from './AdminUsersPage';
import type { AcademicCatalog, AdminUserDirectoryEntry } from '../data-access/auth-admin';

const director: AdminUserDirectoryEntry = {
  id: '123e4567-e89b-42d3-a456-426614174000',
  username: 'ana.directora',
  email: 'ana@example.edu',
  firstName: 'Ana',
  lastName: 'García',
  isActive: true,
  roles: ['DIRECTOR'],
  academicScope: 'CAREER',
  academicContexts: [
    { id: 'context-1', userId: '123e4567-e89b-42d3-a456-426614174000', facultyId: 4, careerId: '101' },
    { id: 'context-2', userId: '123e4567-e89b-42d3-a456-426614174000', facultyId: 8, careerId: '202' },
  ],
};

const decano: AdminUserDirectoryEntry = {
  id: '223e4567-e89b-42d3-a456-426614174000',
  username: 'luis.decano',
  email: 'luis@example.edu',
  firstName: 'Luis',
  lastName: 'Mamani',
  isActive: false,
  roles: ['DECANO'],
  academicScope: 'FACULTY',
  academicContexts: [],
};

const catalog: AcademicCatalog = {
  faculties: [
    { id: 4, name: 'Ingeniería' },
    { id: 6, name: 'Ciencias Puras' },
    { id: 8, name: 'Ciencias Empresariales' },
  ],
  careers: [
    { id: '101', name: 'Sistemas', facultyId: 4 },
    { id: '202', name: 'Auditoría', facultyId: 8 },
  ],
};

function pageResult(
  items: AdminUserDirectoryEntry[] = [director],
  overrides: Partial<{ totalElements: number; totalPages: number }> = {},
) {
  return {
    items,
    page: 0,
    size: 20,
    totalElements: items.length,
    totalPages: items.length ? 1 : 0,
    sort: [],
    ...overrides,
  };
}

/** The query string the page sent to the BFF in its latest call. */
const lastQuery = () => {
  const [query] = auth.queryAdminUsers.mock.calls.at(-1) as [Parameters<typeof serializeListQuery>[0]];
  return serializeListQuery(query);
};

/** The in-memory router of the `next/navigation` mock above. */
const router = navigation as unknown as {
  useRouter: () => { replace: (url: string) => void };
  currentQuery: () => string;
};

beforeEach(() => {
  window.localStorage.clear();
  vi.clearAllMocks();
  useHasPermission.mockReturnValue(true);
  downloadCsvExport.mockResolvedValue(undefined);
  auth.queryAdminUsers.mockResolvedValue(pageResult());
  auth.getAcademicCatalog.mockResolvedValue(catalog);
  iam.listIamRoles.mockResolvedValue([
    { name: 'DECANO', description: 'Decano', portal: 'decano', system: true },
    { name: 'DIRECTOR', description: 'Director', portal: 'director', system: true },
  ]);
  iam.getIamUserRoles.mockResolvedValue({ direct: [], effective: [] });
});

describe('AdminUsersPage', () => {
  it('loads users, every academic context and actions in a paginated table', async () => {
    auth.queryAdminUsers.mockResolvedValue(pageResult([director, decano], { totalElements: 27, totalPages: 2 }));
    render(<AdminUsersPage />);

    expect(await screen.findByText('Ana García')).toBeTruthy();
    const anaRow = screen.getByRole('row', { name: /Ana García/ });
    expect(within(anaRow).getByText('DIRECTOR')).toBeTruthy();
    expect(await within(anaRow).findByText('Ingeniería · Sistemas')).toBeTruthy();
    expect(within(anaRow).getByText('Ciencias Empresariales · Auditoría')).toBeTruthy();
    expect(within(anaRow).getByText('Activo')).toBeTruthy();
    expect(within(screen.getByRole('row', { name: /Luis Mamani/ })).getByText('Inactivo')).toBeTruthy();
    expect(screen.getByText('Mostrando 1–20 de 27')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Página siguiente' }).hasAttribute('disabled')).toBe(false);
    expect(screen.getByRole('button', { name: 'Gestionar a ana.directora' })).toBeTruthy();
  });

  it('asks the server for the first page sorted by username', async () => {
    render(<AdminUsersPage />);
    await screen.findByText('Ana García');

    expect(auth.queryAdminUsers).toHaveBeenCalledTimes(1);
    const params = lastQuery();
    expect(params.get('page')).toBe('0');
    expect(params.get('size')).toBe('20');
    expect(params.get('sort')).toBe('username,asc');
    expect(params.has('q')).toBe(false);
  });

  it('loads /users?size=37 asking for 37 rows and keeps that size', async () => {
    router.useRouter().replace('/users?size=37');
    render(<AdminUsersPage />);
    await screen.findByText('Ana García');

    expect(lastQuery().get('size')).toBe('37');
    expect((screen.getByLabelText('Filas por página') as HTMLInputElement).value).toBe('37');
    expect(router.currentQuery()).toContain('size=37');
    expect(screen.queryByText(/Máximo|Mínimo/)).toBeNull();
  });

  it('adjusts a 0 typed in the page size to 1 with a notice and never asks for size=0', async () => {
    render(<AdminUsersPage />);
    await screen.findByText('Ana García');

    const size = screen.getByLabelText('Filas por página');
    fireEvent.change(size, { target: { value: '0' } });
    fireEvent.blur(size);

    await waitFor(() => expect(lastQuery().get('size')).toBe('1'));
    expect(screen.getByText('Mínimo 1 fila por página')).toBeTruthy();
    for (const [query] of auth.queryAdminUsers.mock.calls as [{ size: number }][]) {
      expect(query.size).toBeGreaterThanOrEqual(1);
    }
  });

  it('searches on the server and filters by role, going back to the first page', async () => {
    auth.queryAdminUsers.mockResolvedValue(pageResult([director], { totalElements: 45, totalPages: 3 }));
    render(<AdminUsersPage />);
    await screen.findByText('Ana García');
    fireEvent.click(screen.getByRole('button', { name: 'Página siguiente' }));
    await waitFor(() => expect(lastQuery().get('page')).toBe('1'));

    fireEvent.change(screen.getByLabelText('Buscar usuarios'), { target: { value: 'luis' } });
    await waitFor(() => expect(lastQuery().get('q')).toBe('luis'));
    expect(lastQuery().get('page')).toBe('0');

    fireEvent.change(screen.getByLabelText('Filtrar por Roles'), { target: { value: 'DECANO' } });
    await waitFor(() => expect(lastQuery().get('role')).toBe('DECANO'));
    expect(lastQuery().get('q')).toBe('luis');
  });

  it('filters by account state from the column and from the quick filter', async () => {
    render(<AdminUsersPage />);
    await screen.findByText('Ana García');

    fireEvent.change(screen.getByLabelText('Filtrar por Estado'), { target: { value: 'false' } });
    await waitFor(() => expect(lastQuery().get('active')).toBe('false'));

    fireEvent.click(within(screen.getByRole('group', { name: 'Estado' })).getByRole('button', { name: 'Activo' }));
    await waitFor(() => expect(lastQuery().get('active')).toBe('true'));
  });

  it('sorts on the server by the columns the BFF allows and not by the others', async () => {
    render(<AdminUsersPage />);
    await screen.findByText('Ana García');

    fireEvent.click(screen.getByRole('button', { name: 'Usuario' }));
    await waitFor(() => expect(lastQuery().getAll('sort')).toEqual(['username,desc']));
    fireEvent.click(screen.getByRole('button', { name: 'Correo electrónico' }));
    await waitFor(() => expect(lastQuery().getAll('sort')).toEqual(['email,asc']));
    fireEvent.click(screen.getByRole('button', { name: 'Estado' }));
    await waitFor(() => expect(lastQuery().getAll('sort')).toEqual(['active,asc']));

    expect(screen.queryByRole('button', { name: 'Roles' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Contexto académico' })).toBeNull();
  });

  it('pages through the directory', async () => {
    auth.queryAdminUsers.mockResolvedValue(pageResult([director], { totalElements: 45, totalPages: 3 }));
    render(<AdminUsersPage />);
    await screen.findByText('Ana García');

    fireEvent.click(screen.getByRole('button', { name: 'Página 3' }));

    await waitFor(() => expect(lastQuery().get('page')).toBe('2'));
  });

  it('keeps the rows on screen while the next page loads', async () => {
    auth.queryAdminUsers.mockResolvedValue(pageResult([director], { totalElements: 45, totalPages: 3 }));
    render(<AdminUsersPage />);
    await screen.findByText('Ana García');
    let release: (value: unknown) => void = () => undefined;
    auth.queryAdminUsers.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));

    fireEvent.click(screen.getByRole('button', { name: 'Página siguiente' }));

    const table = screen.getByRole('table', { name: 'Directorio de usuarios' });
    await waitFor(() => expect(table.getAttribute('aria-busy')).toBe('true'));
    expect(screen.getByText('Ana García')).toBeTruthy();

    await act(async () => release(pageResult([decano], { totalElements: 45, totalPages: 3 })));
    expect(await screen.findByText('Luis Mamani')).toBeTruthy();
  });

  it('offers a retry that reads the same query again', async () => {
    auth.queryAdminUsers.mockRejectedValueOnce(new Error('Auth Service no disponible'));
    render(<AdminUsersPage />);

    expect((await screen.findByRole('alert')).textContent).toContain('Auth Service no disponible');
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('Ana García')).toBeTruthy();
    expect(auth.queryAdminUsers).toHaveBeenCalledTimes(2);
  });

  it('no longer has the standalone search form', async () => {
    render(<AdminUsersPage />);
    await screen.findByText('Ana García');

    expect(screen.queryByRole('button', { name: 'Buscar' })).toBeNull();
    expect(screen.queryByLabelText('Rol')).toBeNull();
  });

  it('hides every write action without iam:users:write', async () => {
    useHasPermission.mockReturnValue(false);
    render(<AdminUsersPage />);
    await screen.findByText('Ana García');

    expect(useHasPermission).toHaveBeenCalledWith('iam:users:write');
    expect(screen.queryByRole('button', { name: 'Nuevo usuario' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Gestionar a ana.directora' }));
    expect(await screen.findByText(/Vista de solo lectura/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Desactivar usuario' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reenviar invitación' })).toBeNull();
  });

  it('creates a user and opens its roles to finish the set-up', async () => {
    iam.createIamUser.mockResolvedValue({
      id: '323e4567-e89b-42d3-a456-426614174000', username: 'nuevo.usuario', email: 'nuevo@uatf.edu.bo',
      firstName: 'Nuevo', lastName: 'Usuario', enabled: true, emailVerified: false, createdAt: null, invitationSent: true, academicScope: 'NONE',
    });
    render(<AdminUsersPage />);
    await screen.findByText('Ana García');

    fireEvent.click(screen.getByRole('button', { name: 'Nuevo usuario' }));
    const form = within(await screen.findByRole('dialog', { name: 'Nuevo usuario' }));
    fireEvent.change(form.getByLabelText(/^Usuario/), { target: { value: 'nuevo.usuario' } });
    fireEvent.change(form.getByLabelText(/^Correo electrónico/), { target: { value: 'nuevo@uatf.edu.bo' } });
    fireEvent.change(form.getByLabelText('Nombres'), { target: { value: 'Nuevo' } });
    fireEvent.click(form.getByRole('button', { name: 'Crear usuario' }));

    await waitFor(() => expect(iam.createIamUser).toHaveBeenCalledWith({
      username: 'nuevo.usuario', email: 'nuevo@uatf.edu.bo', firstName: 'Nuevo', lastName: '', sendInvitation: true,
    }));
    expect(await screen.findByText('Usuario @nuevo.usuario creado. Se le envió la invitación por correo.')).toBeTruthy();
    expect(await screen.findByRole('checkbox', { name: 'DIRECTOR' })).toBeTruthy();
    expect(iam.getIamUserRoles).toHaveBeenCalledWith('323e4567-e89b-42d3-a456-426614174000', expect.any(AbortSignal));
    expect(auth.queryAdminUsers).toHaveBeenCalledTimes(2);
  });

  it('warns when the user was created but the invitation could not be sent', async () => {
    iam.createIamUser.mockResolvedValue({
      id: '323e4567-e89b-42d3-a456-426614174000', username: 'sin.correo', email: 'x@uatf.edu.bo',
      firstName: null, lastName: null, enabled: true, emailVerified: false, createdAt: null, invitationSent: false, academicScope: 'NONE',
    });
    render(<AdminUsersPage />);
    await screen.findByText('Ana García');
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo usuario' }));
    const form = within(await screen.findByRole('dialog', { name: 'Nuevo usuario' }));
    fireEvent.change(form.getByLabelText(/^Usuario/), { target: { value: 'sin.correo' } });
    fireEvent.change(form.getByLabelText(/^Correo electrónico/), { target: { value: 'x@uatf.edu.bo' } });
    fireEvent.click(form.getByRole('button', { name: 'Crear usuario' }));

    const notice = await screen.findByText(/no se pudo enviar la invitación/);
    expect(notice.textContent).toContain('generar una contraseña temporal desde «Gestionar»');
  });

  it('does not suggest a temporary password without iam:users:credentials', async () => {
    useHasPermission.mockImplementation((permission: string) => permission !== 'iam:users:credentials');
    iam.createIamUser.mockResolvedValue({
      id: '323e4567-e89b-42d3-a456-426614174000', username: 'sin.correo', email: 'x@uatf.edu.bo',
      firstName: null, lastName: null, enabled: true, emailVerified: false, createdAt: null, invitationSent: false, academicScope: 'NONE',
    });
    render(<AdminUsersPage />);
    await screen.findByText('Ana García');
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo usuario' }));
    const form = within(await screen.findByRole('dialog', { name: 'Nuevo usuario' }));
    fireEvent.change(form.getByLabelText(/^Usuario/), { target: { value: 'sin.correo' } });
    fireEvent.change(form.getByLabelText(/^Correo electrónico/), { target: { value: 'x@uatf.edu.bo' } });
    fireEvent.click(form.getByRole('button', { name: 'Crear usuario' }));

    const notice = await screen.findByText(/no se pudo enviar la invitación/);
    expect(notice.textContent).not.toContain('contraseña temporal');
  });

  it('suggests a temporary password when no invitation was requested', async () => {
    iam.createIamUser.mockResolvedValue({
      id: '323e4567-e89b-42d3-a456-426614174000', username: 'sin.correo', email: 'x@uatf.edu.bo',
      firstName: null, lastName: null, enabled: true, emailVerified: false, createdAt: null, invitationSent: null, academicScope: 'NONE',
    });
    render(<AdminUsersPage />);
    await screen.findByText('Ana García');
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo usuario' }));
    const form = within(await screen.findByRole('dialog', { name: 'Nuevo usuario' }));
    fireEvent.change(form.getByLabelText(/^Usuario/), { target: { value: 'sin.correo' } });
    fireEvent.change(form.getByLabelText(/^Correo electrónico/), { target: { value: 'x@uatf.edu.bo' } });
    fireEvent.click(form.getByRole('button', { name: 'Crear usuario' }));

    expect(await screen.findByText('Usuario @sin.correo creado. También puedes generar una contraseña temporal desde «Gestionar».')).toBeTruthy();
  });

  it('updates the row when the account is deactivated from the panel', async () => {
    iam.setIamUserEnabled.mockResolvedValue({ ...director, enabled: false });
    render(<AdminUsersPage />);
    await screen.findByText('Ana García');

    fireEvent.click(screen.getByRole('button', { name: 'Gestionar a ana.directora' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Desactivar usuario' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Desactivar' }));

    await waitFor(() => expect(iam.setIamUserEnabled).toHaveBeenCalledWith(director.id, false));
    // The modal sheet hides the table from the accessibility tree while it is open.
    const row = screen.getByRole('row', { name: /Ana García/, hidden: true });
    await waitFor(() => expect(within(row).getByText('Inactivo')).toBeTruthy());
  });

  it('shows empty and error states accessibly', async () => {
    auth.queryAdminUsers.mockResolvedValueOnce(pageResult([], { totalElements: 0, totalPages: 0 }));
    const { unmount } = render(<AdminUsersPage />);
    expect(await screen.findByText('No hay usuarios que coincidan con estos filtros.')).toBeTruthy();
    unmount();

    auth.queryAdminUsers.mockRejectedValueOnce(new Error('Auth Service no disponible'));
    render(<AdminUsersPage />);
    expect((await screen.findByRole('alert')).textContent).toContain('Auth Service no disponible');
  });

  describe('CSV export (TBL-103.4)', () => {
    it('is hidden without iam:users:export, even with the other permissions', async () => {
      useHasPermission.mockImplementation((permission: string) => permission !== 'iam:users:export');
      render(<AdminUsersPage />);
      await screen.findByText('Ana García');

      expect(screen.queryByRole('button', { name: 'Exportar CSV' })).toBeNull();
      expect(useHasPermission).toHaveBeenCalledWith('iam:users:export');
    });

    it('is shown once, in the table, with iam:users:export and downloads with the current state, not the page', async () => {
      auth.queryAdminUsers.mockResolvedValue(pageResult([director], { totalElements: 45, totalPages: 3 }));
      render(<AdminUsersPage />);
      await screen.findByText('Ana García');
      fireEvent.change(screen.getByLabelText('Buscar usuarios'), { target: { value: 'luis' } });
      await waitFor(() => expect(lastQuery().get('q')).toBe('luis'));
      fireEvent.change(screen.getByLabelText('Filtrar por Roles'), { target: { value: 'DECANO' } });
      await waitFor(() => expect(lastQuery().get('role')).toBe('DECANO'));
      fireEvent.click(screen.getByRole('button', { name: 'Correo electrónico' }));
      await waitFor(() => expect(lastQuery().get('sort')).toBe('email,asc'));
      fireEvent.click(screen.getByRole('button', { name: 'Página siguiente' }));
      await waitFor(() => expect(lastQuery().get('page')).toBe('1'));

      expect(screen.getAllByRole('button', { name: 'Exportar CSV' })).toHaveLength(1);
      fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }));

      await waitFor(() => expect(downloadCsvExport).toHaveBeenCalledTimes(1));
      const [url, filename] = downloadCsvExport.mock.calls[0] as [string, string];
      const params = new URL(url, 'http://portal').searchParams;
      expect(new URL(url, 'http://portal').pathname).toBe('/api/admin/users/export');
      expect(params.get('q')).toBe('luis');
      expect(params.get('role')).toBe('DECANO');
      expect(params.get('sort')).toBe('email,asc');
      expect(params.has('page')).toBe(false);
      expect(params.has('size')).toBe(false);
      expect(filename).toBe('usuarios.csv');
    });

    it('shows the server message when the export is refused (422 over the cap)', async () => {
      downloadCsvExport.mockRejectedValue(new Error('La exportación supera el máximo de 10000 filas; aplica más filtros.'));
      render(<AdminUsersPage />);
      await screen.findByText('Ana García');

      fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }));

      const alert = await screen.findByRole('alert');
      expect(alert.textContent).toContain('La exportación supera el máximo de 10000 filas; aplica más filtros.');
    });
  });

  describe('page size', () => {
    it('takes any size between 1 and 500 typed by the user, asks the server for it and keeps it in the URL', async () => {
      render(<AdminUsersPage />);
      await screen.findByText('Ana García');

      const size = screen.getByLabelText('Filas por página');
      expect(size.tagName).toBe('INPUT');
      fireEvent.change(size, { target: { value: '37' } });
      fireEvent.keyDown(size, { key: 'Enter' });

      await waitFor(() => expect(lastQuery().get('size')).toBe('37'));
      expect(router.currentQuery()).toContain('size=37');
    });

    it('adjusts an oversized size typed in the control with the notice and never sends it', async () => {
      render(<AdminUsersPage />);
      await screen.findByText('Ana García');

      const size = screen.getByLabelText('Filas por página');
      fireEvent.change(size, { target: { value: '1000' } });
      fireEvent.blur(size);

      await waitFor(() => expect(lastQuery().get('size')).toBe('500'));
      expect(screen.getByText('Máximo 500 filas por página')).toBeTruthy();
      for (const [query] of auth.queryAdminUsers.mock.calls as [{ size: number }][]) {
        expect(query.size).toBeLessThanOrEqual(500);
        expect(query.size).toBeGreaterThanOrEqual(1);
      }
    });

    it('adjusts /users?size=99999 to 500 with the notice and rewrites the URL', async () => {
      router.useRouter().replace('/users?size=99999');
      render(<AdminUsersPage />);
      await screen.findByText('Ana García');

      await waitFor(() => expect(screen.getByText('Máximo 500 filas por página')).toBeTruthy());
      expect(auth.queryAdminUsers).not.toHaveBeenCalledWith(expect.objectContaining({ size: 99999 }), expect.anything());
      expect(lastQuery().get('size')).toBe('500');
      expect(router.currentQuery()).toContain('size=500');
    });
  });
});
