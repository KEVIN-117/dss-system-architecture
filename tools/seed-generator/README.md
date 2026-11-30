# UATF Synthetic Seed Generator (DATA-001 / Issue #206)

Generador reproducible de datos académicos **100 % ficticios y sintéticos** para la base de datos transaccional (OLTP) simulada de la **Universidad Autónoma Tomás Frías (UATF)** (`jachasun` en PostgreSQL 14.2).

> [!IMPORTANT]
> **Aviso de Privacidad y Límite de Uso:**  
> Todos los nombres, cédulas de identidad, números telefónicos, correos electrónicos y domicilios generados por esta herramienta son **estrictamente ficticios y sintetizados algorítmicamente** usando `@faker-js/faker` v10 y distribuciones probabilísticas empíricas. **No representan datos reales de estudiantes ni evidencia institucional de la UATF.** Esta herramienta está destinada exclusivamente para pruebas locales de integración, pipelines ETL y desarrollo de modelos de Machine Learning.

---

## 🚀 Requisitos Previos

* **Node.js:** Versión 20.0.0 o superior (recomendado Node 22+ / 24+).
* Alternativamente: **Bun** v1.1+.
* Base de datos PostgreSQL local (contenedor Docker `jachasun`).

---

## 📦 Instalación y Compilación

Desde el directorio `tools/seed-generator`:

```bash
# Instalar dependencias
npm install
# (o con Bun: bun install)

# Compilar TypeScript a JavaScript (dist/)
npm run build
```

---

## 🧪 Pruebas Automatizadas

La suite incluye pruebas de determinismo, validación de guardas de seguridad contra producción, reglas de cronología académica, regla DSA de abandono y ausencia de columnas fantasma:

```bash
npm test
# (o con Bun: bun test)
```

---

## 🛠️ Modos de Uso de la CLI

### 1. Simulación en memoria (Dry-Run)
Verifica la generación de cohortes y emite el resumen métrico sin tocar la base de datos ni escribir archivos:

```bash
node dist/cli.js --dry-run
# o con bun:
bun run src/cli.ts --dry-run
```

### 2. Generación de Script SQL Determinista
Genera un archivo `.sql` reproducible envuelto en transacciones (`BEGIN ... COMMIT`) y ordenado según dependencias OLTP:

```bash
# Perfil rápido (test)
node dist/cli.js --profile test --output-sql ./out/seed_sample.sql

# Perfil mediano o completo con semilla específica
node dist/cli.js --profile medium --seed 42 --start-year 2000 --end-year 2026 --output-sql ./out/seed_full.sql
```

### 3. Inserción directa en PostgreSQL local
Inserta los registros en la base de datos local respetando todas las claves foráneas:

```bash
# Asegurarse de tener el archivo .env configurado con las credenciales locales
node dist/cli.js --profile test --clean --execute
```

---

## ⚙️ Opciones de la Línea de Comandos

| Opción | Descripción | Valor por defecto |
|---|---|---|
| `-s, --seed <number>` | Semilla pseudoaleatoria para reproducibilidad | `12345` (Docker: `20260101`) |
| `-p, --profile <profile>` | Perfil (`test`: 8 carreras; `medium`/`full`: las 86 carreras del catálogo) | `test` (Docker: `medium`) |
| `-c, --cohort-size <number>` | Convocatoria base de primer periodo: **total de postulantes de todas las carreras** en un año de línea base (el 2.º ingreso suma 30 %, solo carreras semestrales) | `150` (test), `6100` (medium), `1500` (full) |
| `--start-year <number>` | Año inicial de simulación longitudinal | `2000` (Docker: `2005`) |
| `--end-year <number>` | Año final de generación longitudinal | `2026` |
| `--scenario <name>` | `stable` o `decline-growth` | `stable` (Docker: `decline-growth`) |
| `--group-capacity <n>` | Cupo máximo por grupo (paralelo); se emite como `dct_asignaciones.cupo_max` | `50` |
| `--max-groups-per-teacher <n>` | Máximo de grupos por docente y periodo; el plantel de cada carrera crece según la carga | `4` |
| `--cross-program-rate <r>` | Fracción de cursados de materias de OTRA carrera de la misma facultad | `0.04` |
| `--group-capacity-min <n>` | Cupo mínimo sorteado por (materia, gestión, periodo); `--group-capacity` es el máximo (default 400) | `30` |
| `--target-groups-per-teacher <n>` | Carga media objetivo de grupos por docente y periodo (define el plantel activo; `--max-groups-per-teacher` es el tope duro, default 8) | `3.5` |
| `--warmup-years <n>` | Años de ingresos previos a `--start-year` (stock inicial de alumnos; sin cursados emitidos) | `5` |
| `--unassigned-group-rate <r>` | Fracción de grupos sin fila en `dct_asignaciones` (sin docente; el DW los mapea a -1; la OLTP real cubre ~92 %) | `0.02` |
| `--dry-run` | Simular en memoria sin persistir | `false` |
| `-o, --output-sql <path>` | Guardar sentencias SQL en archivo | `null` |
| `--export-dir <path>` | Paquete de dataset (SQL + KPIs + manifiesto) | `null` |
| `--clean` | Incluir truncado previo en orden inverso | `false` |
| `--execute` | Ejecutar inserción en PostgreSQL local (solo `jachasun_test`) | `false` |
| `--catalogs-dir <path>` | Ruta personalizada a catálogos JSON | Auto-detectada |

