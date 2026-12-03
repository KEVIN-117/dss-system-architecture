'use client';

import * as React from 'react';
import { Badge, Button, DataTable, MAX_PAGE_SIZE, type DataTableState } from '@dss-monorepo/design-system';
import { RefreshCw, UserPlus, UserRoundCog } from 'lucide-react';
import { useHasPermission } from '@dss-monorepo/rbac';
import {
  getAcademicCatalog,
  queryAdminUsers,
  type AcademicCatalog,
  type AdminUserDirectoryEntry,
} from '../data-access/auth-admin';
import { downloadCsvExport, usersExportUrl } from '../data-access/csv-export';
import type { IamUser } from '../data-access/iam-users';
import type { TableColumn } from '../lib/table-types';
import { useTableUrlState } from '@dss-monorepo/next-table-state';
import { buildListQuery, useServerTable } from '../lib/use-server-table';
import { CreateUserDialog } from './CreateUserDialog';
import { UserManagementSheet, type UserManagementTab } from './UserManagementSheet';
import { ROLE_PRECEDENCE, personName } from './user-roles';

/** Same as the BFF policy default (`GET /api/admin/users`: username ascending). */
const USERS_DEFAULTS = { sorting: [{ id: 'username', desc: false }] };
const ROLE_OPTIONS = ROLE_PRECEDENCE.map((item) => ({ value: item, label: item }));
const ACTIVE_OPTIONS = [
  { value: 'true', label: 'Activo' },
  { value: 'false', label: 'Inactivo' },
];
const QUICK_FILTERS = [{ columnId: 'active', label: 'Estado', options: ACTIVE_OPTIONS }];
const getUserId = (user: AdminUserDirectoryEntry) => user.id;

function contextLabel(
  context: AdminUserDirectoryEntry['academicContexts'][number],
  catalog: AcademicCatalog | null,
): string {
  if (context.facultyId === null) return 'Sin facultad asignada';
  const faculty = catalog?.faculties.find((item) => item.id === context.facultyId);
  const career = context.careerId
    ? catalog?.careers.find((item) => item.id === context.careerId && item.facultyId === context.facultyId)
    : undefined;
  return context.careerId
    ? `${faculty?.name ?? `Facultad ${context.facultyId}`} · ${career?.name ?? `Carrera ${context.careerId}`}`
    : (faculty?.name ?? `Facultad ${context.facultyId}`);
}

/** Every context of the user (IAM-009), one per line. */
function contextSummary(user: AdminUserDirectoryEntry, catalog: AcademicCatalog | null): React.ReactNode {
  if (user.academicContexts.length === 0) return 'Sin contexto asignado';
  return (
    <ul className="space-y-0.5">
      {user.academicContexts.map((context) => (
        <li key={context.id}>{contextLabel(context, catalog)}</li>
      ))}
    </ul>
  );
}

/** The directory row of a user just created in Keycloak, until the next reload. */
function directoryEntry(user: IamUser): AdminUserDirectoryEntry {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    isActive: user.enabled,
    roles: [],
    academicScope: user.academicScope,
    academicContexts: [],
  };
}

