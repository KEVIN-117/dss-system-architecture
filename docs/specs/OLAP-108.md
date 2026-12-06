# Spec: OLAP-108 — Limitar la duración de las consultas MDX y responder la saturación

Issue: #738 · Rama: `feature/OLAP-108` · Depende de: ninguna

## Objetivo
Una consulta MDX costosa, o una ráfaga de consultas, no debe dejar sin servicio a rector, decano y director. Para eso, toda consulta MDX de olap-service tiene un tiempo máximo configurable que libera el hilo y el statement. Cuando el servicio está saturado, rechaza las consultas nuevas con un estado que el BFF traduce: `TIMEOUT` → 504 `OLAP_TIMEOUT` y `RATE_LIMITED` → 429 `OLAP_RATE_LIMITED`.

## Hallazgo que ajusta el issue
El BFF no pasa por `AsyncQueryService`. Llama a `POST /rest/saiku/api/ai/query?format=records` (`libs/connectors/olap-connector/src/lib/server.ts:122`), y `AiQueryResource.executeAi` ejecuta de forma **síncrona** con `thinQueryService.execute(tq)` (`AiQueryResource.java:474`).
- Hoy un timeout o cualquier fallo de Mondrian termina en HTTP 500 `EXECUTION_ERROR`, y el BFF lo convierte en `OLAP_UPSTREAM_ERROR`.
- El BFF solo lee el `status` del cuerpo con HTTP 200 (`analytics.ts:370`). Con HTTP de error decide el código por el número de estado (`server.ts:170-194`): 504 ya pasa a `OLAP_TIMEOUT`, pero 429 cae en `OLAP_UPSTREAM_ERROR`.
- No hay timeout efectivo: `web.xml:349` usa el marcador `@queryTimeout@`, que nadie reemplaza, y `mondrian.rolap.queryTimeout` está comentado.

Por eso el límite se aplica en el punto común de ejecución (`ThinQueryService`), que cubre la ruta síncrona y la asíncrona. La saturación se resuelve en las dos entradas: el endpoint síncrono que usa el BFF y la cola de `AsyncQueryService`.

## Criterios de aceptación
- [ ] C1: Dado `saiku.query.timeoutSeconds=1`, cuando se ejecuta una consulta, entonces `ThinQueryService` llama a `setQueryTimeout(1)` sobre el `OlapStatement` antes de `executeOlapQuery`. Con `0`, no lo llama y la consulta no tiene límite.
- [ ] C2: Dada una ejecución que falla porque se agotó el tiempo (`mondrian.olap.QueryTimeoutException` en la cadena de causas), cuando `POST /saiku/api/ai/query` la procesa, entonces responde HTTP 504 con `status: "TIMEOUT"` y no 500. El log registra el motivo, el cubo y la duración, sin el MDX ni el usuario.
- [ ] C3: Dada una consulta cortada por timeout, cuando termina el corte, entonces el `OlapStatement` queda cerrado y se quita del contexto de la consulta. La ejecución no deja ningún statement vivo que retenga la conexión al DW.
- [ ] C4: Dado `saiku.query.maxConcurrent=N`, con N consultas en curso en `/ai/query`, cuando llega una más y no consigue lugar dentro de `saiku.query.admissionWaitMs`, entonces responde HTTP 429 con `status: "RATE_LIMITED"` y `Retry-After`, sin ejecutar la consulta ni lanzar un 500. El cupo se libera siempre, también cuando la consulta falla o se agota su tiempo.
- [ ] C5: Dado `AsyncQueryService` con la cola llena, cuando `POST /saiku/api/query/execute-async` recibe una consulta nueva, entonces responde HTTP 429 con el estado `RATE_LIMITED`, sin 500 y sin dejar un handle colgado.
- [ ] C6: Dado que olap-service responde 429, cuando el conector del BFF procesa la respuesta, entonces el error lleva el código `OLAP_RATE_LIMITED` con HTTP 429, igual que `queryResultError`. Con 504 sigue siendo `OLAP_TIMEOUT`.
- [ ] Seguridad: el endpoint `/ai/query` mantiene su autorización:
  - Sin autenticación sigue respondiendo 401.
  - Un usuario sin rol sobre el cubo sigue denegado.
  - El cupo se toma después de autenticar y de validar la consulta, así que una petición rechazada no consume cupo.
  - Las respuestas 429 y 504 no revelan el MDX, el usuario ni el alcance académico.

