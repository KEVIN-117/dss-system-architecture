import { fakerES as faker } from '@faker-js/faker';
import type {
  CourseCatalogItem,
  EntityDocente,
  EntityAsignacionDocente,
} from '../types/index.js';
import type { WeightedItem } from '../types/index.js';
import { sampleUniform, sampleWeighted, randomInt, chance } from '../utils/discrete-cdf.js';
import { resolveSimulationOptions, type SimulationOptions } from '../config/simulation.js';
import type { RealCatalogs, CatalogRow } from '../loaders/real-catalogs.js';
import { randomFloat } from '../utils/discrete-cdf.js';

const DOCENTES_TIEMPO: WeightedItem<string | null>[] = [
  { item: 'TC', weight: 38 }, { item: 'TH', weight: 33 }, { item: null, weight: 29 },
];
const INITIAL_TEACHERS_PER_PROGRAM = 2;

function academicLevelCode(level: number): string {
  if (level >= 1 && level <= 9) return String(level);
  if (level >= 10 && level <= 35) return String.fromCharCode(55 + level);
  throw new Error(`Nivel académico fuera del rango codificable: ${level}`);
}

function fitCourseSigla(sigla: string): string {
  if (sigla.length <= 7) return sigla;

  const match = /^([A-Z0-9]{3})-(\d{2})(\d{2})$/i.exec(sigla);
  if (!match) {
    throw new Error(`La sigla '${sigla}' excede char(7) y no sigue el formato académico esperado.`);
  }

  const level = Number(match[2]);
  return `${match[1]}-${academicLevelCode(level)}${match[3]}`;
}

function fallbackCourseSigla(programId: string, level: number, subject: number): string {
  return `${programId}-${academicLevelCode(level)}${String(subject).padStart(2, '0')}`;
}

export interface PreparedCourse extends CourseCatalogItem {
  id_materia: number;
}

export class AcademicGenerator {
  public faculties: any[] = [];
  public programs: any[] = [];
  public coursesLevel1: PreparedCourse[] = [];
  public coursesLevel2Plus: PreparedCourse[] = [];
  public allCourses: PreparedCourse[] = [];
  public teachers: EntityDocente[] = [];
  public teacherAssignments: EntityAsignacionDocente[] = [];

  public readonly options: SimulationOptions;

  private siglaToCourseMap = new Map<string, PreparedCourse>();
  private coursesByProgramLevel = new Map<string, PreparedCourse[]>();
  private teachersByProgram = new Map<string, EntityDocente[]>();
  private programById = new Map<string, any>();
  private nextDocenteId = 1;
  private nextAsignacionId = 1;

  constructor(
    private facultiesCatalog: any,
    private curriculaCatalog: any,
    private profile: 'test' | 'medium' | 'full' = 'test',
    options: Partial<SimulationOptions> = {},
    public readonly realCatalogs: RealCatalogs = {}
  ) {
    this.options = resolveSimulationOptions(options);
    this.initFaculties();
    this.initPrograms();
    this.initCurricula();
    this.initDifficulty();
    for (const c of this.allCourses) {
      const key = `${c.id_programa}:${c.ciclo}`;
      let list = this.coursesByProgramLevel.get(key);
      if (!list) this.coursesByProgramLevel.set(key, (list = []));
      list.push(c);
    }
    for (const p of this.programs) this.programById.set(p.id_programa, p);
    this.initTeachers();
  }

  /** id de facultad del catálogo del generador → id real del dump (alm_programas_facultades). */
  private facultyIdMap = new Map<number, number>();

  private initFaculties(): void {
    const realFaculties: CatalogRow[] = this.realCatalogs['academico.alm_programas_facultades'] ?? [];
    const norm = (n: string) => n.toUpperCase().replace(/^FACULTAD DE /, '').replace(/\s+/g, ' ').trim();
    this.faculties = this.facultiesCatalog.faculties.map((f: any) => {
      const real = realFaculties.find((r) => norm(r.facultad) === norm(f.name));
      if (real) this.facultyIdMap.set(f.id_facultad_numeric, Number(real.id_facultad));
      return {
        id_facultad: real ? Number(real.id_facultad) : f.id_facultad_numeric,
        facultad: real ? real.facultad : f.name,
        facu_abre: real ? real.facu_abre : f.abbreviation || f.name.substring(0, 10),
      };
    });
  }

