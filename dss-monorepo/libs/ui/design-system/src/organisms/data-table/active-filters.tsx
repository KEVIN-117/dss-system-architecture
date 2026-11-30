import { X } from 'lucide-react';

export interface ActiveFilterTag {
  key: string;
  label: string;
  onRemove: () => void;
}

interface Props {
  tags: ActiveFilterTag[];
  onClearAll: () => void;
}

export function ActiveFilters({ tags, onClearAll }: Props) {
  if (tags.length === 0) return null;
  return (
    <div
      data-slot="data-table-active-filters"
      className="flex flex-wrap items-center gap-1.5 border-b border-border px-3.5 py-2.5 text-sm text-muted-foreground"
    >
      <span>Filtros activos:</span>
      {tags.map((tag) => (
        <span
          key={tag.key}
          className="inline-flex items-center gap-1 rounded-md bg-accent py-0.5 pr-0.5 pl-2 text-foreground"
        >
          {tag.label}
          <button
            type="button"
            aria-label={`Quitar ${tag.label}`}
            onClick={tag.onRemove}
            className="grid size-8 place-items-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/60"
          >
            <X aria-hidden="true" className="size-3.5" />
          </button>
        </span>
      ))}
      {tags.length > 1 ? (
        <button
          type="button"
          onClick={onClearAll}
          className="min-h-9 rounded-md px-2 font-medium text-primary underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/60"
        >
          Limpiar todo
        </button>
      ) : null}
    </div>
  );
}
