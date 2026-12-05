import type { RendimientoView } from './rendimiento-views';

const slugify = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/**
 * Key under which a report table remembers its page size. Slugs repeat across report families
 * (matrícula and permanencia both have `procedencia`, `sedes`, ...) and a breakdown level label can
 * repeat inside one view (`Carrera` as the drill of two breakdowns), so the key combines the family
 * (the view's section), the slug and a stable table id instead of the visible label.
 */
export function reportStorageKey(
  view: Pick<RendimientoView, 'slug' | 'section'>,
  tableId: string,
): string {
  return `report:${slugify(view.section ?? 'rendimiento-academico')}:${view.slug}:${tableId}`;
}
