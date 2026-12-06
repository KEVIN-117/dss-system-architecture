# Spec: PRED-114 — Ajustar casos límite de la vista de pronósticos por rol

Issue: #697 · Rama: `feature/PRED-114` · Depende de: PRED-111 (#691, cerrado)

## Objetivo
Decano y director deben ver su facultad bien rotulada aunque el catálogo DW falle en prediction-service, que entonces envía los runs sin `faculty_*`. El rector debe ver una URL coherente aunque el enlace venga armado a mano. Además, la lista del pronóstico debe rechazar las entradas que no traen los campos que usa el dedupe.

## Criterios de aceptación
- [ ] C1: Dado un decano cuyos runs llegan todos sin `faculty_id`, cuando abre Pronósticos, entonces no ve "Sin facultad" en ninguna parte: ni en el breadcrumb, ni como fila, ni en el título del nivel. El título es "Mis carreras". Además, al abrir una carrera, el breadcrumb ofrece "Mis carreras" para volver.
- [ ] C2: Dado un decano con runs de una sola facultad y algunos sin `faculty_id`, cuando abre Pronósticos, entonces entra al nivel de carreras de esa facultad, que incluye todas sus carreras, y no al de facultades. El breadcrumb y el título usan el nombre de la facultad.
- [ ] C3: Dado un decano con runs de dos o más facultades y algunos sin `faculty_id`, cuando abre Pronósticos, entonces la lista de facultades muestra esas carreras en una fila "Otras carreras", no "Sin facultad". Al abrirla, el título y el breadcrumb dicen "Otras carreras".
- [ ] C4: Dado el rector en `?facultad=1&programa=ADM`, con ADM de la facultad 2, cuando carga la vista, entonces la URL pasa a `facultad=2` con `router.replace` (no `push`). Si `facultad` ya coincide o no está, no se hace ningún `replace` por este motivo.
- [ ] C5: Dada una respuesta de `v1/forecasts` con una entrada sin `run_id` o sin `created_at`, o con alguno de los dos que no es texto, cuando se carga la lista, entonces `parseProgramForecasts` lanza `ForecastRequestError` y la vista muestra el error de carga con "Reintentar".
- [ ] Seguridad: dado un usuario sin `prediction:forecast:read`, cuando el BFF responde 403 a `GET /api/prediction/v1/forecasts`, entonces la vista muestra el mensaje de alcance. Con 401 muestra el error de carga. Los casos existentes siguen pasando.

## Fuera de alcance
- Que prediction-service devuelva la facultad cuando el DW falla.
- Los timeouts de las consultas (PRED-113).
- El rector: para él "Sin facultad" sigue siendo un grupo válido, con fila, filtro y breadcrumb como hoy.
- Migrar el fetch de `useEffect` a Server Components (deuda existente).

## Diseño
- Lib afectada: `libs/ui/academic-analytics/src/forecast/`. Sin cambios en apps, BFF ni prediction-service.
- `forecast-data.ts`:
  - `parseProgramForecast`: `run_id` y `created_at` son obligatorios como texto. Si falta alguno, devuelve `null`, y `parseProgramForecasts` ya convierte eso en `ForecastRequestError(INVALID_LISTING, 0)`. prediction-service siempre los envía, porque son columnas de `forecast_store`.
  - `groupByFaculty(runs, { noneLabel = 'Sin facultad' } = {})`: el grupo sin `faculty_id` (clave `none`) toma `noneLabel` como nombre. Sin la opción, nada cambia.
- `forecast-navigation.ts`, en `resolveView`:
  - Agrupa con `noneLabel: 'Otras carreras'` cuando `scope !== 'global'`, y expone los grupos en un campo nuevo `ForecastView.groups`, para que el panel no vuelva a agrupar con otra etiqueta.
  - `named` son los grupos con `id !== null`. `byFaculty` pasa a ser `scope === 'global' || (scope === 'faculty' && named.length > 1)`: el grupo sin facultad no cuenta.
  - Fuera del rector y sin `byFaculty`, la facultad de la vista (en el nivel de carreras y en el detalle) es `named[0]` si hay exactamente una, y si no, `null`. El grupo `none` nunca se rotula ahí.
  - Con `byFaculty`, la facultad del detalle sigue siendo el grupo de la carrera. Para un decano, eso puede ser "Otras carreras" (C3).
