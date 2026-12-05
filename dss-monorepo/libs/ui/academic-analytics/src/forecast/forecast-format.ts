export const integer = (value: number) => new Intl.NumberFormat('es-BO', { maximumFractionDigits: 0 }).format(value);

export const decimal = (value: number) =>
  new Intl.NumberFormat('es-BO', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value);

/** A fraction (0.123) as "12,3 %". */
export const percent = (value: number) =>
  `${new Intl.NumberFormat('es-BO', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value * 100)} %`;

/** A signed fraction as "+12,3 %". */
export const signedPercent = (value: number) => `${value > 0 ? '+' : ''}${percent(value)}`;

export const NO_VALUE = '—';

/** Shown under a faculty aggregate: ``included`` of ``total`` careers enter the sum, and bands are not additive. */
export const aggregateNote = (included: number, total: number) =>
  included === total
    ? `Suma de las proyecciones de sus ${total} carreras; las bandas no se suman`
    : `Suma de las proyecciones de ${included} de ${total} carreras; las bandas no se suman`;
