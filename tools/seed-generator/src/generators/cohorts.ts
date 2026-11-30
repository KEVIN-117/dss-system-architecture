import type {
  EntityUatfDatos,
  EntityPostulante,
  EntityAlumno,
  EntityMatricula,
  EntityCajaTransaccion,
  EntityValorTransaccion,
  EntityProgramacion,
  EntityNotaPlanilla,
  EntityGraduado,
  WeightedItem,
} from '../types/index.js';
import { DemographicGenerator } from './demographics.js';
import { SchoolGenerator } from './schools.js';
import { AcademicGenerator, type PreparedCourse } from './academic.js';
import type { SimulationOptions } from '../config/simulation.js';
import { sampleWeighted, sampleUniform, randomInt, randomFloat, chance } from '../utils/discrete-cdf.js';
import { InstitutionalScenario, type YearFactors } from '../scenarios/institutional-trend.js';
import { SqlEmitter, writeAllSync } from '../db/sql-emitter.js';
import fs from 'node:fs';
import path from 'node:path';

/** PRNG determinista ligero (mulberry32), sembrado con un único sorteo de Faker por uso. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Cursado pendiente de asignar a un grupo: referencias a programación y acta. */
interface SectionEntry {
  pr: EntityProgramacion;
  nt: EntityNotaPlanilla;
}

export interface YearSummary {
  gestion: number;
  phase: YearFactors['phase'];
  demand_factor: number;
  postulantes: number;
  admitidos: number;
  matriculados: number;
  cursados: number;
  aprobados: number;
  reprobados: number;
  abandonos: number;
  desertores: number;
  titulados: number;
}

export interface SimulationResult {
  uatfDatos: EntityUatfDatos[];
  postulantes: EntityPostulante[];
  alumnos: EntityAlumno[];
  matriculas: EntityMatricula[];
  cajasTransacciones: EntityCajaTransaccion[];
  valoresTransacciones: EntityValorTransaccion[];
  programaciones: EntityProgramacion[];
  notasPlanilla: EntityNotaPlanilla[];
  graduados: EntityGraduado[];
  yearly: YearSummary[];
  /** Cantidad de cursados (programaciones = notas), también con spool a disco. */
  programacionesCount: number;
  notasCount: number;
  /** Si hubo spool, las filas de programaciones/notas viven en estos archivos (una fila VALUES por línea). */
  spool?: { programacionesFile: string; notasFile: string };
}

/** Opciones del simulador. `spoolDir` vuelca programaciones y notas a disco por periodo (ahorra memoria). */
export interface SimulatorOptions {
  spoolDir?: string;
}

interface StudentTracking {
  alumno: EntityAlumno;
  datos: EntityUatfDatos;
  idPrograma: string;
  currentLevel: number;
  approvedCourses: Set<number>;
  isDroppedOut: boolean;
  regime: 'S' | 'A';
  maxLevel: number;
  /** Habilidad académica latente ~N(0,1): enlaza ingreso, notas y deserción. */
  ability: number;
  /** Proporción de materias reprobadas en el último periodo cursado. */
  lastFailRatio: number;
  /** Materias reprobadas o bloqueadas por prerrequisito, a recursar. */
  pending: Set<number>;
  /** Intentos (cursados) por materia propia; el tope es 1 + nro_max_arrastres. */
  attempts: Map<number, number>;
  /** Materias de otras carreras ya cursadas (no se repiten). */
  crossTaken: Set<number>;
  idFacultad: number;
}

interface GradeResult {
  p1: number; p2: number; p3: number; p4: number;
  finalGrade: number; nota2da: number;
  /** Examen de mesa (NULL si no lo rindió). */
  notaMesa: number | null;
  /** Resultado de la materia (nota final >= 51 en cualquier instancia). */
  aprobado: boolean;
  /** Abandono según la regla DSA (menos de 2 parciales): bandera interna, NO se emite en `estado`. */
  abandono: boolean;
  observacion: string;
}

interface Modality {
  idMod: number;
  idExamen: number;
  sigla: string;
  admissionRate: number;
  scoreMean: number;
  scoreSd: number;
  scoreMin: number;
  scoreMax: number;
  quantitative: boolean;
}

/**
 * Modalidades de admisión con los códigos numéricos reales de `prs_examen`
 * (`postulantes.examen`); `id_acceso` lleva el mismo código como texto
 * (char(2) en el DDL: por eso no se usan los códigos de 3 dígitos 111/116).
 * Pesos medidos en la OLTP real: PSA (1, 3, 20, 44) ~65 %, CPU (2, 4, 35) ~22 %,
 * ingreso directo (5) ~5 %, excelencia (6) ~2 %, resto < 1 % cada una.
 */
interface RealModality {
  code: number;
  weight: number;
  admissionRate: number;
  scoreMean: number;
  scoreSd: number;
  scoreMin: number;
  scoreMax: number;
  quantitative: boolean;
}
const PSA = { admissionRate: 0.56, scoreMean: 53.5, scoreSd: 14, scoreMin: 15, scoreMax: 95, quantitative: true };
const CPU = { admissionRate: 0.72, scoreMean: 59.2, scoreSd: 11.5, scoreMin: 30, scoreMax: 96, quantitative: true };
const SPECIAL = (rate: number, mean: number) => ({ admissionRate: rate, scoreMean: mean, scoreSd: 6, scoreMin: 50, scoreMax: 100, quantitative: false });
const REAL_MODALITIES: RealModality[] = [
  { code: 1, weight: 60, ...PSA }, { code: 3, weight: 10, ...PSA }, { code: 20, weight: 2, ...PSA }, { code: 44, weight: 1, ...PSA },
  { code: 2, weight: 25, ...CPU }, { code: 4, weight: 3, ...CPU }, { code: 35, weight: 0.6, ...CPU },
  { code: 5, weight: 6, ...SPECIAL(1, 80) },
  { code: 6, weight: 2.5, ...SPECIAL(1, 88) },
  { code: 10, weight: 0.6, ...SPECIAL(0.9, 70) }, { code: 8, weight: 0.5, ...SPECIAL(0.92, 75) },
  { code: 7, weight: 0.5, ...SPECIAL(0.85, 62) }, { code: 9, weight: 0.4, ...SPECIAL(0.95, 65) },
  { code: 42, weight: 0.5, ...SPECIAL(0.96, 64) }, { code: 13, weight: 0.3, ...SPECIAL(0.85, 65) },
  { code: 36, weight: 0.3, ...SPECIAL(0.85, 65) }, { code: 32, weight: 0.2, ...SPECIAL(1, 95) },
  { code: 41, weight: 0.4, ...SPECIAL(0.95, 65) }, { code: 11, weight: 0.2, ...SPECIAL(0.9, 70) },
  { code: 15, weight: 0.8, ...SPECIAL(0.88, 60) }, { code: 43, weight: 0.3, ...SPECIAL(1, 70) },
];

