import * as React from 'react';
import { cn } from 'cn';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Info,
  RotateCcw,
  SearchX,
  XCircle,
} from 'lucide-react';
import { Button } from '../atoms/button';
import {
  Autocomplete,
  AutocompleteContent,
  AutocompleteInput,
  AutocompleteItem,
  AutocompleteList,
} from '../atoms/autocomplete';
import { Select } from '../atoms/select';
import { Skeleton } from '../atoms/skeleton';
import {
  DEFAULT_PAGE_SIZE_SUGGESTIONS,
  MAX_PAGE_SIZE,
  clampPageSize,
  pageSizeNotice,
  type PageSizeAdjustment,
} from '../organisms/data-table/state';

/* -------------------------------------------------------------------------- */
/* StatusBanner                                                               */
/* -------------------------------------------------------------------------- */

const BANNER_TONE = {
  error: {
    icon: XCircle,
    className: 'border-destructive/40 bg-destructive/10 [&>svg]:text-destructive',
  },
  warning: {
    icon: AlertTriangle,
    className: 'border-warning/40 bg-warning/12 [&>svg]:text-warning',
  },
  info: {
    icon: Info,
    className: 'border-info/30 bg-info/8 [&>svg]:text-info',
  },
} as const;

export interface StatusBannerProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  tone?: keyof typeof BANNER_TONE;
  title: React.ReactNode;
  description?: React.ReactNode;
  /** Shows a "Reintentar" button. */
  onRetry?: () => void;
  retryLabel?: string;
  retrying?: boolean;
  action?: React.ReactNode;
}

/**
 * Says what failed and how to recover, scoped to the section it sits in, so
 * the rest of the page keeps working. Errors are announced (role="alert");
 * warnings and info are polite (role="status").
 */
