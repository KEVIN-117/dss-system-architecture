import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { loadAllCatalogs, resolveCatalogDirectory } from '../dist/loaders/catalogs.js';
import { initializeFaker } from '../dist/utils/discrete-cdf.js';
import { DemographicGenerator } from '../dist/generators/demographics.js';
import { SchoolGenerator } from '../dist/generators/schools.js';
import { AcademicGenerator } from '../dist/generators/academic.js';
import { LongitudinalCohortSimulator } from '../dist/generators/cohorts.js';
import { SqlEmitter } from '../dist/db/sql-emitter.js';
import { validateSafeEnvironment, createSeedMetadata, EXECUTE_ALLOWED_DATABASE } from '../dist/config/security.js';
import { InstitutionalScenario } from '../dist/scenarios/institutional-trend.js';

describe('Suite de Pruebas Unitarias y de Integración — DATA-001', () => {
  const catalogDir = resolveCatalogDirectory();
  const catalogs = loadAllCatalogs(catalogDir);

  it('1. Determinismo Estricto: Misma semilla produce idéntico dataset', () => {
    // Corrida A
    initializeFaker(9999);
    const demoA = new DemographicGenerator(catalogs.demographic, catalogs.geographic);
    const schoolA = new SchoolGenerator(catalogs.schools);
    const academicA = new AcademicGenerator(catalogs.facultiesAndCareers, catalogs.studyPlansAndCourses, 'test');
    const simA = new LongitudinalCohortSimulator(demoA, schoolA, academicA, catalogs.lookups);
    const resA = simA.simulate(50, 2020, 2022);

    // Corrida B (misma semilla 9999)
    initializeFaker(9999);
    const demoB = new DemographicGenerator(catalogs.demographic, catalogs.geographic);
    const schoolB = new SchoolGenerator(catalogs.schools);
    const academicB = new AcademicGenerator(catalogs.facultiesAndCareers, catalogs.studyPlansAndCourses, 'test');
    const simB = new LongitudinalCohortSimulator(demoB, schoolB, academicB, catalogs.lookups);
    const resB = simB.simulate(50, 2020, 2022);

    assert.equal(resA.uatfDatos.length, resB.uatfDatos.length);
    assert.equal(resA.alumnos.length, resB.alumnos.length);
    assert.equal(resA.notasPlanilla.length, resB.notasPlanilla.length);

    // Comparar los primeros 10 estudiantes
    for (let i = 0; i < 10; i++) {
      assert.equal(resA.uatfDatos[i].id_ra, resB.uatfDatos[i].id_ra);
      assert.equal(resA.uatfDatos[i].nombres, resB.uatfDatos[i].nombres);
      assert.equal(resA.uatfDatos[i].paterno, resB.uatfDatos[i].paterno);
      assert.equal(resA.uatfDatos[i].materno, resB.uatfDatos[i].materno);
      assert.equal(resA.uatfDatos[i].nro_dip, resB.uatfDatos[i].nro_dip);
    }
  });

  it('2. Variabilidad: Diferentes semillas producen diferentes resultados', () => {
    initializeFaker(1111);
    const demo1 = new DemographicGenerator(catalogs.demographic, catalogs.geographic);
    const p1 = demo1.generatePerson('M', 2020);

    initializeFaker(2222);
    const demo2 = new DemographicGenerator(catalogs.demographic, catalogs.geographic);
    const p2 = demo2.generatePerson('M', 2020);

    // Nombres o DIP deben diferir
    assert.notEqual(p1.nro_dip, p2.nro_dip);
  });

  it('3. Guarda de Seguridad: Rechaza terminantemente conexiones a producción', () => {
    assert.throws(
      () => validateSafeEnvironment('db.uatf.edu.bo', 'jachasun'),
      /SECURITY GUARD/
    );
    assert.throws(
      () => validateSafeEnvironment('prod-db.rds.amazonaws.com', 'jachasun'),
      /SECURITY GUARD/
    );
    assert.throws(
      () => validateSafeEnvironment('production-postgres', 'jachasun'),
      /SECURITY GUARD/
    );

    // Entornos locales permitidos (solo sobre la base aislada jachasun_test)
    assert.doesNotThrow(() => validateSafeEnvironment('localhost', 'jachasun_test'));
    assert.doesNotThrow(() => validateSafeEnvironment('127.0.0.1', 'jachasun_test'));
    assert.doesNotThrow(() => validateSafeEnvironment('postgres', 'jachasun_test'));
  });

  it('3b. Guarda de --execute: rechaza cualquier base distinta de jachasun_test', () => {
    for (const db of ['jachasun', 'postgres', 'jachasun_dev', 'jachasun_test2', 'otra']) {
      assert.throws(() => validateSafeEnvironment('localhost', db), /SECURITY GUARD/, db);
    }
    assert.equal(EXECUTE_ALLOWED_DATABASE, 'jachasun_test');
  });

  it('4. Ausencia de Columnas Fantasma: El SQL no contiene columnas obsoletas', () => {
    initializeFaker(12345);
    const demo = new DemographicGenerator(catalogs.demographic, catalogs.geographic);
    const school = new SchoolGenerator(catalogs.schools);
    const academic = new AcademicGenerator(catalogs.facultiesAndCareers, catalogs.studyPlansAndCourses, 'test');
    const sim = new LongitudinalCohortSimulator(demo, school, academic, catalogs.lookups);
    const res = sim.simulate(30, 2022, 2023);

    const metadata = createSeedMetadata(12345, 'test', 30, 2022, 2023, {});
    const sql = SqlEmitter.generateSql(res, academic, school, metadata);

    // Verificar que las columnas fantasma identificadas NO aparezcan
    assert.ok(!sql.includes('tiempo_estudio smallint'), 'No debe existir tiempo_estudio en alm_programas');
    assert.ok(!sql.includes('estado_postulacion'), 'No debe existir estado_postulacion');
    assert.ok(!sql.includes('nro_impresiones'), 'No debe existir nro_impresiones');
    assert.ok(!sql.includes('id_colegio_sie varchar'), 'No debe existir id_colegio_sie en uatf_datos');
    assert.ok(!sql.includes('_hash varchar'), 'No debe existir _hash en notas_planilla');

    // Comprobar que _tipo_academico = 'CAR' está presente para Apache Hop
    assert.ok(sql.includes("'CAR'"), "Debe incluir '_tipo_academico = CAR' requerido por Apache Hop");

    const cleanSql = SqlEmitter.generateSql(res, academic, school, metadata, true);
    assert.ok(cleanSql.includes("current_database() <> 'jachasun_test'"));
  });

  it('5. Cronología Académica y Regla DSA de Abandono', () => {
    initializeFaker(54321);
    const demo = new DemographicGenerator(catalogs.demographic, catalogs.geographic);
    const school = new SchoolGenerator(catalogs.schools);
    const academic = new AcademicGenerator(catalogs.facultiesAndCareers, catalogs.studyPlansAndCourses, 'test');
    const sim = new LongitudinalCohortSimulator(demo, school, academic, catalogs.lookups);
    const res = sim.simulate(60, 2018, 2024);

    // Cursados con abandono (bandera interna; `estado` no codifica abandono)
    const dropouts = res.notasPlanilla.filter((n) => n.abandono);
    assert.ok(dropouts.length > 0, 'Debe haber registros de abandono/deserción para alimentar PRED-002');

    // Comprobar que en los abandonos, sparcial es 0 (menos de 2 parciales según regla DSA)
    for (const d of dropouts) {
      assert.equal(d.sparcial, 0, 'En abandono según regla DSA no debe haber 2do parcial');
    }

    // Comprobar créditos > 0 en todas las materias
    for (const c of academic.allCourses) {
      assert.ok(c._creditos > 0, `Materia ${c.sigla} debe tener créditos mayores a 0`);
    }
  });

  it('5a. Ingresos por cohorte respetan el régimen anual y semestral', () => {
    initializeFaker(45678);
    const demo = new DemographicGenerator(catalogs.demographic, catalogs.geographic);
    const school = new SchoolGenerator(catalogs.schools);
    const academic = new AcademicGenerator(catalogs.facultiesAndCareers, catalogs.studyPlansAndCourses, 'test');
    const sim = new LongitudinalCohortSimulator(demo, school, academic, catalogs.lookups);
    const res = sim.simulate(100, 2020, 2020);
    const regimeByProgram = new Map(academic.programs.map((program) => [program.id_programa, program.regime]));
    const firstIntake = res.postulantes.filter((applicant) => applicant.id_periodo === 1);
    const secondSemesterIntake = res.postulantes.filter((applicant) => applicant.id_periodo === 2);

    // Convención Jachasun / DW 0045: los anuales usan el periodo 1 (gestión completa).
    assert.equal(firstIntake.length, 100);
    assert.equal(secondSemesterIntake.length, 30);
    assert.ok(res.postulantes.every((applicant) => applicant.id_periodo === 1 || applicant.id_periodo === 2));
    assert.ok(firstIntake.some((applicant) => regimeByProgram.get(applicant.id_programa) === 'A'));
    assert.ok(firstIntake.some((applicant) => regimeByProgram.get(applicant.id_programa) === 'S'));
    assert.equal(new Set(res.uatfDatos.map((person) => person.nro_dip)).size, res.uatfDatos.length);
    assert.ok(secondSemesterIntake.every((applicant) => regimeByProgram.get(applicant.id_programa) === 'S'));
    assert.ok(secondSemesterIntake.every((applicant) => applicant.fec_inscripcion.startsWith('2020-07-')));
    assert.ok(firstIntake.every((applicant) => applicant.fec_inscripcion.startsWith('2020-01-')));

    const alumnoRegime = new Map(res.alumnos.map((a) => [a.id_alumno, regimeByProgram.get(a.id_programa)]));
    assert.ok(res.notasPlanilla.every((n) => alumnoRegime.get(n.id_alumno) === 'S' || n.id_periodo === 1));
  });

  it('5b. Escenario decline-growth: declive 2010-2015 y crecimiento desde 2016', () => {
    initializeFaker(2026);
    const demo = new DemographicGenerator(catalogs.demographic, catalogs.geographic);
    const school = new SchoolGenerator(catalogs.schools);
    const academic = new AcademicGenerator(catalogs.facultiesAndCareers, catalogs.studyPlansAndCourses, 'test');
    const sim = new LongitudinalCohortSimulator(
      demo, school, academic, catalogs.lookups, InstitutionalScenario.parse('decline-growth')
    );
    const res = sim.simulate(120, 2005, 2026);
    const year = (g: number) => res.yearly.find((y) => y.gestion === g)!;
    const passRate = (g: number) => year(g).aprobados / (year(g).aprobados + year(g).reprobados);

    assert.equal(res.yearly.length, 22);
    assert.ok(year(2015).postulantes < 0.7 * year(2009).postulantes, 'La demanda debe caer hacia 2015');
    assert.ok(year(2026).postulantes > 2 * year(2015).postulantes, 'La demanda debe crecer desde 2016');
    assert.ok(passRate(2015) < passRate(2009), 'El rendimiento debe caer en el declive');
    assert.ok(passRate(2024) > passRate(2015), 'El rendimiento debe recuperarse');
    assert.ok(res.graduados.length > 0, 'Debe haber titulados');
    assert.ok(res.graduados.every((g) => g.nro_dip.length > 0));
  });

  it('5c. Escenario desconocido se rechaza', () => {
    assert.throws(() => InstitutionalScenario.parse('boom'), /Escenario desconocido/);
  });

  it('6. Integridad Topológica: Materias Ciclo 1 no tienen padre y Ciclo 2+ tienen padre', () => {
    const academic = new AcademicGenerator(catalogs.facultiesAndCareers, catalogs.studyPlansAndCourses, 'test');

    for (const c of academic.coursesLevel1) {
      assert.equal(c.id_materia_padre, null, `Materia ciclo 1 ${c.sigla} debe tener id_materia_padre NULL`);
    }

    // En coursesLevel2Plus, al menos las materias que tienen prerrequisitos deben tener id_materia_padre asignado
    const withPrereqs = academic.coursesLevel2Plus.filter((c) => c.prerrequisitos && c.prerrequisitos.length > 0);
    assert.ok(withPrereqs.length > 0, 'Debe haber materias de ciclo superior con prerrequisitos asignados');
    for (const c of withPrereqs) {
      assert.ok(c.id_materia_padre !== null, `Materia ${c.sigla} debe tener id_materia_padre resuelto`);
    }
  });

  // ---------------------------------------------------------------------------
  // Coherencia académica: dct, grupos, docentes, cursados cruzados, arrastres
  // ---------------------------------------------------------------------------
  function simulateMedium(seed: number, cohort: number, y0: number, y1: number, options: Record<string, number> = {}) {
    initializeFaker(seed);
    const demo = new DemographicGenerator(catalogs.demographic, catalogs.geographic);
    const school = new SchoolGenerator(catalogs.schools, catalogs.real['public.prs_colegios'] ?? []);
    const academic = new AcademicGenerator(catalogs.facultiesAndCareers, catalogs.studyPlansAndCourses, 'medium', options, catalogs.real);
    const sim = new LongitudinalCohortSimulator(demo, school, academic, catalogs.lookups, InstitutionalScenario.parse('decline-growth'));
    const res = sim.simulate(cohort, y0, y1);
    const owner = new Map(academic.allCourses.map((c) => [c.id_materia, c.id_programa]));
    const regime = new Map(academic.programs.map((p) => [p.id_programa, p.regime]));
    return { res, academic, owner, regime, school };
  }
  const dctKey = (p: string, m: number, g: number, y: number, per: number) => `${p}|${m}|${g}|${y}|${per}`;

  it('7. dct cubre todos los cursados; anual = periodo 1, semestral = 1-2', () => {
    const { res, academic, owner, regime } = simulateMedium(777, 1500, 2008, 2010, { unassignedGroupRate: 0 });
    const keys = new Set(academic.teacherAssignments.map((a) => dctKey(a.id_programa, a.id_materia, a.id_grupo, a.id_gestion, a.id_periodo)));
    assert.equal(keys.size, academic.teacherAssignments.length, 'La clave del dct debe ser única');
    const covered = res.notasPlanilla.filter((n) => keys.has(dctKey(owner.get(n.id_materia)!, n.id_materia, n.grupo, n.id_gestion, n.id_periodo))).length;
    assert.equal(covered, res.notasPlanilla.length, 'Cobertura de dct total con unassignedGroupRate = 0');
    const partial = simulateMedium(777, 1500, 2008, 2010, { unassignedGroupRate: 0.05 });
    const pk = new Set(partial.academic.teacherAssignments.map((a) => dctKey(a.id_programa, a.id_materia, a.id_grupo, a.id_gestion, a.id_periodo)));
    const pc = partial.res.notasPlanilla.filter((n) => pk.has(dctKey(partial.owner.get(n.id_materia)!, n.id_materia, n.grupo, n.id_gestion, n.id_periodo))).length / partial.res.notasPlanilla.length;
    assert.ok(pc < 1 && pc > 0.9, `Con 5 % de grupos sin docente la cobertura baja (${pc})`);
    for (const a of academic.teacherAssignments) {
      assert.equal(owner.get(a.id_materia), a.id_programa, 'dct pertenece al programa dueño de la materia');
      if (regime.get(a.id_programa) === 'A') assert.ok(a.id_periodo === 1 || a.id_periodo === 3, 'Anual => periodo 1 (o 3 = verano)');
      else assert.ok(a.id_periodo >= 1 && a.id_periodo <= 3, 'Semestral => periodos 1-2 (o 3 = verano)');
    }
    assert.ok(academic.teacherAssignments.some((a) => regime.get(a.id_programa) === 'A'), 'Debe haber dct de programas anuales');
    assert.ok(academic.teacherAssignments.some((a) => a.id_periodo === 2), 'Debe haber dct del periodo 2');
    assert.ok(academic.teacherAssignments.some((a) => a.id_periodo === 3), 'Debe haber dct de verano (periodo 3)');
  });

  it('8. Grupos: más de uno, sin exceder el cupo; docentes con tipo, estado y carga acotada', () => {
    const { res, academic } = simulateMedium(778, 3000, 2008, 2009, { groupCapacity: 30, groupCapacityMin: 30, maxGroupsPerTeacher: 3, targetGroupsPerTeacher: 2.5, unassignedGroupRate: 0 });
    const size = new Map<string, number>();
    for (const n of res.notasPlanilla) {
      const k = `${n.id_materia}|${n.grupo}|${n.id_gestion}|${n.id_periodo}`;
      size.set(k, (size.get(k) ?? 0) + 1);
    }
    assert.ok(Math.max(...res.notasPlanilla.map((n) => n.grupo)) > 1, 'Debe existir más de un grupo');
    assert.ok(Math.max(...size.values()) <= 30, 'Ningún grupo supera el cupo');
    assert.ok(res.programaciones.every((p) => p.id_grupo >= 1));
    const progGroup = new Map(res.programaciones.map((p) => [`${p.id_alumno}|${p.id_materia}|${p.id_gestion}|${p.id_periodo}`, p.id_grupo]));
    assert.ok(res.notasPlanilla.every((n) => progGroup.get(`${n.id_alumno}|${n.id_materia}|${n.id_gestion}|${n.id_periodo}`) === n.grupo), 'Mismo grupo en programación y acta');
    const load = new Map<string, number>();
    for (const a of academic.teacherAssignments) {
      assert.equal(a.cupo_max, 30);
      assert.ok(a.estado === 1 || a.estado === 0 || a.estado === null);
      assert.equal(a.tipo_docente, null, 'tipo_docente NULL como en la OLTP real');
      assert.notEqual(a.id_docente, 0);
      const k = `${a.id_docente}|${a.id_gestion}|${a.id_periodo}`;
      load.set(k, (load.get(k) ?? 0) + 1);
    }
    assert.ok(Math.max(...load.values()) <= 3, 'Carga docente <= maxGroupsPerTeacher');
  });

  it('9. Cursados de otra carrera: 3-5 %, misma facultad, con dct del programa dueño', () => {
    const { res, academic, owner } = simulateMedium(779, 2500, 2009, 2011, { unassignedGroupRate: 0 });
    const progOf = new Map(res.alumnos.map((a) => [a.id_alumno, a.id_programa]));
    const fac = new Map(academic.programs.map((p) => [p.id_programa, p.id_facultad_numeric]));
    const cross = res.notasPlanilla.filter((n) => owner.get(n.id_materia) !== progOf.get(n.id_alumno));
    const rate = cross.length / res.notasPlanilla.length;
    assert.ok(rate >= 0.03 && rate <= 0.05, `Tasa de cursados cruzados ${(rate * 100).toFixed(2)} % fuera de 3-5 %`);
    const keys = new Set(academic.teacherAssignments.map((a) => dctKey(a.id_programa, a.id_materia, a.id_grupo, a.id_gestion, a.id_periodo)));
    for (const n of cross) {
      assert.equal(fac.get(owner.get(n.id_materia)!), fac.get(progOf.get(n.id_alumno)!), 'Misma facultad');
      assert.ok(keys.has(dctKey(owner.get(n.id_materia)!, n.id_materia, n.grupo, n.id_gestion, n.id_periodo)));
    }
    const none = simulateMedium(779, 800, 2009, 2010, { crossProgramRate: 0 });
    const p2 = new Map(none.res.alumnos.map((a) => [a.id_alumno, a.id_programa]));
    assert.ok(none.res.notasPlanilla.every((n) => none.owner.get(n.id_materia) === p2.get(n.id_alumno)), 'Con tasa 0 no hay cruzados');
  });

  it('10. Intentos por (alumno, materia): recursados frecuentes, tope maxAttempts', () => {
    const { res } = simulateMedium(780, 2000, 2010, 2016);
    const attempts = new Map<string, number>();
    for (const n of res.notasPlanilla) {
      const k = `${n.id_alumno}|${n.id_materia}`;
      attempts.set(k, (attempts.get(k) ?? 0) + 1);
    }
    assert.ok(Math.max(...attempts.values()) <= 6);
    assert.ok([...attempts.values()].some((c) => c >= 2), 'Debe haber recursados');
  });

  it('11. Postulantes admitidos y alumnos son la misma persona (mismo id_alumno)', () => {
    const { res } = simulateMedium(781, 800, 2008, 2010);
    const post = new Map(res.postulantes.map((p) => [p.id_alumno, p]));
    assert.equal(post.size, res.postulantes.length, 'id_alumno de postulantes único');
    const admitted = res.postulantes.filter((p) => p.estado === 'A');
    assert.equal(admitted.length, res.alumnos.length);
    const firstYear = new Map<number, number>();
    for (const n of res.notasPlanilla) firstYear.set(n.id_alumno, Math.min(firstYear.get(n.id_alumno) ?? 9999, n.id_gestion));
    for (const a of res.alumnos) {
      const p = post.get(a.id_alumno)!;
      assert.ok(p, 'Alumno sin postulante');
      assert.equal(p.id_ra, a.id_ra);
      assert.equal(p.id_programa, a.id_programa);
      assert.equal(a.id_postulante, p.id_alumno);
      if (firstYear.has(a.id_alumno)) assert.ok(p.id_gestion <= firstYear.get(a.id_alumno)!);
    }
  });

  it('12. Determinismo extendido: mismos grupos y dct con la misma semilla', () => {
    const a = simulateMedium(4242, 400, 2012, 2013);
    const b = simulateMedium(4242, 400, 2012, 2013);
    assert.deepEqual(a.academic.teacherAssignments, b.academic.teacherAssignments);
    assert.deepEqual(a.res.notasPlanilla.slice(0, 200).map((n) => n.grupo), b.res.notasPlanilla.slice(0, 200).map((n) => n.grupo));
  });

  it('13. El SQL emite dct con estado, tipo_docente y cupo; alumnos con id_postulante', () => {
    const { res, academic, school } = simulateMedium(782, 300, 2012, 2012);
    const metadata = createSeedMetadata(782, 'medium', 300, 2012, 2012, {});
    const sql = SqlEmitter.generateSql(res, academic, school, metadata);
    assert.ok(sql.includes('estado, tipo_docente'));
    assert.ok(!sql.includes("(0, 'SIN', 'ASIGNAR'"));
    assert.ok(sql.includes('_fecha_registro, id_postulante'));
    assert.ok(sql.includes('1, 2, \'NORMAL\''), 'nro_max_arrastres = 2 en alm_programas');
  });

  // ---------------------------------------------------------------------------
  // Épocas 7+: admisión real, verano, stock inicial, rampa de carreras
  // ---------------------------------------------------------------------------
  function simulateWarm(seed: number, cohort: number, y0: number, y1: number, warmup: number) {
    initializeFaker(seed);
    const demo = new DemographicGenerator(catalogs.demographic, catalogs.geographic);
    const school = new SchoolGenerator(catalogs.schools, catalogs.real['public.prs_colegios'] ?? []);
    const academic = new AcademicGenerator(catalogs.facultiesAndCareers, catalogs.studyPlansAndCourses, 'medium', { unassignedGroupRate: 0 }, catalogs.real);
    const sim = new LongitudinalCohortSimulator(demo, school, academic, catalogs.lookups, InstitutionalScenario.parse('decline-growth'));
    const res = sim.simulate(cohort, y0, y1, warmup);
    return { res, academic };
  }

  it('14. Admisión con códigos numéricos reales; id_acceso = código en texto', () => {
    const { res } = simulateMedium(790, 3000, 2010, 2011);
    const share = (codes: number[]) => res.postulantes.filter((p) => codes.includes(p.examen)).length / res.postulantes.length;
    assert.ok(res.postulantes.every((p) => p.id_acceso === String(p.examen)), 'id_acceso es el código como texto');
    assert.ok(res.postulantes.every((p) => !['PA', 'CN', 'EX', 'ID'].includes(p.id_acceso)));
    assert.ok(share([1, 3, 20, 44]) > 0.5 && share([1, 3, 20, 44]) < 0.8, 'PSA 50-80 %');
    assert.ok(share([2, 4, 35]) > 0.08 && share([2, 4, 35]) < 0.27, 'CPU 8-27 %');
    assert.ok(share([5]) > 0.02 && share([5]) < 0.15, 'ID 2-15 %');
    assert.ok(share([6]) > 0.01 && share([6]) < 0.04, 'AEA 1-4 %');
  });

  it('15. Stock inicial: ingresos previos sin cursados; verano (periodo 3) con dct', () => {
    const { res, academic } = simulateWarm(791, 2500, 2010, 2012, 4);
    assert.ok(res.postulantes.some((p) => p.id_gestion < 2010), 'Postulantes del stock inicial existen');
    assert.ok(res.notasPlanilla.every((n) => n.id_gestion >= 2010), 'Sin cursados antes de y0');
    const firstYear = new Map<number, number>();
    for (const n of res.notasPlanilla) firstYear.set(n.id_alumno, Math.min(firstYear.get(n.id_alumno) ?? 9999, n.id_gestion));
    const admission = new Map(res.postulantes.map((p) => [p.id_alumno, p.id_gestion]));
    assert.ok([...firstYear].every(([a, y]) => admission.get(a)! <= y));
    const stockStudents = res.alumnos.filter((a) => a.fec_inscripcion < '2010-01-01').length;
    assert.ok(stockStudents > 0 && res.notasPlanilla.some((n) => firstYear.get(n.id_alumno) === 2010 && admission.get(n.id_alumno)! < 2010), 'El stock cursa desde y0');
    assert.ok(res.notasPlanilla.some((n) => n.id_periodo === 3), 'Debe haber cursados de verano');
    assert.ok(academic.teacherAssignments.some((a) => a.id_periodo === 3));
    assert.ok(res.matriculas.some((m) => m.id_periodo === 3));
  });

  it('16. Rampa de carreras activas (~43 al inicio, más hacia 2019) y distribución de notas', () => {
    const { res, academic } = simulateWarm(792, 3000, 2005, 2019, 3);
    const owner = new Map(academic.allCourses.map((c) => [c.id_materia, c.id_programa]));
    const active = (y: number) => new Set(res.notasPlanilla.filter((n) => n.id_gestion === y).map((n) => owner.get(n.id_materia))).size;
    assert.ok(active(2005) >= 40 && active(2005) <= 46, `Carreras activas en 2005: ${active(2005)}`);
    assert.ok(active(2019) >= 52 && active(2019) <= 58, `Carreras activas en 2019: ${active(2019)}`);
    const zero = res.notasPlanilla.filter((n) => n.nota === 0).length / res.notasPlanilla.length;
    assert.ok(zero > 0.15 && zero < 0.25, `Notas en cero ${(zero * 100).toFixed(1)} %`);
  });

  it('17. seed-loader: load-order.txt coincide con las tablas que exporta el pipeline', () => {
    const root = path.resolve(process.cwd());
    const pipeline = fs.readFileSync(path.join(root, 'docker', 'pipeline.sh'), 'utf-8');
    const exported = /TABLES="([^"]+)"/.exec(pipeline)![1].split(/\s+/).filter(Boolean);
    const order = fs.readFileSync(path.join(root, 'loader', 'load-order.txt'), 'utf-8')
      .split(String.fromCharCode(10)).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
    assert.deepEqual(order, exported, 'El orden de carga debe ser el del export (dependencias primero)');
    assert.ok(order.indexOf('academico.alm_programas') < order.indexOf('academico.pln_materias'));
    assert.ok(order.indexOf('academico.pln_materias') < order.indexOf('academico.dct_asignaciones'));
    assert.ok(order.indexOf('academico.alumnos') < order.indexOf('academico.notas_planilla'));
    assert.ok(order.indexOf('public.uatf_datos') < order.indexOf('academico.alumnos'));
  });

  // ---------------------------------------------------------------------------
  // Catálogos reales del dump (solo institucionales), nombres de materias, dificultad, estado y mesa
  // ---------------------------------------------------------------------------
  it('18. Catálogos reales: solo tablas y columnas institucionales (nada de personas)', () => {
    const dir = path.join(catalogDir, 'real');
    const allow = JSON.parse(fs.readFileSync(path.join(dir, '_allowlist.json'), 'utf-8'));
    const forbiddenTables = /(^|[.])(alumnos|postulantes|uatf_datos|docentes|notas_planilla|alm_programaciones|matriculas|dct_asignaciones|graduados|cajas_transacciones|valores_transacciones|personas|usuarios)$/;
    const personalColumn = /(director|decano|dire[cc]ion|email|mail|telefono|fax|casilla|clave|password|hash|token|nro_dip|^ci$|id_ra|nombres|paterno|materno|escudo|imagen|firma|foto|usuario|ult_usuario|_id_usuario|web)/i;
    for (const [table, spec] of Object.entries<any>(allow)) {
      if (table.startsWith('_')) continue;
      assert.ok(!forbiddenTables.test(table), `Tabla prohibida en la allowlist: ${table}`);
      for (const col of spec.columns) assert.ok(!personalColumn.test(col), `Columna personal en la allowlist: ${table}.${col}`);
    }
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.csv'));
    assert.ok(files.length >= 10, 'Deben existir los catálogos extraídos');
    for (const f of files) {
      const table = f.slice(0, -4);
      assert.ok(allow[table], `CSV sin entrada en la allowlist: ${f}`);
      const header = fs.readFileSync(path.join(dir, f), 'utf-8').split(String.fromCharCode(10))[0].trim().split(',');
      assert.deepEqual(header, allow[table].columns, `Columnas distintas de la allowlist en ${f}`);
    }
  });

  it('19. Nombres de materias reales (sin "NIVEL n ASIGNATURA m") y Tecnologías Emergentes en SIS', () => {
    const { academic } = simulateMedium(795, 200, 2010, 2010);
    assert.ok(academic.allCourses.every((c) => !/NIVEL [0-9]+ ASIGNATURA [0-9]+/.test(c.materia)), 'No debe haber nombres genéricos');
    const te = academic.allCourses.filter((c) => c.id_programa === 'SIS' && /EMERGENTES/i.test(c.materia));
    assert.equal(te.length, 1);
    assert.ok(te[0].ciclo >= 8 && te[0].ciclo <= 10, `Ciclo de TE: ${te[0].ciclo}`);
    // Programas con materias en el dump usan sus nombres reales (p. ej. Ing. Informática).
    const inf = academic.allCourses.filter((c) => c.id_programa === 'INF').map((c) => c.materia);
    assert.ok(inf.some((n) => /PROGRAMACION/.test(n)), 'INF debe tener nombres reales del dump');
    // Los programas sin materias en el dump se declaran (nombres plausibles por área).
    assert.ok(academic.plausibleNamedPrograms.length > 0 && academic.plausibleNamedPrograms.length < 40);
  });

  it('20. Dificultad determinista por carrera y materia; TE es materia difícil', () => {
    const a = simulateMedium(796, 100, 2010, 2010).academic;
    const b = simulateMedium(796, 100, 2010, 2010).academic;
    const c = simulateMedium(797, 100, 2010, 2010).academic;
    const diff = (g: typeof a) => g.allCourses.map((x) => g.difficultyOf(x.id_materia));
    assert.deepEqual(diff(a), diff(b), 'Misma semilla => misma dificultad');
    assert.notDeepEqual(diff(a), diff(c), 'Otra semilla => otra dificultad');
    const mean = (v: number[]) => v.reduce((x, y) => x + y, 0) / v.length;
    const byProgram = new Map<string, number[]>();
    for (const x of a.allCourses) byProgram.set(x.id_programa, [...(byProgram.get(x.id_programa) ?? []), a.difficultyOf(x.id_materia)]);
    const means = [...byProgram.values()].map(mean);
    assert.ok(Math.max(...means) - Math.min(...means) > 1, 'Dispersión entre carreras');
    const level1 = a.allCourses.filter((x) => x.ciclo === 1).map((x) => a.difficultyOf(x.id_materia));
    const upper = a.allCourses.filter((x) => x.ciclo > 3).map((x) => a.difficultyOf(x.id_materia));
    assert.ok(mean(level1) < mean(upper), 'Ciclo 1 más difícil');
  });

  it('21. Contraste de aprobación por carrera, estado casi siempre A y examen de mesa coherente', () => {
    const { res, academic } = simulateMedium(798, 4000, 2010, 2013);
    const progOf = new Map(res.alumnos.map((al) => [al.id_alumno, al.id_programa]));
    const perProgram = new Map<string, [number, number]>();
    for (const n of res.notasPlanilla) {
      const k = progOf.get(n.id_alumno)!;
      const e = perProgram.get(k) ?? [0, 0];
      e[0]++;
      if (Math.max(n.nota, n.nota_2da, n.nota_ex_mesa ?? 0) >= 51) e[1]++;
      perProgram.set(k, e);
    }
    const rates = [...perProgram.values()].filter(([t]) => t >= 400).map(([t, ok]) => (100 * ok) / t).sort((x, y) => x - y);
    assert.ok(rates.length >= 20);
    const p10 = rates[Math.floor(0.1 * (rates.length - 1))];
    const p90 = rates[Math.floor(0.9 * (rates.length - 1))];
    assert.ok(p90 - p10 >= 10, `Dispersión por carrera p10 ${p10.toFixed(1)} p90 ${p90.toFixed(1)}`);
    const aShare = res.notasPlanilla.filter((n) => n.estado === 'A').length / res.notasPlanilla.length;
    assert.ok(aShare >= 0.97, `estado A ${aShare}`);
    assert.ok(res.notasPlanilla.some((n) => n.estado === 'A' && n.nota < 51), "'A' no significa aprobado");
    // Como la OLTP real 2005-2022: nota_ex_mesa = 0 en ~100 % de las filas; > 0 es rarísimo y coherente.
    assert.ok(res.notasPlanilla.every((n) => n.nota_ex_mesa !== null && n.nota_ex_mesa !== undefined));
    assert.ok(res.notasPlanilla.filter((n) => n.nota_ex_mesa === 0).length > 0.99 * res.notasPlanilla.length);
    const mesa = res.notasPlanilla.filter((n) => n.nota_ex_mesa > 0);
    assert.ok(mesa.length < 0.005 * res.notasPlanilla.length);
    assert.ok(mesa.every((n) => n.nota < 51 && n.nota_2da < 51 && n.nota >= 31), 'Mesa coherente con la nota final');
    const abandono = res.notasPlanilla.filter((n) => n.abandono);
    assert.ok(abandono.every((n) => n.sparcial === 0), 'Abandono se identifica por bandera/observación, no por estado');
    assert.ok(academic.allCourses.length > 0);
  });
});
