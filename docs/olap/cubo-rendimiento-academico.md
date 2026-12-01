# Cubo "Rendimiento académico": materia, grupo, docente, oferta y comparación temporal

Definido en [`infra/olap/schemas/uatf-rendimiento-academico.xml`](../../infra/olap/schemas/uatf-rendimiento-academico.xml) (OLAP-105, #455). El grano es una inscripción de un estudiante en una materia (`dw.vw_fact_cursado_olap`).

## Dimensiones

| Dimensión | Origen | Jerarquías | Notas |
| --- | --- | --- | --- |
| Materia | `vw_dim_materia_olap` (clave `materia_sk`) | `Nivel y materia` (Nivel › Materia), `Facultad, carrera y ciclo` (Facultad › Carrera que dicta › Ciclo › Materia), `Sigla` | Facultad y carrera son las del programa **dueño** de la materia, no las del estudiante. La clave de Materia es `materia_sk` y el nombre `materia_etiqueta`, así que los miembros técnicos (`id_materia` nulo) salen etiquetados. Nivel, ciclo y sigla nulos salen como "Sin nivel", "Sin ciclo" y "Sin sigla". Carrera que dicta y Ciclo llevan a su padre en la clave: un ciclo "1" de una carrera no se mezcla con el de otra. |
| Grupo | `vw_fact_cursado_olap.grupo_degenerado` | `Grupo` | Dimensión degenerada (`FactLink`); sin grupo sale "Sin grupo". |
| Docente | `vw_dim_docente_olap` (`docente_sk`) | `Docente` | Propiedades del miembro: `Dedicación` ("Sin dedicación registrada" si falta) y `Título`. Sin docente: "Sin docente asignado". |
| Oferta académica | `vw_dim_programa_olap` (rol sobre `programa_oferta_sk`) | `Facultad y carrera que dicta` | Segundo rol de `dim_programa`, como Sede. Responde "quién dicta la materia"; "Programa" y "Sede" siguen siendo los del estudiante. |

El ámbito de facultad y carrera (`Ámbito de facultad`, `Ámbito de carrera`) no cambia: se aplica sobre el programa del estudiante. Ninguna jerarquía nueva se llama exactamente "Facultad" ni "Carrera" para no chocar con la guarda de ámbito del BFF.

## Medidas nuevas

- **Estudiantes reprobados**: conteo distinto de `estudiante_reprobado_sk`.
- **Nota promedio de reprobados**: promedio de `nota_reprobado`, columna añadida al final de `vw_fact_cursado_olap` por la migración `0078` (`nota_efectiva` si `conteo_reprobado > 0`, `NULL` en las demás filas; `AVG` ignora los nulos). Solo se recrea la vista, no la vista materializada.
- **Paralelos** (OLAP-107): conteo distinto de `paralelo_clave`, columna calculada del esquema Mondrian (`materia_sk|periodo_academico_sk|grupo_degenerado`; nula si no hay grupo, así que un "Sin grupo" no cuenta). Se usa una clave compuesta porque un grupo solo es único dentro de su materia y periodo: contar por nombre colapsaría "Grupo 1" de dos materias y subcontaría al agrupar por docente o carrera. No hay migración: la vista ya expone esas tres columnas. Es oferta de grupos, no estudiantes; el BFF la enmascara con el conteo de privacidad como cualquier otra medida.
- **Conteo de privacidad** no cambia: el BFF aplica k≥5 sobre él.

## Tiempo y comparación con la gestión anterior

`Periodo` es `type="TIME"` y la comparten Admisión, Matrícula, Rendimiento académico y Permanencia. **Gestión** es `TimeYears` y se ordena por `gestion`; **Periodo** se ordena por `periodo_orden` (gestión × 10 + periodo) y conserva la clave compuesta gestión + periodo. La jerarquía sigue llamándose `Gestión y periodo`.

Miembros calculados de Rendimiento académico:

- `Reprobadas mismo periodo gestión anterior` = `([Materias reprobadas], ParallelPeriod([Gestión], 1, CurrentMember))`.
- `Variación de reprobadas` = actual − anterior; vacío si no hay gestión previa.
- `Variación de tasa de reprobación (puntos)` = (tasa actual − tasa de la gestión anterior) × 100.

Todos quedan vacíos en el miembro "Todas" y cuando la gestión anterior no existe, o tiene menos de 5 estudiantes (`Conteo de privacidad` de la celda paralela): el BFF solo enmascara la celda actual, así que sin este control los calculados revelarían un conteo pequeño del periodo anterior. **No se usa `PrevMember` ni `TimeHalfYears`**: las carreras anuales solo tienen el periodo 1 y las semestrales los periodos 1 y 2, así que "el periodo anterior" mezclaría regímenes. `ParallelPeriod` sobre el nivel Gestión compara el mismo periodo de la gestión previa; por debajo de Gestión el periodo 2 no tiene equivalente anual (la celda queda vacía) y la comparación mezcla ambos regímenes. Compare siempre a nivel Gestión.

## Reportes guiados y plantilla de docente (OLAP-107)

- **Evaluación de materias** añade el nivel Materia (`[Materia].[Nivel y materia]`, cuyo nivel Materia es plano y de etiqueta única; es la misma jerarquía de las plantillas 3 y 4) y el filtro Periodo. Con un periodo elegido el panel filtra solo por el periodo: un periodo ya implica su gestión y el olap-service rechaza dos filtros sobre la misma jerarquía (`VALIDATION_ERROR`). Las carreras anuales registran toda la gestión en el periodo 1.
- **Explorar en Espacio OLAP** abre `/analisis-olap?q=…` con el mismo cubo, medidas, desglose en filas y Gestión (y Periodo) en filtros, con los `uniqueName` de los miembros que el panel ya cargó. Nunca incluye `Conteo de privacidad` ni las dimensiones de ámbito.
- **Plantilla "Reprobación por docente, carrera y materia"**: filas Docente › Carrera (del estudiante) › Materia; medidas Materias reprobadas, Tasa de reprobación, Inscripciones en materias y Paralelos, ordenadas por reprobadas. El ámbito del servidor filtra por la carrera del estudiante (no por la oferta académica): el director ve los docentes que enseñaron a estudiantes de su carrera, el decano los de su facultad y el rector todos. Las celdas con menos de 5 estudiantes salen enmascaradas, pero el nombre del docente sigue visible en la fila.
- **Listado de miembros** (`olapCubeMembers` de GraphQL): una cuenta de facultad o carrera solo puede listar Periodo, Gestión, Programa y Materia; Docente y Grupo (y cualquier dimensión nueva) responden `MEMBER_LISTING_FORBIDDEN` hasta que se agreguen a propósito. Los nombres de miembros no se enmascaran con k, y este listado no se acota al ámbito.

## Verificación

Ningún CI carga este esquema. `infra/olap/tests/run-smoke.sh` levanta un DW desechable (migraciones 0001–0078 y datos sintéticos de `olap_smoke_seed.sql`) y el olap-service real, ejecuta MDX por la API REST de Saiku y lo compara con SQL: los cuatro cubos responden, Materia sin miembros nulos, drill Facultad › Carrera › Ciclo › Materia, periodos en orden cronológico, `ParallelPeriod`, totales por Docente y Grupo, Oferta académica y medidas nuevas. Requiere la imagen `local/dss-olap-service:local` (`docker compose build olap-service`), los puertos 15433 y 18088 libres, y limpia todo al terminar.
