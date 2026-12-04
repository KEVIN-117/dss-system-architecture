'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AcademicBarChart, TrendLineChart } from '@dss-monorepo/charts';
import {
  Button,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Loader,
} from '@dss-monorepo/design-system';
import {
  ReportTable,
  numberColumn,
  textColumn,
  type ReportColumn,
} from './report-table';

type JsonRecord = Record<string, unknown>;
type Axis = { dimension: string; hierarchy: string; level: string };
type Cube = { cubeId: string; cubeName: string };

const CUBES_QUERY = `query DirectorAnalyticsCubes { olapCubes { cubeId cubeName } }`;
const VIEWER_QUERY = `query DirectorAnalyticsViewer { viewer { academicScope { kind facultyIds careerIds } } }`;
const SCHEMA_QUERY = `query DirectorAnalyticsSchema($cubeId: ID!) { olapCubeSchema(cubeId: $cubeId) }`;
const ANALYTIC_QUERY = `query DirectorAnalyticsReport($input: AnalyticQueryInput!) { analyticQuery(input: $input) { data } }`;
const SECTION_CLASS =
  'min-w-0 overflow-hidden rounded-xl border border-border bg-card';

const BREAKDOWN_OPTIONS = [
  {
    id: 'gender',
    label: 'Sexo',
    dimension: 'Sexo del postulante',
    hierarchy: 'Sexo',
    level: 'Sexo',
  },
  {
    id: 'career',
    label: 'Carrera',
    dimension: 'Programa',
    hierarchy: 'Facultad y carrera',
    level: 'Carrera',
  },
  {
    id: 'faculty',
    label: 'Facultad',
    dimension: 'Programa',
    hierarchy: 'Facultad y carrera',
    level: 'Facultad',
  },
  {
    id: 'campus',
    label: 'Sede',
    dimension: 'Sede',
    hierarchy: 'Sede y carrera',
    level: 'Sede',
  },
  {
    id: 'schoolType',
    label: 'Tipo de colegio',
    dimension: 'Tipo de colegio del postulante',
    hierarchy: 'Tipo de colegio',
    level: 'Tipo de colegio',
  },
  {
    id: 'origin',
    label: 'Procedencia educativa',
    dimension: 'Procedencia educativa',
    hierarchy: 'Ámbito y departamento',
    level: 'Ámbito',
  },
  {
    id: 'admissionMode',
    label: 'Modalidad de ingreso',
    dimension: 'Modalidad de admisión',
    hierarchy: 'Grupo y modalidad',
    level: 'Grupo de modalidad',
  },
] as const;

const RETENTION_METRICS = [
  'Estudiantes evaluados',
  'Permanecen',
  'Desertan',
] as const;
const PERFORMANCE_METRICS = [
  'Inscripciones en materias',
  'Inscripciones con resultado',
  'Materias aprobadas',
  'Materias reprobadas',
  'Inscripciones repetidas',
  'Inscripciones abandonadas',
  'Nota promedio',
] as const;