- `forecast-panel.tsx`:
  - Usa `view.groups` en lugar de su propio `groupByFaculty(runs)`.
  - Breadcrumb del decano sin `byFaculty`: si no hay facultad, se usa la miga "Mis carreras" (`{ programa: null }`) en lugar de omitirla.
  - Título del nivel: un grupo con `id === null` y nombre distinto de "Sin facultad" se titula con su nombre ("Otras carreras"), sin el prefijo "Carreras de". El rector conserva "Carreras de Sin facultad".
  - Normalización de la URL (efecto existente con `replace`): en el nivel `program`, con `view.byFaculty` y con `rawFaculty` presente pero distinto de `view.faculty.key`, se agrega `facultad = view.faculty.key` a las actualizaciones. El efecto incluye `view.level` y `view.faculty` en sus dependencias, y no entra en bucle porque, después del `replace`, la clave coincide.
- Patrón de referencia: el propio efecto de normalización y los casos de URL de `forecast-panel.spec.tsx` (PRED-111).
- Contrato: sin cambios de API. Datos / migraciones: ninguna.
- Sin `any`, sin `as` innecesarios, sin `console.log` y sin `useEffect` nuevos para traer datos.

## Tests a escribir primero
| Criterio | Tipo | Archivo::caso | Comando |
|---|---|---|---|
| C1 | componente | `forecast-panel.spec.tsx::does not label a dean's runs without faculty as "Sin facultad"` | panel con `-t "without faculty as"` |
| C2 | componente | `forecast-panel.spec.tsx::keeps a dean with one faculty and runs without faculty on the careers level` | panel con `-t "one faculty and runs without faculty"` |
| C3 | componente | `forecast-panel.spec.tsx::lists a dean's runs without faculty as "Otras carreras"` | panel con `-t "Otras carreras"` |
| C4 | componente | `forecast-panel.spec.tsx::corrects a faculty that does not match the program in the URL` | panel con `-t "does not match the program"` |
| C5 | unitario + componente | `forecast-data.spec.ts::rejects an entry without run_id or created_at` y `forecast-panel.spec.tsx::shows the load error when an entry lacks its run id` | data con `-t "without run_id or created_at"`; panel con `-t "lacks its run id"` |
| Seguridad | componente | `forecast-panel.spec.tsx::reports a program outside the academic scope` y el caso 401 existente | panel con `-t "outside the academic scope"` |

Los comandos se corren desde `dss-monorepo/`, con `bunx vitest run libs/ui/academic-analytics/src/forecast/<archivo> -t "<caso>" --config libs/ui/academic-analytics/vitest.config.mts`. Datos de test: solo catálogo y conteos agregados.

## Verificación (project-explorer)
1. Cada test de la tabla, uno por uno.
2. `bunx vitest run libs/ui/academic-analytics/src/forecast --config libs/ui/academic-analytics/vitest.config.mts` (solo la carpeta tocada).
3. `bunx nx lint academic-analytics --parallel=1` y `bunx nx typecheck academic-analytics --parallel=1`, de a uno.
4. CI del PR: `gh pr checks <n>`.

## Riesgos / notas
- El director no cambia de forma visible, porque su vista ya no usa la facultad en el título ni en el breadcrumb. Solo hereda la regla de `resolveView`.
- C2: las carreras sin facultad de un decano con una sola facultad se muestran dentro de esa facultad y entran en su agregado. Es correcto, porque prediction-service ya filtró por su alcance.
- Si algún fixture de la carpeta arma runs sin `run_id` o `created_at`, hay que completarlo. Los de `forecast-panel.spec.tsx` y `forecast-data.spec.ts` ya los traen.
