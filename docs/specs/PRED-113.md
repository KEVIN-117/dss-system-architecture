# Spec: PRED-113 — Acotar el tiempo de espera de las consultas del pronóstico

Issue: #696 · Rama: `feature/PRED-113` · Depende de: PRED-111 (#691, cerrado)

## Objetivo
Cuando el BFF acepta la conexión pero no responde, rector, decano y director quedan para siempre en "Cargando pronósticos…". Toda lectura del pronóstico debe terminar en un tiempo acotado: la lista muestra un error con "Reintentar" y el catálogo pasa a "no disponible", así el director ve sus carreras según la lista.

## Criterios de aceptación
- [ ] C1: Dado que `v1/forecasts` no responde, cuando pasa `FORECAST_REQUEST_TIMEOUT_MS`, entonces `listProgramForecasts` rechaza con un `ForecastRequestError` de tiempo agotado ("El servicio de pronósticos no respondió a tiempo."). Además, la vista muestra el banner de error con "Reintentar" y ya no "Cargando pronósticos…". Se prueba con timers falsos.
- [ ] C2: Dado un director con la lista cargada y `v1/academic-options` sin respuesta, cuando pasa el plazo, entonces el catálogo pasa a `failed` y la vista muestra sus carreras según la lista, sin el banner de error de la lista.
- [ ] C3: Dado un cambio de serie o cadencia antes del vencimiento, cuando se aborta la consulta anterior, entonces no aparece un error de tiempo agotado, ni siquiera si los timers avanzan más allá del plazo. Además, una señal externa ya abortada sigue rechazando con `AbortError` y no con `ForecastRequestError`.
- [ ] C4: Dada una respuesta que llega antes del plazo, cuando se cargan los datos, entonces el comportamiento no cambia y el temporizador se limpia: avanzar los timers después no produce errores.
- [ ] Seguridad: dado un usuario sin `prediction:forecast:read`, cuando el BFF responde 403 a `GET /api/prediction/v1/forecasts`, entonces la vista sigue mostrando el mensaje de alcance. Con 401 muestra el error de carga. El plazo no cambia esos mensajes.

## Fuera de alcance
- Los timeouts del BFF, que ya corta a los 15 s con 504 (`ml-connector`, `DEFAULT_TIMEOUT_MS`), y los de prediction-service.
- `submitForecastJob` (POST con `Idempotency-Key`). Cortar una mutación del lado del cliente puede dejar al usuario sin saber si el job se creó, así que se trata aparte si hace falta.
- Migrar el fetch de `useEffect` a Server Components, que es deuda existente.
- Los casos límite de PRED-114 (#697).

## Diseño
- Lib afectada: `libs/ui/academic-analytics/src/forecast/`. Sin cambios en apps, BFF ni prediction-service.
- `forecast-data.ts`:
  - Nueva constante exportada `FORECAST_REQUEST_TIMEOUT_MS = 20_000`. Es mayor que los 15 s del BFF, para que en el caso normal llegue primero su 504 con el mensaje del servidor. El plazo del cliente cubre el caso en que el BFF tampoco responde.
  - `getJson(path, signal?)`:
    - Crea un `AbortController` interno y programa `setTimeout` con el plazo.
    - Reenvía el `abort` de la señal externa al controlador interno. Si la señal ya viene abortada, rechaza con `AbortError` sin llamar a `fetch`. No usa `AbortSignal.any`, para no depender del soporte de jsdom ni del navegador.
    - El plazo cubre también la lectura del cuerpo (`response.json()`). El temporizador y el listener se limpian en `finally`.
    - Si vence el plazo, lanza `ForecastRequestError('El servicio de pronósticos no respondió a tiempo.', 0)`. Si abortó la señal externa, re-lanza el `AbortError` como hoy. Los errores HTTP (403, 404, otros) no cambian.
  - `listProgramForecasts`, `getProgramCatalog` y `getForecastJob` heredan el plazo porque usan `getJson`.
- `forecast-panel.tsx`: no debería necesitar cambios.
  - El efecto de la lista ya convierte un `ForecastRequestError` en el banner con "Reintentar".
  - El del catálogo ya pasa a `failed` cuando la señal propia no está abortada.
  - Si un test muestra lo contrario, el cambio se limita a esos efectos.
- Patrón de referencia: `libs/connectors/ml-connector/src/lib/ml-service-client.ts` (temporizador con `AbortController` y `clearTimeout`), adaptado sin `AbortSignal.any`.
- Contrato: sin cambios de API. Datos / migraciones: ninguna.
- Sin `any`, sin `as` innecesarios, sin `console.log` y sin `useEffect` nuevos para traer datos.

## Tests a escribir primero
| Criterio | Tipo | Archivo::caso | Comando |
|---|---|---|---|
| C1 | unitario | `forecast-data.spec.ts::gives up on a forecast request that does not answer in time` | `bunx vitest run libs/ui/academic-analytics/src/forecast/forecast-data.spec.ts -t "does not answer in time" --config libs/ui/academic-analytics/vitest.config.mts` |
| C1 | componente | `forecast-panel.spec.tsx::shows the retry banner when the forecasts do not answer in time` | `bunx vitest run libs/ui/academic-analytics/src/forecast/forecast-panel.spec.tsx -t "do not answer in time" --config libs/ui/academic-analytics/vitest.config.mts` |
| C2 | componente | `forecast-panel.spec.tsx::shows the director's careers when the catalog does not answer in time` | panel con `-t "catalog does not answer in time"` |
| C3 | unitario + componente | `forecast-data.spec.ts::keeps a caller abort as an AbortError` y `forecast-panel.spec.tsx::does not report a timeout after the filter changes` | data con `-t "caller abort"`; panel con `-t "after the filter changes"` |
| C4 | unitario | `forecast-data.spec.ts::clears the deadline once the response arrives` | data con `-t "clears the deadline"` |
| Seguridad | componente | `forecast-panel.spec.tsx::reports a program outside the academic scope` y el caso 401 existente | panel con `-t "outside the academic scope"` |

Los comandos se corren desde `dss-monorepo/`. Para los timers se usa `vi.useFakeTimers()` con un `fetch` simulado que solo se resuelve o rechaza al abortarse su `signal`, y `vi.useRealTimers()` en `afterEach`. Datos de test: solo catálogo y conteos agregados.

## Verificación (project-explorer)
1. Cada test de la tabla, uno por uno.
2. `bunx vitest run libs/ui/academic-analytics/src/forecast --config libs/ui/academic-analytics/vitest.config.mts` (solo la carpeta tocada).
3. `bunx nx lint academic-analytics --parallel=1` y `bunx nx typecheck academic-analytics --parallel=1`, de a uno.
4. CI del PR: `gh pr checks <n>`.

## Riesgos / notas
- Los timers falsos y las promesas de Testing Library pueden quedar en conflicto: hay que avanzar con `vi.advanceTimersByTimeAsync` y usar `waitFor` con timers reales, o `act`, según el patrón del spec actual.
- El sondeo de jobs (`getForecastJob`) también hereda el plazo. Hoy un error de sondeo ya se muestra como `jobError`, así que no cambia el flujo.
- Un plazo de 20 s es largo para la UX, pero más corto agotaría el tiempo antes que el 504 del BFF y ocultaría su mensaje.