  private initPrograms(): void {
    const allProgs = this.facultiesCatalog.programs;
    if (this.profile === 'test') {
      // Perfil test: 8 carreras de benchmark representativas (cubren facultades clave, regímenes semestral y anual)
      const benchmarkIds = ['SIS', 'MED', 'DER', 'CIV', 'ADM', 'COP', 'ENF', 'MIN'];
      this.programs = allProgs.filter((p: any) => benchmarkIds.includes(p.id_programa));
    } else {
      this.programs = allProgs;
    }
    // Nombre y título oficiales del dump (alm_programas) para los programas que existen allí.
    const realPrograms = new Map((this.realCatalogs['academico.alm_programas'] ?? []).map((r) => [r.id_programa, r]));
    this.programs = this.programs.map((p: any) => {
      const r = realPrograms.get(p.id_programa);
      const base = r && r.programa ? { ...p, name: r.programa, real_titulo: r.titulo } : p;
      const realFac = this.facultyIdMap.get(p.id_facultad_numeric);
      return realFac === undefined ? base : { ...base, id_facultad_numeric: realFac };
    });
  }

  private initCurricula(): void {
    let nextMateriaId = 100;
    const curricula = this.curriculaCatalog.programs_curricula || {};

    // 1. Asignar materias de los programas con pensum definido
    for (const prog of this.programs) {
      const progCurriculum = curricula[prog.id_programa];
      if (progCurriculum && Array.isArray(progCurriculum.courses)) {
        const courses = [...progCurriculum.courses];
        // El dump no tiene "Tecnologías Emergentes" en SIS: se agrega en el ciclo 9 (caso de uso central).
        if (prog.id_programa === 'SIS' && !courses.some((x: any) => /emergentes/i.test(x.name || x.materia || ''))) {
          courses.push({
            sigla: 'SIS-905', name: 'Tecnologías Emergentes', level: 9, hours_theory: 4, hours_practice: 4, credits: 5,
            prerequisites: [{ sigla: 'SIS-702', type: 'N' }],
          });
        }
        for (const c of courses) {
          const courseId = nextMateriaId++;
          const prepared: PreparedCourse = {
            id_materia: courseId,
            sigla: fitCourseSigla(c.sigla),
            materia: (c.name || c.materia || c.sigla).toUpperCase(),
            ciclo: c.level || c.ciclo || 1,
            _creditos: c.credits || 4,
            hrs_teoricas: c.hours_theory || 4,
            hrs_practicas: c.hours_practice || 2,
            hrs_laboratorio: 0,
            nota_minima: 51,
            id_materia_padre: null,
            id_programa: prog.id_programa,
            id_plan: 2018,
            materia_graduacion: (c.level >= 9 || c.sigla.includes('TES') || c.sigla.includes('TGR')) ? 'SI' : 'NO',
            prerrequisitos: Array.isArray(c.prerequisites)
              ? c.prerequisites.map((p: any) => (typeof p === 'string' ? p : p.sigla || ''))
              : [],
          };

          this.siglaToCourseMap.set(`${prog.id_programa}:${c.sigla}`, prepared);
          this.allCourses.push(prepared);
        }
      } else {
        // Pensum sin plan curado: nombres reales del dump (pln_materias) o plausibles por área.
        const totalLevels = prog.regime === 'A' ? 5 : 8;
        const names = this.materiaNamesFor(prog, totalLevels);
        const levels = names.levels;
        const perLevel: PreparedCourse[][] = [];
        names.list.forEach((name, idx) => {
          const lvl = Math.min(levels, Math.floor((idx * levels) / names.list.length) + 1);
          const m = (perLevel[lvl - 1] = perLevel[lvl - 1] ?? []).length + 1;
          const courseId = nextMateriaId++;
          const sigla = fallbackCourseSigla(prog.id_programa, lvl, m);
          const parent = perLevel[lvl - 2]?.[Math.min(m, perLevel[lvl - 2].length) - 1];
          const prepared: PreparedCourse = {
            id_materia: courseId,
            sigla,
            materia: name,
            ciclo: lvl,
            _creditos: 4,
            hrs_teoricas: 4,
            hrs_practicas: 2,
            hrs_laboratorio: 0,
            nota_minima: 51,
            id_materia_padre: null,
            id_programa: prog.id_programa,
            id_plan: 2018,
            materia_graduacion: lvl === levels && m === 1 ? 'SI' : 'NO',
            prerrequisitos: parent ? [parent.sigla] : [],
          };
          perLevel[lvl - 1].push(prepared);
          this.siglaToCourseMap.set(`${prog.id_programa}:${sigla}`, prepared);
          this.allCourses.push(prepared);
        });
      }
    }

    // 2. Resolver claves foráneas de prerrequisitos (id_materia_padre)
    for (const course of this.allCourses) {
      if (course.prerrequisitos && course.prerrequisitos.length > 0) {
        const parentSigla = course.prerrequisitos[0];
        const parentCourse = this.siglaToCourseMap.get(`${course.id_programa}:${parentSigla}`);
        if (parentCourse && parentCourse.id_materia !== course.id_materia) {
          course.id_materia_padre = parentCourse.id_materia;
        }
      }
    }

    // 3. Separar en Paso 1 (Nivel 1 sin padre) y Paso 2 (Nivel 2+ con prerrequisitos)
    for (const course of this.allCourses) {
      if (course.ciclo === 1 || course.id_materia_padre === null) {
        this.coursesLevel1.push(course);
      } else {
        this.coursesLevel2Plus.push(course);
      }
    }
  }

