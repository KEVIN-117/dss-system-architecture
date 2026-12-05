import { describe, expect, it } from 'vitest';
import { ADMISION_VIEWS } from './admision-views';
import { MATRICULA_VIEWS } from './matricula-views';
import { PERMANENCIA_VIEWS } from './permanencia-views';
import { reportStorageKey } from './report-storage-key';
import { RENDIMIENTO_VIEWS } from './rendimiento-views';

describe('reportStorageKey', () => {
  it('differs between families that share a slug', () => {
    const matricula = MATRICULA_VIEWS.filter((view) => view.slug === 'sedes');
    const permanencia = PERMANENCIA_VIEWS.filter((view) => view.slug === 'sedes');
    expect(matricula).toHaveLength(1);
    expect(permanencia).toHaveLength(1);
    expect(reportStorageKey(matricula[0], 'sede:first')).not.toBe(
      reportStorageKey(permanencia[0], 'sede:first'),
    );
  });

  it('differs between tables of one view', () => {
    const [view] = MATRICULA_VIEWS;
    expect(reportStorageKey(view, 'trend')).not.toBe(reportStorageKey(view, 'sede:second'));
  });

  it('is unique for every table of every view of every family', () => {
    const keys = [
      ...RENDIMIENTO_VIEWS,
      ...MATRICULA_VIEWS,
      ...PERMANENCIA_VIEWS,
      ...ADMISION_VIEWS,
    ].flatMap((view) => {
      const breakdowns = [...(view.breakdowns ?? []), ...Object.values(view.scopedBreakdowns ?? {}).flat()];
      const ids = [...new Set(breakdowns.map((breakdown) => breakdown.id))];
      return ['trend', ...ids.flatMap((id) => [`${id}:first`, `${id}:second`])].map((tableId) =>
        reportStorageKey(view, tableId),
      );
    });
    expect(new Set(keys).size).toBe(keys.length);
  });
});
