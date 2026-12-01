import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MATERIA_AXIS,
  PERIOD_AXIS,
  YEAR_AXIS,
  periodsOf,
  queryCube,
  timeFilters,
  type Member,
} from './rendimiento-data';

const M = 'Rendimiento académico' as const;
const member = (uniqueName: string, caption: string): Member => ({ name: caption, caption, uniqueName });
const g2024 = member('[Periodo].[Gestión y periodo].[2024]', '2024');
const g2025 = member('[Periodo].[Gestión y periodo].[2025]', '2025');
const p = (year: string, n: number) =>
  member(`[Periodo].[Gestión y periodo].[${year}].[Periodo ${n}]`, `Periodo ${n}`);

describe('periods and time filters (OLAP-107)', () => {
  it('keeps only the Periodo members that live under the selected gestión', () => {
    const all = [p('2025', 2), p('2024', 2), p('2024', 1), p('2025', 1)];
    expect(periodsOf(all, g2024).map((m) => m.uniqueName)).toEqual([
      '[Periodo].[Gestión y periodo].[2024].[Periodo 1]',
      '[Periodo].[Gestión y periodo].[2024].[Periodo 2]',
    ]);
    expect(periodsOf(all, undefined)).toEqual([]);
    expect(periodsOf(all, member('[Periodo].[Gestión y periodo].[202]', '202'))).toEqual([]);
  });

  it('filters by gestión, or by periodo alone (it already implies its gestión)', () => {
    expect(timeFilters(M)).toEqual([]);
    expect(timeFilters(M, g2024)).toEqual([{ ...YEAR_AXIS[M], op: 'IN', members: [g2024.uniqueName] }]);
    expect(timeFilters(M, g2024, p('2024', 2))).toEqual([
      { ...PERIOD_AXIS, op: 'IN', members: [p('2024', 2).uniqueName] },
    ]);
  });
});

describe('queryCube filters and order', () => {
  const calls: { query: string; variables: Record<string, unknown> }[] = [];

  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_BFF_URL', 'http://bff.test');
    calls.length = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: { body: string }) => {
        const body = JSON.parse(init.body) as { query: string; variables: Record<string, unknown> };
        calls.push(body);
        const data = body.query.includes('RendimientoCubes')
          ? { olapCubes: [{ cubeId: 'uatf-dw/UATF_DW/UATF_DW/Rendimiento académico', cubeName: M, connectionName: 'uatf-dw', catalog: 'UATF_DW', schema: 'UATF_DW' }] }
          : { analyticQuery: { data: [{ Materia: 'Cálculo I' }] } };
        return { ok: true, status: 200, json: async () => ({ data }) };
      }),
    );
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  const lastInput = () => calls.at(-1)?.variables.input as Record<string, unknown>;

  it('still accepts a gestión member (the other panels)', async () => {
    await queryCube(M, ['Materias reprobadas'], [MATERIA_AXIS], g2025);
    expect(lastInput().filters).toEqual([{ ...YEAR_AXIS[M], op: 'IN', members: [g2025.uniqueName] }]);
  });

  it('sends the periodo filter and ranks by the given measure, capped at 500', async () => {
    await queryCube(M, ['Materias reprobadas'], [MATERIA_AXIS], timeFilters(M, g2024, p('2024', 1)), 'Porcentaje de materias aprobadas');
    expect(lastInput()).toMatchObject({
      rows: [MATERIA_AXIS],
      filters: [{ dimension: 'Periodo', hierarchy: 'Gestión y periodo', level: 'Periodo', op: 'IN', members: [p('2024', 1).uniqueName] }],
      order: [{ by: 'Porcentaje de materias aprobadas', direction: 'DESC' }],
      limit: 500,
    });
  });

  it('ranks ascending when asked (subject ranking, worst first)', async () => {
    await queryCube(M, ['Materias reprobadas'], [MATERIA_AXIS], g2025, 'Porcentaje de materias aprobadas', 'ASC');
    expect(lastInput().order).toEqual([{ by: 'Porcentaje de materias aprobadas', direction: 'ASC' }]);
  });
});
