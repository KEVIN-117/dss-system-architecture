# Spec: PRED-116 — Dar al lector de predicción acceso a dw.dim_materia

Issue: #764 · Tipo: Bug (Backend) · Tamaño: S · Relacionada: PRED-011 (#257), migraciones 0031 y 0069

## Objetivo
Administración no puede extraer desde ML Studio los datasets de "Riesgo en materias" (`COURSE_FAILURE`) y "Nota final en materias" (`COURSE_FINAL_GRADE`). El worker falla con `permission denied for table dim_materia`: la consulta de features de materias une `dw.dim_materia`, y el rol `dw_prediction_reader` no tiene `SELECT` sobre esa tabla. Una migración nueva otorga ese permiso, y el test de acceso deja de prohibirlo.

## Criterios de aceptación
- [ ] C1 (bug): Dado el test `tests/prediction_inference_read_access_test.sql`, cuando corre sin la migración nueva, entonces falla porque `dw_prediction_reader` no tiene `SELECT` sobre `dw.dim_materia`; con la migración, pasa.
- [ ] C2: Dado el DW migrado, cuando consulto `has_table_privilege('dw_prediction_reader', t, 'SELECT')` para cada tabla que usan los extractores de predicción (`dw.fact_cursado`, `dw.fact_retencion_desercion`, `dw.dim_estudiante`, `dw.dim_programa`, `dw.dim_periodo_academico`, `dw.dim_materia`, `dw.fact_admision`, `etl_control.academic_period_closure`, `etl_control.etl_execution`), entonces todas son verdaderas.
- [ ] C3: Dado el DW migrado, cuando consulto los privilegios de `dw_prediction_reader`, entonces sigue sin escritura (`INSERT`/`UPDATE` en `dw.fact_cursado`, `dw.fact_retencion_desercion` y `ml_workspace.training_job`) y sin `SELECT` sobre una tabla que la predicción no usa (`dw.dim_docente`).
- [ ] C4: Dado un DW donde el permiso ya se otorgó a mano (como el local), cuando se aplica la migración, entonces termina bien (el `GRANT` es idempotente).
- [ ] C5: Dado el stack local con el DW migrado y un cierre académico procesado, cuando extraigo `COURSE_FAILURE` y `COURSE_FINAL_GRADE` desde ML Studio, entonces los dos jobs terminan `SUCCEEDED`.
- [ ] C6: Dado el PR, cuando corre la suite de regresión del DW en CI (`dw-hop-ci.yml`, "Run PostgreSQL DW regression suite"), entonces pasa.
- [ ] Seguridad: el rol sigue siendo de solo lectura y acotado por tabla. `dim_materia` es un catálogo institucional de materias, sin datos personales de estudiantes ni docentes.

## Fuera de alcance
- Extracción desde el almacén para "Abandono de materia" (`COURSE_ABANDONMENT`, `extractable=False` por diseño).
- Cambiar el mensaje genérico del worker para errores de base de datos.
- Revisar los permisos de otros roles del DW.
- Cambios de código en prediction-service.

## Diseño
- Servicio afectado: `infra/dw-schema` (imagen `dw-migrator`). prediction-service no cambia.
- Archivos a crear o modificar:
  - `infra/dw-schema/migrations/0081_grant_prediction_reader_dim_materia.sql` (nuevo). Mismo patrón que 0069:
    - Bloque `DO $$` que falla si no existe `dw.dim_materia` o el rol `dw_prediction_reader`.
    - `GRANT SELECT ON TABLE dw.dim_materia TO dw_prediction_reader;`
    - Comentario inicial que cite PRED-116 y los objetivos `COURSE_FAILURE` / `COURSE_FINAL_GRADE`.
  - `infra/dw-schema/tests/prediction_inference_read_access_test.sql`:
    - El chequeo positivo pasa a cubrir la lista completa de C2 (hoy solo verifica cuatro tablas).
    - El chequeo negativo deja de usar `dw.dim_materia` como "privilegio inesperado" y usa `dw.dim_docente`, que la predicción no lee y contiene datos de docentes. Se mantienen los chequeos de escritura.
  - `dw-test-docker.yml`: sin cambios. `apply-migrations.sh` aplica todos los `NNNN_*.sql` en orden antes de correr los tests, así que toma la 0081 sola.
  - `infra/dw-schema/CHANGELOG.md`: sin edición manual; lo actualiza release-please con el título del PR.
- Patrón de referencia: `infra/dw-schema/migrations/0069_grant_prediction_reader_fact_admision.sql`.
- Contrato: ninguno.
- Datos / migraciones: migración 0081, solo un `GRANT`. No toca datos.

## Por qué el test actual prohíbe el permiso
El test se escribió con la migración 0031 (#226, 2026-11-03), cuando la inferencia de abandono de carrera solo leía tablas de estudiante y programa, y usó `dw.dim_materia` como ejemplo de tabla no requerida. PRED-011 (#257, 2026-11-17) agregó `dw.dim_materia` a `course_failure_query` (`prediction-service/feature_contract.py:271` y `:305`) sin el permiso ni el ajuste del test. El cambio de este issue no relaja la política: la tabla pasa a ser necesaria y el ejemplo negativo pasa a otra que no lo es.

## Tests a escribir primero
| Criterio | Tipo | Archivo::caso | Comando |
|---|---|---|---|
| C1, C2, C3 | SQL (suite DW) | `infra/dw-schema/tests/prediction_inference_read_access_test.sql` | `docker compose -f infra/dw-schema/dw-test-docker.yml up --build --exit-code-from dw-schema-test` |
| C4 | SQL manual | migración 0081 sobre el `postgres-dw` local | `docker exec -i postgres-dw psql -U admin -d dss_dw -v ON_ERROR_STOP=1 < infra/dw-schema/migrations/0081_grant_prediction_reader_dim_materia.sql` |
| C5 | manual (stack local) | ML Studio → extraer `COURSE_FAILURE` y `COURSE_FINAL_GRADE` | logs del worker: `docker logs --tail 200 dss-system-architecture-prediction-worker-1` |

Orden TDD: primero el test con la lista de C2 y el negativo de C3, correr la suite (falla por `dim_materia`), luego la migración 0081 y volver a correr (pasa).

## Verificación (project-explorer, un comando por vez)
1. Con solo el test cambiado: la suite del DW debe fallar en `prediction_inference_read_access_test.sql` por `dim_materia`.
2. Con la migración: la suite completa del DW pasa (`--exit-code-from dw-schema-test` sale con 0). Es la regresión del DW en un Postgres efímero; no toca el `postgres-dw` local.
3. C4: aplicar 0081 al `postgres-dw` local y confirmar `has_table_privilege('prediction_dw_reader','dw.dim_materia','SELECT')` = `t`.
4. CI del PR: `gh pr checks <n>`; confirmar "Run PostgreSQL DW regression suite" en verde.

## Riesgos / notas
- **Hook pre-push:** el rango toca `infra/dw-schema/**`, así que el hook exige Docker y corre la regresión del DW. No usar `--no-verify`.
- **Recursos del host:** la suite del DW es la única carga pesada; correrla de a una vez y bajar los contenedores al terminar (`docker compose -f infra/dw-schema/dw-test-docker.yml down -v`).
- **Entornos ya migrados:** `apply-migrations.sh` aplica la 0081 al arrancar `dw-migrator`; el `GRANT` no falla si el permiso ya existe.
- **Título del PR:** `fix(dw-migrator): dar al lector de predicción acceso a dw.dim_materia (PRED-116)`. `fix` libera una versión parche de `dw-migrator`.
