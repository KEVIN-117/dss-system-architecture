# Spec: PRED-110 — Devolver pronósticos con puntos y facultad en una consulta

Issue: #690 · Rama: `feature/PRED-110` · Depende de: nada abierto · Desbloquea: PRED-111 (#691)

## Objetivo
Que los portales de rector, decano y director reciban en **una sola consulta**, filtrada por su alcance académico, la historia y la proyección de todas las carreras visibles, cada una con el nombre de su facultad. Hoy `ForecastPanel` hace un `GET /v1/forecasts?program_ref=…` por programa y muestra "Facultad 3" porque nadie entrega el nombre.

## Criterios de aceptación
- [ ] C1: Dado un decano con alcance de la facultad 1 y pronósticos de programas de las facultades 1 y 2, cuando llama a `GET /v1/forecasts?series=APPLICATIONS_BY_PROGRAM&cadence=SEMESTRAL&include_points=true`, entonces recibe solo los programas de la facultad 1, cada uno con `points` (historia y proyección ordenadas por año y periodo, iguales a las de `?program_ref=`) y con `faculty_id`, `faculty_name` y `faculty_abbreviation`.
- [ ] C2: Dado cualquier lector, cuando llama a `GET /v1/forecasts` sin `include_points` (o con `include_points=false`), entonces la lista no trae `points`; los únicos cambios son los campos aditivos de facultad.
- [ ] C3: Dado un director con dos carreras en `academic_contexts` y pronósticos de tres programas, cuando pide la lista con `include_points=true`, entonces recibe solo sus dos carreras, con sus puntos.
- [ ] C4: Dado el rector (alcance global) y el catálogo DW no disponible, cuando pide la lista, entonces responde 200 con los programas y sin los campos de facultad (hoy esa consulta no depende del DW y no debe empezar a fallar).
- [ ] C5: Dado un programa visible, cuando se llama a `GET /v1/academic-options`, entonces cada programa trae `faculty_name` y `faculty_abbreviation` (o `null` si el DW no los tiene), además de `faculty_id`.
- [ ] C6: Dado `ForecastStore.list_latest(..., include_points=True)` con varios programas, cuando se ejecuta, entonces lee los puntos de todos los runs con **una** consulta adicional (no una por programa).
- [ ] Seguridad: un token sin `prediction:forecast:read` ni `prediction:train` (p. ej. solo `analytics:read`) recibe 403 en `GET /v1/forecasts?…&include_points=true`; sin token, 401. Un lector con `prediction:forecast:read` sin alcance académico recibe la lista vacía.

## Fuera de alcance
- Agregar pronósticos por facultad en el servidor o entrenar modelos por facultad.
- Cambios en el BFF: el proxy `apps/bff/src/app/api/prediction/[...path]/route.ts` ya reenvía la query string.
- Cambios en la UI (`ForecastPanel`, `forecast-data.ts`): son de PRED-111.
- Cambiar la regla de alcance (`program_in_scope`) o el contrato de `?program_ref=` (detalle de un programa).
- Corregir errores heredados de ruff/mypy en archivos que no se tocan.

## Diseño
- Servicio afectado: `prediction-service`.
- Archivos a modificar:
  - `inference.py`: `ProgramContext` gana `faculty_name: str | None = None` y `faculty_abbreviation: str | None = None` (con default, al final, para no romper a quien lo construye).
  - `inference_adapters.py`:
    - `DwPredictionDataProvider.list_available_contexts`: el `SELECT` agrega `p.facultad, p.facultad_abreviatura` y los pasa al `ProgramContext`.
    - `DwProgramDirectory`: nuevo `describe(program_refs) -> dict[str, ProgramFaculty]` con un solo `SELECT id_programa, id_facultad, facultad, facultad_abreviatura FROM dw.dim_programa WHERE member_type='STANDARD' AND id_programa = ANY(%s) AND id_facultad IS NOT NULL`. `ProgramFaculty` es un `@dataclass(frozen=True)` con `faculty_id: int`, `name: str | None`, `abbreviation: str | None`. `faculties()` puede derivarse de `describe()` o quedarse igual; no cambia su contrato.
  - `training/population_publication.py`: `academic_options` agrega `faculty_name` y `faculty_abbreviation` a cada programa.
  - `training/forecast_store.py`: `list_latest(series_code, cadence=None, include_points=False)`. Con `include_points=True` hace una segunda consulta `SELECT * FROM points WHERE run_id IN (…) ORDER BY run_id, year, period`, agrupa en Python y reutiliza `_point`. Funciona con SQLite y PostgreSQL (placeholders con `self._ph`).
  - `main.py` (`get_forecasts`, rama sin `program_ref`):
    - Nuevo parámetro `include_points: bool = Query(default=False)`.
    - Obtiene la facultad de los programas listados con `directory.describe(...)` **una vez** y la usa tanto para el filtro de alcance como para enriquecer la respuesta (`faculty_id`, `faculty_name`, `faculty_abbreviation`). Para lectores sin restricción (`prediction:train` o alcance global), un fallo del DW no rompe la lista: se omiten los campos de facultad y se registra un `warning` con `request_id`. Para lectores con alcance, el fallo sigue siendo 503 como hoy.
    - Actualizar `description` del endpoint (OpenAPI) con `include_points` y los campos de facultad; también la de `/v1/academic-options`.
