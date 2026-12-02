---
name: spring-boot-4
description: Usa esta skill al escribir, modificar, revisar o testear código Java de auth-service o dw-control-service, los dos servicios Spring Boot 4.1 de DSS-Chronos — puertos y adaptadores, controllers, seguridad JWT con Keycloak, persistencia, RabbitMQ, clientes HTTP, jobs, tests, pom.xml o build.gradle. No aplica a olap-service (Spring 6.2 sin Boot) ni a keycloak-webhook.
---

# Spring Boot 4.1 en DSS-Chronos

## Alcance

| Servicio | Aplica | Build | Paquete raíz |
|---|---|---|---|
| `auth-service` | **Sí** (Boot 4.1.0) | Maven Wrapper | `uatf.dss.authservice` |
| `dw-control-service` | **Sí** (Boot 4.1.1) | **Gradle** wrapper | `chronos.dw.admin` |
| `olap-service` | **No**: Spring Framework 6.2 + Security 6.5 con XML y Jersey 3.1, sin Boot | Maven multi-módulo | — |
| `keycloak-webhook` | **No**: SPI de Keycloak, sin Spring | Maven | — |

Si la tarea toca olap-service o keycloak-webhook, **no uses esta skill**. Sigue el estilo del propio módulo y no le agregues nada de Boot 4.

Tu conocimiento previo de Spring probablemente es de Boot 3. **Boot 4 eliminó todo lo que estaba deprecado en 3.x**, reorganizó starters y paquetes y cambió a Jackson 3.

Prioridad: `CLAUDE.md` > esta skill > tu conocimiento previo.

## Plantilla objetivo y deuda conocida

Esta skill describe **cómo debe quedar** el código. El código actual tiene desviaciones conocidas, listadas en `references/deuda-conocida.md`. Dos reglas:
1. **No copies una desviación** aunque la veas en el archivo de al lado. El código nuevo sigue la plantilla.
2. **No corrijas deuda como efecto lateral.** Si tu cambio pasa por una zona con deuda, déjala como está y anótala en el reporte. Cada corrección es su propio issue.

Excepción: si una regla de la plantilla choca con la consistencia **dentro del mismo servicio** (por ejemplo, el formato de error de dw), la skill indica cuál gana en cada caso.

## Qué leer según la tarea

| Vas a… | Lee |
|---|---|
| Crear cualquier clase nueva (dónde va, qué puede importar) | `references/architecture.md` |
| Controllers, validación, errores HTTP, OpenAPI | `references/web-and-errors.md` |
| Permisos, `SecurityFilterChain`, JWT, endpoints internos | `references/security.md` |
| SQL, JPA, Flyway, repositorios | `references/persistence.md` |
| Llamar a Keycloak Admin, Hop Server u OLAP | `references/http-clients.md` |
| Consumir o publicar en RabbitMQ | `references/messaging-rabbitmq.md` |
| `@Scheduled`, logging, actuator, Dockerfile | `references/jobs-observability.md` |
| Escribir o correr tests | `references/testing.md` |
| Tocar un archivo listado como deuda, o revisar un PR | `references/deuda-conocida.md` |

## Reglas centrales

**Java 21**
- DTOs, comandos, eventos, modelos de dominio inmutables y propiedades como `record`. Usa `sealed` + `switch` con pattern matching cuando la jerarquía sea cerrada (estados del cierre, categorías de error), sin forzarlo.
- `var` solo cuando el tipo es obvio por el lado derecho.

**Inyección y configuración**
- Inyección por constructor. Si una clase tiene un solo constructor, va sin `@Autowired`. Si de verdad necesita varios, marca con `@Autowired` el que usa Spring (como en `LaunchEtlService`), aunque es preferible tener uno solo.
- **Sin `@Value`.** La configuración va en records `@ConfigurationProperties` con sub-records anidados, defaults en el constructor compacto y fallo al arrancar si falta algo obligatorio. El modelo es `EtlProperties`. Con un solo constructor no hace falta `@ConstructorBinding`.
- Prefijo propio: `app.<área>.*` (`app.etl.*`, `app.keycloak.admin.*`).

**Null-safety (JSpecify)**
- Cada paquete nuevo lleva `package-info.java` con `@NullMarked`, y `@Nullable` de `org.jspecify.annotations` donde corresponda.
- **Nunca** `lombok.NonNull` ni `org.springframework.lang.*`.

**Lombok**
- Solo en entidades JPA de auth-service. Nunca en DTOs, records, servicios ni código nuevo de dw.

**Jackson 3**
- `tools.jackson.*` para `core`/`databind` (`tools.jackson.databind.json.JsonMapper`). Inyecta el `JsonMapper` autoconfigurado; no crees mappers con `new`.
- Las anotaciones **siguen** en `com.fasterxml.jackson.annotation.*`, y eso es correcto en Jackson 3 (por ejemplo en `KeycloakRepresentations`). No lo marques como error. Lo prohibido es `com.fasterxml.jackson.databind`.
- Para personalizar: `JsonMapperBuilderCustomizer`. `Jackson2ObjectMapperBuilderCustomizer` no existe en Boot 4, y un bean `ObjectMapper` propio ya no basta.
- `@JsonComponent` ahora es `@JacksonComponent`, y `@JsonMixin` es `@JacksonMixin`.
- Las propiedades `spring.jackson.read.*` / `write.*` pasan a `spring.jackson.json.read.*` / `json.write.*`.

