import { fakerES as faker } from '@faker-js/faker';
import type {
  CourseCatalogItem,
  EntityDocente,
  EntityAsignacionDocente,
} from '../types/index.js';
import type { WeightedItem } from '../types/index.js';
import { sampleUniform, sampleWeighted, randomInt, chance } from '../utils/discrete-cdf.js';
import { resolveSimulationOptions, type SimulationOptions } from '../config/simulation.js';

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
    options: Partial<SimulationOptions> = {}
  ) {
    this.options = resolveSimulationOptions(options);
    this.initFaculties();
    this.initPrograms();
    this.initCurricula();
    for (const c of this.allCourses) {
      const key = `${c.id_programa}:${c.ciclo}`;
      let list = this.coursesByProgramLevel.get(key);
      if (!list) this.coursesByProgramLevel.set(key, (list = []));
      list.push(c);
    }
    for (const p of this.programs) this.programById.set(p.id_programa, p);
    this.initTeachers();
  }

  private initFaculties(): void {
    this.faculties = this.facultiesCatalog.faculties.map((f: any) => ({
      id_facultad: f.id_facultad_numeric,
      facultad: f.name,
      facu_abre: f.abbreviation || f.name.substring(0, 10),
    }));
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
  }

  private initCurricula(): void {
    let nextMateriaId = 100;
    const curricula = this.curriculaCatalog.programs_curricula || {};

    // 1. Asignar materias de los programas con pensum definido
    for (const prog of this.programs) {
      const progCurriculum = curricula[prog.id_programa];
      if (progCurriculum && Array.isArray(progCurriculum.courses)) {
        for (const c of progCurriculum.courses) {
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
        // Generar un pensum mínimo procedural (4 materias por nivel para 5 niveles)
        const totalLevels = prog.regime === 'A' ? 5 : 8;
        for (let lvl = 1; lvl <= totalLevels; lvl++) {
          for (let m = 1; m <= 4; m++) {
            const courseId = nextMateriaId++;
            const sigla = fallbackCourseSigla(prog.id_programa, lvl, m);
            const prepared: PreparedCourse = {
              id_materia: courseId,
              sigla,
              materia: `${prog.name} NIVEL ${lvl} ASIGNATURA ${m}`,
              ciclo: lvl,
              _creditos: 4,
              hrs_teoricas: 4,
              hrs_practicas: 2,
              hrs_laboratorio: 0,
              nota_minima: 51,
              id_materia_padre: null,
              id_programa: prog.id_programa,
              id_plan: 2018,
              materia_graduacion: lvl === totalLevels && m === 1 ? 'SI' : 'NO',
              prerrequisitos: lvl > 1 ? [fallbackCourseSigla(prog.id_programa, lvl - 1, m)] : [],
            };
            this.siglaToCourseMap.set(`${prog.id_programa}:${sigla}`, prepared);
            this.allCourses.push(prepared);
          }
        }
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