## Fuera de alcance
- Rate limiting por usuario o sesión (SEC-001, en el BFF).
- Cambios en `SaikuQueryCache`.
- Medir el RNF3.1 (QA-006).
- El log INFO con el MDX completo que ya existe en `ThinQueryService.java:408`, porque es deuda previa. Se registra como issue aparte.
- Un test de integración contra el DW real que mida el pool JDBC de Mondrian. C3 se verifica sobre el statement; ver Riesgos.
- Un estado `TIMEOUT` propio en `AsyncQueryHandle`. Un timeout asíncrono termina en `FAILED` con su mensaje, como cualquier fallo.

## Diseño
- Servicios afectados: `olap-service` (Spring 6.2 con XML y Jersey, sin Boot) y, con una línea, `dss-monorepo/libs/connectors/olap-connector`.
- **`saiku-service`:**
  - `ThinQueryService`:
    - Nueva propiedad `queryTimeoutSeconds` (int, por defecto 25), con setter. Antes de `executeOlapQuery`, si es mayor que 0, llama a `stmt.setQueryTimeout(queryTimeoutSeconds)`.
    - El `finally` existente sigue cerrando el statement y quitándolo del contexto.
    - El valor por defecto de 25 s es menor que los 30 s del BFF (`server.ts:155`), así que olap-service corta antes y el BFF recibe su 504 con estado.
  - Nuevo `org.saiku.service.olap.QueryTimeouts.isTimeout(Throwable)`: recorre la cadena de causas y detecta `mondrian.olap.QueryTimeoutException`.
  - Nuevo `org.saiku.service.olap.QueryAdmission`: un `Semaphore` justo con `maxConcurrent` (por defecto 16, igual al máximo del executor asíncrono) y `admissionWaitMs` (por defecto 0). Expone `tryAcquire()` y `release()`, sin estado por usuario.
- **`saiku-web`:**
  - `AiQueryResource.executeAi`:
    - Después de validar y antes de ejecutar, pide cupo con `queryAdmission.tryAcquire()`. Si no hay lugar, responde 429 `RATE_LIMITED` con `Retry-After: 1`.
    - Si consiguió cupo, lo libera en `finally`.
    - En el `catch` de la ejecución, si `QueryTimeouts.isTimeout(e)`, responde 504 `TIMEOUT` y registra un WARN `OLAP query cut reason=TIMEOUT cube=<ref> elapsedMs=<n>`.
    - Las respuestas usan helpers con el mismo formato que `badRequest`/`error` (`AiQueryResponse`).
  - `Query2Resource` (`/execute-async`): captura `RejectedExecutionException` de `asyncQueryService.submit` y responde 429 `RATE_LIMITED` con `Retry-After`. Registra un WARN con el motivo, sin MDX ni usuario.
- **Spring XML (`saiku-api/src/main/webapp/WEB-INF/saiku-beans.xml`):**
  - `thinQueryBean` recibe `queryTimeoutSeconds = ${saiku.query.timeoutSeconds:25}`.
  - Nuevo bean `queryAdmissionBean`, con `${saiku.query.maxConcurrent:16}` y `${saiku.query.admissionWaitMs:0}`, inyectado por setter en `AiQueryResource`.
  - Se usa el mismo mecanismo de marcadores que `${saiku.home:…}`. Sin dependencias de Boot ni `@Value`.
- **BFF (`dss-monorepo/libs/connectors/olap-connector/src/lib/server.ts`):** para HTTP 429, el código pasa a ser `OLAP_RATE_LIMITED` en lugar de `OLAP_UPSTREAM_ERROR`. El resto de la tabla de códigos no cambia.
- **Docs:** `olap-service/docs/AI-QUERY-API.md` suma una sección "Limits" con las tres propiedades, sus valores por defecto, los códigos 504 y 429, y cuándo ajustarlos.
- **Test floors:** se suben en `olap-service/.github/test-floors.json` según los tests agregados en `saiku-service` y `saiku-web`.
- Patrones de referencia:
  - `AiQueryResourceTest` y `Query2ResourceErrorStatusTest` para los tests de recursos.
  - `AsyncQueryServiceTest` para el executor.
  - `AiAskGuard` (`saiku-web/.../ratelimit/AiAskGuard.java`) para el estilo de los límites y su respuesta 429.