`--clean` incluye `TRUNCATE ... CASCADE` dentro de la transacción y el SQL generado se niega a continuar si `current_database()` no es `jachasun_test`. Sin `--clean`, `--execute` **falla de inmediato si las tablas del seed ya tienen filas** (los `INSERT ... ON CONFLICT DO NOTHING` mezclarían épocas distintas); recree la base o use `--clean`.

---

## 🛡️ Guardas de Seguridad Anti-Producción

El ejecutable cuenta con una guarda estricta en `src/config/security.ts` que **aborta la ejecución de inmediato** si:
1. El hostname de base de datos contiene cadenas como `prod`, `production`, `uatf.edu.bo`, `rds.amazonaws.com`, `.azure.com`, `.supabase.co`, etc.
2. La variable `NODE_ENV` está fijada en `production`.
3. El nombre de la base de datos contiene `prod` o `uatf_oficial`.
4. **Lista blanca**: `--execute` solo escribe en la base `jachasun_test` (`EXECUTE_ALLOWED_DATABASE`); cualquier otro nombre (incluida `jachasun`) se rechaza. `DB_NAME` toma por defecto `jachasun_test`.

Reglas operativas: nunca apuntar `DB_HOST` a un servidor remoto, no escribir credenciales en archivos versionados (`.env` está ignorado por git) y recordar que un `.env` local **sobrescribe los valores por defecto** de `docker-compose.yml` (p. ej. `PROFILE=test`): al correr el pipeline pase las variables explícitamente o ajuste su `.env`.

---

## 🔄 Flujo Downstream (OLTP → ETL Hop → ML Prediction)

1. **Población OLTP:** El seed puebla `public.uatf_datos`, `public.postulantes`, `academico.alumnos`, `public.matriculas`, `public.cajas_transacciones`, `public.valores_transacciones`, `academico.pln_materias`, `academico.alm_programaciones`, `academico.notas_planilla` y `actas_graduacion.graduados`. Por gestión, los programas semestrales tienen ingresos/cursados en periodos 1 y 2; los programas anuales tienen un ingreso/cursado en el **periodo 1** (convención Jachasun / migración DW 0045: `academico.periodos` id 1 = `GESTION`).
   - Cada compra de matrícula es un evento único `public.cajas_transacciones.id_transaccion`, con un detalle vinculado por `public.valores_transacciones.id_caja_tran`.
   - En programas semestrales, una compra de período 1 crea las filas académicas de matrícula para períodos 1 y 2; el simulador no genera una segunda compra en período 2 para ese alumno/gestión.
   - La marca `cajas_transacciones.fec_pago` coincide con `matriculas._registrado`; los campos `fec_transaccion`, `valores_transacciones.fecha` y `matriculas.fec_registro` conservan la fecha académica sin hora.
   - Importes, cargo (`MAT1`) y concepto (`0001`) son marcadores sintéticos de prueba, no aranceles institucionales.
2. **Extracción ETL (Apache Hop):** Los registros incluyen `_tipo_academico = 'CAR'`, `activo = 'A'` y `_creditos > 0`, cumpliendo 100% de los filtros de los pipelines `pl_dim_estudiante_scd2_mvp` y `pl_fact_cursado_mvp`.
3. **Modelado Predictivo (PRED-002 / PRED-003):** Las notas simulan la regla DSA de deserción temprana (estudiantes con menos de 2 parciales tienen estado `'X'` y abandono), permitiendo entrenar clasificadores de deserción sobre cohortes longitudinales sin fuga temporal.

El rango predeterminado de la CLI es 2000–2026 (el pipeline Docker usa 2005–2026) permite construir trayectorias históricas y deja 2026 como último año sintético. Los programas semestrales generan cohortes y cursados en los periodos 1 y 2; los anuales generan una cohorte y cursados en el periodo 1 (gestión completa). Ejecutar la generación no garantiza por sí sola etiquetas evaluables en el DW: deben existir y procesarse los cierres sucesores (`1→2`, `2→1` de la siguiente gestión, `1→1` de la siguiente gestión para anuales). Los datos generados en 2026 son sintéticos; el ETL solo debe cerrar un período cuando su fecha efectiva configurada ya haya ocurrido.

---

## Coherencia académica del dataset

El simulador produce un OLTP internamente consistente (no solo válido por FK):

