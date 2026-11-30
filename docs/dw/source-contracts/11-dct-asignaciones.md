# Contrato 11 v2 — `academico.dct_asignaciones`

Extensión OLAP (épica #458, issue OLAP-102 #452). Desde OLAP-104 (#454) forma parte del extractor Hop y del manifiesto de once fuentes (ver [README](README.md)).

## Propósito y grano

Asignación de docente a un grupo de una materia en una gestión y periodo. Una fila por `(id_programa, id_materia, id_grupo, id_gestion, id_periodo)`, garantizada por la restricción única del DDL (`UNIQUE (id_programa, id_materia, id_grupo, id_gestion, id_periodo)`). Alimenta `fact_cursado.docente_sk`.

## Campos, claves y controles

| Campo | Tipo esperado | Nulo | Uso |
| --- | --- | --- | --- |
| `id_dct_asignaciones` | `integer` | no | clave primaria técnica |
| `id_docente` | `integer` | no (`DEFAULT 0`) | FK a `academico.docentes`; `0` significa sin docente asignado |
| `id_programa` | `char(3)` | no | programa dueño de la oferta; parte de la clave única |
| `id_materia` | `integer` | no | parte de la clave única |
| `id_grupo` | `smallint` | no | grupo; corresponde a `notas_planilla.grupo` |
| `id_gestion` | `smallint` | no | parte de la clave única |
| `id_periodo` | `smallint` | no | parte de la clave única |
| `estado` | `smallint` | sí | semántica desconocida; no se usa como filtro |
| `_estado` | `char(1)` | no (`DEFAULT 'A'`) | filtro de vigencia: solo `'A'` |
| `tipo_docente` | `varchar` | sí | valores sin documentar; no se extrae para decidir titular |

`id_ayudante` existe en el DDL real pero se ignora: el contrato modela un único docente por grupo. No se extraen `observacion`, `horario`, `fecha_designacion` ni otras columnas no listadas.

DDL real: las columnas que usa el contrato existen en `academico.dct_asignaciones`. El export obsoleto `infra/postgres-tx/ddl/ddl_jachasun.sql` (9.3) difiere del real: éste no tiene `cant_inc`, `estado_calificado` ni `fecha_designacion` (ninguna se usa). No se debe tomar ese archivo como fuente de verdad.

DDL simulado: `infra/postgres-tx/ddl/init_simulated_oltp.sql` (líneas ~396-412) carece de `id_ayudante`, `tipo_docente` y `tipo_horas`. La extracción solo debe usar columnas presentes en ambos DDL.

### Decisión de estado (pendiente de confirmación)

Se filtra `_estado = 'A'`. La semántica de `estado` (smallint) y de `tipo_docente` es desconocida y está pendiente de confirmación por TI/DSA. No hace falta `tipo_docente` para elegir titular: la clave única ya entrega una fila por grupo.

### Join autorizado a cursado

Solo como relación de contrato; se resuelve en Hop, no en la extracción. Con fallback, en este orden:

1. `notas_planilla.(id_materia, grupo, id_gestion, id_periodo)` + `pln_materias.id_programa` (programa dueño de la materia, [contrato 05](05-materias.md)) contra `dct_asignaciones.(id_programa, id_materia, id_grupo, id_gestion, id_periodo)`.
2. Si no hay coincidencia: la misma clave de 4 columnas con `alumnos.id_programa` como `id_programa`.
3. Si tampoco: `docente_sk = −1`.

Motivo: un programa de servicio, `OJO`, es dueño de materias comunes (~110 mil notas) cuyas asignaciones están registradas bajo el programa del estudiante; con solo `pln_materias.id_programa` el 100 % de esas notas queda sin docente.

**No usar `alumnos.id_programa` como join primario**: se rompe cuando la materia se cursa fuera de la carrera del estudiante (solo sirve como fallback). El seed sintético no lo revela porque ambos programas coinciden. Sin programa la clave es ambigua: 53 claves de 4 columnas están bajo más de un programa.

Reglas:

- `notas_planilla.grupo` es nulo-able: un `grupo IS NULL` se trata explícitamente como sin coincidencia.
- `pln_materias.id_programa` es nulo-able: sin programa en el paso 1 se pasa al fallback.
- `docente_sk = −1` cuando no hay coincidencia en ninguno de los pasos o `id_docente = 0`.
- `programa_oferta_sk` (dimensión "Oferta académica") es siempre `pln_materias.id_programa`, independiente de dónde se encontró la asignación.

### Resolución en Hop (OLAP-104)

El DW no puede leer `academico.*`, así que el join se ejecuta en la lectura OLTP de `pl_fact_cursado_mvp` con un `LEFT JOIN LATERAL`: asignación vigente (`_estado = 'A'`, `id_docente <> 0`, `grupo` no nulo) por `(pln_materias.id_programa, id_materia, grupo, id_gestion, id_periodo)`, preferida sobre la misma clave con `alumnos.id_programa`. El resultado viaja como `id_docente_asignado` junto con `id_programa_materia` y `etl_control.stage_hop_fact_coursework_batch` los mapea a `docente_sk` / `programa_oferta_sk`, con `−1` ante cualquier faltante (nunca falla). `select_dct_asignaciones.sql` solo alimenta el manifiesto y el conteo de la fuente.

## Mediciones en Jachasun real

Excepción a la regla de contratos sin SQL: las consultas siguientes son evidencia de validación, no extracción, y no se publican en `infra/postgres-tx/extract/`. Se ejecutaron en solo lectura sobre Jachasun real (filas limpias: gestión 2000..2030, periodo 1..3; 2.960.765 notas).

### M1 — Programa del estudiante frente al programa de la materia

```sql
SELECT
    count(*) AS total,
    count(*) FILTER (WHERE pm.id_programa IS DISTINCT FROM al.id_programa) AS distinto_programa,
    round(
        100.0 * count(*) FILTER (WHERE pm.id_programa IS DISTINCT FROM al.id_programa)
        / NULLIF(count(*), 0),
        4
    ) AS pct_distinto
FROM academico.notas_planilla np
LEFT JOIN academico.alumnos al ON al.id_alumno = np.id_alumno
LEFT JOIN academico.pln_materias pm ON pm.id_materia = np.id_materia;
```

### M2 — Cursados sin asignación

```sql
-- Total de cursados sin coincidencia en dct_asignaciones
SELECT
    count(*) AS total,
    count(*) FILTER (
        WHERE NOT EXISTS (
            SELECT 1
            FROM academico.dct_asignaciones da
            WHERE da.id_programa = pm.id_programa
              AND da.id_materia  = np.id_materia
              AND da.id_grupo    = np.grupo
              AND da.id_gestion  = np.id_gestion
              AND da.id_periodo  = np.id_periodo
        )
    ) AS sin_match
FROM academico.notas_planilla np
LEFT JOIN academico.pln_materias pm ON pm.id_materia = np.id_materia;

-- Cursados con grupo nulo
SELECT count(*) AS grupo_nulo
FROM academico.notas_planilla
WHERE grupo IS NULL;

-- Desglose por gestión
SELECT
    np.id_gestion,
    count(*) AS total,
    count(*) FILTER (
        WHERE NOT EXISTS (
            SELECT 1
            FROM academico.dct_asignaciones da
            WHERE da.id_programa = pm.id_programa
              AND da.id_materia  = np.id_materia
              AND da.id_grupo    = np.grupo
              AND da.id_gestion  = np.id_gestion
              AND da.id_periodo  = np.id_periodo
        )
    ) AS sin_match
FROM academico.notas_planilla np
LEFT JOIN academico.pln_materias pm ON pm.id_materia = np.id_materia
GROUP BY np.id_gestion
ORDER BY np.id_gestion;
```

### M2b — Variante con fallback (autorizada)

```sql
SELECT
    count(*) AS total,
    count(*) FILTER (
        WHERE NOT EXISTS (
            SELECT 1 FROM academico.dct_asignaciones da
            WHERE da.id_programa IN (pm.id_programa, al.id_programa)
              AND da.id_materia  = np.id_materia
              AND da.id_grupo    = np.grupo
              AND da.id_gestion  = np.id_gestion
              AND da.id_periodo  = np.id_periodo
        )
    ) AS sin_match_fallback
FROM academico.notas_planilla np
LEFT JOIN academico.alumnos al ON al.id_alumno = np.id_alumno
LEFT JOIN academico.pln_materias pm ON pm.id_materia = np.id_materia;
```

### M3 — Integridad de la asignación

```sql
-- Asignaciones sin docente
SELECT count(*) AS docente_cero
FROM academico.dct_asignaciones
WHERE id_docente = 0;

-- Duplicados sobre la clave única
SELECT id_programa, id_materia, id_grupo, id_gestion, id_periodo, count(*) AS n
FROM academico.dct_asignaciones
GROUP BY id_programa, id_materia, id_grupo, id_gestion, id_periodo
HAVING count(*) > 1;

-- Claves (materia, grupo, gestión, periodo) bajo más de un programa
SELECT id_materia, id_grupo, id_gestion, id_periodo, count(DISTINCT id_programa) AS programas
FROM academico.dct_asignaciones
GROUP BY id_materia, id_grupo, id_gestion, id_periodo
HAVING count(DISTINCT id_programa) > 1;
```

### Resultados

| Medición | Dataset sintético local (no representativo) | Jachasun real |
| --- | --- | --- |
| M1 `distinto_programa` / total | 0 / 97060 (0 %) | 113.155 cursados limpios (3,82 %); 8,68 % sobre las 3.591.463 filas. Por gestión: 2000 30,2 %, 2001 32,3 %, 2002 23,8 %, 2003 12,1 %, 2004 9,9 %, 2005 4,4 %, 2006-2016 < 0,2 %, 2017-2021 0,4-0,5 %. Casi todo es el programa de servicio `OJO` (~110 mil notas; 1.975 materias; p. ej. OJO→CTB 38.088, OJO→ADM 31.913, OJO→AGR 26.980) |
| M2 `sin_match` / total | 26840 / 97060 (27,65 %); causa: el seed cubre 200 de 280 materias | Vía `pln_materias.id_programa`: 288.771 (9,75 %); 100 % de las notas de materias `OJO` fallan. Vía `alumnos.id_programa`: 238.070 (8,04 %). Sin programa: 237.576 (8,02 %, ambiguo). Fuera de `OJO` ambos joins fallan ~6,2-6,3 % |
| M2 `grupo` nulo | n/d | 3.040 (0,10 %) |
| M2 por gestión (join del contrato) | n/d | 2005 5,2 %, 2006 2,1 %, 2007-2018 0,2-2,3 %, 2019-2021 3,4-3,9 %, 2022 100 % (sin filas en `dct_asignaciones`) |
| M3 `id_docente = 0` | 0 | 0 (tampoco nulos ni huérfanos) |
| M3 duplicados sobre la clave única | 0; clave única presente | 0; restricción `dct_asignaciones_id_programa_id_materia_id_grupo_id_gestion_key` presente |
| M3 claves bajo más de un programa | 0 | 53 |
| M3 otros | n/d | `tipo_docente` NULL en las 116.990 filas; `estado` NULL 56.039 / 1 54.749 / 0 6.199 / otros 3; `_estado = 'A'` en todas; `id_ayudante` no nulo en 23 |

Cobertura docente utilizable desde 2005: 8 docentes en 2000, 12 en 2001, 475-711 por gestión en 2002-2021. Los resultados locales son de un dataset sintético, no representativo.

### Regla de decisión

Si M1 ≈ 0 % en Jachasun real, no se crea la dimensión "Oferta académica". En caso contrario se crea `programa_oferta_sk` en OLAP-103/105.

**Decisión (aprobada, épica #458):** M1 = 3,82 % no es ≈ 0 %, por lo que se crea "Oferta académica": `fact_cursado.programa_oferta_sk` = `pln_materias.id_programa` (migración `0076`, role-playing de `dim_programa`). El join docente usa el fallback descrito arriba.

## Snapshot y controles

Snapshot completo de asignaciones con `_estado = 'A'`, ordenado por `id_gestion, id_periodo, id_programa, id_materia, id_grupo`, acotado a `(snapshot_gestion, snapshot_periodo)` como el resto de hechos. Docentes huérfanos (`id_docente` sin fila en `academico.docentes`) y duplicados sobre la clave única se reportan sin corregir en origen; los cursados sin coincidencia reciben `docente_sk = −1`, no un valor inventado.

## Historial de versiones

- v1: contrato inicial para la extensión OLAP; mediciones M1-M3 pendientes en Jachasun real.
- v2: mediciones M1-M3 en Jachasun real; join docente con fallback (`pln_materias.id_programa`, luego `alumnos.id_programa`, luego −1); se crea la dimensión "Oferta académica"; diferencias del DDL real documentadas.
