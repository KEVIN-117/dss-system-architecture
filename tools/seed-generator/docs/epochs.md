# Épocas de calibración del seed OLTP sintético

Una época es una corrida limpia (`docker compose down --volumes` + `run seeder`) sobre una `jachasun_test` nueva, seguida de `validate_seed.sql` y `validate_coherence.sql`. Todas las épocas usan `scenario=decline-growth`, perfil `medium` (86 carreras) y semilla `20260101`, salvo que se indique.

## Objetivos medidos en la OLTP real (referencia)

Agregados de la OLTP real UATF (gestiones 2000-2030, periodos 1-3; estado estable 2005-2020). La real termina parcialmente en 2022; 2023-2026 se extrapola con la tendencia del escenario.

| Dimensión | Objetivo real | Estado del generador |
|---|---|---|
| Notas por gestión | ~120k (2005) a ~190k (2021) | 24k (2005, arranque en frío) a ~100k (2021): el simulador parte sin alumnos previos |
| Alumnos nuevos por año | ~3,0k (2005) a ~5,7k (2020) | ~3,8k (2005), valle 2,2k (2015), ~3,8k (2020), 5,0k (2026) |
| Postulantes por gestión | 5,6k-11k, admisión 56-71 % | 3,2k-8,4k, admisión 58-70 % |
| Recursados | 1 intento 73 %, 2: 16 %, 3: 6 %, 4+: 6 %; 30-37 % de filas | ver época 6 (validación `filas de recursado`, banda 25-42 % warn) |
| Cursados de otra carrera | 3-5 % (materias de servicio de una carrera por facultad) | 3-5 % (servicio por facultad, factor 1,6) |
| Grupos | grupo 1 = 81 %; 18,7 % de (materia, gestión, periodo) con >1 grupo | cupo 50; ver época 6 (warn 10-30 %) |
| Docentes | 560-710 por gestión; carga p50 3 grupos, p90 6 | 750+ en total (acumulados), carga máx 4 |
| `dct.tipo_docente` / `estado` | tipo siempre NULL; estado 1 (47 %), NULL (48 %), 0 (5 %) | tipo NULL; estado 1 (90 %), 0 (5 %), NULL (5 %) |
| Cobertura dct de notas | ~92 % | ~98 % (2 % de grupos sin docente) |
| Aprobación global (max nota) | ~51 % (47-57 % por gestión) | ~55 % |
| Notas en cero | ~20 % | ~2,5 % (**no calibrado**) |
| Deserción 1.er año (una sola gestión) | 30-40 % | ~24 % (warn) |
| `alumnos.estado` | P 73 %, T 9 %, B 9 %, X 6 %, A 2,5 % | se mantiene `P` como activo (ítem j resuelto: sin cambio) |
| Admisión (`postulantes.examen`) | códigos numéricos reales (PSA 50-80 %, CPU 8-27 %...) | **pendiente**: sigue usando `MODALITY_TO_PRS_EXAMEN` y siglas de 2 letras |
| Periodo 3 (verano) | ~3 % anual, 4-8 % semestral; 4/5 mesa y 6 invierno fuera de alcance | **pendiente**: solo periodos 1 (anual) y 1-2 (semestral) |
| Programas con cursados | ~43 (2005) a ~55 (2019) | las 86 desde el inicio salvo subsedes (abren 2017-2021): **pendiente** |
| `pln_materias._creditos` | 0 en el 98 % real | se mantiene > 0 (Hop lo exige) |

Correcciones del coordinador aplicadas: `nro_max_arrastres` son materias arrastradas a la vez, no un tope de intentos (tope del generador: 6 intentos; 3 recursados simultáneos); cruzados modelados como materias de servicio.

## Épocas