- Patrón de referencia: el propio `get_forecasts` y `_programs_in_forecast_scope` (`main.py`); fakes de `tests/test_forecasting.py` (`FakeProgramDirectory`, `ForecastIdentity`).
- Contrato:
  - `GET /v1/forecasts?series=<S>&cadence=<C>&include_points=<bool>` → `200 {"series": S, "forecasts": [{run_id, series_code, program_ref, cadence, horizon, model_kind, history_points, created_at, backtest, faculty_id?, faculty_name?, faculty_abbreviation?, points?}]}`. `points` solo con `include_points=true`. Errores sin cambios: 401 `INVALID_TOKEN`, 403 `INSUFFICIENT_SCOPE`, 422 parámetros inválidos, 503 DW para lectores con alcance.
  - `GET /v1/academic-options` → cada elemento de `programs`: `{program_ref, name, faculty_id, faculty_name, faculty_abbreviation}`.
- Datos / migraciones: ninguna (`dw.dim_programa.facultad` y `facultad_abreviatura` ya existen, migración `0004`).

## Tests a escribir primero
| Criterio | Tipo | Archivo::caso | Comando |
|---|---|---|---|
| C1 | API | `tests/test_forecasting.py::ForecastApiTests::test_listing_with_points_is_scoped_and_names_the_faculty` | `uv run --extra test python -m pytest tests/test_forecasting.py::ForecastApiTests::test_listing_with_points_is_scoped_and_names_the_faculty -x` |
| C2 | API | `tests/test_forecasting.py::ForecastApiTests::test_listing_without_points_only_adds_faculty_fields` | `uv run --extra test python -m pytest tests/test_forecasting.py::ForecastApiTests::test_listing_without_points_only_adds_faculty_fields -x` |
| C3 | API | `tests/test_forecasting.py::ForecastApiTests::test_director_with_two_careers_gets_both_with_points` | `uv run --extra test python -m pytest tests/test_forecasting.py::ForecastApiTests::test_director_with_two_careers_gets_both_with_points -x` |
| C4 | API | `tests/test_forecasting.py::ForecastApiTests::test_global_listing_survives_an_unavailable_catalog` | `uv run --extra test python -m pytest tests/test_forecasting.py::ForecastApiTests::test_global_listing_survives_an_unavailable_catalog -x` |
| C5 | unitario | `tests/test_academic_options.py::test_academic_options_include_faculty_name` | `uv run --extra test python -m pytest tests/test_academic_options.py::test_academic_options_include_faculty_name -x` |
| C6 | unitario | `tests/test_forecasting.py::ForecastJobTests::test_list_latest_with_points_reads_all_points_in_one_query` | `uv run --extra test python -m pytest tests/test_forecasting.py::ForecastJobTests::test_list_latest_with_points_reads_all_points_in_one_query -x` |
| Seguridad | API | `tests/test_forecasting.py::ForecastApiTests::test_listing_with_points_requires_forecast_permission` | `uv run --extra test python -m pytest tests/test_forecasting.py::ForecastApiTests::test_listing_with_points_requires_forecast_permission -x` |

Notas para los fakes: `FakeProgramDirectory` gana `describe()` con nombres (p. ej. SIS → facultad 1 "Ciencias y Tecnología"/"FCyT", MED → facultad 2 "Medicina"/"FM") y un tercer programa de la facultad 2 para C3 (agregarlo también a `fake_extract`). `ForecastIdentity` gana un director con dos `academic_contexts`. Para C4, un directorio cuyo `describe` lanza `InferenceFailure("DATA_UNAVAILABLE", 503, …)`. Para C6, contar las sentencias SQL (p. ej. envolviendo la conexión o `sqlite3` `set_trace_callback`). Los datos son de catálogo, nunca de estudiantes.

## Verificación (project-explorer)
1. Cada test de la tabla, uno por uno, con el comando indicado.
2. `uv run --extra test python -m pytest tests/test_forecasting.py -x` (archivo tocado, no la suite completa).
3. `uv run --extra test ruff check <archivos tocados>` y `uv run --extra test ruff format --check <archivos tocados>`.
4. `uv run --extra test mypy .`
5. CI del PR: `gh pr checks <n>`.

## Riesgos / notas
- Tamaño de respuesta: con `include_points=true` y ~60 programas × ~40 puntos son unos 2.400 puntos (decenas de KB); aceptable. Sin paginación por ahora.
- La lista del rector pasa a consultar el DW para los nombres; por eso C4 exige que un fallo del catálogo no la rompa.
- Compatibilidad: campos aditivos; el frontend actual ignora los nuevos y no envía `include_points`.
- Logs: `request_id`, serie, cadencia, `include_points` y cantidad de programas; nunca el token.
