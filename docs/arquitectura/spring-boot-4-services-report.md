# Reporte: microservicios con Spring Boot 4

Fecha: 2026-12-02 · Rama analizada: `feature/IAM-028` · Uso: insumo para la skill de Spring Boot 4 de DSS-Chronos.

## 1. Alcance

| Servicio | ¿Spring Boot 4? | Versión | Build | Paquete raíz |
|---|---|---|---|---|
| `auth-service` | **Sí** | 4.1.0 (`spring-boot-starter-parent`) | Maven Wrapper 3.3.4 → Maven 3.9.16 | `uatf.dss.authservice` |
| `dw-control-service` | **Sí** | 4.1.1 (plugin `org.springframework.boot`) | **Gradle 9.8.2** (wrapper) | `chronos.dw.admin` |
| `olap-service` | No | Spring Framework 6.2.19 + Security 6.5.11, cableado por XML, Jersey 3.1.9. Sin Boot. | Maven multi-módulo | — |
| `keycloak-webhook` | No | Extensión SPI de Keycloak 26.7.4, sin Spring | Maven | — |

Solo hay **dos** servicios con Boot 4. Hay tres cosas que el `CLAUDE.md` raíz no refleja y que la skill tiene que cubrir:

1. **`dw-control-service` usa Gradle**, no Maven. Los comandos `./mvnw ...` del `CLAUDE.md` no sirven ahí.
2. **`auth-service` no tiene Spotless configurado**, así que `./mvnw -q spotless:apply` falla. `dw-control-service` sí lo tiene (Palantir Java Format 2.55.0).
3. `olap-service` aparece en "Servicios Java" junto a Boot 4, pero usa Spring 6.2 sin Boot. La skill **no** debe aplicarse ahí.

## 2. Ficha por servicio

### 2.1 auth-service

