# Controllers, validación y errores

## Controller de referencia
`AcademicClosureController` (dw-control-service): inyección por constructor, validación, anotaciones OpenAPI (springdoc) y sin `@Value`. Úsalo como modelo para controllers nuevos en los dos servicios.

## Rutas y versión de API
| Servicio | Dónde va `/api/v1` |
|---|---|
| dw-control-service | en `@RequestMapping("/api/v1/...")` del controller (patrón objetivo) |
| auth-service | en `server.servlet.context-path: /api/${API_VERSION:v1}`; los controllers no lo repiten |

- **Sigue el patrón del servicio en el que estás.** No cambies auth a rutas explícitas como efecto lateral (es deuda) y no mezcles los dos patrones en un mismo servicio.
- En dw, el path del controller tiene que coincidir con el matcher de la `SecurityFilterChain`. Si agregas una ruta, agrega también su regla (ver `security.md`).

## Reglas del controller
- Delgado: recibe un record, valida con `@Valid`, llama a **un** `port.in` y devuelve un record de respuesta.
- No usa repositorios ni `port.out`, y no tiene lógica de negocio.
- Los records de request y response viven en el adaptador web, no en el dominio.
- Documenta con springdoc (`@Operation`, `@ApiResponse`), con el mismo nivel de detalle que `AcademicClosureController`.
- Paginación para listados que puedan crecer.

## Formato de error

Objetivo: RFC 9457 con una propiedad extra `code`, mensajes **genéricos en español** y sin detalles internos (sin stack traces, nombres de clases ni SQL).

| Servicio | Qué usar en código nuevo |
|---|---|
| auth-service | `ProblemDetail` nativo + `setProperty("code", ...)` en `GlobalExceptionHandler` |
| dw-control-service | el record `ApiProblemResponse` y `ApiProblemWriter` que ya existen (mismo formato RFC 9457 + `code`). **No lo migres a `ProblemDetail` en otra tarea** (deuda). La consistencia dentro del servicio gana. |

```java
// auth-service: handler nuevo en GlobalExceptionHandler
@ExceptionHandler(ClosureConflictException.class)   // ejemplo
ProblemDetail handleConflict(ClosureConflictException ex) {
    ProblemDetail pd = ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT,
            "La operación no se puede realizar en el estado actual.");
    pd.setTitle("Conflicto");                        // título legible, no el nombre de la clase
    pd.setProperty("code", "CONFLICT_STATE");        // código estable que el BFF puede usar
    return pd;
}
```

### Cobertura mínima del advice (patrón de dw)
| Caso | Status |
|---|---|
| Validación (`MethodArgumentNotValidException`, `ConstraintViolationException`, body ilegible) | 400 |
| Dominio: no encontrado | 404 |
| Dominio: conflicto | 409 |
| Dominio: prohibido por regla de negocio | 403 |
| Upstream (Keycloak, Hop u OLAP caído o con error) | 502 / 503 |
| Base de datos (`DataAccessException`) | 503 o 500 genérico |
| Cualquier otra excepción | 500 genérico, con log completo del lado del servidor |

- Los errores de seguridad (401/403) salen con **el mismo cuerpo**, mediante el `AuthenticationEntryPoint` y el `AccessDeniedHandler` (ver `security.md`).
- Respuestas de error con `Cache-Control: no-store`.
- El log del servidor sí lleva el detalle, pero nunca tokens ni datos personales.