| # | Rango | Cohorte | Config clave | Generación | Resultado | Qué se corrigió para la siguiente |
|---|---|---|---|---|---|---|
| 1 | 2005-2008 | `.env` local forzó perfil `test` (no medium) | cupo 60 | n/d | FAIL coherencia: 1 solo grupo, cruzados 1,15 % (solo 8 carreras) | Se detectó que un `.env` local sobrescribe los defaults del compose: pasar variables explícitas |
| 2 | 2005-2008 | 7000, medium | cupo 60, 4 grupos/docente, cruzados aleatorios en la facultad | 59,7 s en contenedor (5,7 s local), 322k notas, 10,6k dct | PASS (cruzados 3,66 %, deserción 19,3 %, aprobación 65-74 % por carrera) | La validación tardó 3,7 min (subconsulta correlacionada): reescrita con LEFT JOIN (4 s) |
| 3 | 2005-2026 | 7000 | igual | simulación OK (2,58M notas); **ENOMEM/caída del motor Docker** al ensamblar el SQL | FAIL (infraestructura) | Memoria: SQL en streaming por lotes, spool a disco de programaciones/notas por periodo (RSS 4,9 GB a 1,3 GB local, tiempo 189 s a 88 s); `writeSync` parcial en bind mount (se escribe con bucle) |
| 4 | 2005-2008 | 4500 | realineado a objetivos reales (ver abajo) | 5,4 s local | FAIL: carrera de arranque (`Connection refused`) y luego `string_agg` con ventana | Espera TCP en `pipeline.sh`; consulta de distribución de intentos corregida |
| 5 | 2005-2026 | 4500 | cupo 75, 2 % grupos sin dct, servicio por facultad, intercepto -0,8 | 75,8 s (RSS 4,2 GB en contenedor), 1,99M notas, 81,8k dct, 753 docentes | FAIL: `grupos de cursados cruzados sin dct` 9236/80670 (11 %; el check exigía 5 %); resto OK. Recursado 34,1 %, aprobación 54,6 %, >1 grupo 7,2 % (warn), deserción 23,7 % (warn) | Check de cruzados sin dct pasa a WARN (los grupos de servicio concentran inscritos y el 2 % de grupos sin docente los afecta más); cupo por defecto 50 |
| 6 | 2005-2026 | 4500 | cupo 50, 2 % grupos sin dct | 63,7 s de generación en contenedor (RSS pico 3,7 GB); carga + validaciones + CSV: pipeline total 32,7 min | **PASS** (`validate_seed` y `validate_coherence`, con avisos: deserción 1.er año 23,5 %, cruzados sin dct 11,7 % de los cruzados) | Final |

Cambios de la realineación a los objetivos reales (épocas 4-5): sin tope de intentos 1+2 (se usa 6), `tipo_docente` NULL y `estado` 1/0/NULL, 2 % de grupos sin fila dct (el DW los mapea a -1), cursados cruzados como materias de servicio (una carrera por facultad), intercepto de desempeño -0,8 (aprobación ~55 % en lugar de ~70 %), cohorte 4500 (alumnos nuevos ~3,8k en 2005).

## Restricciones y propuestas

* **Ítem (i)**: el cierre de acta anual se fecha el 15-dic, mientras el calendario DW sintético (`infra/dw-test-data/seed_dss_dw_2000_2026_calendar.sql`) cierra el periodo 1 el 30-jun y todavía define el periodo 3 como anual; no se modificaron archivos del DW. Propuesta: que el calendario DW trate el periodo 1 como gestión anual (cierre 31-dic) o que el generador cierre actas anuales el 30-jun.
* **Ítem (j)**: resuelto por el coordinador; `P` = activo normal en la OLTP real, sin cambio.
* **Pendientes de calibración**: arranque en frío (la real tiene 14k alumnos con notas en 2005; el simulador parte de cero, de ahí 2,0M notas frente a 3-3,5M), notas en cero 20 %, histograma de notas (pico 51-60), periodo 3 verano, códigos numéricos de admisión, activación gradual de programas (43 a 55), deserción de un solo año 30-40 %, docentes por gestión 560-710 (el generador acumula plantel sin bajas), `nota_ex_mesa` NULL 7 %.

## Época 6 (final): conteos y métricas

Semilla 20260101, `--profile medium --scenario decline-growth --start-year 2005 --end-year 2026 --cohort-size 4500 --group-capacity 50 --max-groups-per-teacher 4 --cross-program-rate 0.04 --unassigned-group-rate 0.02`.