- **Responsabilidad:** IAM. Perfil de usuario, directorio, roles, permisos, clientes y realm de Keycloak (vía Admin REST API), contextos académicos, auditoría administrativa, sincronización de usuarios por eventos de Keycloak (RabbitMQ).
- **Arquitectura:** hexagonal. `domain/` (model, exception, validator), `application/port/{in,out}` + `application/service`, `adapter/in/{web,messaging}`, `adapter/out/{keycloak,persistence/*}`, `configuration/`, `shared/`. 38 puertos de entrada, 13 de salida.
- **ArchUnit** (`ArchitectureTest`): domain no depende de application/adapter/configuration; application no depende de adapter/configuration; adapter no depende de configuration; los controladores solo usan `port.in`, nunca `port.out`. También hay una condición `NoSetterCondition`.
- **Starters:** `actuator`, `data-jpa`, `security`, `security-oauth2-resource-server`, `validation`, `webmvc`, `amqp`. Tests: `actuator-test`, `data-jpa-test`, `security-oauth2-resource-server-test`, `security-test`, `validation-test`, `test`, `spring-boot-testcontainers`, `spring-boot-webmvc-test` (con versión `4.1.0` fijada a mano, redundante con el parent).
- **Extras:** springdoc 3.1.1, Flyway (`flyway-core` + `flyway-database-postgresql`), MapStruct 1.6.2 (`defaultComponentModel=spring`), Lombok, logstash-logback-encoder 7.4, ArchUnit 1.4.1, Testcontainers (PostgreSQL, RabbitMQ).
- **Persistencia:** JPA (3 entidades, 3 `JpaRepository`) + `JdbcTemplate` en 3 adaptadores (catálogo, inbox de eventos, auditoría). El esquema es suyo: Flyway `V1`..`V9`, `ddl-auto: validate`.
- **Mensajería:** `@RabbitListener` (`KeycloakUserEventConsumer`), publisher confirms `correlated`, `mandatory`, listener con concurrency 1, prefetch 1, reintentos 3 y `default-requeue-rejected: false`. Hay un inbox de eventos de Keycloak para idempotencia.
- **Cliente HTTP saliente:** `RestClient` hacia la Keycloak Admin API (`KeycloakAdminModule`, `KeycloakAdminHttpClient`), con token `client_credentials` cacheado (`KeycloakAdminTokenProvider`) y propiedades tipadas `KeycloakAdminProperties` (`app.keycloak.admin.*`: timeouts, reintentos, backoff, skew).
- **Seguridad:** resource server JWT con `NimbusJwtDecoder` y validación de `iss` + `aud`. `JwtConverter` mapea los roles del cliente `dss-permissions` a authorities `recurso:acción`. La autorización va **por método** (`@PreAuthorize("hasAuthority('iam:roles:read')")`) y la cadena termina en `anyRequest().authenticated()`. 10 de 11 controladores tienen `@PreAuthorize` en todos sus endpoints. `UserProfileController` (`/auth/me`) solo exige autenticación. CORS explícito sin credenciales y con validación HTTPS en prod. El endpoint interno `/internal/users/{id}/academic-contexts` restringe por `azp`.
- **Errores:** `GlobalExceptionHandler` (`@RestControllerAdvice`) con `ProblemDetail` y solo 3 handlers (`ConstraintViolationException`, `UserNotFoundException`, `DomainException`). `DomainException` expone `getHttpStatus()`. El jerárquico de excepciones de dominio se organiza en `conflict/`, `forbidden/`, `notfound/`, `upstream/` y `validation/`.
- **Config:** `application.yaml` + `-dev` + `-prod`. `server.servlet.context-path: /api/${API_VERSION:v1}`, puerto 8080. Actuator expone `health,info,metrics`.
- **Logging:** `logback-spring.xml` con appender JSON (Logstash) solo para `AUDIT_LOGGER`. El resto va a la consola de Boot.
- **Tests:** 57 archivos. 6 `@WebMvcTest`, 12 `@SpringBootTest`, 6 con `@Testcontainers` (sufijo `*IntegrationTest`), `@MockitoBean`, AssertJ, ArchUnit.
- **CI:** `.github/workflows/auth-service-ci.yml` corre `./mvnw --batch-mode clean package` (suite completa, Testcontainers incluido), valida el Compose, construye la imagen y sube el jar.
- **Docker:** multi-stage `eclipse-temurin:21-jdk-alpine` → `21-jre-alpine`, `dependency:go-offline` con reintentos y usuario no-root. No tiene `HEALTHCHECK`.

### 2.2 dw-control-service

