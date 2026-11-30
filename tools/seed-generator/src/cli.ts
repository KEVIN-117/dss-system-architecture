#!/usr/bin/env node

import { Command } from 'commander';
import pc from 'picocolors';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

import { loadAllCatalogs, resolveCatalogDirectory } from './loaders/catalogs.js';
import { initializeFaker } from './utils/discrete-cdf.js';
import { DemographicGenerator } from './generators/demographics.js';
import { SchoolGenerator } from './generators/schools.js';
import { AcademicGenerator } from './generators/academic.js';
import { LongitudinalCohortSimulator } from './generators/cohorts.js';
import { resolveSimulationOptions } from './config/simulation.js';
import { SqlEmitter } from './db/sql-emitter.js';
import { DatabaseClient } from './db/client.js';
import { InstitutionalScenario } from './scenarios/institutional-trend.js';
import { DatasetExporter } from './export/dataset-exporter.js';
import {
  getSafeDatabaseConfig,
  createSeedMetadata,
  validateSafeEnvironment,
} from './config/security.js';

/**
 * Convocatoria base de primer periodo (postulantes de TODAS las carreras en un
 * año de línea base; el segundo ingreso suma 30 %). Con medium = 7000 la línea
 * base 2005-2009 admite ~5.800 estudiantes/año en las 86 carreras (ver README).
 */
const DEFAULT_COHORT_SIZE: Record<string, number> = { test: 150, medium: 6300, full: 1500 };

/** Tablas de hechos/maestros que el seed puebla; deben estar vacías si no se usa --clean. */
const NON_EMPTY_GUARD_TABLES = [
  'public.uatf_datos', 'public.postulantes', 'academico.alumnos', 'academico.pln_materias',
  'academico.docentes', 'academico.dct_asignaciones', 'academico.alm_programaciones', 'academico.notas_planilla',
];

const program = new Command();

