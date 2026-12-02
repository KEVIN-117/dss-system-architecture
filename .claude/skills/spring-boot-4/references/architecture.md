# Arquitectura hexagonal (auth-service y dw-control-service)

Los dos servicios usan la misma estructura de paquetes. Antes de crear una clase, decide en qué capa va.

```
<paquete raíz>/
├── domain/
│   ├── model/          # entidades y value objects del negocio. Java puro.
│   ├── exception/      # excepciones de dominio (auth: conflict/, forbidden/, notfound/, upstream/, validation/)
│   └── validator/      # (auth) reglas de validación de negocio
├── application/
│   ├── model/          # (dw) modelos de aplicación: comandos, resultados
│   ├── port/in/        # casos de uso: interfaces que llama un adaptador de entrada
│   ├── port/out/       # lo que la aplicación necesita del exterior: interfaces
│   └── service/        # implementación de los port.in; usa port.out
├── adapter/
│   ├── in/web | in/rest/*   # controllers REST
│   ├── in/messaging         # (auth) consumidores RabbitMQ
│   ├── in/scheduling        # (dw) jobs @Scheduled
│   └── out/<sistema>/       # implementación de port.out: persistence/*, keycloak, hop, olap
├── configuration/      # @Configuration, beans, SecurityConfig, properties
└── shared/             # (auth) utilidades transversales sin lógica de negocio
```

## Reglas de dependencia (las verifica `ArchitectureTest` en auth)
- `domain` no depende de `application`, `adapter` ni `configuration`. **No usa Spring, JPA, Jackson ni HTTP.**
- `application` no depende de `adapter` ni `configuration`.
- `adapter` no depende de `configuration`.
- Los controllers usan **solo `port.in`**, nunca `port.out` ni repositorios.
- `NoSetterCondition` (auth): los modelos no tienen setters. Usa records, o constructores con métodos que devuelven una instancia nueva.

dw todavía no tiene `ArchitectureTest` (deuda). Igual respeta estas reglas: en el código nuevo de dw se aplican igual que en auth.

## Flujo de un caso de uso
```
Controller (adapter/in) → port.in (interfaz) → service (application) → port.out (interfaz) → adapter/out
```

## Checklist para un caso de uso nuevo
1. Si aplica, modelo de dominio o de aplicación como `record`.
2. Interfaz en `application/port/in` con **un** caso de uso.
3. Implementación en `application/service`. Las transacciones (`@Transactional`) van aquí, no en el controller ni en el adaptador.
4. Si necesita algo externo, interfaz en `application/port/out` e implementación en `adapter/out/<sistema>`.
5. Controller en `adapter/in`, que llama al `port.in`.
6. Cableado en `configuration/`, solo si no es un componente detectado por escaneo. Sigue cómo lo hace el servicio.
7. `package-info.java` con `@NullMarked` en cada paquete nuevo.
8. Tests: el servicio con puertos falsos y el controller con `@WebMvcTest` (ver `testing.md`).
9. auth: corre `ArchitectureTest`.

Sigue los nombres de clases que ya use el servicio para puertos y servicios. No inventes un sufijo nuevo.

## Excepciones de dominio
- El dominio lanza excepciones de dominio que expresan **qué pasó** (no encontrado, conflicto, prohibido, error upstream, validación), sin saber nada de HTTP.
- **El mapeo excepción → status HTTP vive en el adaptador web** (el `@RestControllerAdvice`), por categoría.
- Código nuevo: no agregues `getHttpStatus()` ni ningún código HTTP en excepciones de dominio. El `DomainException.getHttpStatus()` actual de auth es deuda: no lo uses en clases nuevas. Mapea por la categoría de la excepción.
- La jerarquía por categoría es un buen caso para `sealed`, pero no la cambies como efecto lateral.

## Mapeo entre capas
- auth: MapStruct (`defaultComponentModel=spring`) para entidad JPA ↔ dominio, dentro de `adapter/out/persistence`.
- La entidad JPA nunca sale del adaptador de persistencia. El controller recibe y devuelve records propios del adaptador web, nunca modelos de dominio con anotaciones de Jackson.
