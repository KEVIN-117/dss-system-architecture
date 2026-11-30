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
- **Nota promedio de reprobados**: promedio de `nota_reprobado`, columna añadida al final de `vw_fact_cursado_olap` por la migración `0077` (`nota_efectiva` si `conteo_reprobado > 0`, `NULL` en las demás filas; `AVG` ignora los nulos). Solo se recrea la vista, no la vista materializada.
- **Conteo de privacidad** no cambia: el BFF aplica k≥5 sobre él.

## Tiempo y comparación con la gestión anterior

`Periodo` es `type="TIME"` y la comparten Admisión, Matrícula, Rendimiento académico y Permanencia. **Gestión** es `TimeYears` y se ordena por `gestion`; **Periodo** se ordena por `periodo_orden` (gestión × 10 + periodo) y conserva la clave compuesta gestión + periodo. La jerarquía sigue llamándose `Gestión y periodo`.

Miembros calculados de Rendimiento académico:

- `Reprobadas mismo periodo gestión anterior` = `([Materias reprobadas], ParallelPeriod([Gestión], 1, CurrentMember))`.
- `Variación de reprobadas` = actual − anterior; vacío si no hay gestión previa.
- `Variación de tasa de reprobación (puntos)` = (tasa actual − tasa de la gestión anterior) × 100.

Todos quedan vacíos en el miembro "Todas" y cuando la gestión anterior no existe, o tiene menos de 5 estudiantes (`Conteo de privacidad` de la celda paralela): el BFF solo enmascara la celda actual, así que sin este control los calculados revelarían un conteo pequeño del periodo anterior. **No se usa `PrevMember` ni `TimeHalfYears`**: las carreras anuales solo tienen el periodo 1 y las semestrales los periodos 1 y 2, así que "el periodo anterior" mezclaría regímenes. `ParallelPeriod` sobre el nivel Gestión compara el mismo periodo de la gestión previa; por debajo de Gestión el periodo 2 no tiene equivalente anual (la celda queda vacía) y la comparación mezcla ambos regímenes. Compare siempre a nivel Gestión.

## Verificación

Ningún CI carga este esquema. `infra/olap/tests/run-smoke.sh` levanta un DW desechable (migraciones 0001–0077 y datos sintéticos de `olap_smoke_seed.sql`) y el olap-service real, ejecuta MDX por la API REST de Saiku y lo compara con SQL: los cuatro cubos responden, Materia sin miembros nulos, drill Facultad › Carrera › Ciclo › Materia, periodos en orden cronológico, `ParallelPeriod`, totales por Docente y Grupo, Oferta académica y medidas nuevas. Requiere la imagen `local/dss-olap-service:local` (`docker compose build olap-service`), los puertos 15433 y 18088 libres, y limpia todo al terminar.