- Contrato: no cambia la forma de `AiQueryResponse`. Sí cambia el comportamiento: 504 `TIMEOUT` y 429 `RATE_LIMITED` reemplazan al 500 `EXECUTION_ERROR` en esos casos. Datos / migraciones: ninguna.

## Tests a escribir primero
| Criterio | Tipo | Archivo::caso | Comando (desde `olap-service/`) |
|---|---|---|---|
| C1, C3 | unitario | `saiku-service/.../olap/ThinQueryServiceTimeoutTest#setsTheQueryTimeoutOnTheStatement`, `#skipsTheTimeoutWhenDisabled` y `#closesTheStatementWhenTheQueryTimesOut` | `mvn -o -pl saiku-core/saiku-service -am test -Dtest='ThinQueryServiceTimeoutTest' -Dsurefire.failIfNoSpecifiedTests=false` |
| C2 | unitario | `saiku-service/.../olap/QueryTimeoutsTest` (detecta la causa anidada y no confunde otros errores) y `saiku-web/.../AiQueryResourceLimitsTest#answersTimeoutWhenTheQueryIsCut` | `-pl saiku-core/saiku-web -am … -Dtest='AiQueryResourceLimitsTest'` |
| C4 | unitario | `AiQueryResourceLimitsTest#answersRateLimitedWhenNoSlotIsFree`, `#releasesTheSlotWhenTheQueryFails` y `QueryAdmissionTest` | ídem |
| C5 | unitario | `Query2ResourceErrorStatusTest#answersRateLimitedWhenTheAsyncQueueIsFull` | `-pl saiku-core/saiku-web -am … -Dtest='Query2ResourceErrorStatusTest'` |
| C6 | unitario | `olap-connector` spec existente de `server.ts`: "maps a 429 from OLAP to OLAP_RATE_LIMITED" | `bunx vitest run libs/connectors/olap-connector/src/lib/<spec> -t "OLAP_RATE_LIMITED" --config libs/connectors/olap-connector/<config>` (desde `dss-monorepo/`) |
| Seguridad | unitario | `AiQueryResourceLimitsTest#doesNotTakeASlotForAnInvalidQuery`, más los tests de acceso existentes (`Query2ResourceAccessDeniedTest` y los casos 401/403 de `AiQueryResourceTest`) | ídem, uno por vez |

La consulta lenta se simula con un `ThinQueryService` o un `OlapStatement` de prueba que lanza la excepción de timeout de Mondrian, o que se bloquea sobre un latch para ocupar el cupo. No hay dependencias nuevas.

## Verificación (project-explorer)
1. Cada test de la tabla, uno por uno. Maven sin `-T`, offline (`-o`), porque las dependencias de GitHub Packages ya están en `~/.m2` y no hay `settings.xml`.
2. Los módulos tocados: `mvn -o -pl saiku-core/saiku-service test` y después `mvn -o -pl saiku-core/saiku-web -am test`, de a uno y sin la suite de launcher ni proptest.
3. Formato: `mvn -o -pl saiku-core/saiku-service,saiku-core/saiku-web spotless:check`. El estilo real lo impone Spotless; el checkstyle de `saiku-core/pom.xml` no está enlazado a ninguna fase.
4. Conector del BFF: el test de C6, `bunx nx lint olap-connector --parallel=1` y `bunx nx typecheck olap-connector --parallel=1`.
5. CI del PR: `gh pr checks <n>`, con `olap-service-ci.yml` y el CI del monorepo.

## Riesgos / notas
- **C3 y el pool del DW:** cuando vence el `setQueryTimeout`, Mondrian cancela su `Execution` y cierra los statements JDBC que abrió, y así las conexiones vuelven a su pool. Eso pasa dentro de Mondrian, y este repo no tiene un test de integración contra un DW real que lo observe. La spec verifica la parte de Saiku: statement cerrado y quitado del contexto. El test de integración queda como issue aparte, relacionado con QA-007.
- **Granularidad:** `setQueryTimeout` trabaja en segundos. Un timeout de 1 s alcanza para los tests y para la configuración.
- **Valores por defecto:** 25 s y 16 consultas concurrentes. Con `admissionWaitMs=0`, una ráfaga mayor a 16 recibe 429 de inmediato. Se puede subir la espera o el cupo por propiedad sin redeploy del código.
- **DoR:** el issue no traía un criterio de 401/403 porque no cambia la autorización. Se agrega el de Seguridad como regresión.
- **Spotless:** exige LF (`core.autocrlf false`). Los archivos nuevos se crean con LF.