- **Responsabilidad:** control del DW. Cierres académicos (máquina de estados), monitoreo de ejecuciones ETL, Load Manager sobre Apache Hop Server (lanzar, detener, programar con ventana operativa DSA) y refresco de la caché OLAP tras cada publicación.
- **Arquitectura:** hexagonal, con la misma forma que auth: `domain/{model,exception}`, `application/{model,port/in,port/out,service}`, `adapter/in/{rest/*,scheduling}`, `adapter/out/{hop,olap,persistence/*}`, `configuration/`. 16 puertos in, 13 out. **No tiene ArchUnit.**
- **Starters:** `data-jdbc`, `jdbc`, `actuator`, `restclient`, `security-oauth2-client`, `security-oauth2-resource-server`, `validation`, `webmvc`. Tests: el `*-test` de cada uno, más `restdocs` y H2.
- **Extras:** springdoc 3.1.1, Spotless (Palantir 2.55.0, tarea `lint` → `spotlessCheck`, enganchada a `check`) y Asciidoctor con REST Docs. Lombok está declarado pero **no se usa** en el código.
- **Persistencia:** `JdbcTemplate`/`NamedParameterJdbcTemplate` en 6 repositorios `Jdbc*Repository`. Declara `starter-data-jdbc`, pero no usa ningún repositorio Spring Data. No trae migraciones: el esquema `etl_control` vive fuera del servicio. Hikari tiene pool de 8 y timeout de 5 s.
- **Clientes HTTP salientes:** `RestClient` sobre `JdkClientHttpRequestFactory` (timeouts, sin redirects, Basic Auth) hacia Hop Server. El refresco OLAP usa su propio `RestClient` con token `client_credentials` (`KeycloakClientCredentialsTokenProvider`).
- **Jobs:** 3 `@Scheduled` (`EtlLaunchMonitorJob`, `EtlScheduleFireJob`, `OlapCacheRefreshJob`) con lease/claim en BD para correr seguro en varias instancias. Cada job se puede activar o desactivar por propiedad.
- **Propiedades tipadas:** `EtlProperties` (`app.etl.*`) y `OlapRefreshProperties` (`app.olap.refresh.*`) como `record` con `@ConstructorBinding`, defaults en el constructor compacto y sub-records anidados.
- **Seguridad:** igual que auth en el decoder (`iss` + `aud`, con fallo al arrancar si falta config). La autorización va **por URL** en la `SecurityFilterChain`, por método HTTP y authority, y termina en **`anyRequest().denyAll()`**. Tiene `AuthenticationEntryPoint` y `AccessDeniedHandler` propios que escriben el mismo cuerpo de error que MVC.
- **Errores:** `ApiExceptionHandler` (`@RestControllerAdvice(basePackages=...)`) devuelve el record `ApiProblemResponse(type,title,status,detail,instance,code)`, con forma RFC 9457 y extensión `code`. `ApiProblemWriter` lo serializa con `tools.jackson...JsonMapper` y `Cache-Control: no-store` para los errores de Security. Los mensajes son genéricos en español y no filtran detalles internos.
- **Config:** `application.yaml` + `-dev` + `-prod`, perfil por defecto `prod`, puerto 8090. Los paths `/api/v1/...` van en `@RequestMapping`, no en el context-path. Usa probes de Actuator (`/livez`, `/readyz`), `show-details: never` y logging estructurado nativo de Boot (`logging.structured.format.console: ecs`).
- **Tests:** 31 archivos. Los controladores se prueban con `MockMvcBuilders.standaloneSetup` y lambdas como puertos (sin contexto Spring). Hay 2 `@SpringBootTest` (uno es IT contra Postgres real, condicionado por `@EnabledIfEnvironmentVariable(LM_IT_DB_URL)`). Todo con AssertJ.
- **CI:** `.github/workflows/dw-control-service-ci.yml` corre `./gradlew spotlessApply` y después `lint test bootJar`.
- **Docker:** multi-stage temurin 21, `dependencies` con reintentos (429 de Maven Central), UID 10001, `HEALTHCHECK` sobre `/actuator/health/readiness` y `-XX:MaxRAMPercentage=75.0`.

## 3. Comparativa de convenciones

| Aspecto | auth-service | dw-control-service | Recomendación para la skill |
|---|---|---|---|
| Build | Maven | Gradle | Documentar ambos. Comandos por servicio. |
| Formato | **Ninguno** | Spotless + Palantir | Palantir vía Spotless en ambos. Añadir el plugin a auth. |
| Context path | `server.servlet.context-path=/api/v1` | `/api/v1` en `@RequestMapping` | El patrón de dw (explícito en el controlador, coherente con OpenAPI y con el matcher de seguridad). |
| Autorización | `@PreAuthorize` + `authenticated()` | URL en filter chain + `denyAll()` | Deny-by-default obligatorio. `@PreAuthorize` se puede usar encima, pero `anyRequest()` nunca debe quedar en `authenticated()`. |
| Errores | `ProblemDetail`, 3 handlers, `title` = nombre de clase | Record RFC 9457 + `code`, cubre validación, Security, BD y upstream | `ProblemDetail` nativo + propiedad `code`, con la cobertura de handlers de dw. Mapear excepción → status en el adaptador, no en el dominio. |
| Persistencia | JPA + Flyway | JdbcTemplate, sin migraciones | Depende del servicio. Si es JPA: Flyway + `ddl-auto: validate`. Si es SQL a mano: JdbcClient. |
| Propiedades | 1 record + 15 `@Value` | 2 records + 4 `@Value` | Solo records `@ConfigurationProperties`. |
| Logging | Logstash encoder + XML | Structured logging nativo (ECS) | Nativo de Boot 4. Sobra la dependencia de logstash. |
| Health | Sin probes ni HEALTHCHECK | Probes + HEALTHCHECK | Patrón de dw. |
| Tests web | `@WebMvcTest` + `@SpringBootTest` | `standaloneSetup` sin Spring | `@WebMvcTest` con la seguridad real (el standalone no prueba la autorización por URL). |
| Arquitectura | ArchUnit | Sin ArchUnit | ArchUnit en ambos (copiar `ArchitectureTest`). |
| Lombok | En entidades JPA | Declarado y sin usar | Records para DTOs. Lombok solo en entidades JPA, o quitarlo. |

