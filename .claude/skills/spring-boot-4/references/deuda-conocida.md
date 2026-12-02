# Deuda conocida (rama `feature/IAM-028`, 2026-12-02)

Son desviaciones verificadas en el código frente a la plantilla de esta skill. **Nunca las copies en código nuevo y no las corrijas como efecto lateral de otra tarea.** Si tu cambio pasa por una de ellas, anótala en el reporte. Cada una se resuelve en su propio issue.

Al revisar un PR: si el PR **agrega** una de estas desviaciones en código nuevo, es un hallazgo. Si solo convive con la existente, no lo es.

## Riesgos que conviene verificar primero
| # | Qué | Dónde | Por qué importa |
|---|---|---|---|
| R1 | Flyway declarado como `flyway-core` + `flyway-database-postgresql`, sin `spring-boot-starter-flyway` | `auth-service/pom.xml` | En Boot 4 Flyway se autoconfigura a través del starter. Hay que confirmar que las migraciones corren al arrancar. |
| R2 | `default-requeue-rejected: false` en el listener | `auth-service` (RabbitMQ) | Si la cola no tiene DLX, los mensajes rechazados se pierden. |
| R3 | `show-sql: true` en el perfil prod | `auth-service/application-prod.yaml` | Logs con SQL en producción. |
| R4 | La CI corre `spotlessApply` antes de `lint` | `.github/workflows/dw-control-service-ci.yml` | Un formato incorrecto **nunca** hace fallar la CI. Debería correr solo `spotlessCheck`. |

## Desviaciones frente a la plantilla
| # | Desviación | Dónde | Objetivo |
|---|---|---|---|
| D1 | Virtual threads desactivados | ambos | `spring.threads.virtual.enabled=true`, **después** de D2 |
| D2 | HTTP dentro de `synchronized` en los token providers | `KeycloakAdminTokenProvider:41`, `KeycloakClientCredentialsTokenProvider:50,89` | `ReentrantLock` |
| D3 | `new RestTemplate(factory)` para el JWKS | `auth-service/.../SecurityConfig:96` | Tolerado. Reemplazarlo solo si el builder del decoder acepta otra cosa. |
| D4 | `@Value` disperso (15 en auth, 4 en dw) | `SecurityConfig`, `ApplicationConfig`, `JwtConverter`, controllers | Records `@ConfigurationProperties` |
| D5 | Sin `package-info.java` / `@NullMarked`, y un `lombok.NonNull` | ambos; `JwtConverter` | JSpecify por paquete |
| D6 | Testcontainers en `*IntegrationTest` dentro de la fase `test` | auth (6 clases) | Mantener el nombre hasta configurar Failsafe; después pasar a `*IT` |
| D7 | `@Autowired` en el constructor de clases con varios constructores | `LaunchEtlService`, `ScheduledFireService`, `JdbcEtlLaunchRepository` | Un solo constructor |
| D8 | El advice de auth tiene solo 3 handlers y usa el nombre de la clase como `title` | `GlobalExceptionHandler` | Cobertura de dw + `code` + título legible |
| D9 | dw usa el record `ApiProblemResponse` en vez de `ProblemDetail` | `ApiExceptionHandler`, `ApiProblemWriter` | `ProblemDetail` + `code` (el código nuevo de dw sigue usando el record mientras tanto) |
| D10 | Sin Spotless | `auth-service/pom.xml` | Spotless + Palantir 2.55.0, como dw |
| D11 | `anyRequest().authenticated()` | auth `SecurityConfig` | `denyAll()` con reglas explícitas |
| D12 | `DomainException.getHttpStatus()`: el dominio conoce HTTP | auth `domain/exception` | Mapeo por categoría en el advice |
| D13 | Context path `/api/v1` en `server.servlet.context-path` | auth `application.yaml` | `/api/v1` en `@RequestMapping` (patrón de dw) |
| D14 | `logstash-logback-encoder` + `logback-spring.xml` | auth | Logging estructurado nativo (ECS) |
| D15 | Sin probes ni `HEALTHCHECK` | auth (config y Dockerfile) | El patrón de dw |
| D16 | Sin `ArchitectureTest` | dw | Copiar el de auth y adaptar los paquetes |
| D17 | Tests de controller con `standaloneSetup` | dw | `@WebMvcTest` con la seguridad real |
| D18 | Lombok y `starter-data-jdbc` declarados y sin usar | `dw-control-service/build.gradle` | Quitarlos |
| D19 | Versiones fijadas a mano que gestiona el BOM (`spring-boot-webmvc-test 4.1.0`, entre otras) | `auth-service/pom.xml` | Dejarlas al BOM |
| D20 | Versiones de Boot distintas (4.1.0 frente a 4.1.1) | ambos | Alinear |
| D21 | `debug: true` en el perfil dev | auth | Quitarlo, o activarlo solo a pedido |
| D22 | Ningún tipo `sealed` | ambos | Usarlos donde la jerarquía sea cerrada, en código nuevo |

## Orden sugerido de los issues
1. R4 y D10: activan el control de formato en los dos servicios (y el hook de formato en auth).
2. R1, R2 y R3: riesgos de funcionamiento y de seguridad.
3. D11: autorización con denegación por defecto en auth.
4. D2 y después D1: concurrencia.
5. D4 y D5: configuración y null-safety.
6. D16 y D17: tests que protegen la arquitectura y la seguridad de dw.
7. El resto, a medida que se toquen esas zonas.

Cuando se cierre un issue, borra su fila de esta tabla en el mismo PR.
