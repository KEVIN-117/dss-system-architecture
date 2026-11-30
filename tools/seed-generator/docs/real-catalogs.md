# Catálogos reales extraídos del dump (`jachasun_real`)

Fuente de verdad institucional del generador. Se extraen **solo** catálogos e información de estructura institucional (nada de personas) del contenedor de solo lectura `jachasun-ro` con `scripts/extract-real-catalogs.sh` y se versionan en `docs/seed-data/catalogs/real/*.csv`. La lista de tablas y columnas permitidas es `docs/seed-data/catalogs/real/_allowlist.json`; el test 18 de `tests/suite.test.ts` falla si aparece una tabla prohibida, una columna personal o un CSV con columnas distintas de la allowlist.

El contenedor se levanta solo para extraer (`docker start jachasun-ro` ... `docker stop jachasun-ro`).

## Tablas que SÍ vienen del dump

| Tabla | Filas | Columnas | Uso en el generador |
|---|---|---|---|
| `academico.pln_materias` | 5.762 (solo `_estado = REGISTRADO`) | `id_programa, id_plan, sigla, materia, ciclo, hrs_*, _creditos, nota_minima, materia_graduacion` | Nombres reales de materias para los programas sin pensum curado. Se elige el plan más reciente con >= 12 materias; el nivel sale del primer dígito de la sigla (el `ciclo` del dump es 0 en el 96 % de las filas). |
| `academico.alm_programas` | 76 | `id_programa, programa, id_facultad, id_nivel, titulo, activo, nivel, tipo, nota_minima, sede, num_parc, nota_2do_habilitacion, pabreviacion, _tipo_academico` | Nombre oficial del programa (65 de los 86 programas del generador existen en el dump). |
| `academico.alm_programas_facultades` | 23 | `id_facultad, facultad, estado, facu_abre` | Ids, nombres y siglas reales de las 13 facultades del generador (los ids del generador eran los reales + 1). |
| `academico.sedes`, `carreras_tipos`, `alumnos_estados`, `docentes_tiempo` | 6 / 3 / 6 / 4 | todas sus columnas de catálogo (`docentes_tiempo` sin las horas de personas) | Emitidos tal cual. Se agregan las sedes `L` (Llica) y `R` (San Cristóbal) que usa el catálogo del generador y no están en el dump. |
| `public.prs_examen`, `prs_calificacion`, `prs_pais_v2`, `_bp_estados_civiles` | 50 / 7 / 239 / 14 | `id_examen, examen, abreviacion`, etc. | Modalidades de admisión con sus códigos reales; estados civiles con ids reales (el generador mapea 1→1, 2→4, 3→9, 4→7). |
| `public.lugar_departamento`, `lugar_provincia`, `lugar_localidad` | 41 / 152 / 5.349 | códigos y nombres | Geografía real (los códigos que usa el catálogo geográfico del generador ya eran reales). |
| `public.prs_colegios` | 1.887 | nombre del colegio, tipo, turno, área, códigos geográficos, `cod_ue` | Colegios reales (instituciones, sin datos de contacto de personas) en lugar de los 176 del catálogo. |

## Qué no se usa del dump y por qué

* `academico.periodos` y `alm_periodos`: el generador ya emite filas idénticas (contrato del DW: id 1 = GESTION, 2 = SEGUNDO, 3 = VERANO...). El dump de `periodos` tiene filas repetidas por id y no cambia nada; se mantiene el literal verificado.
* Columnas excluidas de programas y facultades por apuntar a personas o contactos: `director`, `decano`, `direccion`, `telefono`, `fax`, `casilla`, `email`, `web`, `escudo`, `imagen`, `resol_*`, `cert_ceub`, textos históricos (`mision`, `vision`, `proceso_historico`).
* **Ninguna tabla con una fila por persona**: `alumnos`, `postulantes`, `uatf_datos`, `docentes`, `notas_planilla`, `alm_programaciones`, `matriculas`, `dct_asignaciones`, `graduados`, cajas y transacciones. Solo se consultaron **agregados** para calibrar (distribución de `estado`, de `nota_ex_mesa`, histograma de notas, aprobación por periodo).

## Decisiones de modelado derivadas

* Programas con pensum curado (SIS, MED, DER, CIV, ADM, COP, ENF, MIN) conservan su pensum con niveles y prerrequisitos; los demás usan los nombres reales del dump repartidos por nivel (4 materias por nivel como antes).
* El dump **no** tiene "Tecnologías Emergentes" en SIS (sí existe una homónima en SIT y "Tecnologías emergentes de la web" en CIN). Se agrega a SIS en el ciclo 9 (`SIS-905`, prerrequisito `SIS-702`).
* Programas del generador sin materias suficientes en el dump (< 8 utilizables) reciben nombres plausibles por área (`FUNDAMENTOS DE <PROGRAMA> I`, `TALLER DE GRADO`...): `IDT, TAS, TST, TSC, VCI, TSR, TSS, QUI, EXQ, EXI, EDT, IAM, TUE, TSE, IND, TUM, TSM, TMC, LMA, TSA, TMF, LEF, SEN, UTE, DPD` (la lista exacta la expone `AcademicGenerator.plausibleNamedPrograms`).
* `notas_planilla.estado` real (2005-2022, periodos 1-3): `A` 98,4-98,5 %, `h` ~1,5 % (y ~0,01 % otros códigos); no depende del resultado (incluso entre los no aprobados ~99 % es `A`). El generador emite `A` 98,5 % y `h` 1,5 %, sin relación con aprobación o abandono. El abandono (regla DSA) se identifica por `observacion = 'REGLA_DSA:abandono_menos_de_dos_parciales'` y por parciales en cero; Hop y los validadores no usaban `estado` para aprobar ni para abandono.
* `nota_ex_mesa` real: antes de 2005 NULL 59 % / 0 40,7 % / > 0 0,12 %; **2005-2022: 0 en el 100 % de las filas (0 % NULL, ~0 % > 0)**, también en los periodos de mesa (4-5). El generador replica esa distribución: 0 en ~99,95 % y > 0 (31-50 sin 2.ª instancia aprobada, valor 30-60) en ~0,05 %; nunca NULL. (La cifra "~7 % NULL" de un brief anterior mezclaba gestiones previas a 2005.)
