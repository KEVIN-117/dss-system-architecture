'use client';

import * as React from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Cable, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';

import { Badge } from '../../atoms/badge';
import { Button } from '../../atoms/button';
import { Input } from '../../atoms/input';
import { Label } from '../../atoms/label';
import { Select } from '../../atoms/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../molecules/dialog';
import { DataTable, HighlightText } from '../data-table';
import type {
  AdminDatasourceConnectionType,
  AdminDatasourceDraft,
  AdminDatasourceRecord,
} from './types';

export interface AdminDatasourcesProps {
  datasources: AdminDatasourceRecord[];
  loading?: boolean;
  error?: string | null;
  onRefresh?: () => void;
  onCreate: (datasource: AdminDatasourceDraft) => void | Promise<void>;
  onUpdate: (datasource: AdminDatasourceDraft) => void | Promise<void>;
  onDelete: (datasource: AdminDatasourceRecord) => void | Promise<void>;
  onReconnect: (datasource: AdminDatasourceRecord) => void | Promise<void>;
}

const CONNECTION_TYPES: Array<{
  value: AdminDatasourceConnectionType;
  label: string;
}> = [
  { value: 'MONDRIAN', label: 'Mondrian (JDBC)' },
  { value: 'XMLA', label: 'XMLA' },
  { value: 'OSSIE', label: 'Ossie (SQL semántico)' },
];

function connectionTypeLabel(value?: string): string {
  return (
    CONNECTION_TYPES.find((type) => type.value === value)?.label ??
    value ??
    'Sin tipo'
  );
}

function safeEndpoint(value?: string): string {
  if (!value) return 'No especificada';
  return value
    .replace(/(\/\/[^:/@\s]+:)[^/@\s]+@/g, '$1•••@')
    .replace(
      /((?:password|passwd|pwd|token|secret|username|user)=)[^;&\s]*/gi,
      '$1•••',
    );
}

function safeErrorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : 'Ocurrió un error inesperado.';
}

const getDatasourceId = (datasource: AdminDatasourceRecord) =>
  datasource.id || datasource.name;

function emptyDraft(): AdminDatasourceDraft {
  return {
    id: '',
    name: '',
    connectiontype: 'MONDRIAN',
    location: '',
    driver: '',
    schemaName: '',
    username: '',
    password: '',
    ossieYaml: '',
  };
}

