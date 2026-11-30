import type { DataTableProps } from '@dss-monorepo/design-system';

/** A DataTable column definition, taken from the design system so the portal needs no TanStack dependency. */
export type TableColumn<T> = DataTableProps<T>['columns'][number];