function record(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalize(value: string): string {
  return value.toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

function namedItems(value: unknown): JsonRecord[] {
  return record(value) ? Object.values(value).filter(record) : [];
}

function findNamed(value: unknown, name: string): JsonRecord | undefined {
  return namedItems(value).find(
    (item) =>
      typeof item.name === 'string' && normalize(item.name) === normalize(name),
  );
}

function findAxis(
  schema: unknown,
  dimensionName: string,
  hierarchyName: string,
  levelName: string,
): Axis | null {
  if (!record(schema) || !record(schema.dimensions)) return null;
  const dimension = findNamed(schema.dimensions, dimensionName);
  const hierarchy =
    dimension && findNamed(dimension.hierarchies, hierarchyName);
  const level = hierarchy && findNamed(hierarchy.levels, levelName);
  if (
    typeof dimension?.name !== 'string' ||
    typeof hierarchy?.name !== 'string' ||
    typeof level?.name !== 'string'
  )
    return null;
  return {
    dimension: dimension.name,
    hierarchy: hierarchy.name,
    level: level.name,
  };
}

function findMeasure(schema: unknown, measureName: string): string | null {
  if (!record(schema)) return null;
  const measure = findNamed(schema.measures, measureName);
  return typeof measure?.name === 'string' ? measure.name : null;
}

function readCell(row: JsonRecord, target: string): unknown {
  const suffix = normalize(target);
  const entry = Object.entries(row).find(
    ([key]) => normalize(key) === suffix || normalize(key).endsWith(suffix),
  );
  const value = entry?.[1];
  return record(value) && 'value' in value ? value.value : value;
}

function asText(value: unknown): string {
  if (typeof value === 'string' || typeof value === 'number')
    return String(value);
  if (record(value)) {
    for (const key of ['caption', 'name', 'value']) {
      if (typeof value[key] === 'string' || typeof value[key] === 'number')
        return String(value[key]);
    }
  }
  return 'Sin dato';
}

function asNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

async function request<T>(query: string, variables?: JsonRecord): Promise<T> {
  const baseUrl = process.env.NEXT_PUBLIC_BFF_URL?.replace(/\/$/, '');
  if (!baseUrl)
    throw new Error('El portal no tiene configurada la URL del BFF.');
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/api/graphql`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      cache: 'no-store',
      body: JSON.stringify({ query, variables }),
    });
  } catch {
    throw new Error(
      'No se pudo conectar con el BFF. Verifica la conexión e inténtalo nuevamente.',
    );
  }
  const payload = (await response.json().catch(() => null)) as {
    data?: T;
    errors?: Array<{ message?: string; extensions?: { code?: string } }>;
  } | null;
  if (!response.ok || payload?.errors?.length) {
    const error = payload?.errors?.[0];
    const code = error?.extensions?.code;
    if (response.status === 401 || code === 'UNAUTHENTICATED')
      throw new Error('La sesión expiró. Inicia sesión nuevamente.');
    if (response.status === 403 || code === 'FORBIDDEN')
      throw new Error(
        'Tu rol no tiene permiso para consultar estos indicadores.',
      );
    if (code === 'ACADEMIC_CONTEXT_REQUIRED')
      throw new Error(
        'El servicio de autenticación no tiene un contexto académico asignado a esta cuenta.',
      );
    throw new Error(
      error?.message ?? 'No se pudieron consultar los cubos OLAP.',
    );
  }
  if (!payload?.data) throw new Error('El BFF devolvió una respuesta vacía.');
  return payload.data;
}

async function queryCube(
  cubeId: string,
  measures: string[],
  rows: Axis[],
): Promise<JsonRecord[]> {
  const result = await request<{ analyticQuery: { data: unknown } }>(
    ANALYTIC_QUERY,
    {
      input: {
        cubeId,
        measures: measures.map((name) => ({ name })),
        rows,
        limit: 500,
      },
    },
  );
  return Array.isArray(result.analyticQuery?.data)
    ? result.analyticQuery.data.filter(record)
    : [];
}

function formatCount(value: number | null): string {
  return value === null
    ? '—'
    : new Intl.NumberFormat('es-BO', { maximumFractionDigits: 0 }).format(
        value,
      );
}

function formatGrade(value: number | null): string {
  return value === null
    ? '—'
    : new Intl.NumberFormat('es-BO', { maximumFractionDigits: 2 }).format(
        value,
      );
}

/** `part / whole` as a percentage; `null` when either is masked or the whole is empty. */
function percentOf(part: number | null, whole: number | null): number | null {
  return whole && part !== null ? (part / whole) * 100 : null;
}

type PerformanceRow = {
  id: string;
  year: string;
  career: string;
  attempts: number | null;
  graded: number | null;
  passed: number | null;
  failed: number | null;
  repeated: number | null;
  abandoned: number | null;
  averageGrade: number | null;
};

type RetentionRow = {
  id: string;
  year: string;
  career: string;
  evaluable: number | null;
  retained: number | null;
  dropouts: number | null;
  dropoutRate: number | null;
};

type AdmissionRow = {
  id: string;
  year: string;
  applicants: number | null;
  admitted: number | null;
  known: number | null;
  applications: number | null;
  rate: number | null;
  applicantsGrowth: number | null;
  admittedGrowth: number | null;
};

type BreakdownRow = {
  id: string;
  year: string;
  category: string;
  applicants: number | null;
  admitted: number | null;
  applications: number | null;
  rate: number | null;
};

function performanceColumns(
  view: 'overview' | 'regularity' | 'distribution',
): ReportColumn<PerformanceRow>[] {
  const base = [
    textColumn<PerformanceRow>('year', 'Gestión', (r) => r.year),
    textColumn<PerformanceRow>('career', 'Carrera', (r) => r.career, {
      mobile: 'title',
    }),
    numberColumn<PerformanceRow>(
      'attempts',
      'Inscripciones',
      (r) => r.attempts,
      formatCount,
    ),
  ];
  if (view === 'regularity') {
    return [
      ...base,
      numberColumn<PerformanceRow>(
        'repeated',
        'Repeticiones',
        (r) => r.repeated,
        formatCount,
      ),
      numberColumn<PerformanceRow>(
        'repeatedRate',
        'Tasa de repetición',
        (r) => percentOf(r.repeated, r.attempts),
        formatPercent,
        { percent: true },
      ),
      numberColumn<PerformanceRow>(
        'abandoned',
        'Abandonos',
        (r) => r.abandoned,
        formatCount,
      ),
      numberColumn<PerformanceRow>(
        'abandonedRate',
        'Tasa de abandono',
        (r) => percentOf(r.abandoned, r.attempts),
        formatPercent,
        { percent: true },
      ),
    ];
  }
  return [
    ...base,
    numberColumn<PerformanceRow>(
      'graded',
      'Inscripciones con resultado',
      (r) => r.graded,
      formatCount,
    ),
    numberColumn<PerformanceRow>(
      'averageGrade',
      'Promedio final',
      (r) => r.averageGrade,
      formatGrade,
    ),
    numberColumn<PerformanceRow>(
      'passed',
      'Aprobados',
      (r) => r.passed,
      formatCount,
    ),
    numberColumn<PerformanceRow>(
      'failed',
      'Reprobados',
      (r) => r.failed,
      formatCount,
    ),
    numberColumn<PerformanceRow>(
      'failedRate',
      'Tasa de reprobación',
      (r) => percentOf(r.failed, r.graded),
      formatPercent,
      { percent: true },
    ),
  ];
}

const ADMISSION_COLUMNS: ReportColumn<AdmissionRow>[] = [
  textColumn<AdmissionRow>('year', 'Gestión', (r) => r.year, {
    mobile: 'title',
  }),
  numberColumn<AdmissionRow>(
    'applicants',
    'Postulaciones',
    (r) => r.applicants,
    formatCount,
  ),
  numberColumn<AdmissionRow>(
    'admitted',
    'Admitidos identificados',
    (r) => r.admitted,
    formatCount,
  ),
  numberColumn<AdmissionRow>(
    'applications',
    'Solicitudes',
    (r) => r.applications,
    formatCount,
  ),
  numberColumn<AdmissionRow>(
    'known',
    'Resultados conocidos',
    (r) => r.known,
    formatCount,
  ),
  numberColumn<AdmissionRow>(
    'rate',
    'Tasa de admisión',
    (r) => r.rate,
    formatPercent,
    { percent: true },
  ),
  numberColumn<AdmissionRow>(
    'applicantsGrowth',
    'Variación de postulaciones',
    (r) => r.applicantsGrowth,
    formatPercent,
    { percent: true },
  ),
  numberColumn<AdmissionRow>(
    'admittedGrowth',
    'Variación admitidos',
    (r) => r.admittedGrowth,
    formatPercent,
    { percent: true },
  ),
];

function breakdownColumns(categoryLabel: string): ReportColumn<BreakdownRow>[] {
  return [
    textColumn<BreakdownRow>('year', 'Gestión', (r) => r.year),
    textColumn<BreakdownRow>('category', categoryLabel, (r) => r.category, {
      mobile: 'title',
    }),
    numberColumn<BreakdownRow>(
      'applicants',
      'Postulaciones',
      (r) => r.applicants,
      formatCount,
    ),
    numberColumn<BreakdownRow>(
      'admitted',
      'Admitidos identificados',
      (r) => r.admitted,
      formatCount,
    ),
    numberColumn<BreakdownRow>(
      'applications',
      'Solicitudes',
      (r) => r.applications,
      formatCount,
    ),
    numberColumn<BreakdownRow>(
      'rate',
      'Tasa de admisión',
      (r) => r.rate,
      formatPercent,
      { percent: true },
    ),
  ];
}

const RETENTION_COLUMNS: ReportColumn<RetentionRow>[] = [
  textColumn<RetentionRow>('year', 'Gestión', (r) => r.year),
  textColumn<RetentionRow>('career', 'Carrera', (r) => r.career, {
    mobile: 'title',
  }),
  numberColumn<RetentionRow>(
    'evaluable',
    'Casos evaluables',
    (r) => r.evaluable,
    formatCount,
  ),
  numberColumn<RetentionRow>(
    'retained',
    'Estudiantes retenidos',
    (r) => r.retained,
    formatCount,
  ),
  numberColumn<RetentionRow>(
    'dropouts',
    'Deserciones observadas',
    (r) => r.dropouts,
    formatCount,
  ),
  numberColumn<RetentionRow>(
    'dropoutRate',
    'Tasa observada de deserción',
    (r) => r.dropoutRate,
    formatPercent,
    { percent: true },
  ),
];

export function AcademicReports({
  section,
  scope,
  view = 'overview',
}: {
  section: 'performance' | 'admission' | 'retention';
  scope: 'career' | 'faculty' | 'global';
  view?: 'overview' | 'regularity' | 'distribution';
}) {
  const [performanceCube, setPerformanceCube] = useState<Cube | null>(null);
  const [admissionCube, setAdmissionCube] = useState<Cube | null>(null);
  const [retentionCube, setRetentionCube] = useState<Cube | null>(null);
  const [yearAxis, setYearAxis] = useState<Axis | null>(null);
  const [performanceCareerAxis, setPerformanceCareerAxis] =
    useState<Axis | null>(null);
  const [retentionCareerAxis, setRetentionCareerAxis] = useState<Axis | null>(
    null,
  );
  const [admissionMeasures, setAdmissionMeasures] = useState<string[]>([]);
  const [retentionMeasures, setRetentionMeasures] = useState<string[]>([]);
  const [performanceMeasures, setPerformanceMeasures] = useState<string[]>([]);
  const [performanceRows, setPerformanceRows] = useState<JsonRecord[]>([]);
  const [admissionRows, setAdmissionRows] = useState<JsonRecord[]>([]);
  const [retentionRows, setRetentionRows] = useState<JsonRecord[]>([]);
  const [breakdownAxis, setBreakdownAxis] = useState<Axis | null>(null);
  const [breakdownRows, setBreakdownRows] = useState<JsonRecord[]>([]);
  const [breakdownId, setBreakdownId] =
    useState<(typeof BREAKDOWN_OPTIONS)[number]['id']>('gender');
  const [loading, setLoading] = useState(true);
  const [breakdownLoading, setBreakdownLoading] = useState(false);
  const [error, setError] = useState('');

  const loadBase = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const viewer = await request<{
        viewer: {
          academicScope: {
            kind: string;
            careerIds: string[];
            facultyIds?: string[];
          };
        };
      }>(VIEWER_QUERY);
      if (
        viewer.viewer?.academicScope?.kind !== scope ||
        (scope === 'career' && !viewer.viewer.academicScope.careerIds.length) ||
        (scope === 'faculty' && !viewer.viewer.academicScope.facultyIds?.length)
      ) {
        throw new Error(
          'El contexto académico autorizado no está disponible para esta cuenta.',
        );
      }
      const { olapCubes } = await request<{ olapCubes: Cube[] }>(CUBES_QUERY);
      const cubeName =
        section === 'admission'
          ? 'Admisión'
          : section === 'retention'
            ? 'Permanencia y deserción'
            : 'Rendimiento académico';
      const cube = (olapCubes ?? []).find(
        (item) => normalize(item.cubeName) === normalize(cubeName),
      );
      if (!cube)
        throw new Error(
          'El cubo ' + cubeName + ' no está disponible para tu cuenta.',
        );
      const { olapCubeSchema: schema } = await request<{
        olapCubeSchema: unknown;
      }>(SCHEMA_QUERY, { cubeId: cube.cubeId });
      const year = findAxis(
        schema,
        'Periodo',
        'Gestión y periodo',
        'Gestión',
      );
      const career =
        section === 'admission'
          ? null
          : findAxis(schema, 'Programa', 'Facultad y carrera', 'Carrera');
      const requested =
        section === 'admission'
          ? [
              'Postulaciones',
              'Admitidos',
              'Postulaciones con resultado',
              'Postulaciones',
            ]
          : section === 'retention'
            ? RETENTION_METRICS
            : PERFORMANCE_METRICS;
      const names = requested.map((name) => findMeasure(schema, name));
      if (
        !year ||
        (section !== 'admission' && !career) ||
        names.some((name) => !name)
      )
        throw new Error(
          'El cubo no incluye las dimensiones y medidas requeridas por este reporte.',
        );
      setYearAxis(year);
      const measures = names as string[];
      if (section === 'admission') {
        const axis = findAxis(
          schema,
          BREAKDOWN_OPTIONS[0].dimension,
          BREAKDOWN_OPTIONS[0].hierarchy,
          BREAKDOWN_OPTIONS[0].level,
        );
        const [years, breakdown] = await Promise.all([
          view === 'distribution'
            ? Promise.resolve([])
            : queryCube(cube.cubeId, measures, [year]),
          view === 'distribution' && axis
            ? queryCube(cube.cubeId, measures, [year, axis])
            : Promise.resolve([]),
        ]);
        setAdmissionCube(cube);
        setAdmissionMeasures(measures);
        setYearAxis(year);
        setAdmissionRows(years);
        setBreakdownAxis(axis);
        setBreakdownRows(breakdown);
      } else if (section === 'performance') {
        if (!career) throw new Error('No se encontró el ámbito de carrera.');
        const rows = await queryCube(cube.cubeId, measures, [year, career]);
        setPerformanceCube(cube);
        setPerformanceCareerAxis(career);
        setPerformanceMeasures(measures);
        setPerformanceRows(rows);
      } else {
        if (!career) throw new Error('No se encontró el ámbito de carrera.');
        const rows = await queryCube(cube.cubeId, measures, [year, career]);
        setRetentionCube(cube);
        setRetentionCareerAxis(career);
        setRetentionMeasures(measures);
        setRetentionRows(rows);
      }
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'No se pudieron cargar los indicadores.',
      );
    } finally {
      setLoading(false);
    }
  }, [scope, section, view]);

  useEffect(() => {
    void loadBase();
  }, [loadBase]);

  const loadBreakdown = useCallback(
    async (id: string) => {
      if (!admissionCube) return;
      const option = BREAKDOWN_OPTIONS.find((item) => item.id === id);
      if (!option) return;
      setBreakdownLoading(true);
      setError('');
      try {
        const schemaResult = await request<{ olapCubeSchema: unknown }>(
          SCHEMA_QUERY,
          { cubeId: admissionCube.cubeId },
        );
        const axis = findAxis(
          schemaResult.olapCubeSchema,
          option.dimension,
          option.hierarchy,
          option.level,
        );
        if (!axis)
          throw new Error(`El cubo no publica la dimensión “${option.label}”.`);
        if (!yearAxis)
          throw new Error('No se encontró la dimensión de gestión.');
        const rows = await queryCube(admissionCube.cubeId, admissionMeasures, [
          yearAxis,
          axis,
        ]);
        setBreakdownId(option.id);
        setBreakdownAxis(axis);
        setBreakdownRows(rows);
      } catch (reason) {
        setError(
          reason instanceof Error
            ? reason.message
            : 'No se pudo cargar el desglose.',
        );
      } finally {
        setBreakdownLoading(false);
      }
    },
    [admissionCube, admissionMeasures, yearAxis],
  );

  const admissionTableRows = useMemo(
    () =>
      admissionRows
        .map((row) => ({
          year: asText(readCell(row, yearAxis?.level ?? 'Gestión')),
          applicants: asNumber(
            readCell(row, admissionMeasures[0] ?? 'Postulaciones'),
          ),
          admitted: asNumber(
            readCell(row, admissionMeasures[1] ?? 'Admitidos'),
          ),
          known: asNumber(
            readCell(row, admissionMeasures[2] ?? 'Postulaciones con resultado'),
          ),
          applications: asNumber(
            readCell(row, admissionMeasures[3] ?? 'Postulaciones'),
          ),
        }))
        .sort((a, b) =>
          a.year.localeCompare(b.year, undefined, { numeric: true }),
        ),
    [admissionRows, admissionMeasures, yearAxis],
  );
  const admissionDisplayRows = useMemo<AdmissionRow[]>(
    () =>
      admissionTableRows.map((row, index) => {
        const previous = admissionTableRows[index - 1];
        const growth = (
          current: number | null,
          before: number | null | undefined,
        ) =>
          before && current !== null ? ((current - before) / before) * 100 : null;
        return {
          ...row,
          id: `${index}-${row.year}`,
          rate: percentOf(row.admitted, row.known),
          applicantsGrowth: growth(row.applicants, previous?.applicants),
          admittedGrowth: growth(row.admitted, previous?.admitted),
        };
      }),
    [admissionTableRows],
  );

  const performanceTableRows = performanceRows
    .map((row) => {
      const attempts = asNumber(
        readCell(row, performanceMeasures[0] ?? 'Inscripciones en materias'),
      );
      const graded = asNumber(
        readCell(row, performanceMeasures[1] ?? 'Inscripciones con resultado'),
      );
      const passed = asNumber(
        readCell(row, performanceMeasures[2] ?? 'Materias aprobadas'),
      );
      const failed = asNumber(
        readCell(row, performanceMeasures[3] ?? 'Materias reprobadas'),
      );
      const repeated = asNumber(
        readCell(row, performanceMeasures[4] ?? 'Inscripciones repetidas'),
      );
      const abandoned = asNumber(
        readCell(row, performanceMeasures[5] ?? 'Inscripciones abandonadas'),
      );
      const averageGrade = asNumber(
        readCell(row, performanceMeasures[6] ?? 'Nota promedio'),
      );
      return {
        year: asText(readCell(row, yearAxis?.level ?? 'Gestión')),
        career: asText(readCell(row, performanceCareerAxis?.level ?? 'Career')),
        attempts,
        graded,
        passed,
        failed,
        repeated,
        abandoned,
        averageGrade,
      };
    })
    .sort(
      (a, b) =>
        a.year.localeCompare(b.year, undefined, { numeric: true }) ||
        a.career.localeCompare(b.career),
    )
    .map((row, index): PerformanceRow => ({ ...row, id: `${index}` }));

  const retentionTableRows = retentionRows
    .map((row) => {
      const year = asText(readCell(row, yearAxis?.level ?? 'Gestión'));
      const evaluable = asNumber(
        readCell(row, retentionMeasures[0] ?? RETENTION_METRICS[0]),
      );
      const retained = asNumber(
        readCell(row, retentionMeasures[1] ?? RETENTION_METRICS[1]),
      );
      const dropouts = asNumber(
        readCell(row, retentionMeasures[2] ?? RETENTION_METRICS[2]),
      );
      return {
        year,
        career: asText(readCell(row, retentionCareerAxis?.level ?? 'Career')),
        evaluable,
        retained,
        dropouts,
        dropoutRate:
          evaluable && dropouts !== null ? (dropouts / evaluable) * 100 : null,
      };
    })
    .sort(
      (a, b) =>
        a.year.localeCompare(b.year, undefined, { numeric: true }) ||
        a.career.localeCompare(b.career),
    )
    .map((row, index): RetentionRow => ({ ...row, id: `${index}` }));
  const admissionVolumeSeries = admissionTableRows.flatMap((row) =>
    row.applicants === null ? [] : [{ label: row.year, value: row.applicants }],
  );
  const admissionRateSeries = admissionTableRows.flatMap((row) =>
    row.known && row.admitted !== null
      ? [{ label: row.year, value: (row.admitted / row.known) * 100 }]
      : [],
  );
  const dropoutRateSeries = retentionTableRows.flatMap((row) =>
    row.dropoutRate === null
      ? []
      : [{ label: `${row.year} · ${row.career}`, value: row.dropoutRate }],
  );

  const breakdownOption = BREAKDOWN_OPTIONS.find(
    (option) => option.id === breakdownId,
  );
  const breakdownTableRows = breakdownRows.map((row, index): BreakdownRow => {
    const admitted = asNumber(
      readCell(row, admissionMeasures[1] ?? 'Admitidos'),
    );
    const known = asNumber(
      readCell(row, admissionMeasures[2] ?? 'Postulaciones con resultado'),
    );
    return {
      id: `${index}`,
      year: asText(readCell(row, yearAxis?.level ?? 'Gestión')),
      category: asText(readCell(row, breakdownAxis?.level ?? '')),
      applicants: asNumber(
        readCell(row, admissionMeasures[0] ?? 'Postulaciones'),
      ),
      admitted,
      applications: asNumber(
        readCell(row, admissionMeasures[3] ?? 'Postulaciones'),
      ),
      rate: percentOf(admitted, known),
    };
  });
  const performanceTableColumns = performanceColumns(view);
  const breakdownTableColumns = breakdownColumns(
    breakdownOption?.label ?? 'Categoría',
  );

  return (
    <div className="space-y-6">
      {section === 'performance' && (
        <section
          aria-labelledby="director-performance-detail-title"
          aria-busy={loading}
          className={SECTION_CLASS}
        >
          <CardHeader className="px-6 pb-1 pt-6 sm:px-8 sm:pt-8">
            <CardTitle id="director-performance-detail-title">
              {view === 'regularity'
                ? 'Regularidad y continuidad académica'
                : 'Rendimiento y resultados por gestión'}
            </CardTitle>
            <CardDescription>
              {view === 'regularity'
                ? 'Repetición y abandono se cuentan por inscripción en materias; no representan estudiantes únicos.'
                : 'Promedios, aprobación y reprobación por gestión en el ámbito académico autorizado.'}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6 px-6 pb-6 pt-5 sm:px-8 sm:pb-8">
            {loading ? (
              <Loader
                text="Cargando el cubo de rendimiento…"
                fullScreen={false}
                className="rounded-lg"
              />
            ) : performanceCube ? (
              <ReportTable
                caption={
                  view === 'regularity'
                    ? 'Repetición y abandono por gestión académica'
                    : 'Rendimiento académico por gestión'
                }
                columns={performanceTableColumns}
                rows={performanceTableRows}
                filename={
                  view === 'regularity'
                    ? 'repeticion-y-abandono-por-gestion'
                    : 'rendimiento-por-gestion'
                }
                empty="No hay inscripciones en materias para las gestiones del contexto asignado."
              />
            ) : null}
          </CardContent>
        </section>
      )}

      {section === 'admission' && (
        <section
          aria-labelledby="director-admission-title"
          aria-busy={loading || breakdownLoading}
          className={SECTION_CLASS}
        >
          <CardHeader className="px-6 pb-1 pt-6 sm:px-8 sm:pt-8">
            <CardTitle id="director-admission-title">
              {view === 'distribution'
                ? 'Distribución de postulaciones'
                : 'Admisión estudiantil'}
            </CardTitle>
            <CardDescription>
              {view === 'distribution'
                ? 'Compara postulaciones y admitidos por gestión, sexo, carrera, sede, procedencia y modalidad de ingreso.'
                : 'Personas identificadas, solicitudes y resultados por gestión. La tasa usa resultados conocidos y la variación compara con la gestión anterior disponible.'}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-8 px-6 pb-6 pt-5 sm:px-8 sm:pb-8">
            {loading ? (
              <Loader
                text="Cargando el cubo de admisión…"
                fullScreen={false}
                className="rounded-lg"
              />
            ) : (
              admissionCube && (
                <>
                  {view !== 'distribution' && (
                    <section
                      aria-labelledby="admission-trends-title"
                      className="space-y-5"
                    >
                      <div className="space-y-1">
                        <h3
                          id="admission-trends-title"
                          className="text-lg font-semibold"
                        >
                          Evolución de postulaciones y admisión
                        </h3>
                        <p className="text-sm leading-6 text-muted-foreground">
                          Volumen de postulaciones y proporción de resultados de
                          ingreso conocidos por gestión.
                        </p>
                      </div>
                      <div className="grid gap-4 xl:grid-cols-2">
                        <div className="min-w-0 rounded-lg border border-border bg-background/30 p-4 sm:p-5">
                          <AcademicBarChart
                            data={admissionVolumeSeries}
                            title="Postulaciones por gestión"
                            ariaLabel={`Postulaciones por gestión. ${admissionVolumeSeries.length} gestiones.`}
                            loading={loading}
                            emptyMessage="No hay registros identificados para graficar."
                            height={280}
                          />
                        </div>
                        <div className="min-w-0 rounded-lg border border-border bg-background/30 p-4 sm:p-5">
                          <TrendLineChart
                            data={admissionRateSeries}
                            title="Tasa de admisión observada"
                            ariaLabel={`Tasa de admisión por gestión sobre resultados conocidos. ${admissionRateSeries.length} gestiones.`}
                            loading={loading}
                            emptyMessage="No hay resultados conocidos para calcular la tasa."
                            height={280}
                          />
                        </div>
                      </div>
                      <ReportTable
                        caption="Postulaciones y admitidos por gestión académica"
                        columns={ADMISSION_COLUMNS}
                        rows={admissionDisplayRows}
                        filename="postulaciones-y-admitidos-por-gestion"
                        empty="No hay postulaciones con datos para el contexto asignado."
                      />
                    </section>
                  )}
                  {view === 'distribution' && (
                    <section
                      aria-labelledby="admission-distribution-title"
                      className="space-y-5"
                    >
                      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                        <div>
                          <h3
                            id="admission-distribution-title"
                            className="text-lg font-semibold text-foreground"
                          >
                            Desglose por característica académica
                          </h3>
                          <p className="max-w-3xl text-sm leading-6 text-muted-foreground">
                            Consulta un desglose agregado por año. Las celdas
                            pequeñas se ocultan según la política de privacidad
                            OLAP.
                          </p>
                        </div>
                        <label className="grid gap-1 text-sm font-medium text-foreground">
                          Agrupar por
                          <select
                            className="min-h-10 rounded-md border border-input bg-background px-3"
                            value={breakdownId}
                            disabled={breakdownLoading}
                            onChange={(event) =>
                              void loadBreakdown(event.target.value)
                            }
                          >
                            {BREAKDOWN_OPTIONS.map((option) => (
                              <option key={option.id} value={option.id}>
                                {option.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <ReportTable
                        caption={`Postulaciones y admitidos por gestión y ${breakdownOption?.label.toLocaleLowerCase() ?? 'categoría'}`}
                        columns={breakdownTableColumns}
                        rows={breakdownTableRows}
                        filename={`postulaciones-por-gestion-y-${breakdownId}`}
                        empty={
                          breakdownLoading
                            ? 'Cargando desglose…'
                            : 'No hay datos para este desglose en el contexto asignado.'
                        }
                      />
                    </section>
                  )}
                </>
              )
            )}
          </CardContent>
        </section>
      )}

      {section === 'retention' && (
        <section
          aria-labelledby="director-retention-title"
          aria-busy={loading}
          className={SECTION_CLASS}
        >
          <CardHeader className="px-6 pb-1 pt-6 sm:px-8 sm:pt-8">
            <CardTitle id="director-retention-title">
              Permanencia y deserción observada
            </CardTitle>
            <CardDescription>
              Los resultados se calculan únicamente sobre snapshots evaluables
              de periodos cerrados. Los casos no evaluables se excluyen de las
              tasas.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6 px-6 pb-6 pt-5 sm:px-8 sm:pb-8">
            {loading ? (
              <Loader
                text="Cargando el cubo de permanencia…"
                fullScreen={false}
                className="rounded-lg"
              />
            ) : (
              retentionCube && (
                <div className="space-y-4">
                  <div className="min-w-0 rounded-lg border border-border bg-background/30 p-4 sm:p-5">
                    <TrendLineChart
                      data={dropoutRateSeries}
                      title="Tasa observada de deserción"
                      ariaLabel={`Tasa observada de deserción por gestión cerrada. ${dropoutRateSeries.length} gestiones.`}
                      loading={loading}
                      emptyMessage="No hay cierres evaluables para graficar."
                      height={280}
                    />
                  </div>
                  <ReportTable
                    caption="Retención y deserción por gestión académica"
                    columns={RETENTION_COLUMNS}
                    rows={retentionTableRows}
                    filename="retencion-y-desercion-por-gestion"
                    empty="No hay cierres con snapshots evaluables para el contexto asignado."
                  />
                </div>
              )
            )}
          </CardContent>
        </section>
      )}

      {error && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <p className="text-sm text-foreground">{error}</p>
          <Button
            variant="outline"
            onClick={() =>
              void (admissionCube ? loadBreakdown(breakdownId) : loadBase())
            }
            disabled={loading || breakdownLoading}
          >
            Reintentar
          </Button>
        </div>
      )}
      <p className="text-xs leading-5 text-muted-foreground">
        Las cifras corresponden al ámbito académico autorizado para tu cuenta.
      </p>
    </div>
  );
}

function formatPercent(value: number | null): string {
  return value === null || !Number.isFinite(value)
    ? '—'
    : new Intl.NumberFormat('es-BO', {
        style: 'percent',
        maximumFractionDigits: 1,
      }).format(value / 100);
}
