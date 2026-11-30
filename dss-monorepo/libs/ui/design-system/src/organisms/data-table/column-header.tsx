import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { cn } from 'cn';

export type AriaSort = 'ascending' | 'descending' | 'none';

export function toAriaSort(direction: false | 'asc' | 'desc'): AriaSort {
  return direction === 'asc' ? 'ascending' : direction === 'desc' ? 'descending' : 'none';
}

export interface ColumnSortButtonProps {
  label: string;
  direction: false | 'asc' | 'desc';
  onToggle: () => void;
  align?: 'left' | 'right';
}

const ICONS = { asc: ArrowUp, desc: ArrowDown } as const;

/**
 * The sort control. Render it inside a `<th>` and set `aria-sort` on that
 * `th` with {@link toAriaSort}; the state lives on the cell, not the button.
 */
export function ColumnSortButton({
  label,
  direction,
  onToggle,
  align = 'left',
}: ColumnSortButtonProps) {
  const Icon = direction ? ICONS[direction] : ArrowUpDown;
  return (
    <button
      type="button"
      onClick={onToggle}
      className={cn(
        '-mx-1.5 inline-flex min-h-9 items-center gap-1.5 rounded-md px-1.5 text-xs font-semibold outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/60',
        direction && 'text-foreground',
        align === 'right' && 'flex-row-reverse',
      )}
    >
      {label}
      <Icon
        aria-hidden="true"
        className={cn('size-3.5 shrink-0', !direction && 'opacity-55')}
      />
    </button>
  );
}