## 4. Desviaciones frente al CLAUDE.md (verificadas en el código)

| # | Regla | Hallazgo | Dónde |
|---|---|---|---|
| 1 | `spring.threads.virtual.enabled=true` | **Ningún** servicio lo activa | `application*.yaml` de ambos |
| 2 | `synchronized` alrededor de I/O → `ReentrantLock` | Los dos token providers hacen la llamada HTTP dentro de `synchronized`. Hoy no hace daño porque no hay virtual threads. Al activarlos (punto 1), el carrier thread queda fijado durante la llamada en JDK 21. | `KeycloakAdminTokenProvider.java:41`, `KeycloakClientCredentialsTokenProvider.java:50,89` |
| 3 | No `RestTemplate` | `new RestTemplate(factory)` para darle timeouts al fetch de JWKS | `auth-service/.../SecurityConfig.java:96` |
| 4 | `@ConfigurationProperties`, no `@Value` disperso | 15 `@Value` en auth, 4 en dw (JWT, CORS, export, IAM) | `SecurityConfig`, `ApplicationConfig`, `JwtConverter`, controladores |
| 5 | JSpecify `@NullMarked` en `package-info.java` | 0 `package-info.java`. Hay un solo `@NonNull` de JSpecify y otro de **Lombok** (`lombok.NonNull` en `JwtConverter`). | Ambos |
| 6 | `sealed` + pattern matching | 0 tipos `sealed` (el código usa `record` en abundancia: 51 y 57 archivos) | Ambos |
| 7 | Testcontainers como `*IT` | Se llaman `*IntegrationTest` y corren en `test`/`package` | 6 clases en auth |
| 8 | Inyección solo por constructor | Se cumple. dw pone `@Autowired` en el constructor en 3 clases porque tienen varios. En los tests de auth hay `@Autowired` en campos (49). | `LaunchEtlService`, `ScheduledFireService`, `JdbcEtlLaunchRepository` |
| 9 | `ProblemDetail` + un advice por servicio | auth cumple pero con poca cobertura. dw usa un record propio en vez de `ProblemDetail`. | — |
| 10 | Comando `spotless:apply` | No existe en auth | `auth-service/pom.xml` |

Otros hallazgos fuera del CLAUDE.md:

- `auth-service` en prod deja `show-sql: true`, y el perfil dev tiene `debug: true`.
- `DomainException.getHttpStatus()` hace que el dominio conozca HTTP. ArchUnit no lo detecta porque es un `int`.
- La CI de dw corre `spotlessApply` antes de `lint`, así que un formato incorrecto **nunca hace fallar** la CI. Debería ser solo `spotlessCheck`.
- Las versiones de Boot no coinciden (4.1.0 frente a 4.1.1).
- `auth-service` fija versiones a mano (`spring-boot-webmvc-test 4.1.0`, MapStruct, logstash) en vez de dejarlas al BOM cuando este las gestiona.

**Un falso positivo que la skill no debe marcar:** `com.fasterxml.jackson.annotation.*` (en `KeycloakRepresentations`) **es correcto** en Jackson 3. Las anotaciones siguen en ese paquete y solo `core`/`databind` pasaron a `tools.jackson.*`. La regla aplica a `com.fasterxml.jackson.databind`, que no aparece en ningún servicio.

## 5. APIs y artefactos propios de Boot 4 en uso

