# Tests

El host tiene pocos recursos. Todo test nuevo se tiene que poder correr solo, con `-Dtest=` (auth) o `--tests` (dw).

## Qué tipo de test usar
| Qué pruebas | Cómo | Costo |
|---|---|---|
| Dominio | JUnit 5 + AssertJ, sin Spring | muy bajo |
| Servicio de aplicación | Unitario con **puertos falsos** (lambdas o fakes simples para `port.out`), como en dw | muy bajo |
| Controller: status, JSON, validación **y autorización** | `@WebMvcTest` con la configuración de seguridad real | bajo |
| Adaptador de persistencia | contra PostgreSQL real con Testcontainers | alto: en CI |
| Flujo completo | `@SpringBootTest` + Testcontainers + `@ServiceConnection` | alto: en CI |
| Reglas de capas (auth) | `ArchitectureTest` (ArchUnit) | bajo |

## Controllers: `@WebMvcTest` con la seguridad real
dw prueba hoy los controllers con `MockMvcBuilders.standaloneSetup`, sin contexto Spring. **Eso no prueba la autorización por URL** de la `SecurityFilterChain`. Los tests nuevos de controllers, en los dos servicios, usan `@WebMvcTest` importando la configuración de seguridad y el converter. Los tests standalone existentes no se migran en otra tarea (deuda).

```java
@WebMvcTest(AcademicClosureController.class)
@Import({SecurityConfig.class /* + JwtConverter y beans de error que necesite */})
class AcademicClosureControllerTest {

    @Autowired MockMvc mvc;                      // en tests sí se permite @Autowired en campos
    @MockitoBean CloseAcademicPeriodUseCase useCase;   // port.in; nombre ilustrativo

    @Test
    void conPermisoDevuelve200() throws Exception {
        mvc.perform(get("/api/v1/closures")
                .with(jwt().authorities(new SimpleGrantedAuthority("dw:closures:read"))))
           .andExpect(status().isOk());
    }

    @Test
    void sinTokenDevuelve401() throws Exception {
        mvc.perform(get("/api/v1/closures")).andExpect(status().isUnauthorized());
    }

    @Test
    void sinPermisoDevuelve403() throws Exception {
        mvc.perform(get("/api/v1/closures")
                .with(jwt().authorities(new SimpleGrantedAuthority("iam:roles:read"))))
           .andExpect(status().isForbidden());
    }
}
```
- Usa `jwt().authorities(...)` con authorities `recurso:acción` **reales**. Nunca `ROLE_*`.
- **Mínimo tres casos por endpoint protegido**: con permiso, 401 sin token y 403 con otro permiso. Si los 401 y 403 tienen cuerpo de error, verifica también el `code`.
- En dw, si agregas una ruta, prueba que una ruta vecina **sin regla** devuelve 403 (el `denyAll()` funciona).
- En auth, el path del test **no** incluye el context-path `/api/v1`.

## Servicio de aplicación con puertos falsos
```java
@Test
void noPublicaUnCierreYaPublicado() {
    ClosureRepositoryPort repo = id -> Optional.of(closureEnEstado(PUBLISHED));   // port.out como lambda
    var service = new CloseAcademicPeriodService(repo /* , otros puertos */);

    assertThatThrownBy(() -> service.publish(ID))
        .isInstanceOf(ClosureConflictException.class);
}
```
Prefiere fakes en lugar de Mockito en los tests de servicio: el test queda más legible y no se acopla a la implementación.

## Integración
| Servicio | Convención actual | Regla |
|---|---|---|
| auth-service | clases `*IntegrationTest` con `@Testcontainers` (PostgreSQL, RabbitMQ) que corren con Surefire | Sigue el sufijo `*IntegrationTest`. **No uses `*IT`**: Surefire no lo ejecuta y el test nunca correría, porque no hay Failsafe configurado. |
| dw-control-service | IT contra Postgres real condicionado por `@EnabledIfEnvironmentVariable(named = "LM_IT_DB_URL", ...)` | Sigue el mismo condicional |

- Usa `@ServiceConnection`. No armes URLs con `@DynamicPropertySource`.
- La imagen va fija en `postgres:15`, igual que producción.
- **En local no corras tests de integración** salvo que la spec lo pida, y siempre de a una clase. Corren en CI.

## Cambios de Boot 4 que rompen tests
- `@MockitoBean` / `@MockitoSpyBean`; `@MockBean` ya no existe.
- `@SpringBootTest` ya no trae `MockMvc`: agrega `@AutoConfigureMockMvc`.
- `TestRestTemplate` ya no se inyecta: usa `RestTestClient` + `@AutoConfigureRestTestClient`.
- Si `@Mock` o `@Captor` dejan de funcionar: `@ExtendWith(MockitoExtension.class)`.
- Los imports de las anotaciones de test cambiaron de paquete. Cópialos de un test del mismo servicio.

## Estilo
- El nombre del método describe el comportamiento (`sinPermisoDevuelve403`).
- Un comportamiento por test. AssertJ (`assertThat`, `assertThatThrownBy`).
- No pruebes getters, records ni código generado (MapStruct).

## Comandos
```bash
# auth
./mvnw -q test -Dtest='AcademicContextControllerTest'
./mvnw -q test -Dtest='ArchitectureTest'
# dw
./gradlew --no-daemon test --tests 'chronos.dw.admin.adapter.in.rest.AcademicClosureControllerTest'
```