program
  .name('seed-generator')
  .description(
    'Generador reproducible de datos académicos 100% ficticios para la base OLTP simulada (DATA-001 / Issue #206)'
  )
  .version('1.0.0')
  .option('-s, --seed <number>', 'Semilla determinista para Faker', '12345')
  .option('-p, --profile <profile>', 'Perfil de generación (test | medium | full)', 'test')
  .option('-c, --cohort-size <number>', 'Cantidad de postulantes por ingreso académico')
  .option('--start-year <number>', 'Año inicial de simulación longitudinal', '2000')
  .option('--end-year <number>', 'Año final de simulación longitudinal (incluye horizonte para etiquetas)', '2026')
  .option('--dry-run', 'Simular en memoria y emitir resumen métrico sin conectar a la BD', false)
  .option('-o, --output-sql <path>', 'Ruta de archivo para guardar el script SQL generado')
  .option('--clean', 'Incluir truncado controlado previo en orden inverso de dependencias', false)
  .option('--execute', 'Ejecutar inserción en la base de datos PostgreSQL local', false)
  .option('--catalogs-dir <path>', 'Ruta personalizada al directorio de catálogos JSON')
  .option('--scenario <name>', 'Escenario institucional (stable | decline-growth)', 'stable')
  .option('--group-capacity <number>', 'Cupo máximo por grupo (paralelo); el cupo de cada materia/periodo se sortea entre el mínimo y este valor', '400')
  .option('--group-capacity-min <number>', 'Cupo mínimo sorteado por materia/periodo', '30')
  .option('--target-groups-per-teacher <number>', 'Carga media objetivo de grupos por docente y periodo', '3.5')
  .option('--warmup-years <number>', 'Años de ingresos previos a --start-year para generar el stock inicial de alumnos (sin cursados emitidos)', '5')
  .option('--max-groups-per-teacher <number>', 'Tope duro de grupos por docente en un mismo periodo', '8')
  .option('--cross-program-rate <number>', 'Fracción de cursados de materias de otra carrera de la misma facultad', '0.04')
  .option('--unassigned-group-rate <number>', 'Fracción de grupos sin fila en dct_asignaciones (sin docente)', '0.02')
  .option('--export-dir <path>', 'Directorio del paquete de dataset (SQL + KPIs del escenario + manifiesto)')
  .action(async (options) => {
    const startTime = Date.now();

    const seed = parseInt(options.seed, 10);
    const profile = options.profile as 'test' | 'medium' | 'full';
    const startYear = parseInt(options.startYear, 10);
    const endYear = parseInt(options.endYear, 10);
    const scenario = InstitutionalScenario.parse(options.scenario);
    const simOptions = resolveSimulationOptions({
      groupCapacity: parseInt(options.groupCapacity, 10),
      groupCapacityMin: parseInt(options.groupCapacityMin, 10),
      targetGroupsPerTeacher: parseFloat(options.targetGroupsPerTeacher),
      maxGroupsPerTeacher: parseInt(options.maxGroupsPerTeacher, 10),
      crossProgramRate: parseFloat(options.crossProgramRate),
      unassignedGroupRate: parseFloat(options.unassignedGroupRate),
    });

    let cohortSize = options.cohortSize ? parseInt(options.cohortSize, 10) : undefined;
    if (!cohortSize) {
      cohortSize = DEFAULT_COHORT_SIZE[profile] ?? DEFAULT_COHORT_SIZE.test;
    }

    console.log(pc.bold(pc.cyan('\n======================================================================')));
    console.log(pc.bold(pc.cyan(' UATF SYNTHETIC SEED GENERATOR (DATA-001 / Issue #206)')));
    console.log(pc.bold(pc.cyan('======================================================================')));
    console.log(pc.gray(`• Semilla determinista : `) + pc.yellow(seed.toString()));
    console.log(pc.gray(`• Perfil seleccionado  : `) + pc.green(profile));
    console.log(pc.gray(`• Cohorte por ingreso  : `) + pc.white(`${cohortSize} postulantes`));
    console.log(pc.gray(`• Escenario            : `) + pc.white(scenario.name));
    console.log(pc.gray(`• Rango temporal       : `) + pc.white(`${startYear} a ${endYear} (${endYear - startYear + 1} gestiones)`));
    console.log(pc.gray(`• Modo de ejecución    : `) + (options.dryRun ? pc.magenta('DRY-RUN (Simulación)') : options.execute ? pc.red('EXECUTE (PostgreSQL)') : pc.blue('SQL GENERATION')));

    try {
      // 1. Carga de Catálogos Validados
      console.log(pc.blue('\n[1/5] Cargando catálogos de referencia...'));
      const catalogDir = options.catalogsDir || resolveCatalogDirectory();
      console.log(pc.gray(`      Ubicación: ${catalogDir}`));
      const catalogs = loadAllCatalogs(catalogDir);
      console.log(pc.green('      ✓ Catálogos JSON cargados exitosamente.'));

      // 2. Inicialización de Motores y Faker
      console.log(pc.blue('\n[2/5] Inicializando generador determinista...'));
      initializeFaker(seed);
      const demoGen = new DemographicGenerator(catalogs.demographic, catalogs.geographic);
      const schoolGen = new SchoolGenerator(catalogs.schools, catalogs.real['public.prs_colegios'] ?? []);
      const academicGen = new AcademicGenerator(catalogs.facultiesAndCareers, catalogs.studyPlansAndCourses, profile, simOptions, catalogs.real);
      console.log(pc.green(`      ✓ Estructura académica: ${academicGen.faculties.length} facultades, ${academicGen.programs.length} carreras, ${academicGen.allCourses.length} asignaturas.`));
      console.log(pc.gray(`      • Grupos: cupo ${simOptions.groupCapacity}, ≤ ${simOptions.maxGroupsPerTeacher} grupos/docente, cursados cruzados ${(simOptions.crossProgramRate * 100).toFixed(1)} %`));
      console.log(pc.green(`      ✓ Unidades educativas: ${schoolGen.getAllSchools().length} colegios registrados.`));

      // 3. Simulación longitudinal de cohortes (horizonte predeterminado 2000–2026)
      console.log(pc.blue(`\n[3/5] Simulando cohortes longitudinales (${startYear} - ${endYear})...`));
      // Guardar a archivo si se solicitó o por defecto en out/
      const exportDir = options.exportDir ? path.resolve(options.exportDir) : null;
      const outputSqlPath = options.outputSql
        || (exportDir ? path.join(exportDir, 'sql', 'seed_oltp.sql') : null)
        || (options.dryRun ? null : path.resolve(process.cwd(), 'seed_uatf_repro.sql'));

      // Sin --execute, programaciones y notas (millones de filas) se vuelcan a disco por periodo.
      const spoolDir = !options.execute && outputSqlPath
        ? fs.mkdtempSync(path.join(os.tmpdir(), 'seed-spool-'))
        : undefined;
      const simulator = new LongitudinalCohortSimulator(demoGen, schoolGen, academicGen, catalogs.lookups, scenario, { spoolDir });
      const simResult = simulator.simulate(cohortSize, startYear, endYear, parseInt(options.warmupYears, 10));
      simulator.closeSpool();
      console.log(pc.green(`      ✓ Postulaciones procesadas: ${simResult.postulantes.length}`));
      console.log(pc.green(`      ✓ Estudiantes admitidos matriculados: ${simResult.alumnos.length}`));
      console.log(pc.green(`      ✓ Inscripciones a materias: ${simResult.programacionesCount}`));
      console.log(pc.green(`      ✓ Actas de notas consolidadas: ${simResult.notasCount}`));
      console.log(pc.green(`      ✓ Estudiantes graduados/titulados: ${simResult.graduados.length}`));
      console.log(pc.green(`      ✓ Cuerpo docente: ${academicGen.teachers.length} docentes; ${academicGen.teacherAssignments.length} asignaciones (grupos).`));

      // 4. Metadatos y Emisión SQL
      console.log(pc.blue('\n[4/5] Ensamblando grafo topológico y sentencias SQL...'));
      const counts: Record<string, number> = {
        'public.uatf_datos': simResult.uatfDatos.length,
        'public.postulantes': simResult.postulantes.length,
        'academico.alumnos': simResult.alumnos.length,
        'public.matriculas': simResult.matriculas.length,
        'public.cajas_transacciones': simResult.cajasTransacciones.length,
        'public.valores_transacciones': simResult.valoresTransacciones.length,
        'academico.alm_programaciones': simResult.programacionesCount,
        'academico.notas_planilla': simResult.notasCount,
        'actas_graduacion.graduados': simResult.graduados.length,
        'academico.docentes': academicGen.teachers.length,
        'academico.dct_asignaciones': academicGen.teacherAssignments.length,
        'academico.pln_materias': academicGen.allCourses.length,
        'public.prs_colegios': schoolGen.getAllSchools().length,
      };

      const metadata = createSeedMetadata(seed, profile, cohortSize, startYear, endYear, counts);
      metadata.scenario = scenario.name;
      metadata.simulation = { ...simOptions };
      // --execute necesita el script en memoria; en los demás casos se escribe en
      // streaming (millones de filas no caben en un único string).
      let sqlContent: string | null = null;
      if (options.execute) {
        sqlContent = SqlEmitter.generateSql(simResult, academicGen, schoolGen, metadata, options.clean);
        if (outputSqlPath) SqlEmitter.saveToFile(outputSqlPath, sqlContent);
      } else if (outputSqlPath) {
        const bytes = SqlEmitter.writeSqlFile(outputSqlPath, simResult, academicGen, schoolGen, metadata, options.clean);
        console.log(pc.green(`      ✓ Script SQL determinista emitido en: ${outputSqlPath} (${(bytes / 1024 / 1024).toFixed(2)} MB)`));
      }
      if (options.execute && outputSqlPath) {
        console.log(pc.green(`      ✓ Script SQL determinista emitido en: ${outputSqlPath} (${(Buffer.byteLength(sqlContent!) / 1024 / 1024).toFixed(2)} MB)`));
      }

      if (spoolDir) fs.rmSync(spoolDir, { recursive: true, force: true });

      if (exportDir) {
        DatasetExporter.writeScenarioArtifacts(exportDir, simResult, scenario, metadata, startYear, endYear);
        console.log(pc.green(`      ✓ Artefactos del escenario y manifiesto preliminar en: ${exportDir}`));
      }

      // 5. Inserción en Base de Datos (si se especificó --execute)
      if (options.execute) {
        console.log(pc.blue('\n[5/5] Conectando a la base de datos OLTP simulada...'));
        // Guarda estricta: solo jachasun_test (getSafeDatabaseConfig ya la valida; se repite a propósito).
        const dbConfig = getSafeDatabaseConfig();
        validateSafeEnvironment(dbConfig.dbHost, dbConfig.dbName);
        console.log(pc.gray(`      Host: ${dbConfig.dbHost}:${dbConfig.dbPort} | Base de Datos: ${dbConfig.dbName} | Usuario: ${dbConfig.dbUser}`));

        const dbClient = new DatabaseClient(dbConfig);
        const isConnected = await dbClient.testConnection();

        if (!isConnected) {
          console.log(pc.yellow(`      ⚠ No se pudo conectar a PostgreSQL en ${dbConfig.dbHost}:${dbConfig.dbPort}.`));
          console.log(pc.yellow(`        Asegúrate de que el contenedor de PostgreSQL local esté activo (docker compose up -d).`));
          console.log(pc.cyan(`        El script SQL generado puede aplicarse manualmente cuando la BD esté arriba.`));
        } else {
          if (!options.clean) {
            await dbClient.assertTablesEmpty(NON_EMPTY_GUARD_TABLES);
          }
          console.log(pc.green('      ✓ Conexión establecida. Ejecutando inserción transaccional en 8 niveles...'));
          await dbClient.executeTransaction(sqlContent!);
          console.log(pc.green('      ✓ Carga completada exitosamente sin violación de claves foráneas.'));
        }
        await dbClient.close();
      } else {
        console.log(pc.blue('\n[5/5] Resumen de Ejecución:'));
      }

      // Tabla de Resumen Métrico
      console.log('\n' + pc.bold('MÉTRICAS DEL CONJUNTO SINTÉTICO GENERADO:'));
      console.log('┌──────────────────────────────────────┬───────────────────────────┐');
      console.log('│ Entidad / Tabla OLTP                 │ Registros Generados       │');
      console.log('├──────────────────────────────────────┼───────────────────────────┤');
      for (const [table, count] of Object.entries(counts)) {
        console.log(`│ ${table.padEnd(36)} │ ${count.toString().padStart(25)} │`);
      }
      console.log('└──────────────────────────────────────┴───────────────────────────┘');

      console.log('\n' + pc.bold(`TENDENCIA ANUAL (${scenario.name}):`));
      console.log(pc.gray('gestion fase      demanda postul admit  matric  aprob%  abandono desert titul'));
      for (const y of simResult.yearly) {
        const graded = y.aprobados + y.reprobados;
        const passPct = graded > 0 ? ((100 * y.aprobados) / graded).toFixed(1) : '-';
        console.log(
          `${y.gestion}    ${y.phase.padEnd(9)} ${y.demand_factor.toFixed(2).padStart(6)} ${String(y.postulantes).padStart(6)} ${String(y.admitidos).padStart(6)} ${String(y.matriculados).padStart(7)} ${passPct.padStart(6)} ${String(y.abandonos).padStart(8)} ${String(y.desertores).padStart(6)} ${String(y.titulados).padStart(5)}`
        );
      }

      const elapsed = ((Date.now() - startTime) / 1000).toFixed(2);
      console.log(pc.bold(pc.green(`\n✔ GENERACIÓN COMPLETADA EXITOSAMENTE en ${elapsed}s.`)));
      console.log(pc.gray(`  Memoria pico (RSS): ${(process.memoryUsage().rss / 1024 / 1024).toFixed(0)} MB`));
      console.log(pc.gray('----------------------------------------------------------------------'));
      console.log(pc.gray('Datos 100% ficticios generados de manera reproducible con @faker-js/faker v10.'));
      console.log(pc.gray('----------------------------------------------------------------------\n'));
    } catch (err: any) {
      console.error(pc.red(`\n✖ ERROR DURANTE LA GENERACIÓN: ${err.message}`));
      if (err.stack && process.env.DEBUG) {
        console.error(pc.gray(err.stack));
      }
      process.exit(1);
    }
  });

program.parse(process.argv);