- Starters modulares: `spring-boot-starter-webmvc` (no `-web`), `spring-boot-starter-restclient` y `spring-boot-starter-security-oauth2-*`, cada uno con su `*-test`.
- Jackson 3: `tools.jackson.databind.json.JsonMapper` inyectado (`ApiProblemWriter`, `AdminAuditLogPersistenceAdapter`) y `tools.jackson.databind.ObjectMapper` en el consumer de Rabbit.
- `@MockitoBean` (no `@MockBean`).
- `JdkClientHttpRequestFactory` + `RestClient.Builder` autoconfigurado, usando `builder.clone()` por cliente.
- Logging estructurado nativo (`logging.structured.format.console`).
- `@ServiceConnection` para Testcontainers.
- Actuator con `probes.add-additional-paths` (`/livez`, `/readyz`).

## 6. Plantilla canónica propuesta para la skill

Combina lo mejor de cada servicio y cierra las desviaciones:

1. **Estructura:** hexagonal con los paquetes de §2, más `ArchitectureTest` copiado de auth.
2. **Build:** Maven o Gradle según el servicio. Spotless + Palantir siempre. En CI solo el check, nunca el apply.
3. **Config:** records `@ConfigurationProperties` con defaults en el constructor compacto (patrón `EtlProperties`), sin `@Value`. Fallar al arrancar si falta config obligatoria (patrón `requireConfigured`).
4. **Runtime:** `spring.threads.virtual.enabled=true`, y con ello `ReentrantLock` en cachés de token con I/O.
5. **Null-safety:** `package-info.java` con `@NullMarked` por paquete y `@Nullable` de JSpecify. Nunca `lombok.NonNull`.
6. **Seguridad:** `NimbusJwtDecoder` con `iss` + `aud`, converter de `dss-permissions`, matchers por URL con `denyAll()` al final, entry point y access denied con el mismo cuerpo de error.
7. **Errores:** un `@RestControllerAdvice` con `ProblemDetail` + propiedad `code` y mensajes genéricos. El mapeo excepción → status vive en el adaptador web.
8. **HTTP saliente:** `RestClient` desde `RestClient.Builder.clone()`, `JdkClientHttpRequestFactory` con timeouts, sin redirects.
9. **Persistencia:** JPA + Flyway con `validate`, o `JdbcClient` si el SQL es a mano.
10. **Observabilidad:** logging estructurado nativo, probes, `show-details: never`, `HEALTHCHECK` en el Dockerfile.
11. **Tests:** `@WebMvcTest` con seguridad para controladores, tests unitarios de servicios con puertos falsos, `*IT` con Testcontainers + `@ServiceConnection`, `@MockitoBean` y AssertJ.
12. **Docker:** multi-stage temurin 21 alpine, UID no-root, `MaxRAMPercentage`.

## 7. Comandos por servicio (para la skill)

```bash
# auth-service (Maven)
./mvnw -q -DskipTests compile
./mvnw -q test -Dtest=MiClaseTest
./mvnw -q test -Dtest='MiClaseTest#metodo'
# formato: no existe hasta añadir Spotless al pom
```

```bash
# dw-control-service (Gradle)
./gradlew --no-daemon compileJava
./gradlew --no-daemon test --tests 'chronos.dw.admin.MiClaseTest'
./gradlew --no-daemon test --tests 'chronos.dw.admin.MiClaseTest.metodo'
./gradlew --no-daemon spotlessApply
./gradlew --no-daemon lint
```

Gradle va sin `--parallel` y sin `--max-workers` alto, por la regla de recursos del host. Esa regla hoy solo menciona Maven `-T`.

## 8. Pendientes antes de escribir la skill

- Decidir si la skill **normaliza** (abre issues para cerrar §4) o **describe** el estado actual. Recomiendo que prescriba la plantilla de §6 y liste §4 como deuda conocida, para que los agentes no copien las desviaciones.
- Rellenar en el `CLAUDE.md` el `TODO` del "Endpoint Java de referencia". Candidato: `AcademicClosureController` (dw), que cumple constructor, validación y OpenAPI, y no tiene `@Value`.
- Corregir en el `CLAUDE.md` la sección de comandos Java (Gradle para dw, Spotless en auth) y ampliar el hook `guard-heavy-commands.sh` a `gradlew`.