  /** Nombres de materias (reales del dump si hay, si no plausibles por área) y niveles del pensum. */
  private materiaNamesFor(prog: any, defaultLevels: number): { list: string[]; levels: number; source: 'dump' | 'plausible' } {
    const rows: CatalogRow[] = (this.realCatalogs['academico.pln_materias'] ?? []).filter((r) => r.id_programa === prog.id_programa);
    const junk = /CONVALID|PREUNIVERSIT|PREFACULT|\bPSA\b|HOMOLOG|NIVELACION|^OPTATIVA|OPTATIVA (PRIMERO|SEGUNDO|TERCERO|CUARTO|QUINTO|SEXTO|SEPTIMO|OCTAVO)|^OJO|DUMMY|PRUEBA/i;
    // Plan vigente: el id_plan más reciente con al menos 12 materias; si no, el conjunto más grande.
    const byPlan = new Map<string, CatalogRow[]>();
    for (const r of rows) {
      const k = r.id_plan || '';
      if (!byPlan.has(k)) byPlan.set(k, []);
      byPlan.get(k)!.push(r);
    }
    let chosen: CatalogRow[] = [];
    const plans = [...byPlan.keys()].filter((k) => k !== '').sort((a, b) => Number(b) - Number(a));
    for (const k of plans) if (byPlan.get(k)!.length >= 12) { chosen = byPlan.get(k)!; break; }
    if (chosen.length === 0) chosen = [...byPlan.values()].sort((a, b) => b.length - a.length)[0] ?? [];
    const seen = new Set<string>();
    const usable = chosen
      .filter((r) => r.materia && !junk.test(r.materia))
      .map((r) => ({ name: r.materia.toUpperCase().replace(/\s+/g, ' ').trim(), digit: Number((/^[A-Za-z]{2,4}(\d)/.exec(r.sigla) ?? [])[1] ?? 0), sigla: r.sigla }))
      .filter((r) => (seen.has(r.name) ? false : (seen.add(r.name), true)))
      .sort((a, b) => (a.digit || 99) - (b.digit || 99) || a.sigla.localeCompare(b.sigla));
    if (usable.length >= 8) {
      let levels = defaultLevels;
      if (usable.length < levels * 2) levels = Math.max(2, Math.ceil(usable.length / 4));
      return { list: usable.slice(0, levels * 4).map((r) => r.name), levels, source: 'dump' };
    }
    return { list: this.plausibleNames(prog, defaultLevels), levels: defaultLevels, source: 'plausible' };
  }

  /** Programas del generador sin materias en el dump (se documentan en docs/real-catalogs.md). */
  public readonly plausibleNamedPrograms: string[] = [];