* **Anual = periodo 1.** Los programas anuales dictan y se cursan únicamente en el periodo 1; los semestrales en 1 y 2. `dct_asignaciones` tiene exactamente **una fila por (programa dueño de la materia, materia, grupo, gestión, periodo) con cursados**.
* **Grupos.** Por (materia, gestión, periodo) se cuentan los inscritos, se forman `ceil(n / cupo)` grupos (`--group-capacity`) y los estudiantes se reparten de forma equilibrada y determinista (PRNG sembrado). El `id_grupo` se propaga a `alm_programaciones.id_grupo`, `notas_planilla.grupo` y `dct_asignaciones.id_grupo`; `dct.cupo_max` = cupo.
* **Docentes.** Cada carrera parte de 2 docentes y su plantel crece para que nadie supere `--max-groups-per-teacher` grupos por periodo; los grupos se reparten por turnos entre los docentes de la carrera dueña. `dct.tipo_docente` queda NULL y `dct.estado` es 1 (90 %), 0 (5 %) o NULL (5 %), igual que la OLTP real (el contrato del DW no los usa).
* **Cursados de otra carrera (servicio/electivas).** `--cross-program-rate` (4 %) de las inscripciones de un estudiante en un periodo son materias de **otra carrera de la misma facultad**, de nivel cercano (±2), de carreras ya abiertas y, en el periodo 2, solo de carreras semestrales. Se modelan como **materias de servicio**: las dicta una sola carrera por facultad (la primera del catálogo). El grupo y el `dct` pertenecen a la carrera dueña de la materia (`pln_materias.id_programa`). Decisión de modelado (se aplica un factor de compensación 1,6 porque hay facultades sin carrera de servicio disponible): estos cursados **no cuentan para la malla del estudiante** (no entran en aprobadas/pendientes), el prerrequisito del pensum ajeno se dispensa y no se repiten por estudiante. Las facultades con una sola carrera no generan cruzados.
* **Recursados.** `nro_max_arrastres` (= 2 en `alm_programas`) son materias arrastradas a la vez, no un tope de intentos. El generador permite hasta 3 recursados simultáneos por periodo y 6 intentos por (alumno, materia); quien los agota reprobando queda dado de baja (`estado 'X'`).
* **Postulantes y alumnos.** Un solo contador de personas: el alumno admitido conserva el `id_alumno` de su postulante (`alumnos.id_postulante` = `postulantes.id_alumno`), además de `id_ra`/`nro_dip`. Los `id_alumno` de `alumnos` tienen huecos (postulantes no admitidos).

### Calibración del volumen (`--cohort-size`)

`cohort-size` es la **convocatoria total de primer periodo** (todas las carreras), no por carrera; los pesos por carrera salen de `PROGRAM_POPULARITY` (`src/generators/cohorts.ts`) porque el catálogo no trae pesos. Las cifras medidas están en `docs/epochs.md`.

### Validación

* `docker/validate_seed.sql`: integridad referencial/dominio y narrativa del escenario.
* `docker/validate_coherence.sql`: coherencia (años exactos, cobertura dct >= 99,5 %, grupos y cupos, docentes, cursados cruzados 3-5 %, arrastres, postulantes y alumnos, rangos de notas, aprobación por carrera 45-90 %, narrativa; deserción de primer año 18-25 % solo como aviso). Falla con `RAISE EXCEPTION`; la salida es agregada.

### Procedimiento de "épocas" (generar, validar, corregir)

Una época es una corrida limpia sobre una `jachasun_test` nueva:

```bash
# Desde la raíz del repositorio. Las variables explícitas evitan que un .env local las sobrescriba.
docker compose -f tools/seed-generator/docker-compose.yml down --volumes
PROFILE=medium SCENARIO=decline-growth START_YEAR=2005 END_YEAR=2026 SEED=20260101 COHORT_SIZE= \
  docker compose -f tools/seed-generator/docker-compose.yml run --rm --build seeder
```

El pipeline genera, carga con `--clean`, ejecuta `validate_seed.sql` y `validate_coherence.sql`, exporta CSV y sella el manifiesto; cualquier violación aborta con código distinto de 0. Para iterar rápido use un rango corto (`START_YEAR=2005 END_YEAR=2008`; la validación de narrativa se omite si el rango no cubre 2009-2020). Registre cada época en `docs/epochs.md`.

Alternativa sin Docker (solo SQL): `bun run build && bun dist/cli.js --profile medium --seed 20260101 --start-year 2005 --end-year 2026 --scenario decline-growth --export-dir <dir> --clean`.

### Notas y límites conocidos

* El pipeline Docker usa `bun install --frozen-lockfile`: `bun.lock` debe coincidir con `package.json`.
* El cierre de acta de los programas anuales se fecha el 15-dic, mientras el calendario de cierres del DW (`infra/dw-test-data/seed_dss_dw_2000_2026_calendar.sql`) cierra el periodo 1 el 30-jun; el generador no modifica archivos del DW (ver `docs/epochs.md`).
* `academico.alumnos.estado = 'P'` se usa como "regular/activo" aunque el lookup `alumnos_estados` define `P` = Profesional y `A` = Activo; se mantiene por compatibilidad con consumidores existentes.