/** Histograma de notas de la OLTP real (pesos relativos, solo notas > 0). */
const PASS_BINS: WeightedItem<[number, number]>[] = [
  { item: [51, 60], weight: 25.8 }, { item: [61, 70], weight: 9.9 }, { item: [71, 80], weight: 4.4 },
  { item: [81, 90], weight: 1.5 }, { item: [91, 100], weight: 0.3 },
];
const FAIL_BINS: WeightedItem<[number, number]>[] = [
  { item: [1, 10], weight: 5.7 }, { item: [11, 20], weight: 5.8 }, { item: [21, 30], weight: 6.7 },
  { item: [31, 40], weight: 10.7 }, { item: [41, 50], weight: 9.0 },
];

/**
 * Popularidad relativa de carreras (peso de postulación). Las carreras más
 * demandadas replican el orden agregado observado en la OLTP de referencia
 * (CIV, MED, COP, DER, CTB, ADM, ENF, ARQ...). El resto pesa 1.
 */
const PROGRAM_POPULARITY: Record<string, number> = {
  CIV: 9, MED: 9, COP: 8.5, DER: 8, CTB: 7, ADM: 6.8, ENF: 6.3, ARQ: 6, EDI: 5,
  SIS: 4, TCS: 3.6, ODO: 3.4, MIN: 3.2, INF: 3, ECO: 2.8, AGR: 2.4, IND: 2.4,
  ELE: 2.2, QMC: 2, TUR: 2, COM: 2,
};

/** Proporción femenina por carrera; 0.5 si no figura. */
const PROGRAM_FEMALE_SHARE: Record<string, number> = {
  ENF: 0.84, EDI: 0.66, TCS: 0.8, ODO: 0.6, MED: 0.58, COP: 0.62, CTB: 0.6, ADM: 0.55,
  DER: 0.52, TUR: 0.62, CIV: 0.24, MIN: 0.14, ELE: 0.1, IMA: 0.12, IMI: 0.12, IMC: 0.12,
  SIS: 0.3, INF: 0.32, ARQ: 0.45, AGR: 0.35, IGO: 0.25,
};

/** Compensa estudiantes sin carrera de servicio disponible (facultad de una carrera, o dueños del servicio) para que la tasa global alcance crossProgramRate. */
const CROSS_COMPENSATION = 1.6;

/** Recursados simultáneos por periodo (los reales superan nro_max_arrastres; ver README). */
const MAX_CONCURRENT_RETAKES = 3;

/** Probabilidad de partir en grupos los cursos medianos (25-150 inscritos) y los grandes (> 150). */
const SPLIT_MEDIUM = 0.5;
const SPLIT_LARGE = 0.2;

/** Carreras con cursados al inicio y al final del rango (OLTP real: ~43 en 2005, ~55 en 2019). */
/** Año base de la rampa (independiente del rango simulado, para que rangos cortos sean comparables). */
const RAMP_BASE_YEAR = 2005;
const RAMP_INITIAL = 43;
const RAMP_FINAL = 55;

/** Probabilidad de que un estudiante con recursados pendientes curse el verano (periodo 3). */
const SUMMER_RATE_SEMESTER = 0.3;
const SUMMER_RATE_ANNUAL = 0.12;

/** Calibración de notas (OLTP real: ~20 % de ceros, ~51 % de aprobación con nota_2da). */
const ZERO_BASE = 0.115;
const ZERO_EARLY = 0.07;
const ZERO_FIRST = 0.04;
/** Fracción de reprobados (nota 31-50 sin 2.ª instancia) con examen de mesa > 0 (OLTP real: ~0,1 % antes de 2005, ~0 desde 2005; el resto es 0, nunca NULL). */
const MESA_RATE = 0.004;
/** Fracción de filas con `estado` distinto de 'A' (OLTP real 2005-2022: ~1,5 % 'h', independiente del resultado). */
const ESTADO_OTRO_RATE = 0.015;
const PASS_INTERCEPT = -0.3;
const RESCUE_RATE = 0.42;

/** (sin uso) Intercepto del desempeño: calibrado para ~50-60 % de aprobación global (OLTP real ~51 %). */
const PERFORMANCE_INTERCEPT = -0.8;

/** Fracción de la convocatoria de primer semestre que se abre a mitad de año. */
const SECOND_INTAKE_SHARE = 0.3;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-x));
}