  private plausibleNames(prog: any, levels: number): string[] {
    this.plausibleNamedPrograms.push(prog.id_programa);
    const short = String(prog.name)
      .replace(/\s+-\s+.*$/, '')
      .replace(/^(ING\.|TUS\.?|TEC\. MEDIO|TEC\. SUPERIOR|LICENCIATURA EN|PROG\.)\s*/i, '')
      .trim() || String(prog.name);
    const nouns = ['FUNDAMENTOS DE', 'TEORIA DE', 'TECNICAS DE', 'METODOS DE', 'TALLER DE', 'GESTION DE', 'LABORATORIO DE', 'PROYECTOS DE'];
    const roman = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
    const first = ['MATEMATICA GENERAL', 'COMUNICACION Y REDACCION TECNICA', `INTRODUCCION A ${short}`, 'INFORMATICA BASICA'];
    const last = ['PRACTICA PROFESIONAL', 'TALLER DE GRADO', 'SEMINARIO DE GRADO', 'ETICA PROFESIONAL'];
    const out: string[] = [];
    for (let lvl = 1; lvl <= levels; lvl++) {
      for (let m = 0; m < 4; m++) {
        if (lvl === 1) out.push(first[m]);
        else if (lvl === levels) out.push(last[m]);
        else out.push(`${nouns[(lvl + m * 2) % nouns.length]} ${short} ${roman[lvl - 2]}${m >= 2 ? ' - ' + (m === 2 ? 'APLICADA' : 'AVANZADA') : ''}`.replace(/\s+/g, ' '));
      }
    }
    return out;
  }

  /** Dificultad (desplazamiento logit de la prob. de aprobar; negativo = más difícil). */
  public difficultyOf(idMateria: number): number {
    return this.courseDifficulty.get(idMateria) ?? 0;
  }
  private courseDifficulty = new Map<number, number>();