**Dependencias**
- Starters modulares de Boot 4: `spring-boot-starter-webmvc` (antes `-web`), `-restclient`, `-security-oauth2-resource-server`, `-security-oauth2-client`, `-data-jpa`, `-amqp`, `-flyway` y `-aspectj` (antes `-aop`). Para tests, el `*-test` de cada uno (ya incluyen `spring-boot-starter-test`).
- No uses los starters `-classic`: son solo para migraciones.
- **Deja las versiones al BOM de Boot.** No fijes a mano la versión de artefactos que Boot ya gestiona.
- Nunca subas versiones de Boot, Java ni librerías si la spec no lo pide.

**Imports**
- En Boot 4 cada módulo vive bajo `org.springframework.boot.<módulo>`, y muchas clases de auto-config y de test cambiaron de paquete (por ejemplo, `@EntityScan` está en `org.springframework.boot.persistence.autoconfigure`). No escribas imports de Boot de memoria: cópialos de una clase del mismo servicio que ya compile. Si no hay ninguna, compila y corrige según el error.

**Concurrencia**
- No uses `synchronized` alrededor de I/O (HTTP, BD); usa `ReentrantLock`. Es requisito previo para activar virtual threads en JDK 21.
- **No actives `spring.threads.virtual.enabled` como parte de otra tarea.** Es un issue propio que va después de cambiar los `synchronized` de los token providers.

## Errores típicos de Boot 3 que debes evitar

| No escribas | Escribe |
|---|---|
| `spring-boot-starter-web` | `spring-boot-starter-webmvc` |
| `@MockBean`, `@SpyBean` | `@MockitoBean`, `@MockitoSpyBean` |
| `@SpringBootTest` y esperar `MockMvc` inyectado | agrega `@AutoConfigureMockMvc` |
| `TestRestTemplate` inyectado automáticamente | `RestTestClient` + `@AutoConfigureRestTestClient` |
| `new RestTemplate()` en código nuevo | `RestClient` desde `RestClient.Builder.clone()` (ver `http-clients.md`) |
| `http.csrf().disable().and()` | DSL lambda: `http.csrf(csrf -> csrf.disable())` |
| `hasRole('ADMIN')` / `ROLE_*` | `hasAuthority('iam:roles:read')` (permisos `recurso:acción`) |
| Solo `flyway-core` | `spring-boot-starter-flyway` (en Boot 4 sin él no se autoconfigura Flyway) |
| Spring Retry `@Retryable` | el mecanismo de reintentos que ya tenga el cliente; si hace falta uno nuevo, `@Retryable` de Spring Framework 7 |
| `hibernate-jpamodelgen` | `hibernate-processor` |
| `RabbitRetryTemplateCustomizer` | `RabbitTemplateRetrySettingsCustomizer` / `RabbitListenerRetrySettingsCustomizer` |
| `-DskipTests` para empaquetar | `-Dmaven.test.skip=true` (en 4.1 `-DskipTests` ya no salta el AOT de tests) |
| Undertow | Tomcat (Undertow se eliminó) |

## Comandos (de a uno, solo sobre lo que tocaste)

```bash
# auth-service (Maven) — desde auth-service/
./mvnw -q -DskipTests compile
./mvnw -q test -Dtest='MiClaseTest'
./mvnw -q test -Dtest='MiClaseTest#metodo'
./mvnw -q test -Dtest='ArchitectureTest'        # si agregaste paquetes o dependencias entre capas
# formato: auth todavía no tiene Spotless (deuda). No corras spotless:apply.

# dw-control-service (Gradle) — desde dw-control-service/
./gradlew --no-daemon compileJava
./gradlew --no-daemon test --tests 'chronos.dw.admin.MiClaseTest'
./gradlew --no-daemon test --tests 'chronos.dw.admin.MiClaseTest.metodo'
./gradlew --no-daemon spotlessApply
./gradlew --no-daemon lint
```
Gradle va siempre con `--no-daemon`, sin `--parallel` y sin `--max-workers` mayor a 1. Nunca corras `build`, `check` ni `test` sin `--tests` en local: la suite completa la corre la CI.

Si una propiedad deja de surtir efecto después de un cambio de versión, agrega temporalmente `spring-boot-properties-migrator` (scope `runtime`), lee el diagnóstico y quítalo antes del commit.

## Checklist antes de reportar
- [ ] La clase está en la capa correcta, y los controllers solo usan `port.in` (`architecture.md`)
- [ ] Sin `@Value`, `@Autowired` en campos (fuera de tests), `@MockBean`, `com.fasterxml.jackson.databind` ni `lombok.NonNull`
- [ ] El endpoint nuevo tiene una regla de autorización explícita con authority `recurso:acción`, y no queda cubierto por un `authenticated()` genérico
- [ ] Autorización por permiso **y** por alcance académico en el servicio (no solo en el BFF)
- [ ] Los errores salen con el formato del servicio, con `code` y un mensaje genérico en español
- [ ] `package-info.java` con `@NullMarked` en cada paquete nuevo
- [ ] Tests: caso permitido, 401 y 403 en endpoints protegidos; puertos falsos en tests de servicio
- [ ] auth: migración Flyway nueva si cambió el esquema (nunca editar una ya aplicada)
- [ ] dw: `spotlessApply` corrido. auth: formato a mano, consistente con el archivo
- [ ] Deuda encontrada en el camino anotada en el reporte, sin corregirla
