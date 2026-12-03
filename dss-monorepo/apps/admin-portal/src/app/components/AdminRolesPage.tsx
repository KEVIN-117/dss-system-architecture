'use client';

import * as React from 'react';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DataTable,
  MAX_PAGE_SIZE,
  Input,
  Select,
} from '@dss-monorepo/design-system';
import { Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { useHasPermission } from '@dss-monorepo/rbac';
import { DSS_APPS, dssAppById, type IamRolePortal } from '@dss-monorepo/auth-models';
import {
  ROLE_NAME_PATTERN,
  createRole,
  deleteRole,
  listRoles,
  updateRole,
  type IamRole,
} from '../data-access/iam-access';
import type { TableColumn } from '../lib/table-types';
import { useTableUrlState } from '@dss-monorepo/next-table-state';
import { DeleteInUseDialog } from './DeleteInUseDialog';

/** Shown for roles without an application: their holders cannot open any portal (IAM-022). */
export const NO_APP_WARNING = 'Sin aplicación: nadie podrá entrar con este rol';

const ROLE_DEFAULT_SORT = [{ id: 'name', desc: false }];
const NO_APP_LABEL = 'Sin aplicación';
const roleAppLabel = (role: IamRole) => dssAppById(role.portal)?.label ?? NO_APP_LABEL;
const getRoleId = (role: IamRole) => role.name;
const ROLE_APP_OPTIONS = [...DSS_APPS.map((app) => app.label), NO_APP_LABEL].map((label) => ({ value: label, label }));

/** Roles of the realm (IAM-017): create, describe, choose their application (IAM-022) and delete. */
export function AdminRolesPage() {
  const canWrite = useHasPermission('iam:roles:write');
  const [roles, setRoles] = React.useState<IamRole[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [editing, setEditing] = React.useState<IamRole | 'new' | null>(null);
  const [deleting, setDeleting] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const load = React.useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const result = await listRoles(signal);
      setRoles(result);
    } catch (cause) {
      if (signal?.aborted) return;
      setError(cause instanceof Error ? cause.message : 'No se pudieron cargar los roles.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const tableUrlState = useTableUrlState({ defaults: { sorting: ROLE_DEFAULT_SORT }, maxPageSize: MAX_PAGE_SIZE });
  const columns = React.useMemo<TableColumn<IamRole>[]>(() => {
    const base: TableColumn<IamRole>[] = [
      {
        id: 'name',
        accessorFn: (role) => role.name,
        meta: { label: 'Rol', mobile: 'title', filter: { type: 'text', placeholder: 'Filtrar rol' } },
        cell: ({ row }) => (
          <span className="flex flex-wrap items-center gap-2 font-mono text-sm">
            {row.original.name}
            {row.original.system && <Badge variant="outline">Sistema</Badge>}
          </span>
        ),
      },
      {
        id: 'description',
        accessorFn: (role) => role.description ?? '',
        meta: { label: 'Descripción', mobile: 'meta', csv: (role) => role.description ?? '' },
        cell: ({ row }) => (
          <span className="font-sans text-sm text-muted-foreground">{row.original.description || '—'}</span>
        ),
      },
      {
        id: 'portal',
        accessorFn: roleAppLabel,
        meta: {
          label: 'Aplicación',
          mobile: 'badge',
          filter: { type: 'select', options: ROLE_APP_OPTIONS },
        },
        cell: ({ row }) =>
          dssAppById(row.original.portal)?.label ?? (
            <span className="text-amber-700 dark:text-amber-400">{NO_APP_WARNING}</span>
          ),
      },
    ];
    if (!canWrite) return base;
    return [
      ...base,
      {
        id: 'actions',
        header: () => <span className="sr-only">Acciones</span>,
        meta: { label: 'Acciones', hideable: false, csv: false, align: 'right', mobile: 'action' },
        cell: ({ row }) => {
          const role = row.original;
          return (
            <div className="flex justify-end gap-1">
              <Button variant="ghost" size="sm" aria-label={`Editar ${role.name}`} onClick={() => setEditing(role)}>
                <Pencil aria-hidden="true" className="size-4" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                aria-label={`Eliminar ${role.name}`}
                disabled={role.system}
                title={role.system ? 'Los roles del sistema se pueden editar, pero no eliminar.' : undefined}
                onClick={() => setDeleting(role.name)}
              >
                <Trash2 aria-hidden="true" className="size-4" />
              </Button>
            </div>
          );
        },
      },
    ];
  }, [canWrite]);

  return (
    <section className="space-y-6" aria-labelledby="admin-roles-title">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-sm font-medium text-muted-foreground">Administración · servicio de autenticación</p>
          <h1 id="admin-roles-title" className="text-2xl font-semibold tracking-tight">Roles</h1>
          <p className="max-w-2xl text-sm text-muted-foreground">
            Un rol agrupa permisos y decide a qué aplicación entra quien lo tiene. Qué permisos tiene cada rol se
            edita en la matriz de acceso.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => void load()} disabled={loading}>
            <RefreshCw aria-hidden="true" className="size-4" />
            Actualizar
          </Button>
          {canWrite && (
            <Button onClick={() => setEditing('new')}>
              <Plus aria-hidden="true" className="size-4" />
              Nuevo rol
            </Button>
          )}
        </div>
      </header>

      {notice && (
        <div role="status" className="flex items-center justify-between gap-2 rounded-lg border bg-muted/30 p-3 text-sm">
          <p>{notice}</p>
          <Button variant="ghost" size="sm" onClick={() => setNotice(null)}>Cerrar aviso</Button>
        </div>
      )}
      <DataTable<IamRole>
        {...tableUrlState}
        pageSizeMode="free"
        caption="Roles del realm"
        columns={columns}
        data={roles}
        getRowId={getRoleId}
        loading={loading && roles.length === 0}
        error={error}
        onRetry={() => void load()}
        search={{ placeholder: 'Buscar por rol, descripción o aplicación' }}
        exportCsv={{ filename: 'roles' }}
        emptyMessage="No hay roles."
      />

      {canWrite && (
        <RoleFormDialog
          role={editing}
          onClose={() => setEditing(null)}
          onSaved={(saved, created) => {
            setNotice(created ? `Rol ${saved.name} creado. Asígnale permisos en la matriz de acceso.` : `Rol ${saved.name} actualizado.`);
            void load();
          }}
        />
      )}
      <DeleteInUseDialog
        kind="rol"
        name={deleting}
        onDelete={deleteRole}
        onDeleted={(name) => {
          setNotice(`Rol ${name} eliminado.`);
          setRoles((current) => current.filter((role) => role.name !== name));
        }}
        onClose={() => setDeleting(null)}
      />
    </section>
  );
}

function RoleFormDialog({ role, onClose, onSaved }: {
  role: IamRole | 'new' | null;
  onClose: () => void;
  onSaved: (role: IamRole, created: boolean) => void;
}) {
  const creating = role === 'new';
  const systemRole = role !== null && role !== 'new' && role.system;
  const [name, setName] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [portal, setPortal] = React.useState<IamRolePortal | ''>('');
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (role === null) return;
    setName(role === 'new' ? '' : role.name);
    setDescription(role === 'new' ? '' : role.description ?? '');
    setPortal(role === 'new' ? '' : dssAppById(role.portal)?.id ?? '');
    setError(null);
  }, [role]);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (creating && !ROLE_NAME_PATTERN.test(name.trim())) {
      setError('El nombre usa MAYÚSCULAS, números y guion bajo, empieza con una letra y tiene de 2 a 50 caracteres.');
      return;
    }
    if (creating && !portal) {
      setError('Elige la aplicación a la que entrará quien tenga el rol.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const saved = creating
        ? await createRole({ name, description, portal: portal as IamRolePortal })
        : await updateRole((role as IamRole).name, { description, portal });
      onSaved(saved, creating);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo guardar el rol.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={role !== null} onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{creating ? 'Nuevo rol' : `Editar ${(role as IamRole | null)?.name ?? ''}`}</DialogTitle>
          <DialogDescription>
            {creating ? 'El nombre no se puede cambiar después.' : 'El nombre de un rol no se puede cambiar.'}
          </DialogDescription>
        </DialogHeader>
        <form id="role-form" onSubmit={(event) => void submit(event)} className="space-y-4" noValidate>
          {creating && (
            <div className="space-y-1.5">
              <label htmlFor="role-name" className="text-sm font-medium">Nombre <span aria-hidden="true">*</span></label>
              <Input
                id="role-name"
                required
                value={name}
                onChange={(event) => setName(event.target.value.toUpperCase())}
                placeholder="VICERRECTOR"
                aria-describedby="role-name-hint"
              />
              <p id="role-name-hint" className="text-xs text-muted-foreground">MAYÚSCULAS, números y guion bajo.</p>
            </div>
          )}
          <div className="space-y-1.5">
            <label htmlFor="role-description" className="text-sm font-medium">Descripción</label>
            <Input id="role-description" maxLength={255} value={description} onChange={(event) => setDescription(event.target.value)} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="role-portal" className="text-sm font-medium">Aplicación <span aria-hidden="true">*</span></label>
            <Select
              id="role-portal"
              required
              value={portal}
              disabled={systemRole}
              onChange={(event) => setPortal(event.target.value as IamRolePortal | '')}
              aria-describedby="role-portal-hint"
            >
              <option value="" disabled={!creating && portal !== ''}>Elige una aplicación</option>
              {DSS_APPS.map((app) => (
                <option key={app.id} value={app.id}>{app.label}</option>
              ))}
            </Select>
            <p id="role-portal-hint" className="text-xs text-muted-foreground">
              {systemRole
                ? 'Los roles del sistema conservan su aplicación.'
                : 'Aplicación a la que entra quien tiene el rol. Cada rol abre una sola.'}
            </p>
            {!creating && !portal && <p className="text-xs text-amber-700 dark:text-amber-400">{NO_APP_WARNING}.</p>}
          </div>
          {error && (
            <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{error}</p>
          )}
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button type="submit" form="role-form" loading={saving} disabled={saving}>
            {creating ? 'Crear rol' : 'Guardar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