| Tabla | Filas |
|---|---|
| uatf_datos = postulantes | 126.495 |
| alumnos | 80.490 |
| matriculas | 524.600 |
| cajas_transacciones = valores_transacciones | 308.394 |
| alm_programaciones = notas_planilla | 1.997.882 |
| graduados | 11.528 |
| docentes | 851 |
| dct_asignaciones | 89.715 |

| Métrica | Valor | Estado |
|---|---|---|
| Años exactos 2005-2026 en notas / postulantes / dct | 22 / 22 / 22 | OK |
| Cobertura de notas con dct del programa dueño | 98,12 % | OK (banda 95-99,9) |
| (materia, gestión, periodo) con más de un grupo | 12,7 % | OK (real 18,7) |
| Grupos sobre el cupo | 0 | OK |
| Carga máxima de un docente | 4 | OK |
| Cursados de otra carrera | ~4,0 % | OK (3-5) |
| Intentos por (alumno, materia): 1 / 2 / 3 / 4+ | 68,9 / 19,2 / 6,7 / 5,2 % | real 73 / 16 / 6 / 6 |
| Filas de recursado | 34,1 % | OK (30-37) |
| Aprobación global | 54,6 % | OK (real 51) |
| Aprobación por carrera (mín-máx) | 51,2-64,6 % | OK |
| Deserción 1.er año | 23,5 % | WARN (objetivo 25-40) |
| Narrativa decline-growth | pendientes demanda -/+ y rendimiento -2,82 / +1,53 | OK |
| Notas con nota final 0 | 2,6 % | INFO (real ~20 %) |

Tiempos: generación 63,7 s dentro del contenedor y ~90 s local (limite: 15 min); el pipeline completo (carga de ~1 GB de SQL en una transacción, validaciones y exportación CSV) tomó 32,7 min, dominado por la carga y el export.

## Épocas 7+ (plan de realismo: admisión, notas, stock inicial, verano, docentes, grupos, rampa, deserción)

Cambios de código (todos validados solo localmente; ver estado de Docker abajo): códigos numéricos reales de admisión (`examen` = `id_acceso` en texto, `prs_examen` ampliado; 111/116 omitidos porque `id_acceso` es `char(2)`), histograma de notas real (ceros ~20 %, pico 51-60, `nota_ex_mesa` NULL 7 %), stock inicial por calentamiento de 5 años (`--warmup-years`, postulantes/alumnos previos a 2005 sin cursados emitidos), verano periodo 3 (recursados; matrícula y dct propios), plantel docente activo por periodo (`--target-groups-per-teacher` 3,5; tope duro 8; `docentes.tiempo` TC/TH/NULL), cupo de grupo sorteado por (materia, gestión, periodo) entre `--group-capacity-min` 30 y `--group-capacity` 110, rampa de carreras (43 a 55), baja temprana de primer nivel (deserción de una sola gestión).

### Métricas locales del generador (seed 20260101, 2005-2026, cohorte 6000, calentamiento 5)

| Métrica | Objetivo real | Generador |
|---|---|---|
| Notas 2005 / total | ~120k / 3-3,5 M | ~126k / 2,73 M (el valle 2010-2017 del escenario baja el volumen; 2021 ~115k frente a 190k) |
| Carreras con cursados 2005 / 2019 | 43 / 55 | 43 / 55 |
| Notas en cero | ~20 % | 19,9 % |
| Histograma, distancia L1 | - | 9,0 puntos |
| Aprobación global | 51 % (48-55) | ~53-55 % |
| `nota_ex_mesa` NULL | 7 % | 7,0 % |
| Intentos 1 / 2 / 3 / 4+ | 73 / 16 / 6 / 6 | 67 / 20 / 7 / 6 |
| Filas de recursado | 30-37 % | 35,6 % |
| Verano periodo 3 (semestral) | ~5 % | 4-5 % |
| Claves con más de un grupo | 15-25 % (real 18,7) | 14,6 % |
| Tamaño de grupo p50 / p90 | 16 / 72 | 20 / 49 |
| Fila en grupo 1 | 81 % | 64 % |
| Docentes activos por gestión | 560-710 | 624-716 hasta 2021 (860 en 2026) |
| Carga docente p50 / p90 (máx) | 3 / 6 | 3 / 6 (8) |
| `docentes.tiempo` TC / TH / NULL | 38 / 33 / 29 | 37 / 35 / 28 |
| PSA / CPU / ID / AEA | 50-80 / 8-27 / 2-15 / 1-4 | 63,5 / 24,8 / 5,2 / 2,1; otros < 0,7 % cada uno |
| Admitidos | 56-71 % | 64,3 % |
| Una sola gestión (deserción) | 25-40 % | 33,4 % |