/** Normal estándar (Box-Muller) usando el RNG determinista de Faker. */
function gaussian(): number {
  const u1 = Math.max(randomFloat(0, 1, 9), 1e-9);
  const u2 = randomFloat(0, 1, 9);
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/** Inversa de la CDF normal estándar (aproximación racional de Acklam). */
function inverseNormalCdf(p: number): number {
  const q = clamp(p, 1e-6, 1 - 1e-6);
  const a = [-39.6968302866538, 220.946098424521, -275.928510446969, 138.357751867269, -30.6647980661472, 2.50662827745924];
  const b = [-54.4760987982241, 161.585836858041, -155.698979859887, 66.8013118877197, -13.2806815528857];
  const c = [-0.00778489400243029, -0.322396458041136, -2.40075827716184, -2.54973253934373, 4.37466414146497, 2.93816398269878];
  const d = [0.00778469570904146, 0.32246712907004, 2.445134137143, 3.75440866190742];
  const pLow = 0.02425;
  if (q < pLow) {
    const r = Math.sqrt(-2 * Math.log(q));
    return (((((c[0] * r + c[1]) * r + c[2]) * r + c[3]) * r + c[4]) * r + c[5]) / ((((d[0] * r + d[1]) * r + d[2]) * r + d[3]) * r + 1);
  }
  if (q > 1 - pLow) {
    const r = Math.sqrt(-2 * Math.log(1 - q));
    return -(((((c[0] * r + c[1]) * r + c[2]) * r + c[3]) * r + c[4]) * r + c[5]) / ((((d[0] * r + d[1]) * r + d[2]) * r + d[3]) * r + 1);
  }
  const r = q - 0.5;
  const s = r * r;
  return ((((((a[0] * s + a[1]) * s + a[2]) * s + a[3]) * s + a[4]) * s + a[5]) * r) / (((((b[0] * s + b[1]) * s + b[2]) * s + b[3]) * s + b[4]) * s + 1);
}

/** Edad al postular: concentrada en 18-19 años con cola hasta 24. */
const AGE_WEIGHTS: WeightedItem<number>[] = [
  { item: 17, weight: 8 }, { item: 18, weight: 31 }, { item: 19, weight: 24 }, { item: 20, weight: 13 },
  { item: 21, weight: 9 }, { item: 22, weight: 6 }, { item: 23, weight: 5 }, { item: 24, weight: 4 },
];

export class LongitudinalCohortSimulator {
  private uatfDatosList: EntityUatfDatos[] = [];
  private postulantesList: EntityPostulante[] = [];
  private alumnosList: EntityAlumno[] = [];
  private matriculasList: EntityMatricula[] = [];
  private cajasTransaccionesList: EntityCajaTransaccion[] = [];
  private valoresTransaccionesList: EntityValorTransaccion[] = [];
  private programacionesList: EntityProgramacion[] = [];
  private notasPlanillaList: EntityNotaPlanilla[] = [];
  private graduadosList: EntityGraduado[] = [];
  private yearly = new Map<number, YearSummary>();

  private activeStudents: StudentTracking[] = [];
  private nextRaIndex = 1;
  /** Contador único de personas: el postulante admitido conserva su id como id_alumno. */
  private nextPersonId = 1;
  private nextProgramacionId = 1;
  private nextMatriculaId = 1;
  private nextEnrollmentId = 1;
  private nextPurchaseTransactionId = 1;
  private nextValueTransactionId = 1;
  private nextGraduadoId = 1;

  private modalityWeights: WeightedItem<Modality>[] = [];
  private programOpening = new Map<string, number>();
  private courseById = new Map<number, PreparedCourse>();
  private maxLevelByProgram = new Map<string, number>();
  private readonly coveredPurchasePeriods = new Set<string>();
  private readonly studentsWithPreviousPurchase = new Set<number>();
  private factors!: YearFactors;
  private readonly opts: SimulationOptions;
  /** Materias por facultad y ciclo, para cursados de otras carreras (servicio/electivas). */
  private crossPool = new Map<string, PreparedCourse[]>();
  private programById = new Map<string, any>();
  /** Carrera dueña de las materias de servicio de cada facultad. */
  private serviceProgramOfFaculty = new Map<number, string>();
  private sectionsOfPeriod = new Map<number, SectionEntry[]>();
  private cursadosCount = 0;
  /** false durante el calentamiento (stock inicial): no se emiten cursados ni matrículas. */
  private recording = true;
  private spoolFds: { prog: number; nota: number } | null = null;
  private spoolBuf: { prog: string[]; nota: string[]; chars: number } = { prog: [], nota: [], chars: 0 };

  constructor(
    private demographicGen: DemographicGenerator,
    private schoolGen: SchoolGenerator,
    private academicGen: AcademicGenerator,
    private lookupsCatalog: any,
    private scenario: InstitutionalScenario = new InstitutionalScenario('stable'),
    private simOptions: SimulatorOptions = {}
  ) {
    this.opts = this.academicGen.options;
    if (this.simOptions.spoolDir) {
      fs.mkdirSync(this.simOptions.spoolDir, { recursive: true });
      this.spoolFds = {
        prog: fs.openSync(path.join(this.simOptions.spoolDir, 'programaciones.rows'), 'w'),
        nota: fs.openSync(path.join(this.simOptions.spoolDir, 'notas.rows'), 'w'),
      };
    }
    this.initModalities();
    for (const p of this.academicGen.programs) this.programById.set(p.id_programa, p);
    for (const course of this.academicGen.allCourses) {
      this.courseById.set(course.id_materia, course);
      const current = this.maxLevelByProgram.get(course.id_programa) ?? 0;
      this.maxLevelByProgram.set(course.id_programa, Math.max(current, course.ciclo));
    }
    this.academicGen.programs.forEach((program: any, index: number) => {
      this.programOpening.set(program.id_programa, this.scenario.programOpeningYear(program, index));
    });
  }

  private initModalities(): void {
    this.modalityWeights = REAL_MODALITIES.map((m) => ({
      item: {
        idMod: m.code,
        idExamen: m.code,
        sigla: String(m.code),
        admissionRate: m.admissionRate,
        scoreMean: m.scoreMean,
        scoreSd: m.scoreSd,
        scoreMin: m.scoreMin,
        scoreMax: m.scoreMax,
        quantitative: m.quantitative,
      },
      weight: m.weight,
    }));
  }

  private summary(gestion: number): YearSummary {
    if (!this.recording) {
      return {
        gestion, phase: 'BASELINE', demand_factor: 1, postulantes: 0, admitidos: 0, matriculados: 0, cursados: 0,
        aprobados: 0, reprobados: 0, abandonos: 0, desertores: 0, titulados: 0,
      };
    }
    let s = this.yearly.get(gestion);
    if (!s) {
      const f = this.scenario.factorsFor(gestion);
      s = {
        gestion, phase: f.phase, demand_factor: f.demand,
        postulantes: 0, admitidos: 0, matriculados: 0, cursados: 0, aprobados: 0,
        reprobados: 0, abandonos: 0, desertores: 0, titulados: 0,
      };
      this.yearly.set(gestion, s);
    }
    return s;
  }

  /**
   * Ejecuta la simulación longitudinal completa entre startYear y endYear.
   *
   * Convención Jachasun (migración DW 0045): los programas anuales registran
   * toda la gestión en el periodo 1; los semestrales usan periodos 1 y 2.
   * `cohortSize` es la convocatoria base de primer periodo (todas las
   * carreras) en la línea base; el escenario la escala por gestión.
   */
  public simulate(cohortSize: number, startYear = 2000, endYear = 2026, warmupYears = 0): SimulationResult {
    this.initProgramRamp(startYear);
    // Calentamiento: ingresos de los años previos (stock inicial de alumnos) sin emitir cursados.
    for (let gestion = startYear - warmupYears; gestion <= endYear; gestion++) {
      this.recording = gestion >= startYear;
      this.factors = this.scenario.factorsFor(gestion);
      const noise = this.scenario.name === 'stable' ? 1 : randomFloat(0.97, 1.03, 3);
      const firstCall = Math.max(1, Math.round(cohortSize * this.factors.demand * noise));
      const secondCall = Math.max(1, Math.round(firstCall * SECOND_INTAKE_SHARE));

      this.simulateSummerPeriod(gestion);
      this.simulateAdmissionCohort(gestion, 1, firstCall);
      this.simulateAcademicPeriod(gestion, 1);
      this.simulateAdmissionCohort(gestion, 2, secondCall);
      this.simulateAcademicPeriod(gestion, 2);
      if (this.recording) this.simulateGraduations(gestion);
    }

    this.flushSpool(true);
    return {
      uatfDatos: this.uatfDatosList,
      postulantes: this.postulantesList,
      alumnos: this.alumnosList,
      matriculas: this.matriculasList,
      cajasTransacciones: this.cajasTransaccionesList,
      valoresTransacciones: this.valoresTransaccionesList,
      programaciones: this.programacionesList,
      notasPlanilla: this.notasPlanillaList,
      graduados: this.graduadosList,
      yearly: [...this.yearly.values()].sort((a, b) => a.gestion - b.gestion),
      programacionesCount: this.cursadosCount,
      notasCount: this.cursadosCount,
      spool: this.simOptions.spoolDir
        ? {
            programacionesFile: path.join(this.simOptions.spoolDir, 'programaciones.rows'),
            notasFile: path.join(this.simOptions.spoolDir, 'notas.rows'),
          }
        : undefined,
    };
  }

  /**
   * Rampa de carreras activas: con el catálogo completo, ~43 carreras dictan en
   * `startYear`, hasta ~55 al final (aperturas escalonadas); el resto del
   * catálogo (inactivas) no genera cursados. Se prioriza sede central y
   * popularidad. Con pocas carreras (perfil test) se usa la apertura del escenario.
   */
  private initProgramRamp(_startYear: number): void {
    const startYear = RAMP_BASE_YEAR;
    const programs: any[] = this.academicGen.programs;
    if (programs.length >= 60) {
      const ranked = programs
        .map((p, i) => ({ p, i }))
        .sort((x, y) =>
          (x.p.id_sede === 1 ? 0 : 1) - (y.p.id_sede === 1 ? 0 : 1) ||
          (PROGRAM_POPULARITY[y.p.id_programa] ?? 1) - (PROGRAM_POPULARITY[x.p.id_programa] ?? 1) ||
          x.i - y.i);
      ranked.forEach((r, rank) => {
        let opening = 9999;
        if (rank < RAMP_INITIAL) opening = 0;
        else if (rank < RAMP_FINAL) opening = startYear + 1 + Math.floor(((rank - RAMP_INITIAL) * 14) / (RAMP_FINAL - RAMP_INITIAL));
        this.programOpening.set(r.p.id_programa, opening);
      });
    }
    // Carrera de servicio por facultad: la primera abierta (la de apertura más temprana).
    this.serviceProgramOfFaculty = new Map();
    this.crossPool = new Map();
    for (const p of programs) {
      const opening = this.programOpening.get(p.id_programa) ?? 0;
      if (opening >= 9999) continue;
      const cur = this.serviceProgramOfFaculty.get(p.id_facultad_numeric);
      if (!cur || opening < (this.programOpening.get(cur) ?? 0)) this.serviceProgramOfFaculty.set(p.id_facultad_numeric, p.id_programa);
    }
    for (const course of this.academicGen.allCourses) {
      const facId = this.programById.get(course.id_programa)?.id_facultad_numeric;
      if (this.serviceProgramOfFaculty.get(facId) !== course.id_programa) continue;
      const key = `${facId}:${course.ciclo}`;
      let list = this.crossPool.get(key);
      if (!list) this.crossPool.set(key, (list = []));
      list.push(course);
    }
  }

  private simulateAdmissionCohort(gestion: number, periodo: 1 | 2, cohortSize: number): void {
    const eligiblePrograms = this.academicGen.programs.filter(
      (program: any) =>
        (periodo === 1 || program.regime === 'S') &&
        (this.programOpening.get(program.id_programa) ?? 0) <= gestion
    );
    if (eligiblePrograms.length === 0) return;
    const programWeights: WeightedItem<any>[] = eligiblePrograms.map((program: any) => ({
      item: program,
      weight: PROGRAM_POPULARITY[program.id_programa] ?? 1,
    }));
    const summary = this.summary(gestion);
    const month = periodo === 2 ? '07' : '01';

    for (let i = 0; i < cohortSize; i++) {
      const targetProgram = sampleWeighted(programWeights);
      const gender: 'M' | 'F' = chance(PROGRAM_FEMALE_SHARE[targetProgram.id_programa] ?? 0.5) ? 'F' : 'M';
      const age = sampleWeighted(AGE_WEIGHTS);
      const person = this.demographicGen.generatePerson(gender, gestion, age);
      const school = this.schoolGen.sampleSchool();
      const idRa = this.demographicGen.generateIdRa(this.nextRaIndex++);

      // Egreso del colegio: bachilleres recientes a los 17-18; mayores egresaron antes.
      const egrGestion = gestion - Math.max(1, age - 17);
      const uatfDato = this.demographicGen.toUatfDatosEntity(idRa, person, school.id_colegio, egrGestion);
      uatfDato.id_calificacion = school.tipo === 'P' ? '2' : '1';
      this.uatfDatosList.push(uatfDato);

      const modality = sampleWeighted(this.modalityWeights);
      // Habilidad latente: colegios particulares parten levemente más arriba.
      const ability = gaussian() + (school.tipo === 'P' ? 0.2 : 0);

      // Puntaje de ingreso correlacionado con la habilidad. El corte se fija
      // para que la modalidad admita su tasa de catálogo ajustada por el
      // escenario (en el declive la institución es menos selectiva).
      const rate = clamp(modality.admissionRate * this.factors.admissionRate, 0.05, 0.98);
      const z = 0.8 * ability + 0.6 * gaussian();
      const examGrade = Math.round(clamp(modality.scoreMean + modality.scoreSd * z, modality.scoreMin, modality.scoreMax));
      const isApproved = modality.admissionRate >= 1 || !modality.quantitative
        ? chance(Math.min(1, modality.admissionRate))
        : z >= inverseNormalCdf(1 - rate);

      const postulanteId = this.nextPersonId++;
      this.postulantesList.push({
        id_alumno: postulanteId,
        id_programa: targetProgram.id_programa,
        id_ra: idRa,
        fec_inscripcion: `${gestion}-${month}-${randomInt(10, 25).toString().padStart(2, '0')}`,
        id_plan: 2018,
        id_grado: 'A',
        estado: isApproved ? 'A' : 'P',
        id_calificacion: school.tipo === 'P' ? '2' : '1',
        promedio: examGrade,
        nro_dip: person.nro_dip,
        examen: modality.idExamen,
        id_acceso: modality.sigla,
        id_periodo: periodo,
        id_gestion: gestion,
        nota: examGrade,
        _estado: 'A',
        _id_usuario: 'adm_seeder',
      });
      summary.postulantes++;

      if (!isApproved) continue;
      summary.admitidos++;

      // Misma persona: el alumno hereda el id del postulante admitido.
      const alumnoId = postulanteId;
      const enrollDate = `${gestion}-${periodo === 2 ? '08' : '02'}-05`;
      const alumno: EntityAlumno = {
        id_alumno: alumnoId,
        id_programa: targetProgram.id_programa,
        id_ra: idRa,
        fec_inscripcion: enrollDate,
        fec_egreso: null,
        id_plan: 2018,
        id_grado: 'A',
        estado: 'P',
        tipo_alumno: 'B',
        id_tipo_aprobacion: modality.idExamen,
        carrera: 1,
        ssu: 'S',
        _fecha_registro: `${enrollDate} 10:00:00`,
        id_postulante: postulanteId,
      };
      this.alumnosList.push(alumno);

      this.activeStudents.push({
        alumno,
        datos: uatfDato,
        idPrograma: targetProgram.id_programa,
        currentLevel: 1,
        approvedCourses: new Set<number>(),
        isDroppedOut: false,
        regime: targetProgram.regime,
        maxLevel: this.maxLevelByProgram.get(targetProgram.id_programa) ?? (targetProgram.regime === 'A' ? 5 : 10),
        ability,
        lastFailRatio: 0,
        pending: new Set<number>(),
        attempts: new Map<number, number>(),
        crossTaken: new Set<number>(),
        idFacultad: targetProgram.id_facultad_numeric,
      });
    }
  }

  /**
   * Candidatas para un cursado en otra carrera de la misma facultad: materias
   * de nivel cercano al del estudiante (±2) de carreras ya abiertas. Se modelan
   * como materias de servicio/electivas: el prerrequisito del pensum ajeno se
   * dispensa y el cursado no cuenta para la malla del estudiante. En el periodo 2 solo se ofrecen las de carreras semestrales (las
   * anuales solo dictan en el periodo 1).
   */
  private crossCandidates(st: StudentTracking, gestion: number, periodo: number): PreparedCourse[] {
    const out: PreparedCourse[] = [];
    for (let lvl = Math.max(1, st.currentLevel - 2); lvl <= st.currentLevel + 2; lvl++) {
      for (const course of this.crossPool.get(`${st.idFacultad}:${lvl}`) ?? []) {
        if (course.id_programa === st.idPrograma || st.crossTaken.has(course.id_materia)) continue;
        if ((this.programOpening.get(course.id_programa) ?? 0) > gestion) continue;
        if (periodo === 2 && this.programById.get(course.id_programa)?.regime !== 'S') continue;
        out.push(course);
      }
    }
    return out;
  }

  /**
   * Calificación de un cursado. Reproduce el histograma de la OLTP real:
   * ~20 % de notas en cero (no se presentó/abandono, sobre todo en primeros
   * niveles y primer intento), pico en 51-60 y cola de aprobados; una fracción
   * de los reprobados con nota >= 31 aprueba en 2.ª instancia (nota_2da >= 51).
   */
  private gradeCourse(st: StudentTracking, attemptNo: number, idMateria: number): GradeResult {
    const f = this.factors;
    const pz = clamp(
      ZERO_BASE + (st.currentLevel <= 2 ? ZERO_EARLY : 0) + (attemptNo === 1 ? ZERO_FIRST : 0)
        - 0.03 * st.ability + 0.08 * st.lastFailRatio,
      0.01, 0.6
    );
    if (chance(pz)) {
      return { p1: 0, p2: 0, p3: 0, p4: 0, finalGrade: 0, nota2da: 0, notaMesa: null, aprobado: false, abandono: false, observacion: 'No se presentó' };
    }
    const pPass = sigmoid(PASS_INTERCEPT + 1.1 * st.ability + f.performanceShift * 1.6 - 0.12 * (attemptNo - 1) + this.academicGen.difficultyOf(idMateria));
    const [lo, hi] = sampleWeighted(chance(pPass) ? PASS_BINS : FAIL_BINS);
    const grade = randomInt(lo, hi);
    const around = () => clamp(grade + randomInt(-7, 7), 0, 100);
    let nota2da = 0;
    let notaMesa: number | null = null;
    let aprobado = grade >= 51;
    if (!aprobado && grade >= 31) {
      if (chance(clamp(RESCUE_RATE + 0.05 * st.ability, 0.2, 0.7))) {
        nota2da = randomInt(51, 60);
        aprobado = true;
      } else {
        nota2da = randomInt(20, 48);
        // Examen de mesa: pocos reprobados lo rinden (en la OLTP real casi no hay filas con mesa > 0).
        if (chance(MESA_RATE)) {
          notaMesa = chance(0.4) ? randomInt(51, 60) : randomInt(30, 50);
          aprobado = notaMesa >= 51;
        }
      }
    }
    return {
      p1: around(), p2: around(), p3: around(), p4: around(), finalGrade: grade, nota2da, notaMesa, aprobado, abandono: false,
      observacion: aprobado ? 'Aprobado regular' : 'Reprobado',
    };
  }

  /**
   * Cursos de verano (periodo 3 = VERANO): al inicio de la gestión, quien tiene
   * recursados pendientes (reprobados) cursa hasta 2 de ellos. Es un volumen
   * pequeño (~5 % de las filas semestrales, ~3 % de las anuales), casi todo
   * recursado, y cada grupo tiene su dct en el periodo 3.
   */
  private simulateSummerPeriod(gestion: number): void {
    this.sectionsOfPeriod = new Map();
    const summary = this.summary(gestion);
    const maxAttempts = this.opts.maxAttempts;
    for (const st of this.activeStudents) {
      if (st.isDroppedOut || st.alumno.estado === 'T') continue;
      const rate = st.regime === 'A' ? SUMMER_RATE_ANNUAL : SUMMER_RATE_SEMESTER;
      const candidates = [...st.pending]
        .sort((a, b) => a - b)
        .map((id) => this.courseById.get(id)!)
        .filter((c) => c && (st.attempts.get(c.id_materia) ?? 0) > 0 && (!c.id_materia_padre || st.approvedCourses.has(c.id_materia_padre)))
        .filter((c) => (this.programOpening.get(c.id_programa) ?? 0) <= gestion)
        .slice(0, 2);
      if (candidates.length === 0 || !chance(rate)) continue;

      this.registerMatriculaPurchase(st, gestion, 3);
      let exhausted = false;
      for (const course of candidates) {
        const progId = this.nextProgramacionId++;
        const matriculaId = this.nextMatriculaId++;
        const attemptNo = (st.attempts.get(course.id_materia) ?? 0) + 1;
        st.attempts.set(course.id_materia, attemptNo);
        summary.cursados++;
        const grade = this.gradeCourse(st, attemptNo, course.id_materia);
        this.pushCoursework(
          st, course.id_materia, gestion, 3, progId, matriculaId,
          `${gestion}-01-${randomInt(8, 20).toString().padStart(2, '0')} 09:00:00`, `${gestion}-02-20 18:00:00`, grade
        );
        if (grade.aprobado) {
          st.approvedCourses.add(course.id_materia);
          st.pending.delete(course.id_materia);
          summary.aprobados++;
        } else {
          summary.reprobados++;
          if (attemptNo >= maxAttempts) exhausted = true;
        }
      }
      if (exhausted) {
        st.isDroppedOut = true;
        st.alumno.estado = 'X';
        summary.desertores++;
      }
    }
    this.assignSections(gestion, 3);
  }

  private simulateAcademicPeriod(gestion: number, periodo: 1 | 2): void {
    const summary = this.summary(gestion);
    const f = this.factors;
    this.sectionsOfPeriod = new Map();
    const maxAttempts = this.opts.maxAttempts;
    // Cierre del acta: 1er semestre en julio; 2do semestre y gestión anual en diciembre.
    const closeDate = (regime: 'S' | 'A') =>
      regime === 'S' && periodo === 1 ? `${gestion}-07-05 18:00:00` : `${gestion}-12-15 18:00:00`;

    for (const st of this.activeStudents) {
      if (st.isDroppedOut || st.alumno.estado === 'T') continue;
      // Programas anuales: solo periodo 1 (gestión completa).
      if (st.regime === 'A' && periodo !== 1) continue;

      // Deserción silenciosa (stop-out): no renueva matrícula ni se programa.
      // Depende de la habilidad, del fracaso reciente y del momento institucional.
      const baseSilent = st.currentLevel === 1 ? 0.13 : st.currentLevel === 2 ? 0.06 : 0.018;
      const silentRisk = clamp(
        baseSilent * f.dropoutMultiplier * Math.exp(-0.45 * st.ability) * (1 + 2 * st.lastFailRatio),
        0, 0.6
      );
      if (chance(silentRisk)) {
        st.isDroppedOut = true;
        st.alumno.estado = 'X';
        summary.desertores++;
        continue;
      }

      // Materias del nivel actual + pendientes cuyo prerrequisito ya está
      // aprobado. Arrastres (reprobadas, con intentos previos): a lo sumo
      // nro_max_arrastres por periodo; las bloqueadas por prerrequisito que
      // recién se liberan se cursan por primera vez (hasta 3).
      const levelCourses = st.currentLevel <= st.maxLevel
        ? this.academicGen.getCoursesForProgramAndLevel(st.idPrograma, st.currentLevel)
        : [];
      const prereqOk = (course: any) => !course.id_materia_padre || st.approvedCourses.has(course.id_materia_padre);
      const pendingCourses = [...st.pending]
        .sort((a, b) => a - b)
        .map((id) => this.courseById.get(id)!)
        .filter((course) => course && prereqOk(course));
      const retakes = pendingCourses.filter((c) => (st.attempts.get(c.id_materia) ?? 0) > 0).slice(0, MAX_CONCURRENT_RETAKES);
      const released = pendingCourses.filter((c) => (st.attempts.get(c.id_materia) ?? 0) === 0).slice(0, 3);
      const availableCourses: any[] = [...retakes, ...released];
      for (const course of levelCourses) {
        if (prereqOk(course)) availableCourses.push(course);
        else st.pending.add(course.id_materia);
      }
      if (availableCourses.length === 0) {
        if (st.currentLevel <= st.maxLevel) st.currentLevel++;
        continue;
      }
      const ownCount = availableCourses.length;

      // Cursados de otra carrera de la misma facultad (servicio/electivas):
      // proporción `crossProgramRate` del total de inscripciones. No cuentan
      // para la malla del estudiante (no entran en aprobadas/pendientes).
      const effectiveCross = Math.min(0.45, this.opts.crossProgramRate * CROSS_COMPENSATION);
      const crossExpected = (ownCount * effectiveCross) / (1 - effectiveCross);
      let crossCount = Math.floor(crossExpected) + (chance(crossExpected - Math.floor(crossExpected)) ? 1 : 0);
      const crossCourses: PreparedCourse[] = [];
      if (crossCount > 0) {
        const candidates = this.crossCandidates(st, gestion, periodo);
        while (crossCount-- > 0 && candidates.length > 0) {
          const idx = randomInt(0, candidates.length - 1);
          const [course] = candidates.splice(idx, 1);
          crossCourses.push(course);
          st.crossTaken.add(course.id_materia);
        }
      }

      this.registerMatriculaPurchase(st, gestion, periodo);
      summary.matriculados++;

      // Abandono formal durante el periodo (regla DSA: < 2 parciales).
      const baseFormal = st.currentLevel <= 2 ? 0.07 : 0.015;
      const formalRisk = clamp(
        baseFormal * f.dropoutMultiplier * Math.exp(-0.5 * st.ability) * (1 + 1.5 * st.lastFailRatio),
        0, 0.6
      );
      const willDropOut = chance(formalRisk);

      let taken = 0;
      let failed = 0;
      let exhausted = false;
      const toTake = [...availableCourses, ...crossCourses];
      for (let ci = 0; ci < toTake.length; ci++) {
        const course = toTake[ci];
        const isCross = ci >= ownCount;
        const progId = this.nextProgramacionId++;
        const matriculaId = this.nextMatriculaId++;
        const programmedAt = `${gestion}-${periodo === 2 ? '08' : '02'}-${randomInt(8, 20).toString().padStart(2, '0')} 09:00:00`;
        if (!isCross) {
          taken++;
          st.attempts.set(course.id_materia, (st.attempts.get(course.id_materia) ?? 0) + 1);
        }
        summary.cursados++;

        if (willDropOut) {
          const hasFirstPartial = chance(0.4);
          const pparcial = hasFirstPartial ? randomInt(10, 45) : 0;
          this.pushCoursework(st, course.id_materia, gestion, periodo, progId, matriculaId, programmedAt, closeDate(st.regime), {
            p1: pparcial, p2: 0, p3: 0, p4: 0, finalGrade: 0, nota2da: 0, notaMesa: null, aprobado: false, abandono: true,
            observacion: 'REGLA_DSA:abandono_menos_de_dos_parciales',
          });
          summary.abandonos++;
          continue;
        }

        const attemptNo = isCross ? 1 : (st.attempts.get(course.id_materia) ?? 1);
        const grade = this.gradeCourse(st, attemptNo, course.id_materia);

        this.pushCoursework(st, course.id_materia, gestion, periodo, progId, matriculaId, programmedAt, closeDate(st.regime), grade);
        const estado = grade.aprobado ? 'A' : 'R';

        if (estado === 'A') {
          if (!isCross) {
            st.approvedCourses.add(course.id_materia);
            st.pending.delete(course.id_materia);
          }
          summary.aprobados++;
        } else {
          if (!isCross) {
            st.pending.add(course.id_materia);
            failed++;
            if ((st.attempts.get(course.id_materia) ?? 0) >= maxAttempts) exhausted = true;
          }
          summary.reprobados++;
        }
      }

      if (willDropOut || exhausted) {
        // Abandono formal, o arrastres agotados (1 + nro_max_arrastres intentos): baja.
        st.isDroppedOut = true;
        st.alumno.estado = 'X';
        summary.desertores++;
      } else {
        st.lastFailRatio = taken > 0 ? failed / taken : 0;
        if (st.currentLevel <= st.maxLevel) st.currentLevel++;
      }
    }

    this.assignSections(gestion, periodo);
  }

  /**
   * Reparte los cursados del periodo en grupos por materia: G = ceil(n / cupo),
   * estudiantes mezclados con un PRNG sembrado y asignados por turnos (grupos
   * equilibrados, nunca por encima del cupo). Propaga `id_grupo` a
   * alm_programaciones y notas_planilla y emite un dct_asignaciones por grupo,
   * perteneciente al programa dueño de la materia (pln_materias.id_programa).
   */
  private assignSections(gestion: number, periodo: number): void {
    if (this.sectionsOfPeriod.size === 0) return;
    const rng = mulberry32(randomInt(1, 2147483646));
    const cap = this.opts.groupCapacity;
    const groups: { id_programa: string; id_materia: number; id_grupo: number; cupo: number }[] = [];

    for (const idMateria of [...this.sectionsOfPeriod.keys()].sort((a, b) => a - b)) {
      const entries = this.sectionsOfPeriod.get(idMateria)!;
      // Número de grupos del (materia, gestión, periodo): los cursos chicos quedan en un grupo; los
      // medianos se parten en 2-3 grupos con probabilidad ~50 %; los muy grandes se parten pocas veces
      // (la OLTP real tiene muchos grupos de cientos de alumnos). `cap` fuerza el corte sobre ese tamaño.
      const n = entries.length;
      const u = rng();
      let groupCount = 1;
      if (n > 24) {
        if (n <= 150) groupCount = u < SPLIT_MEDIUM ? 2 + (rng() < 0.25 ? 1 : 0) : 1;
        else groupCount = u < SPLIT_LARGE ? Math.ceil(n / (100 + Math.floor(rng() * 100))) : 1;
      }
      groupCount = Math.max(groupCount, Math.ceil(n / cap));
      const cupo = Math.max(this.opts.groupCapacityMin, Math.ceil(n / groupCount / 5) * 5);
      for (let i = entries.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [entries[i], entries[j]] = [entries[j], entries[i]];
      }
      entries.forEach((e, i) => {
        const grupo = (i % groupCount) + 1;
        e.pr.id_grupo = grupo;
        e.nt.grupo = grupo;
      });
      const owner = this.courseById.get(idMateria)!.id_programa;
      for (let g = 1; g <= groupCount; g++) groups.push({ id_programa: owner, id_materia: idMateria, id_grupo: g, cupo });
    }

    this.academicGen.assignGroupsForPeriod(gestion, periodo, groups);
    if (this.spoolFds) {
      // Grupos ya definitivos: serializar y liberar los objetos del periodo.
      for (const entries of this.sectionsOfPeriod.values()) {
        for (const e of entries) {
          this.spoolBuf.prog.push('(' + SqlEmitter.programacionRow(e.pr).join(', ') + ')');
          this.spoolBuf.nota.push('(' + SqlEmitter.notaRow(e.nt).join(', ') + ')');
          this.spoolBuf.chars += 400;
        }
      }
      this.flushSpool(this.spoolBuf.chars > 1024 * 1024);
    }
    this.sectionsOfPeriod = new Map();
  }

  private flushSpool(force: boolean): void {
    if (!this.spoolFds || !force) return;
    const nl = String.fromCharCode(10);
    if (this.spoolBuf.prog.length > 0) {
      writeAllSync(this.spoolFds.prog, this.spoolBuf.prog.join(nl) + nl);
      writeAllSync(this.spoolFds.nota, this.spoolBuf.nota.join(nl) + nl);
      this.spoolBuf = { prog: [], nota: [], chars: 0 };
    }
  }

  /** Cierra los archivos de spool (llamar tras `simulate`). */
  public closeSpool(): void {
    if (!this.spoolFds) return;
    this.flushSpool(true);
    fs.closeSync(this.spoolFds.prog);
    fs.closeSync(this.spoolFds.nota);
    this.spoolFds = null;
  }

  private pushCoursework(
    st: StudentTracking,
    idMateria: number,
    gestion: number,
    periodo: number,
    progId: number,
    matriculaId: number,
    programmedAt: string,
    closedAt: string,
    g: GradeResult
  ): void {
    if (!this.recording) return;
    const isDropout = g.abandono;
    const pr: EntityProgramacion = {
      id: progId,
      id_alumno: st.alumno.id_alumno,
      id_materia: idMateria,
      id_gestion: gestion,
      id_periodo: periodo,
      id_grupo: 1,
      fecha: programmedAt,
      ult_usuario: 'system_enroll',
      estado: 'A',
      pparcial: g.p1,
      sparcial: g.p2,
      tparcial: g.p3,
      cparcial: g.p4,
      nota: g.finalGrade,
      nota_2da: g.nota2da,
      nota_ex_mesa: 0,
      _estado: 'REGISTRADO',
      tipo_programacion: 'NORMAL',
    };
    const nt: EntityNotaPlanilla = {
      id_matricula: matriculaId,
      id_gestion: gestion,
      id_periodo: periodo,
      id_alumno: st.alumno.id_alumno,
      id_materia: idMateria,
      grupo: 1,
      nota: g.finalGrade,
      ult_usuario: 'acta_system',
      // En la OLTP real `estado` no indica aprobación: ~99 % 'A' y ~1 % otro código ('h').
      estado: chance(ESTADO_OTRO_RATE) ? 'h' : 'A',
      abandono: g.abandono,
      observacion: g.observacion,
      nota_2da: g.nota2da,
      nota_ex_mesa: g.notaMesa ?? 0,
      pparcial: g.p1,
      sparcial: g.p2,
      tparcial: g.p3,
      cparcial: g.p4,
      promparcial: isDropout ? g.p1 : Math.round((g.p1 + g.p2 + g.p3 + g.p4) / 4),
      pract: g.p3,
      prompract: g.p3,
      lab: 0,
      promlab: 0,
      notapres: g.finalGrade,
      exfinal: g.p4,
      promexfinal: g.finalGrade,
      tipo: g.nota2da > 0 ? '2' : 'N',
      _fecha_creacion: closedAt,
      _unique: 1,
      __estado: 'A',
      __obsv: isDropout ? 'Cierre regular' : '',
    };
    this.cursadosCount++;
    if (!this.spoolFds) {
      this.programacionesList.push(pr);
      this.notasPlanillaList.push(nt);
    }
    let section = this.sectionsOfPeriod.get(idMateria);
    if (!section) this.sectionsOfPeriod.set(idMateria, (section = []));
    section.push({ pr, nt });
  }

  /**
   * Simula una compra efectiva de matrícula y los registros académicos que cubre.
   * En programas semestrales la compra de período 1 cubre ambos períodos, por
   * lo que el período 2 no crea una segunda transacción para el mismo alumno.
   * Los programas anuales compran una vez por gestión (periodo 1).
   */
  private registerMatriculaPurchase(st: StudentTracking, gestion: number, periodo: number): void {
    if (!this.recording) {
      this.studentsWithPreviousPurchase.add(st.alumno.id_alumno);
      return;
    }
    const periodKey = `${st.alumno.id_alumno}:${gestion}:${periodo}`;
    if (this.coveredPurchasePeriods.has(periodKey)) return;

    const coveredPeriods: number[] = periodo === 3 ? [3] : st.regime === 'A' ? [1] : periodo === 1 ? [1, 2] : [2];
    const transactionId = this.nextPurchaseTransactionId++;
    const firstEnrollmentId = this.nextEnrollmentId;
    const purchaseDate = `${gestion}-${periodo === 2 ? '08' : '02'}-${randomInt(1, 9).toString().padStart(2, '0')}`;
    const purchaseTimestamp = `${purchaseDate} ${randomInt(8, 17).toString().padStart(2, '0')}:${randomInt(0, 59).toString().padStart(2, '0')}:00`;
    const clave = String(10000 + (transactionId % 90000)).padStart(5, '0');
    const amount = periodo === 3 ? 60 : st.regime === 'A' ? 240 : 140;
    const matriculaType = this.studentsWithPreviousPurchase.has(st.alumno.id_alumno) ? 'ER' : 'EN';

    for (const coveredPeriod of coveredPeriods) {
      const enrollmentId = this.nextEnrollmentId++;
      this.matriculasList.push({
        id_matricula: enrollmentId,
        id_gestion: gestion,
        id_periodo: coveredPeriod,
        id_alumno: st.alumno.id_alumno,
        clave,
        fec_registro: purchaseDate,
        ult_usuario: 'seed_matricula',
        estado: 'A',
        tramite: 'N',
        tipo: 'A',
        registrado: purchaseTimestamp,
        id_tipo_matricula: matriculaType,
      });
      this.coveredPurchasePeriods.add(`${st.alumno.id_alumno}:${gestion}:${coveredPeriod}`);
    }

    this.cajasTransaccionesList.push({
      id_transaccion: transactionId,
      id_ra: st.alumno.id_ra,
      id_alumno: st.alumno.id_alumno,
      id_cargo: 'MAT1',
      fec_transaccion: purchaseDate,
      envia: 'seed_matricula',
      id_tipo_transaccion: 7,
      estado: 'A',
      fec_pago: purchaseTimestamp,
      costo: amount,
      id_gestion: gestion,
      id_periodo: periodo,
    });

    this.valoresTransaccionesList.push({
      id_transaccion: this.nextValueTransactionId++,
      id_alumno: st.alumno.id_alumno,
      id_programa: st.idPrograma,
      id_cargo: 'MAT1',
      id_concepto: '0001',
      costo: amount,
      fecha: purchaseDate,
      id_gestion: gestion,
      id_periodo: periodo,
      ult_usuario: 'seed_matricula',
      estado: 'A',
      id_ra: st.alumno.id_ra,
      envia: 'seed_matricula',
      id_tipo_transaccion: 7,
      sistema: 'D',
      id_caja_tran: transactionId,
    });
    this.studentsWithPreviousPurchase.add(st.alumno.id_alumno);

    if (this.nextEnrollmentId - firstEnrollmentId !== coveredPeriods.length) {
      throw new Error(`Cobertura de matrícula inconsistente para transacción ${transactionId}`);
    }
  }

  private simulateGraduations(gestion: number): void {
    const summary = this.summary(gestion);
    const modalities = ['TESIS DE GRADO', 'PROYECTO DE GRADO', 'EXCELENCIA ACADEMICA', 'TRABAJO DIRIGIDO'];
    for (const st of this.activeStudents) {
      if (st.isDroppedOut || st.alumno.estado !== 'P') continue;
      // Apto para titularse: completó la malla y no tiene materias pendientes.
      if (st.currentLevel <= st.maxLevel || st.pending.size > 0) continue;
      // Egresado apto: defiende este año según el momento institucional.
      if (!chance(this.factors.graduationRate)) continue;

      const idGrad = this.nextGraduadoId++;
      const fecha = `${gestion}-${randomInt(9, 12).toString().padStart(2, '0')}-${randomInt(1, 28).toString().padStart(2, '0')}`;
      this.graduadosList.push({
        id: idGrad,
        id_alumno: st.alumno.id_alumno,
        id_programa: st.idPrograma,
        id_gestion: gestion,
        id_periodo: st.regime === 'A' ? 1 : 2,
        fecha_graduacion: fecha,
        modalidad_graduacion: sampleUniform(modalities),
        nota_defensa: Math.round(clamp(78 + 8 * st.ability + randomInt(-6, 6), 60, 100)),
        nro_acta: `ACTA-${gestion}-${idGrad.toString().padStart(4, '0')}`,
        nro_dip: st.datos.nro_dip,
        _registrado: `${fecha} 15:00:00`,
      });
      st.alumno.estado = 'T';
      st.alumno.fec_egreso = fecha;
      summary.titulados++;
    }
  }
}