export function AdminUsersPage() {
  const canWrite = useHasPermission('iam:users:write');
  const canCredentials = useHasPermission('iam:users:credentials');
  const canExport = useHasPermission('iam:users:export');
  const [exportError, setExportError] = React.useState<string | null>(null);
  const [managedUser, setManagedUser] = React.useState<AdminUserDirectoryEntry | null>(null);
  const [managedTab, setManagedTab] = React.useState<UserManagementTab>('account');
  const [creating, setCreating] = React.useState(false);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [academicCatalog, setAcademicCatalog] = React.useState<AcademicCatalog | null>(null);

  // TBL-104: sorting, filters, search and paging happen on the server; the table state lives in the URL.
  const tableUrlState = useTableUrlState({ defaults: USERS_DEFAULTS, maxPageSize: MAX_PAGE_SIZE });
  const {
    rows: users,
    totalRows,
    loading,
    error,
    retry,
    setRows: setUsers,
  } = useServerTable<AdminUserDirectoryEntry>({
    state: tableUrlState.state,
    fetcher: queryAdminUsers,
    fallbackError: 'No se pudo cargar el directorio.',
  });

  // Faculty and career names for the context column; the directory works without them.
  React.useEffect(() => {
    const controller = new AbortController();
    getAcademicCatalog(controller.signal).then(setAcademicCatalog).catch(() => undefined);
    return () => controller.abort();
  }, []);

  const manage = React.useCallback((user: AdminUserDirectoryEntry, tab: UserManagementTab = 'account') => {
    setManagedTab(tab);
    setManagedUser(user);
  }, []);

  const applyChange = (change: Partial<AdminUserDirectoryEntry>) => {
    if (!managedUser) return;
    const id = managedUser.id;
    setManagedUser((current) => (current ? { ...current, ...change } : current));
    setUsers((current) => current.map((user) => (user.id === id ? { ...user, ...change } : user)));
  };

  const created = (user: IamUser) => {
    const hint = canCredentials && !user.invitationSent
      ? ' También puedes generar una contraseña temporal desde «Gestionar».'
      : '';
    setNotice(user.invitationSent === false
      ? `Usuario @${user.username} creado, pero no se pudo enviar la invitación. Puedes reenviarla desde «Gestionar».${hint}`
      : `Usuario @${user.username} creado.${user.invitationSent ? ' Se le envió la invitación por correo.' : ''}${hint}`);
    retry();
    manage(directoryEntry(user), 'roles');
  };

  // TBL-103.4: the server exports every row matching the search, filters and order of the table, not just this page.
  const exportUsers = async (state: DataTableState) => {
    setExportError(null);
    try {
      await downloadCsvExport(usersExportUrl(buildListQuery(state)), 'usuarios.csv');
    } catch (cause) {
      setExportError(cause instanceof Error ? cause.message : 'No se pudo exportar el CSV.');
    }
  };

  const columns = React.useMemo<TableColumn<AdminUserDirectoryEntry>[]>(
    () => [
      {
        id: 'username',
        accessorFn: (user) => personName(user),
        meta: { label: 'Usuario', mobile: 'title' },
        cell: ({ row }) => (
          <div className="min-w-48">
            <p className="font-medium text-foreground">{personName(row.original)}</p>
            <p className="text-xs text-muted-foreground">@{row.original.username}</p>
          </div>
        ),
      },
      {
        id: 'email',
        accessorFn: (user) => user.email,
        meta: { label: 'Correo electrónico', mobile: 'meta' },
        cell: ({ row }) => (
          <span className="block min-w-48 text-muted-foreground">{row.original.email || '—'}</span>
        ),
      },
      {
        id: 'role',
        accessorFn: (user) => user.roles.join(', '),
        enableSorting: false,
        meta: { label: 'Roles', mobile: 'meta', filter: { type: 'select', options: ROLE_OPTIONS } },
        cell: ({ row }) => (
          <div className="flex flex-wrap gap-1.5">
            {row.original.roles.length ? (
              row.original.roles.map((userRole) => (
                <Badge key={userRole} variant="outline">{userRole}</Badge>
              ))
            ) : (
              <span className="text-muted-foreground">Sin roles</span>
            )}
          </div>
        ),
      },
      {
        id: 'academicContext',
        accessorFn: (user) => user.academicScope,
        enableSorting: false,
        meta: { label: 'Contexto académico', mobile: 'meta' },
        cell: ({ row }) => (
          <div className="min-w-48 text-sm">
            {row.original.academicScope === 'GLOBAL' || row.original.academicScope === 'NONE'
              ? 'No requiere contexto'
              : contextSummary(row.original, academicCatalog)}
          </div>
        ),
      },
      {
        id: 'active',
        accessorFn: (user) => user.isActive,
        meta: { label: 'Estado', mobile: 'badge', filter: { type: 'select', options: ACTIVE_OPTIONS } },
        cell: ({ row }) => (
          <Badge variant={row.original.isActive ? 'secondary' : 'outline'}>
            {row.original.isActive ? 'Activo' : 'Inactivo'}
          </Badge>
        ),
      },
      {
        id: 'actions',
        header: () => <span className="sr-only">Acciones</span>,
        enableSorting: false,
        meta: { label: 'Acciones', hideable: false, align: 'right', mobile: 'action' },
        cell: ({ row }) => (
          <div className="flex justify-end">
            <Button
              variant="outline"
              size="sm"
              aria-label={`Gestionar a ${row.original.username}`}
              onClick={() => manage(row.original)}
            >
              <UserRoundCog aria-hidden="true" className="size-4" />
              {canWrite ? 'Gestionar' : 'Ver detalle'}
            </Button>
          </div>
        ),
      },
    ],
    [academicCatalog, canWrite, manage],
  );

  return (
    <section className="space-y-6" aria-labelledby="admin-users-title">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-sm font-medium text-muted-foreground">
            Administración · servicio de autenticación
          </p>
          <h1
            id="admin-users-title"
            className="text-2xl font-semibold tracking-tight"
          >
            Usuarios
          </h1>
          <p className="max-w-2xl text-sm text-muted-foreground">
            Crea e invita usuarios, activa o desactiva sus cuentas y asigna
            roles, permisos y contextos académicos.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={retry} disabled={loading}>
            <RefreshCw aria-hidden="true" className="size-4" />
            Actualizar
          </Button>
          {canWrite && (
            <Button onClick={() => setCreating(true)}>
              <UserPlus aria-hidden="true" className="size-4" />
              Nuevo usuario
            </Button>
          )}
        </div>
      </header>

      {exportError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          <p>{exportError}</p>
          <Button variant="ghost" size="sm" onClick={() => setExportError(null)}>Cerrar aviso</Button>
        </div>
      )}

      {notice && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/30 p-3 text-sm">
          <p>{notice}</p>
          <Button variant="ghost" size="sm" onClick={() => setNotice(null)}>Cerrar aviso</Button>
        </div>
      )}

      <DataTable<AdminUserDirectoryEntry>
        {...tableUrlState}
        mode="server"
        pageSizeMode="free"
        caption="Directorio de usuarios"
        columns={columns}
        data={users}
        getRowId={getUserId}
        totalRows={totalRows}
        loading={loading}
        error={error}
        onRetry={retry}
        search={{ placeholder: 'Nombre, usuario o correo', label: 'Buscar usuarios' }}
        quickFilters={QUICK_FILTERS}
        exportCsv={
          canExport
            ? { filename: 'usuarios', onServerExport: (state) => exportUsers(state) }
            : false
        }
        emptyMessage="No hay usuarios que coincidan con estos filtros."
      />

      <UserManagementSheet
        user={managedUser}
        canWrite={canWrite}
        canCredentials={canCredentials}
        initialTab={managedTab}
        onClose={() => setManagedUser(null)}
        onChanged={applyChange}
      />
      {canWrite && <CreateUserDialog open={creating} onOpenChange={setCreating} onCreated={created} />}
    </section>
  );
}
