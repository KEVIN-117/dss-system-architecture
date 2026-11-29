# Contrato 11 v1 — `academico.dct_asignaciones`

Extensión OLAP (épica #458, issue OLAP-102 #452). Aún no forma parte del extractor Hop ni del manifiesto de nueve fuentes (ver [README](README.md)).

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

DDL simulado: `infra/postgres-tx/ddl/init_simulated_oltp.sql` (líneas ~396-412) carece de `id_ayudante`, `tipo_docente` y `tipo_horas`. La extracción solo debe usar columnas presentes en ambos DDL.

### Decisión de estado (pendiente de confirmación)

Se filtra `_estado = 'A'`. La semántica de `estado` (smallint) y de `tipo_docente` es desconocida y está pendiente de confirmación por TI/DSA. No hace falta `tipo_docente` para elegir titular: la clave única ya entrega una fila por grupo.

### Join autorizado a cursado

Solo como relación de contrato; se resuelve en Hop, no en la extracción:

`notas_planilla.(id_materia, grupo, id_gestion, id_periodo)` + `pln_materias.id_programa` (programa dueño de la materia, [contrato 05](05-materias.md)) contra `dct_asignaciones.(id_materia, id_grupo, id_gestion, id_periodo, id_programa)`.

**No usar `alumnos.id_programa`** para completar la clave: se rompe cuando la materia se cursa fuera de la carrera del estudiante. El seed sintético no lo revela porque ambos programas coinciden.

Reglas:

- `notas_planilla.grupo` es nulo-able: un `grupo IS NULL` se trata explícitamente como sin coincidencia.
- `pln_materias.id_programa` es nulo-able: sin programa tampoco hay coincidencia.
- `docente_sk = −1` cuando no hay coincidencia o `id_docente = 0`.

## Mediciones previas (pendientes en Jachasun real)

Excepción a la regla de contratos sin SQL: las consultas siguientes son evidencia de validación, no extracción, y no se publican en `infra/postgres-tx/extract/`. Deben ejecutarse en solo lectura sobre Jachasun real.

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
| M1 `distinto_programa` / total | 0 / 97060 (0 %) | pendiente |
| M2 `sin_match` / total | 26840 / 97060 (27,65 %); causa: el seed cubre 200 de 280 materias | pendiente |
| M3 `id_docente = 0` | 0 | pendiente |
| M3 duplicados sobre la clave única | 0; clave única presente | pendiente |
| M3 claves bajo más de un programa | 0 | pendiente |

Nota: los resultados locales son de un dataset sintético, no representativo.

### Regla de decisión

Si M1 ≈ 0 % en Jachasun real, no se crea la dimensión "Oferta académica". En caso contrario se crea `programa_oferta_sk` en OLAP-103/105.

## Snapshot y controles

Snapshot completo de asignaciones con `_estado = 'A'`, ordenado por `id_gestion, id_periodo, id_programa, id_materia, id_grupo`, acotado a `(snapshot_gestion, snapshot_periodo)` como el resto de hechos. Docentes huérfanos (`id_docente` sin fila en `academico.docentes`) y duplicados sobre la clave única se reportan sin corregir en origen; los cursados sin coincidencia reciben `docente_sk = −1`, no un valor inventado.

## Historial de versiones

- v1: contrato inicial para la extensión OLAP; mediciones M1-M3 pendientes en Jachasun real.
