# Spec: PRED-115 — Desempatar de forma determinista el último pronóstico por programa

Issue: #698 · Rama: `feature/PRED-115` · Depende de: ninguna

## Objetivo
Rector, decano y director deben recibir de `GET /v1/forecasts` un único pronóstico vigente por programa: el mismo que devuelve `?program_ref=`. Así no ven carreras repetidas ni totales de facultad inflados cuando dos runs empatan en `created_at`.

## Criterios de aceptación
- [ ] C1: Dados dos runs del mismo programa, serie y cadencia con igual `created_at`, cuando se llama a `ForecastStore.list_latest` o a `GET /v1/forecasts?series=…&cadence=…`, entonces el programa aparece una sola vez, con el run de mayor `run_id`. Los demás programas no cambian.
- [ ] C2: Dado ese mismo caso, cuando se pide `?program_ref=` de ese programa (`ForecastStore.latest`), entonces se devuelve el mismo `run_id` que en el listado.
- [ ] C3: Dado ese mismo caso con `include_points=true`, cuando se lista, entonces los `points` del programa son solo los del run elegido. Se sigue haciendo una única consulta de puntos.
- [ ] Seguridad: dado un usuario autenticado sin `prediction:forecast:read` ni `prediction:train`, cuando llama a `GET /v1/forecasts`, entonces responde 403. Sin token responde 401. Los casos existentes siguen pasando.

## Fuera de alcance
- Quitar el dedupe de la UI (`parseProgramForecasts`).
- Cambios en el modelo de datos, índices o migraciones.
- `latest` sin `cadence`, que elige entre cadencias. No cambia.

## Diseño
- Servicio afectado: `prediction-service`.
- `training/forecast_store.py`, en `list_latest`: el subquery `r.created_at = (SELECT max(o.created_at) …)` se reemplaza por un `NOT EXISTS` que descarta un run si existe otro más reciente del mismo `(series_code, program_ref, cadence)`. Un run es más reciente si cumple `o.created_at > r.created_at OR (o.created_at = r.created_at AND o.run_id > r.run_id)`:
  - Es el mismo orden que `latest` (`ORDER BY created_at DESC, run_id DESC`), y en cada motor compara `run_id` con el tipo de su columna: TEXT en SQLite y UUID en PostgreSQL. Por eso los dos métodos eligen el mismo run.
  - SQL portable a SQLite y PostgreSQL, sin funciones de ventana. Se conservan `ORDER BY r.program_ref`, los placeholders (`self._ph`) y la lectura de puntos en una sola consulta.
- `main.py` (`get_forecasts`): sin cambios, porque hereda el comportamiento.
- Patrón de referencia: `ForecastStore.latest` (desempate) y `tests/test_forecasting.py::ForecastJobTests` (store SQLite temporal y runs con `save_run`).
- Contrato: sin cambios de API. Datos / migraciones: ninguna.
- Tipado completo, logs con `logging` y sin `print()`.

## Tests a escribir primero
| Criterio | Tipo | Archivo::caso | Comando |
|---|---|---|---|
| C1, C2 | unitario | `tests/test_forecasting.py::ForecastJobTests::test_list_latest_breaks_created_at_ties_like_latest` | `uv run --extra test python -m pytest "tests/test_forecasting.py::ForecastJobTests::test_list_latest_breaks_created_at_ties_like_latest" -x` |
| C3 | unitario | `tests/test_forecasting.py::ForecastJobTests::test_list_latest_with_points_on_a_tie_reads_only_the_chosen_run` | `… -x` con ese caso |
| C1 (API) | integración | `tests/test_forecasting.py::ForecastApiTests::test_listing_returns_one_run_per_program_on_a_tie` | `… -x` con ese caso |
| Seguridad | integración | casos existentes de 403/401 de `ForecastApiTests` (`test_listing_with_points_requires_forecast_permission` y el flujo completo que termina en 403/401) | `… -x` con cada caso |

Los comandos se corren desde `prediction-service/`. Los runs empatados se guardan con `save_run`, con el mismo `created_at` y `run_id` distintos y ordenables, con puntos distintos para poder diferenciarlos. Datos de test: solo códigos de programa de catálogo (SIS, MED).

## Verificación (project-explorer)
1. Cada test de la tabla, uno por uno.
2. `uv run --extra test python -m pytest tests/test_forecasting.py -x` (solo el archivo tocado).
3. `uv run --extra test ruff check .`, `uv run --extra test ruff format --check training/forecast_store.py tests/test_forecasting.py` y `uv run --extra test mypy .`, de a uno.
4. CI del PR: `gh pr checks <n>`.

## Riesgos / notas
- Los tests corren sobre SQLite. La variante de PostgreSQL usa el mismo SQL, con `uuid > uuid`, que es válido en PostgreSQL 15. No hay test con Testcontainers porque la spec no lo exige, y se revisa por código.
- `NOT EXISTS` sobre `(series_code, program_ref, cadence)` aprovecha los mismos índices que el subquery actual. No cambia la cantidad de consultas.
- Si `ruff format --check .` ya marca archivos en `main`, se reporta como deuda previa y solo se exige formato en los archivos tocados.
