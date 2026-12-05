export const integer = (value: number) => new Intl.NumberFormat('es-BO', { maximumFractionDigits: 0 }).format(value);

export const decimal = (value: number) =>
  new Intl.NumberFormat('es-BO', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value);

/** A fraction (0.123) as "12,3 %". */
export const percent = (value: number) =>
  `${new Intl.NumberFormat('es-BO', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value * 100)} %`;

/** A signed fraction as "+12,3 %". */
export const signedPercent = (value: number) => `${value > 0 ? '+' : ''}${percent(value)}`;

export const NO_VALUE = '—';

/** Shown under a faculty aggregate: bands are not additive. */
export const AGGREGATE_NOTE = 'Suma de las proyecciones de sus carreras; las bandas no se suman';