export function AdminDatasources({
  datasources,
  loading = false,
  error,
  onRefresh,
  onCreate,
  onUpdate,
  onDelete,
  onReconnect,
}: AdminDatasourcesProps) {
  const [draft, setDraft] = React.useState<AdminDatasourceDraft | null>(null);
  const [deleting, setDeleting] = React.useState<AdminDatasourceRecord | null>(
    null,
  );
  const [saving, setSaving] = React.useState(false);
  const [removing, setRemoving] = React.useState(false);
  const [reconnectingId, setReconnectingId] = React.useState<string | null>(
    null,
  );
  const [mutationError, setMutationError] = React.useState<string | null>(null);
  const [statusMessage, setStatusMessage] = React.useState<string | null>(null);
  const formId = React.useId();
  const isNew = draft?.id === '';
  const connectionType = draft?.connectiontype ?? 'MONDRIAN';
  const closeEditor = () => {
    if (saving) return;
    setDraft(null);
    setMutationError(null);
  };

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft) return;
    setSaving(true);
    setMutationError(null);
    setStatusMessage(null);
    const normalized: AdminDatasourceDraft = {
      ...draft,
      name: draft.name.trim(),
      location: draft.location?.trim() ?? '',
      driver: draft.driver?.trim() ?? '',
      schemaName: draft.schemaName?.trim() || null,
      username: draft.username?.trim() ?? '',
      password: draft.password?.trim() || undefined,
      ossieYaml: draft.ossieYaml?.trim() || null,
    };
    try {
      if (isNew) await onCreate(normalized);
      else await onUpdate(normalized);
      setDraft(null);
      setStatusMessage(isNew ? 'Conexión registrada.' : 'Cambios guardados.');
    } catch (cause) {
      setMutationError(safeErrorMessage(cause));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!deleting) return;
    setRemoving(true);
    setMutationError(null);
    setStatusMessage(null);
    try {
      await onDelete(deleting);
      setDeleting(null);
      setStatusMessage('Conexión eliminada.');
    } catch (cause) {
      setMutationError(safeErrorMessage(cause));
    } finally {
      setRemoving(false);
    }
  };

  const reconnect = async (datasource: AdminDatasourceRecord) => {
    setReconnectingId(datasource.id);
    setMutationError(null);
    setStatusMessage(null);
    try {
      await onReconnect(datasource);
      setStatusMessage(`Conexión actualizada: ${datasource.name}.`);
    } catch (cause) {
      setMutationError(safeErrorMessage(cause));
    } finally {
      setReconnectingId(null);
    }
  };

  const typeOptions = React.useMemo(
    () =>
      [...new Set(datasources.map((d) => connectionTypeLabel(d.connectiontype)))]
        .sort()
        .map((value) => ({ value, label: value })),
    [datasources],
  );
  const columns = React.useMemo<ColumnDef<AdminDatasourceRecord>[]>(
    () => [
      {
        id: 'name',
        accessorFn: (datasource) => datasource.name,
        meta: { label: 'Conexión', filter: { type: 'text' }, mobile: 'title' },
        cell: ({ row }) => (
          <span className="font-medium">
            <HighlightText text={row.original.name} columnId="name" />
          </span>
        ),
      },
      {
        id: 'type',
        accessorFn: (datasource) => connectionTypeLabel(datasource.connectiontype),
        meta: { label: 'Tipo', filter: { type: 'select', options: typeOptions }, mobile: 'badge' },
        cell: ({ row }) => (
          <Badge variant="outline">{connectionTypeLabel(row.original.connectiontype)}</Badge>
        ),
      },
      {
        id: 'schema',
        accessorFn: (datasource) => datasource.schemaName ?? '',
        meta: { label: 'Esquema / modelo', filter: { type: 'text' }, mobile: 'meta' },
        cell: ({ row }) => (
          <span
            className="block max-w-48 truncate text-muted-foreground"
            title={row.original.schemaName ?? undefined}
          >
            {row.original.schemaName ? (
              <HighlightText text={row.original.schemaName} columnId="schema" />
            ) : (
              'Sin esquema asociado'
            )}
          </span>
        ),
      },
      {
        // Search and CSV only ever see the masked endpoint, never credentials.
        id: 'location',
        accessorFn: (datasource) => safeEndpoint(datasource.location),
        meta: { label: 'Dirección de conexión', mobile: 'meta' },
        cell: ({ row }) => (
          <span
            className="block max-w-64 truncate font-mono text-xs text-muted-foreground"
            title={safeEndpoint(row.original.location)}
          >
            {safeEndpoint(row.original.location)}
          </span>
        ),
      },
      {
        id: 'actions',
        header: 'Acciones',
        enableSorting: false,
        meta: { label: 'Acciones', align: 'right', hideable: false, csv: false, mobile: 'action' },
        cell: ({ row }) => {
          const datasource = row.original;
          return (
            <div className="flex justify-end gap-1">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Actualizar conexión ${datasource.name}`}
                title="Restablecer conexión"
                onClick={() => void reconnect(datasource)}
                disabled={reconnectingId !== null || loading}
              >
                <RefreshCw
                  className={`size-4 ${reconnectingId === datasource.id ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Editar conexión ${datasource.name}`}
                title="Editar conexión"
                onClick={() => {
                  setMutationError(null);
                  setDraft({ ...datasource, password: '' });
                }}
              >
                <Pencil className="size-4" aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-destructive hover:text-destructive"
                aria-label={`Eliminar conexión ${datasource.name}`}
                title="Eliminar conexión"
                onClick={() => {
                  setMutationError(null);
                  setDeleting(datasource);
                }}
              >
                <Trash2 className="size-4" aria-hidden="true" />
              </Button>
            </div>
          );
        },
      },
    ],
    // `reconnect` only closes over the stable props and setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [typeOptions, reconnectingId, loading, onReconnect],
  );

  return (
    <section className="space-y-6" aria-labelledby="admin-datasources-title">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <div className="mb-2 flex items-center gap-2 text-sm text-muted-foreground">
            <Cable className="size-4" aria-hidden="true" />
            servicio OLAP
          </div>
          <h1
            id="admin-datasources-title"
            className="text-2xl font-semibold tracking-tight"
          >
            Conexiones OLAP
          </h1>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            Registra y administra las fuentes que alimentan los esquemas y cubos
            analíticos.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={onRefresh}
            disabled={!onRefresh || loading}
          >
            <RefreshCw className="size-4" aria-hidden="true" />
            Actualizar lista
          </Button>
          <Button
            onClick={() => {
              setMutationError(null);
              setDraft(emptyDraft());
            }}
          >
            <Plus className="size-4" aria-hidden="true" />
            Registrar conexión
          </Button>
        </div>
      </header>

      <div className="rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm leading-6 text-muted-foreground">
        Usa credenciales de solo lectura para las fuentes analíticas. Por
        seguridad, las contraseñas guardadas no se muestran; al editar, deja el
        campo vacío para conservarla.
      </div>

      {mutationError && !draft && !deleting && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
        >
          {mutationError}
        </div>
      )}
      {statusMessage && (
        <p role="status" aria-live="polite" className="text-sm text-success">
          {statusMessage}
        </p>
      )}

      <DataTable<AdminDatasourceRecord>
        caption="Fuentes registradas"
        columns={columns}
        data={datasources}
        getRowId={getDatasourceId}
        loading={loading}
        error={error}
        onRetry={onRefresh}
        search={{
          label: 'Buscar conexiones OLAP',
          placeholder: 'Buscar por nombre, tipo o esquema',
        }}
        exportCsv={{ filename: 'conexiones-olap' }}
        emptyMessage="Aún no hay conexiones. Registra una fuente analítica para poder asociarla a esquemas y cubos."
      />

      <Dialog
        open={draft !== null}
        onOpenChange={(open) => {
          if (!open) closeEditor();
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {isNew ? 'Registrar conexión OLAP' : 'Editar conexión OLAP'}
            </DialogTitle>
            <DialogDescription>
              Define el tipo de fuente y los datos de acceso. Las credenciales
              viajan al servicio mediante la sesión autenticada del BFF.
            </DialogDescription>
          </DialogHeader>
          {draft && (
            <form
              id={formId}
              onSubmit={(event) => void save(event)}
              className="space-y-4"
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor={`${formId}-name`}>Nombre de conexión *</Label>
                  <Input
                    id={`${formId}-name`}
                    value={draft.name}
                    onChange={(event) =>
                      setDraft({ ...draft, name: event.target.value })
                    }
                    autoComplete="off"
                    placeholder="UATF Warehouse"
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor={`${formId}-type`}>Tipo de conexión *</Label>
                  <Select
                    id={`${formId}-type`}
                    value={connectionType}
                    onChange={(event) =>
                      setDraft({ ...draft, connectiontype: event.target.value })
                    }
                    size="lg"
                    required
                  >
                    {CONNECTION_TYPES.map((type) => (
                      <option key={type.value} value={type.value}>
                        {type.label}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor={`${formId}-location`}>
                  {connectionType === 'XMLA'
                    ? 'URL del servidor XMLA *'
                    : 'URL JDBC *'}
                </Label>
                <Input
                  id={`${formId}-location`}
                  value={draft.location ?? ''}
                  onChange={(event) =>
                    setDraft({ ...draft, location: event.target.value })
                  }
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={
                    connectionType === 'XMLA'
                      ? 'https://olap.example.edu/xmla'
                      : 'jdbc:postgresql://postgres-dw:5432/dss_dw'
                  }
                  required
                />
              </div>

              {connectionType === 'MONDRIAN' && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor={`${formId}-driver`}>Driver JDBC *</Label>
                    <Input
                      id={`${formId}-driver`}
                      value={draft.driver ?? ''}
                      onChange={(event) =>
                        setDraft({ ...draft, driver: event.target.value })
                      }
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="org.postgresql.Driver"
                      required
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor={`${formId}-schema`}>
                      Esquema Mondrian *
                    </Label>
                    <Input
                      id={`${formId}-schema`}
                      value={draft.schemaName ?? ''}
                      onChange={(event) =>
                        setDraft({ ...draft, schemaName: event.target.value })
                      }
                      autoComplete="off"
                      placeholder="uatf-rendimiento-academico.xml"
                      required
                    />
                  </div>
                </div>
              )}

              {connectionType === 'XMLA' && (
                <div className="space-y-2">
                  <Label htmlFor={`${formId}-xmla-schema`}>
                    Catálogo XMLA (opcional)
                  </Label>
                  <Input
                    id={`${formId}-xmla-schema`}
                    value={draft.schemaName ?? ''}
                    onChange={(event) =>
                      setDraft({ ...draft, schemaName: event.target.value })
                    }
                    autoComplete="off"
                  />
                </div>
              )}

              {connectionType === 'OSSIE' && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor={`${formId}-model`}>Modelo semántico</Label>
                    <Input
                      id={`${formId}-model`}
                      value={draft.schemaName ?? ''}
                      onChange={(event) =>
                        setDraft({ ...draft, schemaName: event.target.value })
                      }
                      autoComplete="off"
                      placeholder="Academic"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor={`${formId}-yaml`}>
                      Ruta del modelo YAML *
                    </Label>
                    <Input
                      id={`${formId}-yaml`}
                      value={draft.ossieYaml ?? ''}
                      onChange={(event) =>
                        setDraft({ ...draft, ossieYaml: event.target.value })
                      }
                      autoComplete="off"
                      placeholder="/datasources/academic.sds.yaml"
                      required
                    />
                  </div>
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor={`${formId}-username`}>
                    Usuario de base de datos
                  </Label>
                  <Input
                    id={`${formId}-username`}
                    value={draft.username ?? ''}
                    onChange={(event) =>
                      setDraft({ ...draft, username: event.target.value })
                    }
                    autoComplete="username"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor={`${formId}-password`}>Contraseña</Label>
                  <Input
                    id={`${formId}-password`}
                    type="password"
                    value={draft.password ?? ''}
                    onChange={(event) =>
                      setDraft({ ...draft, password: event.target.value })
                    }
                    autoComplete={isNew ? 'new-password' : 'current-password'}
                    placeholder={
                      isNew
                        ? 'Contraseña de solo lectura'
                        : 'Dejar vacío para conservar la guardada'
                    }
                  />
                </div>
              </div>

              {mutationError && (
                <p
                  role="alert"
                  className="whitespace-pre-wrap text-sm text-destructive"
                >
                  {mutationError}
                </p>
              )}
            </form>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={closeEditor}
              disabled={saving}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              form={formId}
              loading={saving}
              disabled={!draft?.name.trim() || !draft.location?.trim()}
            >
              Guardar conexión
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open && !removing) {
            setDeleting(null);
            setMutationError(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>¿Eliminar conexión?</DialogTitle>
            <DialogDescription>
              Se quitará <strong>{deleting?.name}</strong> del catálogo de
              Saiku. Los cubos que dependan de esta fuente dejarán de poder
              consultarse.
            </DialogDescription>
          </DialogHeader>
          {mutationError && (
            <p role="alert" className="text-sm text-destructive">
              {mutationError}
            </p>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDeleting(null)}
              disabled={removing}
            >
              Cancelar
            </Button>
            <Button
              variant="destructive"
              onClick={() => void remove()}
              loading={removing}
            >
              Eliminar conexión
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
