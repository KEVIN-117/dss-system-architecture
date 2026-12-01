# Contrato 10 v2 — `academico.docentes`

Extensión OLAP (épica #458, issue OLAP-102 #452). Este contrato incluye la tabla auxiliar `academico.docentes_tiempo` como lookup de dedicación. Desde OLAP-104 (#454) forma parte del extractor Hop y del manifiesto de once fuentes (ver [README](README.md)); `docentes_tiempo` no se manifiesta como fuente propia.

## Propósito y grano

Catálogo de docentes para `dim_docente`. Una fila por `id_docente` en el snapshot completo. El nombre se usa únicamente para construir `nombre_completo` en la dimensión.

## Campos, claves y controles

| Campo | Tipo esperado | Nulo | Uso |
| --- | --- | --- | --- |
| `id_docente` | `integer` | no | clave primaria y natural |
| `nombres` | `varchar(25)` | no | solo para construir `nombre_completo`; no se exporta individualmente |
| `paterno` | `varchar(20)` | sí | solo para construir `nombre_completo`; no se exporta individualmente |
| `materno` | `varchar(20)` | sí | solo para construir `nombre_completo`; no se exporta individualmente |
| `abre_titulo` | `char(32)` | sí | abreviatura de título académico, descripción |
| `estado` | `char(1)` | no | estado operativo del docente (`'A'` por defecto); dominio sin documentar |
| `tiempo` | `varchar(3)` | sí | FK a `academico.docentes_tiempo.tiempo`; código de dedicación |
| `id_programa` | `char(3)` | sí | adscripción, solo informativa; no determina la oferta de cursado |
| `docentes_tiempo.descripcion` | `varchar` | sí | dedicación (`dedicacion`) |

Códigos de dedicación conocidos (ver [esquema OLTP](../../seed-data/01_oltp_schema_and_topological_mapping.md)): `TC` tiempo completo, `MT` medio tiempo, `TH` tiempo horario. `docentes_tiempo.horas` no se extrae.

### Exclusiones (PII y datos sensibles)

No se seleccionan, bajo ninguna forma, las siguientes columnas reales de `academico.docentes`: `ci`, `fec_nac`, `nro_cuenta`, `direccion`, `telefono`, `telefono_per`, `mail`, `mailp`, `email`, `usuario`, `clave`, `password`, `img_firma`, `designacion`, `foto`, `fotografia`, `hash_docente`, `isvalid`, `lugar_nacimiento`, `website`, `zona`, `id_pais`, `id_depto`, `id_prov`, `sexo` y `xxx`. Tampoco se extraen las demás columnas no listadas en la tabla de campos. La extracción debe enumerar columnas explícitamente; `SELECT *` está prohibido.

En el `academico.docentes` real (medición de épica #458) no existen `cod_loc`, `fotografia` ni `hash_docente`; solo figuran en el export obsoleto `ddl_jachasun.sql`. La exclusión rige si la columna existe.

### Regla de visibilidad

`nombre_completo` es dato personal y solo se muestra en OLAP dentro del ámbito académico del usuario: rector todo, decano su facultad, director su carrera, con supresión por k≥5 (decisión D3 de la épica). Fuera de ese ámbito o bajo el umbral se presenta agregado o suprimido. `nombres`, `paterno` y `materno` nunca se exponen por separado más allá de la dimensión.

### Miembros técnicos

Por convención del DW: `docente_sk = −1` (sin asignación) y `docente_sk = 0` (desconocido/no aplicable) como miembros técnicos de `dim_docente`.

### Join autorizado

Solo como relación de contrato, sin ejecutarse en la extracción: `docentes.tiempo` con `docentes_tiempo.tiempo`, y `dct_asignaciones.id_docente` con `docentes.id_docente` ([contrato 11](11-dct-asignaciones.md)). Un `tiempo` sin correspondencia en el lookup se registra como incidencia y la dedicación queda nula.

## Extracción en Hop (OLAP-104)

`pipelines/source/sql/select_docentes.sql` lee solo `academico.docentes` con las columnas del contrato (sin `SELECT *` ni join, regla del validador de fuentes) y se manifiesta como `academico.docentes`. El lookup de dedicación lo resuelve `pl_dim_docente_mvp`, que lee el OLTP directamente (como `pl_dim_materia_mvp`) y une `docentes_tiempo` con `LEFT JOIN`; un código sin correspondencia deja `dedicacion` nula. `nombre_completo` se construye como `nombres paterno materno`. La clave surrogate sale de `resolve_hop_dimension_key('docente', id_docente)` y el lote `DIM_DOCENTE` se publica con SCD1 (`ON CONFLICT (docente_sk) DO UPDATE`, migración `0077`).

## Snapshot y controles

Snapshot completo de `docentes` y de `docentes_tiempo`, ordenado por `id_docente ASC` y `tiempo ASC`, sin watermark. La dimensión es SCD tipo 1 (sobrescritura; sin historial de nombre ni dedicación). Duplicados de `id_docente`, `tiempo` huérfano y `nombres` nulos se reportan sin corregir en origen.

## Historial de versiones

- v1: contrato inicial para la extensión OLAP; PII excluida explícitamente.
- v2: se anota que `cod_loc`, `fotografia` y `hash_docente` no existen en el OLTP real; la exclusión se mantiene si están presentes.
