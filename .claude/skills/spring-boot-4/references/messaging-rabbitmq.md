# RabbitMQ (auth-service)

Hoy la mensajería está en auth-service: sincroniza usuarios a partir de los eventos que publica Keycloak (vía `keycloak-webhook`). Toma `KeycloakUserEventConsumer` como modelo.

## Dependencia
`spring-boot-starter-amqp`. En Boot 4.1 RabbitMQ sigue en ese starter. El cambio de nombre a `spring-boot-rabbitmq` se revirtió y queda para 4.2, así que no lo apliques.

## Consumidor (`adapter/in/messaging`)
- Es un adaptador de entrada: deserializa, valida y llama a **un `port.in`**. No tiene lógica de negocio.
- Deserializa con el `JsonMapper` / `ObjectMapper` de **Jackson 3** (`tools.jackson.databind`) inyectado, como hace el consumer actual.
- **Es idempotente gracias al inbox de eventos:** registra el ID del evento en la tabla inbox (adaptador JDBC) y descarta los que ya se procesaron. Un consumidor nuevo usa el mismo inbox o uno equivalente.
- La configuración actual del listener es concurrency 1, prefetch 1, 3 reintentos y `default-requeue-rejected: false`. Mantenla: el host tiene pocos recursos y el orden de los eventos de usuario importa.
- Para reintentos personalizados: `RabbitListenerRetrySettingsCustomizer` (consumidor) y `RabbitTemplateRetrySettingsCustomizer` (productor). `RabbitRetryTemplateCustomizer` ya no existe.

## Mensajes rechazados
- Con `default-requeue-rejected: false`, un mensaje que agota los reintentos se rechaza sin reencolar. **Si la cola no tiene dead-letter exchange, ese mensaje se pierde.** Antes de agregar una cola nueva, verifica que tenga DLX y DLQ declaradas. Si la cola existente no las tiene, repórtalo (ver `deuda-conocida.md`).

## Productor
- Publisher confirms `correlated` y `mandatory` activados. Maneja los mensajes devueltos (returns) y los nacks con log y métrica; no los ignores.
- Si el mensaje depende de una escritura en BD, publícalo **después del commit** (con `@TransactionalEventListener(phase = AFTER_COMMIT)` o un outbox). Nunca dentro de una transacción que todavía puede fallar.

## Mensajes
- El payload es un `record` con un ID de evento estable (para el inbox) y datos mínimos. Nunca una entidad JPA.
- Colas, exchanges y routing keys en properties tipadas. Nunca hardcodeados.

## Tests
- La lógica del consumidor se prueba con un test unitario que llama al método con el `port.in` falso, incluido el caso de evento duplicado.
- El ida y vuelta con un broker real va en el test de integración con Testcontainers (RabbitMQ + `@ServiceConnection`), y corre en CI.
