# Clientes HTTP salientes

Hay tres destinos: la **Keycloak Admin API** (auth), **Hop Server** (dw) y el **refresco de caché OLAP** (dw). Si sumas un cliente nuevo, sigue el mismo patrón y no introduzcas otro mecanismo.

## Patrón
- Inyecta el `RestClient.Builder` autoconfigurado y llama a **`builder.clone()`** para cada cliente, así un cliente no altera a otro.
- Usa `JdkClientHttpRequestFactory` con **timeouts de conexión y lectura** y **sin seguir redirects**.
- La URL base, los timeouts, los reintentos y las credenciales van en un record `@ConfigurationProperties` (`app.keycloak.admin.*`, `app.etl.*`, `app.olap.refresh.*`).

```java
@Bean
RestClient hopRestClient(RestClient.Builder builder, EtlProperties props) {   // nombres ilustrativos
    HttpClient http = HttpClient.newBuilder()
            .connectTimeout(props.hop().connectTimeout())
            .followRedirects(HttpClient.Redirect.NEVER)
            .build();
    var factory = new JdkClientHttpRequestFactory(http);
    factory.setReadTimeout(props.hop().readTimeout());
    return builder.clone()
            .baseUrl(props.hop().baseUrl())
            .requestFactory(factory)
            .build();
}
```
Copia la estructura real de `KeycloakAdminModule` (auth) o de la configuración de Hop (dw) en lugar de este ejemplo.

## Autenticación del cliente
- Hop Server usa Basic Auth con credenciales que vienen de properties o variables de entorno, nunca del código.
- Keycloak Admin y OLAP usan un token `client_credentials` cacheado, con margen de expiración (skew): `KeycloakAdminTokenProvider` y `KeycloakClientCredentialsTokenProvider`.
- **Caché de tokens: usa `ReentrantLock`, no `synchronized`.** Hoy los dos providers hacen la llamada HTTP dentro de `synchronized`. Es deuda y no se corrige en otra tarea, pero un provider nuevo ya va con `ReentrantLock`:

```java
private final ReentrantLock lock = new ReentrantLock();

AccessToken token() {
    AccessToken current = cached;
    if (current != null && !current.expiresWithin(props.skew())) return current;
    lock.lock();
    try {
        if (cached == null || cached.expiresWithin(props.skew())) {
            cached = fetchToken();          // llamada HTTP fuera de synchronized
        }
        return cached;
    } finally {
        lock.unlock();
    }
}
```
(`cached` es `volatile`.)

## Errores y reintentos
- Un error del sistema externo se convierte en una **excepción de dominio de categoría upstream** dentro del adaptador `adapter/out`, y sale como 502/503 con mensaje genérico (ver `web-and-errors.md`).
- No dejes que una `RestClientException` cruce a la capa de aplicación.
- **Reintenta solo operaciones idempotentes** y solo ante errores de red o 5xx, nunca ante 4xx. Usa los reintentos y el backoff que ya configura el cliente (`app.keycloak.admin.*`). No agregues Spring Retry. Si hace falta un mecanismo nuevo, usa `@Retryable` de Spring Framework 7 con `@EnableResilientMethods`.
- No llames a un cliente HTTP dentro de una transacción de BD.
- Nunca loguees tokens, Basic Auth ni cuerpos con datos personales.
