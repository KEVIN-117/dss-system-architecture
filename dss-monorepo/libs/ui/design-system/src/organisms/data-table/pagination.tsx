import { PaginationBar } from '../../molecules/feedback';
import type { PageSizeAdjustment } from './state';

interface Props {
  pageIndex: number;
  pageSize: number;
  total: number;
  /** Rows before filtering (client mode). */
  unfilteredTotal?: number;
  pageSizeOptions: number[];
  pageSizeMode?: 'options' | 'free';
  maxPageSize?: number;
  pageSizeSuggestions?: number[];
  pageSizeAdjusted?: PageSizeAdjustment | null;
  disabled?: boolean;
  onPageChange: (pageIndex: number) => void;
  onPageSizeChange: (pageSize: number) => void;
}

export function DataTablePagination({
  pageIndex,
  pageSize,
  total,
  unfilteredTotal,
  pageSizeOptions,
  pageSizeMode,
  maxPageSize,
  pageSizeSuggestions,
  pageSizeAdjusted,
  disabled,
  onPageChange,
  onPageSizeChange,
}: Props) {
  return (
    <PaginationBar
      numbered
      className="border-t border-border px-3.5 py-3"
      page={pageIndex}
      pageSize={pageSize}
      total={total}
      unfilteredTotal={unfilteredTotal}
      pageSizeOptions={pageSizeOptions}
      pageSizeMode={pageSizeMode}
      maxPageSize={maxPageSize}
      pageSizeSuggestions={pageSizeSuggestions}
      pageSizeAdjusted={pageSizeAdjusted}
      onPageSizeChange={onPageSizeChange}
      onPageChange={onPageChange}
      disabled={disabled}
    />
  );
}
