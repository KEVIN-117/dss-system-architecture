# Seguridad: JWT de Keycloak (Spring Security 7.1)

Los dos servicios son resource servers. Validan el JWT y autorizan por su cuenta, aunque el BFF ya haya autorizado.

## Decoder
- `NimbusJwtDecoder` que valida **`iss` y `aud`**.
- Si falta el issuer, el audience o el JWKS, el servicio **falla al arrancar**. Nunca arranca con la seguridad a medias.
- Toda la configuración va en un record `@ConfigurationProperties`, no en `@Value` (en auth es deuda).
- auth tiene hoy un `new RestTemplate(factory)` en `SecurityConfig` para darle timeouts al fetch del JWKS. **Es una excepción tolerada**: el builder del decoder trabaja con `RestOperations`. No lo reemplaces por `RestClient` sin antes verificar que el builder de Spring Security 7.1 lo acepte.

## Permisos: `recurso:acción`
- El `JwtConverter` toma los **roles del cliente `dss-permissions`** de Keycloak y los convierte en authorities con forma `recurso:acción` (por ejemplo `iam:roles:read`).
- Usa siempre `hasAuthority('recurso:acción')`. **Nunca** `hasRole`, el prefijo `ROLE_` ni los roles del realm.
- No reemplaces el `JwtConverter` por la propiedad nueva `authorities-claim-expressions` de Boot 4.1.
- Un permiso nuevo implica: crear el rol de cliente en `dss-permissions` (configuración o export del realm), sumar la regla en el servicio y avisar en el reporte que hay que darlo de alta en Keycloak.

## Autorización: denegar por defecto
Plantilla objetivo (la de dw): reglas **por URL y método HTTP** en la `SecurityFilterChain`, con **`anyRequest().denyAll()`** al final.

```java
.authorizeHttpRequests(auth -> auth
    // health/probes: copia los paths que ya estén permitidos en el servicio
    .requestMatchers(HttpMethod.GET,  "/api/v1/closures/**").hasAuthority("dw:closures:read")   // ejemplo
    .requestMatchers(HttpMethod.POST, "/api/v1/closures/**").hasAuthority("dw:closures:write")  // ejemplo
    .anyRequest().denyAll())
```
Los nombres de las authorities de arriba son ilustrativos. **Copia los nombres reales de la `SecurityConfig` del servicio.**

| Servicio | Endpoint nuevo |
|---|---|
| dw-control-service | agrega su `requestMatchers(...)` con método y authority. Sin esa regla, `denyAll()` lo bloquea, que es lo esperado. |
| auth-service | hoy termina en `anyRequest().authenticated()` (deuda). Hasta que se corrija, **todo endpoint nuevo lleva `@PreAuthorize("hasAuthority('...')")`**. La única excepción existente es `/auth/me` (`UserProfileController`), que solo exige autenticación; no agregues otras. |

`@PreAuthorize` se puede usar encima de las reglas por URL, pero no las reemplaza.

## Alcance académico
- El permiso no alcanza: un usuario solo ve los datos de su contexto académico (facultad, carrera), que administra auth-service. Filtra por ese contexto **dentro de la consulta** (ver `persistence.md`), no después de traer los datos.

## Endpoints internos (de servicio a servicio)
- Van bajo `/internal/...` y se restringen por **`azp`** (el cliente que pidió el token), como `/internal/users/{id}/academic-contexts` en auth.
- No los expongas al BFF ni a usuarios finales.

## Respuestas 401 y 403
- `AuthenticationEntryPoint` y `AccessDeniedHandler` propios que escriben **el mismo cuerpo de error** que el advice de MVC, con `Cache-Control: no-store`.
- El mensaje es genérico. No digas si el recurso existe ni qué permiso faltó.

## CORS
- Orígenes explícitos, **sin credenciales**, y validación HTTPS en el perfil prod (patrón de auth). Nunca uses `*`.

## Reglas generales
- Solo el DSL lambda de Spring Security 7.
- API stateless: `SessionCreationPolicy.STATELESS`, y CSRF deshabilitado solo porque no hay cookies de sesión.
- Nunca loguees tokens, el header `Authorization` ni claims personales.
- Tests: tres casos por endpoint protegido (ver `testing.md`).