  private static gaussian(): number {
    const u1 = Math.max(randomFloat(0, 1, 9), 1e-9);
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * randomFloat(0, 1, 9));
  }

  /**
   * Dificultad determinista por carrera y por materia (sorteo con la semilla): carreras de salud y
   * derecho más difíciles, ciclo 1 y materias "filtro" (8 %) más duras, y Tecnologías Emergentes
   * (caso de uso de la épica) con reprobación visible.
   */
  private initDifficulty(): void {
    const HARD_PROGRAMS: Record<string, number> = { MED: -0.5, ENF: -0.35, ODO: -0.4, DER: -0.3, TCS: -0.2, CIV: -0.3, MIN: -0.15, QMC: -0.25, FIS: -0.25, MAT: -0.25 };
    const programShift = new Map<string, number>();
    for (const p of this.programs) {
      programShift.set(p.id_programa, 0.85 * AcademicGenerator.gaussian() + (HARD_PROGRAMS[p.id_programa] ?? 0));
    }
    for (const c of this.allCourses) {
      let d = (programShift.get(c.id_programa) ?? 0) + 0.5 * AcademicGenerator.gaussian();
      if (c.ciclo === 1) d -= 0.3;
      if (randomFloat(0, 1, 6) < 0.08) d -= 0.8; // materia filtro
      if (/EMERGENTES/.test(c.materia)) d = (programShift.get(c.id_programa) ?? 0) - 1.5;
      this.courseDifficulty.set(c.id_materia, d);
    }
  }

  private createTeacher(prog: any, ordinal: number): EntityDocente {
    const id = this.nextDocenteId++;
    const gender = ordinal % 2 === 0 ? 'M' : 'F';
    const nombres = gender === 'M' ? sampleUniform(['CARLOS', 'ROBERTO', 'MARCO ANTONIO', 'VICTOR']) : sampleUniform(['PATRICIA', 'CARMEN', 'MARIA EUGENIA', 'ELENA']);
    const paterno = sampleUniform(['FLORES', 'RODRIGUEZ', 'QUISPE', 'CONDORI', 'ALVAREZ']);
    const materno = sampleUniform(['MAMANI', 'CHOQUE', 'LOPEZ', 'GOMEZ', 'TORREZ']);
    const ci = randomInt(1800000, 7900000).toString();
    const teacher: EntityDocente = {
      id_docente: id,
      nombres,
      paterno,
      materno,
      clave: 'pbkdf2_sha256$mock$hash',
      estado: 'A',
      ci,
      id_programa: prog.id_programa,
      tiempo: sampleWeighted(DOCENTES_TIEMPO),
      usuario: `doc_${prog.id_programa.toLowerCase()}_${ordinal}`,
    };
    this.teachers.push(teacher);
    this.teachersByProgram.get(prog.id_programa)!.push(teacher);
    return teacher;
  }

  /** Plantel mínimo inicial; crece bajo demanda según la carga de grupos. */
  private initTeachers(): void {
    for (const prog of this.programs) {
      this.teachersByProgram.set(prog.id_programa, []);
      for (let i = 1; i <= INITIAL_TEACHERS_PER_PROGRAM; i++) this.createTeacher(prog, i);
    }
  }

  /**
   * Genera una fila de dct_asignaciones por grupo (programa dueño de la
   * materia, materia, grupo, gestión, periodo). Los grupos de cada programa se
   * reparten por turnos entre sus docentes; el plantel crece lo necesario para
   * que nadie supere `maxGroupsPerTeacher` grupos en el mismo periodo.
   *
   * `tipo_docente` queda NULL y `estado` es 1 (90 %), 0 (5 %) o NULL (5 %), como en la OLTP real.
   */
  public assignGroupsForPeriod(
    gestion: number,
    periodo: number,
    groups: { id_programa: string; id_materia: number; id_grupo: number; cupo?: number }[]
  ): EntityAsignacionDocente[] {
    const byProgram = new Map<string, { id_programa: string; id_materia: number; id_grupo: number; cupo?: number }[]>();
    for (const g of groups) {
      let list = byProgram.get(g.id_programa);
      if (!list) byProgram.set(g.id_programa, (list = []));
      list.push(g);
    }

    const assignments: EntityAsignacionDocente[] = [];
    for (const idPrograma of [...byProgram.keys()].sort()) {
      const list = byProgram.get(idPrograma)!;
      list.sort((a, b) => a.id_materia - b.id_materia || a.id_grupo - b.id_grupo);
      const prog = this.programById.get(idPrograma);
      const pool = this.teachersByProgram.get(idPrograma)!;
      // Plantel activo del periodo: ceil(grupos / carga objetivo). Las altas amplían el plantel de la
      // carrera; las bajas (menos grupos) dejan docentes sin carga ese año.
      const needed = Math.max(1, Math.ceil(list.length / this.options.targetGroupsPerTeacher));
      while (pool.length < needed) this.createTeacher(prog, pool.length + 1);
      const loads = new Map<number, number>();

      list.forEach((g, i) => {
        // Grupo sin docente asignado: no genera fila en dct_asignaciones (como ~8 % de la OLTP real).
        if (this.options.unassignedGroupRate > 0 && chance(this.options.unassignedGroupRate)) return;
        // Reparto sesgado (cargas desiguales) sin superar el tope duro por docente.
        let idx = Math.floor(Math.pow(randomInt(0, 9999) / 10000, 1.4) * needed);
        let teacher = pool[idx];
        for (let probe = 0; probe < needed && (loads.get(teacher.id_docente) ?? 0) >= this.options.maxGroupsPerTeacher; probe++) {
          idx = (idx + 1) % needed;
          teacher = pool[idx];
        }
        loads.set(teacher.id_docente, (loads.get(teacher.id_docente) ?? 0) + 1);
        const roll = randomInt(1, 100);
        const asig: EntityAsignacionDocente = {
          id_dct_asignaciones: this.nextAsignacionId++,
          id_docente: teacher.id_docente,
          id_programa: g.id_programa,
          id_materia: g.id_materia,
          id_grupo: g.id_grupo,
          id_gestion: gestion,
          id_periodo: periodo,
          tipo_calificacion: 'N',
          se_elegido: 'N',
          cupo_max: g.cupo ?? this.options.groupCapacity,
          _estado: 'A',
          // Estado como en la OLTP real: mayoría 1, ~5 % 0 y algunos NULL.
          estado: roll <= 90 ? 1 : roll <= 95 ? 0 : null,
          tipo_docente: null,
        };
        assignments.push(asig);
        this.teacherAssignments.push(asig);
      });
    }
    return assignments;
  }

  /** Máximo de grupos por docente configurado (para exportar a metadatos). */
  public get maxGroupsPerTeacher(): number {
    return this.options.maxGroupsPerTeacher;
  }

  public getCoursesForProgramAndLevel(idPrograma: string, level: number): PreparedCourse[] {
    return this.coursesByProgramLevel.get(`${idPrograma}:${level}`) ?? [];
  }
}
