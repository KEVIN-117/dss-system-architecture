import { PaginationBar } from '../../molecules/feedback';

interface Props {
  pageIndex: number;
  pageSize: number;
  total: number;
  /** Rows before filtering (client mode). */
  unfilteredTotal?: number;
  pageSizeOptions: number[];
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
      onPageSizeChange={onPageSizeChange}
      onPageChange={onPageChange}
      disabled={disabled}
    />
  );
}