export function StatusBanner({
  tone = 'error',
  title,
  description,
  onRetry,
  retryLabel = 'Reintentar',
  retrying = false,
  action,
  className,
  ...props
}: StatusBannerProps) {
  const { icon: Icon, className: toneClass } = BANNER_TONE[tone];
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      data-slot="status-banner"
      data-tone={tone}
      className={cn(
        'flex flex-wrap items-start gap-3 rounded-xl border px-4 py-3 text-sm text-foreground',
        toneClass,
        className,
      )}
      {...props}
    >
      <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 flex-[1_1_16rem]">
        <p className="font-medium">{title}</p>
        {description ? (
          <p className="mt-0.5 text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {onRetry || action ? (
        <div className="flex items-center gap-2">
          {action}
          {onRetry ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              loading={retrying}
              iconLeft={<RotateCcw aria-hidden="true" />}
              onClick={onRetry}
            >
              {retryLabel}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* EmptyState                                                                 */
/* -------------------------------------------------------------------------- */

export interface EmptyStateProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  title: React.ReactNode;
  /** Why it's empty and what to do next. */
  description?: React.ReactNode;
  icon?: React.ReactNode;
  action?: React.ReactNode;
  size?: 'default' | 'compact';
}

export function EmptyState({
  title,
  description,
  icon,
  action,
  size = 'default',
  className,
  ...props
}: EmptyStateProps) {
  return (
    <div
      data-slot="empty-state"
      className={cn(
        'flex flex-col items-center gap-1.5 text-center text-sm text-muted-foreground',
        size === 'default' ? 'px-4 py-10' : 'px-3 py-6',
        className,
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        className="mb-2 grid size-11 place-items-center rounded-xl bg-role-accent/12 text-role-accent [&_svg]:size-5"
      >
        {icon ?? <SearchX />}
      </span>
      <p className="font-medium text-foreground">{title}</p>
      {description ? <p className="max-w-[48ch]">{description}</p> : null}
      {action ? <div className="mt-3">{action}</div> : null}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* PaginationBar                                                              */
/* -------------------------------------------------------------------------- */

export interface PaginationBarProps extends React.HTMLAttributes<HTMLElement> {
  /** Zero-based page index. */
  page: number;
  pageSize: number;
  /** Total rows; when unknown, pass `hasNextPage` instead. */
  total?: number;
  hasNextPage?: boolean;
  onPageChange: (page: number) => void;
  disabled?: boolean;
  /**
   * Shows numbered pages (first, last and current ±1, with ellipsis) instead
   * of the Anterior/Siguiente pair. Needs `total`.
   */
  numbered?: boolean;
  /** Shows the "Filas por página" select. Needs `onPageSizeChange`. */
  pageSizeOptions?: number[];
  onPageSizeChange?: (pageSize: number) => void;
  /**
   * `'options'` (default) draws the `pageSizeOptions` select. `'free'` draws a numeric input that takes any size
   * from 1 to `maxPageSize`, confirmed with Enter or on blur; it only needs `onPageSizeChange`.
   */
  pageSizeMode?: 'options' | 'free';
  /** Largest size the `'free'` input accepts. Default `MAX_PAGE_SIZE`. */
  maxPageSize?: number;
  /**
   * Shortcuts listed under the `'free'` input. Default `[10, 20, 50, 100, 200, 500]`. The ones above
   * `maxPageSize` are left out.
   */
  pageSizeSuggestions?: number[];
  /** An adjustment made outside the bar (e.g. a `size` in the URL), announced like the ones made by typing. */
  pageSizeAdjusted?: PageSizeAdjustment | null;
  /** Rows before filtering; adds "(filtrado de N)" when larger than `total`. */
  unfilteredTotal?: number;
}

export type PaginationItem = number | 'ellipsis-start' | 'ellipsis-end';

/** Zero-based page numbers to show: first, last and current ±1, gaps as ellipsis. */
export function getPageItems(page: number, pageCount: number): PaginationItem[] {
  const items: PaginationItem[] = [];
  for (let i = 0; i < pageCount; i += 1) {
    if (i === 0 || i === pageCount - 1 || Math.abs(i - page) <= 1) {
      items.push(i);
    } else if (typeof items[items.length - 1] === 'number') {
      items.push(i < page ? 'ellipsis-start' : 'ellipsis-end');
    }
  }
  return items;
}

interface PageSizeInputProps {
  id: string;
  value: number;
  max: number;
  suggestions: number[];
  disabled: boolean;
  adjusted: PageSizeAdjustment | null;
  onCommit: (pageSize: number) => void;
}

/**
 * Free page size with shortcuts: typing commits on Enter or blur, clamps to `1..max` with a notice and restores
 * the last value on junk. Picking a shortcut commits only that shortcut.
 */
function PageSizeInput({ id, value, max, suggestions, disabled, adjusted, onCommit }: PageSizeInputProps) {
  const [draft, setDraft] = React.useState(String(value));
  const [notice, setNotice] = React.useState<PageSizeAdjustment | null | undefined>(undefined);
  const committed = React.useRef(value);
  const listOpen = React.useRef(false);
  const highlighted = React.useRef(false);
  const noticeId = React.useId();
  const items = React.useMemo(() => suggestions.map(String), [suggestions]);

  React.useEffect(() => {
    committed.current = value;
    setDraft(String(value));
  }, [value]);

  const apply = (text: string) => {
    if (!/^\d+$/.test(text)) {
      setDraft(String(committed.current));
      return;
    }
    // Already committed (e.g. blur right after Enter): keep the notice of that commit.
    if (text === String(committed.current)) return;
    const { value: next, adjusted: moved } = clampPageSize(Number(text), max);
    setNotice(moved);
    setDraft(String(next));
    if (next !== committed.current) {
      committed.current = next;
      onCommit(next);
    }
  };

  const shown = notice === undefined ? adjusted : notice;
  return (
    <Autocomplete
      mode="none"
      items={items}
      value={draft}
      disabled={disabled}
      openOnInputClick
      highlightItemOnHover={false}
      onValueChange={(next, details) => {
        if (details.reason === 'item-press') {
          setNotice(null);
          setDraft(next);
          apply(next);
        } else if (details.reason === 'input-change') {
          setDraft(next);
        }
      }}
      onOpenChange={(open) => {
        listOpen.current = open;
        if (!open) highlighted.current = false;
      }}
      onItemHighlighted={(item) => {
        highlighted.current = item !== undefined;
      }}
    >
      <AutocompleteInput
        id={id}
        size="lg"
        className="w-20 tabular-nums"
        inputMode="numeric"
        autoComplete="off"
        aria-describedby={shown ? noticeId : undefined}
        onBlur={() => apply(draft.trim())}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;
          if (listOpen.current && highlighted.current) return;
          event.preventDefault();
          apply(draft.trim());
        }}
      />
      {items.length > 0 ? (
        <AutocompleteContent>
          <AutocompleteList>
            {(item: string) => (
              <AutocompleteItem key={item} value={item} className="hover:bg-accent hover:text-accent-foreground">
                {item}
              </AutocompleteItem>
            )}
          </AutocompleteList>
        </AutocompleteContent>
      ) : null}
      {shown ? (
        <span id={noticeId} role="status" className="text-warning">
          {pageSizeNotice(shown, max)}
        </span>
      ) : null}
    </Autocomplete>
  );
}

export function PaginationBar({
  page,
  pageSize,
  total,
  hasNextPage,
  onPageChange,
  disabled = false,
  numbered = false,
  pageSizeOptions,
  onPageSizeChange,
  pageSizeMode = 'options',
  maxPageSize = MAX_PAGE_SIZE,
  pageSizeSuggestions = DEFAULT_PAGE_SIZE_SUGGESTIONS,
  pageSizeAdjusted = null,
  unfilteredTotal,
  className,
  ...props
}: PaginationBarProps) {
  const format = new Intl.NumberFormat('es-BO');
  const first = total === 0 ? 0 : page * pageSize + 1;
  const last = total == null ? (page + 1) * pageSize : Math.min(total, (page + 1) * pageSize);
  const canNext = total == null ? Boolean(hasNextPage) : last < total;
  const pageCount = total == null ? 0 : Math.max(1, Math.ceil(total / pageSize));
  const sizeId = React.useId();
  const showNumbers = numbered && total != null;
  const freeSize = pageSizeMode === 'free' && Boolean(onPageSizeChange);
  const suggestions = React.useMemo(
    () => pageSizeSuggestions.filter((size) => size >= 1 && size <= maxPageSize),
    [pageSizeSuggestions, maxPageSize],
  );
  const showSize = pageSizeOptions && pageSizeOptions.length > 0 && onPageSizeChange;
  const filteredFrom =
    total != null && unfilteredTotal != null && unfilteredTotal > total
      ? ` (filtrado de ${format.format(unfilteredTotal)})`
      : '';

  return (
    <nav
      aria-label="Paginación"
      data-slot="pagination-bar"
      className={cn(
        'flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground',
        numbered && 'text-sm',
        className,
      )}
      {...props}
    >
      <p role="status" className="tabular-nums">
        {total == null
          ? `Mostrando ${format.format(first)}–${format.format(last)}`
          : `Mostrando ${format.format(first)}–${format.format(last)} de ${format.format(total)}${filteredFrom}`}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {showNumbers ? (
          <>
            <Button
              type="button"
              variant="ghost"
              size="icon-lg"
              className="size-9"
              aria-label="Página anterior"
              disabled={disabled || page === 0}
              onClick={() => onPageChange(page - 1)}
            >
              <ChevronLeft aria-hidden="true" />
            </Button>
            {getPageItems(page, pageCount).map((item) =>
              typeof item === 'number' ? (
                <Button
                  key={item}
                  type="button"
                  variant={item === page ? 'secondary' : 'ghost'}
                  size="icon-lg"
                  className={cn(
                    'size-9 min-w-9 tabular-nums',
                    item === page && 'border-primary',
                  )}
                  aria-label={`Página ${item + 1}`}
                  aria-current={item === page ? 'page' : undefined}
                  disabled={disabled}
                  onClick={() => onPageChange(item)}
                >
                  {item + 1}
                </Button>
              ) : (
                <span key={item} aria-hidden="true" className="px-1">
                  …
                </span>
              ),
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon-lg"
              className="size-9"
              aria-label="Página siguiente"
              disabled={disabled || !canNext}
              onClick={() => onPageChange(page + 1)}
            >
              <ChevronRight aria-hidden="true" />
            </Button>
          </>
        ) : (
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled || page === 0}
              onClick={() => onPageChange(page - 1)}
              iconLeft={<ChevronLeft aria-hidden="true" />}
            >
              Anterior
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled || !canNext}
              onClick={() => onPageChange(page + 1)}
              iconRight={<ChevronRight aria-hidden="true" />}
            >
              Siguiente
            </Button>
          </>
        )}
        {freeSize && onPageSizeChange ? (
          <div className="flex items-center gap-2">
            <label htmlFor={sizeId}>Filas por página</label>
            <PageSizeInput
              id={sizeId}
              value={pageSize}
              max={maxPageSize}
              suggestions={suggestions}
              disabled={disabled}
              adjusted={pageSizeAdjusted}
              onCommit={onPageSizeChange}
            />
          </div>
        ) : showSize ? (
          <div className="flex items-center gap-2">
            <label htmlFor={sizeId}>Filas por página</label>
            <Select
              id={sizeId}
              size="lg"
              className="w-20"
              value={pageSize}
              disabled={disabled}
              onChange={(event) => onPageSizeChange(Number(event.target.value))}
            >
              {pageSizeOptions.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </Select>
          </div>
        ) : null}
      </div>
    </nav>
  );
}

/* -------------------------------------------------------------------------- */
/* RefreshIndicator and ChartSkeleton                                         */
/* -------------------------------------------------------------------------- */

export interface RefreshIndicatorProps {
  active: boolean;
  /** Announced politely while active. */
  label?: string;
  className?: string;
}

/**
 * A 2px gradient sweep along the top edge of the parent (which must be
 * positioned) while data refreshes. Existing content stays on screen.
 */
export function RefreshIndicator({
  active,
  label = 'Actualizando datos…',
  className,
}: RefreshIndicatorProps) {
  return (
    <>
      <span
        aria-hidden="true"
        data-slot="refresh-indicator"
        data-active={active}
        className={cn(
          'pointer-events-none absolute inset-x-4 top-0 h-0.5 overflow-hidden rounded-full opacity-0 transition-opacity duration-(--dur-fast) data-[active=true]:opacity-100',
          className,
        )}
      >
        {active ? (
          <span className="absolute inset-y-0 w-2/5 animate-ds-sweep bg-linear-to-r from-transparent via-dss-cyan-400 to-transparent" />
        ) : null}
      </span>
      <span role="status" className="sr-only">
        {active ? label : ''}
      </span>
    </>
  );
}

export interface ChartSkeletonProps {
  /** Must match the chart's real height so nothing shifts when it loads. */
  height?: number | string;
  className?: string;
  label?: string;
}

export function ChartSkeleton({
  height = 280,
  className,
  label = 'Cargando gráfico…',
}: ChartSkeletonProps) {
  return (
    <div
      role="status"
      aria-label={label}
      data-slot="chart-skeleton"
      className={cn('flex w-full items-end gap-2', className)}
      style={{ height }}
    >
      {[48, 64, 40, 76, 58, 88, 70].map((size, index) => (
        <Skeleton
          key={index}
          className="flex-1 rounded-md"
          style={{ height: `${size}%` }}
        />
      ))}
    </div>
  );
}