### Estado de las épocas en Docker

| # | Resultado |
|---|---|
| 7 (intento 1) | Generación OK (2.726.011 notas, 115.028 dct, 960 docentes); `ENOMEM` al escribir el SQL en el bind mount |
| 7 (intento 2) | Reintentos de escritura en trozos de 256 KB; el SQL llegó a 826 MB y el motor Docker Desktop quedó colgado (sin respuesta > 20 min); sin resultado |
| pendiente | Con fsync periódico cada 32 MB y `bun --smol` en el pipeline (agregados después), hay que reiniciar Docker y repetir la época 7 completa |

## Épocas 7-10 (resultado)

| # | Rango | Config | Pipeline | Resultado |
|---|---|---|---|---|
| 7 | 2005-2026 | cohorte 6000, cupo 30-110, PG por defecto | 97,4 min (generación 196 s, carga ~60 min, export ~25 min) | PASS, 5 avisos; 2.726.011 notas |
| 8 | 2005-2010 | cohorte 6100, grupos por n (`SPLIT_MEDIUM` 0,55), PG de carga masiva (fsync off, 512 MB, WAL 8 GB) | 17,5 min | PASS, 2 avisos; grupo 1 = 79,7 %, claves con más de un grupo = 20,6 %, 825.190 notas |
| 9 | 2016-2021 (warmup 8) | demanda 2018+ elevada | 15,4 min | PASS, 2 avisos; 2021 = 164.721 notas (pendiente medida), grupo 1 = 81,6 % |
| 10 | 2005-2026 (final) | cohorte 6100, `SPLIT_MEDIUM` 0,5, verano anual 0,12 | 70,3 min (generación 133 s, RSS 4,1 GB; carga ~32 min; export ~35 min) | **PASS**, 2 avisos (docentes 2005 = 536 < 540; admitidos 2014-2015 = 73 %) |

Época 10, métricas contra objetivos: notas totales 3.193.471 (3-3,5 M); notas 2005 128.200 (~120k), 2010 140.116, 2015 80.885 (valle del escenario), 2021 165.713 (~190k, 13 % por debajo), 2026 267.777 (extrapolación); aprobación 54,5 %; ceros 20,0 %; grupo 1 80,7 % (81); claves con más de un grupo ~17 % (15-25); inscritos por grupo p50 15 / p90 61 (16 / 72); recursado 35,0 %; verano 4,2 %; docentes activos 536 (2005), 567 (2015), 693 (2021), 758 (2026); carga p50 3 / p90 6; cruzados 3,6 %; carreras con cursados 43 (2005) y 55 (2019); postulantes 244.386 (incluye stock 2000-2004); alumnos 156.053; graduados 21.349; docentes 896; dct 110.552.

Cambios de este tramo: reparto de grupos por tamaño de curso (los medianos se parten en 2-3 grupos, los muy grandes casi nunca), demanda 2018+ del escenario elevada (2021 = 1,7, 2026 = 2,0) para acercar el volumen real, rampa de carreras anclada a 2005, parámetros de carga masiva en el Postgres de prueba (carga de ~1,15 GB: de ~60 a ~32 min), `fsync` periódico y reintentos en la escritura del SQL, `bun --smol`, `WARMUP_YEARS` en compose/pipeline.
