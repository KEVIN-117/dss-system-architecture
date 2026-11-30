'use client';

import * as React from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Database, Eye, FileUp, RefreshCw, Trash2 } from 'lucide-react';
import { Badge } from '../../atoms/badge';
import { Button } from '../../atoms/button';
import { Input } from '../../atoms/input';
import { Textarea } from '../../atoms/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../molecules/dialog';
import { FormField } from '../../molecules/form-field';
import { DataTable, HighlightText } from '../data-table';
import type { AdminSchemaRecord } from './types';

export interface AdminSchemasProps {
  schemas: AdminSchemaRecord[];
  loading?: boolean;
  error?: string | null;
  onRefresh?: () => void;
  onView?: (schema: AdminSchemaRecord) => void;
  onUpload: (name: string, xml: string) => void | Promise<void>;
  onDelete: (schema: AdminSchemaRecord) => void | Promise<void>;
}

const getSchemaId = (schema: AdminSchemaRecord) => schema.id ?? schema.path ?? schema.name;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function AdminSchemas({
  schemas,
  loading = false,
  error,
  onRefresh,
  onView,
  onUpload,
  onDelete,
}: AdminSchemasProps) {
  const [uploadOpen, setUploadOpen] = React.useState(false);
  const [name, setName] = React.useState('');
  const [xml, setXml] = React.useState('');
  const [uploading, setUploading] = React.useState(false);
  const [deleting, setDeleting] = React.useState<AdminSchemaRecord | null>(
    null,
  );
  const [removing, setRemoving] = React.useState(false);
  const [mutationError, setMutationError] = React.useState<string | null>(null);
  const typeOptions = React.useMemo(
    () =>
      [...new Set(schemas.map((schema) => schema.type).filter((t): t is string => Boolean(t)))]
        .sort()
        .map((value) => ({ value, label: value })),
    [schemas],
  );
  const columns = React.useMemo<ColumnDef<AdminSchemaRecord>[]>(
    () => [
      {
        id: 'name',
        accessorFn: (schema) => schema.name,
        meta: { label: 'Nombre', filter: { type: 'text' }, mobile: 'title' },
        cell: ({ row }) => (
          <span className="font-medium">
            <HighlightText text={row.original.name} columnId="name" />
          </span>
        ),
      },
      {
        id: 'path',
        accessorFn: (schema) => schema.path ?? '',
        meta: { label: 'Ruta en el repositorio', filter: { type: 'text' }, mobile: 'meta' },
        cell: ({ row }) =>
          row.original.path ? (
            <span
              className="block max-w-sm truncate font-sans text-muted-foreground"
              title={row.original.path}
            >
              <HighlightText text={row.original.path} columnId="path" />
            </span>
          ) : (
            <span className="text-muted-foreground">—</span>
          ),
      },
      {
        id: 'type',
        accessorFn: (schema) => schema.type ?? '',
        meta: {
          label: 'Tipo',
          filter: { type: 'select', options: typeOptions },
          mobile: 'badge',
        },
        cell: ({ row }) =>
          row.original.type ? (
            <Badge variant="outline">{row.original.type}</Badge>
          ) : (
            <span className="text-muted-foreground">—</span>
          ),
      },
      {
        id: 'actions',
        header: 'Acciones',
        enableSorting: false,
        meta: { label: 'Acciones', align: 'right', hideable: false, csv: false, mobile: 'action' },
        cell: ({ row }) => (
          <div className="flex justify-end gap-1">
            {onView && (
              <Button
                aria-label={`Ver ${row.original.name}`}
                title="Ver esquema"
                variant="ghost"
                size="icon-sm"
                onClick={() => onView(row.original)}
              >
                <Eye className="size-4" aria-hidden="true" />
              </Button>
            )}
            <Button
              aria-label={`Eliminar ${row.original.name}`}
              variant="ghost"
              size="icon-sm"
              className="text-destructive hover:text-destructive"
              onClick={() => {
                setMutationError(null);
                setDeleting(row.original);
              }}
            >
              <Trash2 className="size-4" />
            </Button>
          </div>
        ),
      },
    ],
    [onView, typeOptions],
  );

  const closeUpload = () => {
    setUploadOpen(false);
    setName('');
    setXml('');
    setMutationError(null);
  };
  const pickFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    setName((current) => current || file.name.replace(/\.xml$/i, ''));
    setXml(await file.text());
    input.value = '';
  };
  const upload = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!name.trim() || !xml.trim()) return;
    setUploading(true);
    setMutationError(null);
    try {
      await onUpload(name.trim(), xml);
      setUploadOpen(false);
      setName('');
      setXml('');
    } catch (cause) {
      setMutationError(errorMessage(cause));
    } finally {
      setUploading(false);
    }
  };
  const remove = async () => {
    if (!deleting) return;
    setRemoving(true);
    setMutationError(null);
    try {
      await onDelete(deleting);
      setDeleting(null);
    } catch (cause) {
      setMutationError(errorMessage(cause));
    } finally {
      setRemoving(false);
    }
  };

  return (
    <section className="space-y-6" aria-labelledby="admin-schemas-title">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="mb-2 flex items-center gap-2 text-sm text-muted-foreground">
            <Database className="size-4" />
            Administración OLAP
          </div>
          <h1
            id="admin-schemas-title"
            className="text-2xl font-semibold tracking-tight"
          >
            Esquemas OLAP
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Administra los esquemas XML de las fuentes de datos OLAP configuradas.
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            onClick={onRefresh}
            disabled={!onRefresh || loading}
          >
            <RefreshCw className="size-4" />
            Actualizar
          </Button>
          <Button
            onClick={() => {
              setMutationError(null);
              setUploadOpen(true);
            }}
          >
            <FileUp className="size-4" />
            Subir esquema
          </Button>
        </div>
      </header>
      <DataTable<AdminSchemaRecord>
        caption="Repositorio de esquemas"
        columns={columns}
        data={schemas}
        getRowId={getSchemaId}
        loading={loading}
        error={error}
        onRetry={onRefresh}
        search={{ label: 'Buscar esquemas', placeholder: 'Buscar nombre o ruta' }}
        exportCsv={{ filename: 'esquemas-olap' }}
        emptyMessage="Aún no hay esquemas en el repositorio."
      />

      <Dialog
        open={uploadOpen}
        onOpenChange={(open: boolean) => {
          if (open) setUploadOpen(true);
          else if (!uploading) closeUpload();
        }}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Subir esquema</DialogTitle>
            <DialogDescription>
              Elige un archivo XML o pega su contenido. El nombre identifica el esquema en el repositorio.
            </DialogDescription>
          </DialogHeader>
          <form
            id="admin-schema-upload"
            onSubmit={(event) => void upload(event)}
            className="space-y-4"
          >
            <FormField label="Nombre del esquema" htmlFor="admin-schema-name" required>
              <Input
                id="admin-schema-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Academic"
                required
              />
            </FormField>
            <FormField
              label="Archivo XML"
              htmlFor="admin-schema-file"
              description="Solo se pueden seleccionar archivos XML. Puedes revisar o editar el contenido antes de subirlo."
            >
              <Input
                id="admin-schema-file"
                type="file"
                accept=".xml,application/xml,text/xml"
                onChange={(event) => void pickFile(event)}
                className="h-auto py-2 file:mr-3 file:rounded-md file:border-0 file:bg-secondary file:px-3 file:py-1 file:text-xs file:font-medium file:text-secondary-foreground"
              />
            </FormField>
            <FormField label="Contenido XML" htmlFor="admin-schema-xml" required>
              <Textarea
                id="admin-schema-xml"
                value={xml}
                onChange={(event) => setXml(event.target.value)}
                rows={12}
                spellCheck={false}
                className="font-mono text-xs"
                placeholder={'<Schema name="Academic">…</Schema>'}
                required
              />
            </FormField>
            {mutationError && (
              <p
                role="alert"
                className="whitespace-pre-wrap text-sm text-destructive"
              >
                {mutationError}
              </p>
            )}
          </form>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={closeUpload}
              disabled={uploading}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              form="admin-schema-upload"
              loading={uploading}
              disabled={!name.trim() || !xml.trim()}
            >
              Subir esquema
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={deleting !== null}
        onOpenChange={(open: boolean) => {
          if (!open && !removing) {
            setDeleting(null);
            setMutationError(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>¿Eliminar esquema?</DialogTitle>
            <DialogDescription>
              Eliminar <strong>{deleting?.name}</strong> puede impedir la carga de las fuentes de datos y cubos que lo utilizan.
            </DialogDescription>
          </DialogHeader>
          {mutationError && (
            <p
              role="alert"
              className="whitespace-pre-wrap text-sm text-destructive"
            >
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
              Eliminar esquema
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
