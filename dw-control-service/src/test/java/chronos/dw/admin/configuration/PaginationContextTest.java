package chronos.dw.admin.configuration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import chronos.dw.admin.adapter.in.rest.StrictPageableHandlerMethodArgumentResolver;
import chronos.dw.admin.application.port.out.QueryEtlExecutionsPort;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.ApplicationContext;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PageableHandlerMethodArgumentResolver;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerAdapter;

/**
 * LM-009: with the real context, the strict resolver is the only {@link PageableHandlerMethodArgumentResolver}. Spring
 * Data's own one would silently correct {@code size=501} and {@code page=-1} instead of answering 400.
 */
@ActiveProfiles("test")
@AutoConfigureMockMvc
@SpringBootTest(
        properties = {
            "spring.datasource.url=jdbc:h2:mem:dwcontrol-pagination;DB_CLOSE_DELAY=-1;MODE=PostgreSQL",
            "spring.datasource.username=sa",
            "spring.datasource.password=",
            "app.security.jwt.issuer-uri=http://localhost:8080/realms/uatf-dss-realm",
            "app.security.jwt.jwk-set-uri=http://localhost:8080/realms/uatf-dss-realm/protocol/openid-connect/certs",
            "app.security.jwt.audience=dw-control-service"
        })
class PaginationContextTest {

    private static final String PATH = "/api/v1/etl/executions";

    @Autowired
    MockMvc mockMvc;

    @Autowired
    ApplicationContext context;

    @Autowired
    RequestMappingHandlerAdapter handlerAdapter;

    @MockitoBean
    JwtDecoder jwtDecoder;

    @MockitoBean
    QueryEtlExecutionsPort executions;

    @BeforeEach
    void stubs() {
        when(jwtDecoder.decode(anyString())).thenReturn(monitorJwt());
        when(jwtDecoder.decode("other")).thenReturn(jwtWith("dw:closure:read"));
        when(executions.find(any(), any()))
                .thenAnswer(invocation -> new PageImpl<>(List.of(), invocation.getArgument(1), 0));
    }

    @Test
    void strictResolverIsTheOnlyPageableResolverOfTheContext() {
        assertThat(context.getBeansOfType(PageableHandlerMethodArgumentResolver.class))
                .hasSize(1)
                .allSatisfy((name, resolver) ->
                        assertThat(resolver).isExactlyInstanceOf(StrictPageableHandlerMethodArgumentResolver.class));

        long pageableResolvers = handlerAdapter.getArgumentResolvers().stream()
                .filter(PageableHandlerMethodArgumentResolver.class::isInstance)
                .count();
        assertThat(pageableResolvers).isEqualTo(1);
        assertThat(handlerAdapter.getArgumentResolvers())
                .filteredOn(PageableHandlerMethodArgumentResolver.class::isInstance)
                .allMatch(StrictPageableHandlerMethodArgumentResolver.class::isInstance);
    }

    @Test
    void maxPageSizeDefaultsTo500() {
        assertThat(context.getBean(PaginationProperties.class).maxPageSize()).isEqualTo(500);
    }

    @Test
    void sizeAboveTheMaximumIsABadRequestThatSaysTheRange() throws Exception {
        mockMvc.perform(get(PATH).param("size", "501").header("Authorization", "Bearer t"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("BAD_REQUEST"))
                .andExpect(jsonPath("$.detail").value("El parámetro size debe estar entre 1 y 500."));
    }

    @Test
    void negativePageIsABadRequestThatSaysItMustBeZeroOrMore() throws Exception {
        mockMvc.perform(get(PATH).param("page", "-1").header("Authorization", "Bearer t"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("BAD_REQUEST"))
                .andExpect(jsonPath("$.detail").value("El parámetro page debe ser mayor o igual que 0."));
    }

    @Test
    void anInvalidSortKeepsTheGenericMessage() throws Exception {
        mockMvc.perform(get(PATH).param("sort", "noExiste,asc").header("Authorization", "Bearer t"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("BAD_REQUEST"))
                .andExpect(jsonPath("$.detail").value("Revisa los parámetros y el contenido de la solicitud."));
    }

    @Test
    void withoutTheMonitorPermissionAnInvalidSizeIsForbiddenNotBadRequest() throws Exception {
        mockMvc.perform(get(PATH).param("size", "501").header("Authorization", "Bearer other"))
                .andExpect(status().isForbidden());
    }

    @Test
    void sizeAtTheMaximumReachesThePortUntouched() throws Exception {
        mockMvc.perform(get(PATH).param("size", "500").header("Authorization", "Bearer t"))
                .andExpect(status().isOk());

        ArgumentCaptor<Pageable> captor = ArgumentCaptor.forClass(Pageable.class);
        verify(executions).find(any(), captor.capture());
        assertThat(captor.getValue().getPageSize()).isEqualTo(500);
        assertThat(captor.getValue().getPageNumber()).isZero();
    }

    @Test
    void withoutTokenTheAnswerIsStillUnauthorized() throws Exception {
        mockMvc.perform(get(PATH).param("size", "501")).andExpect(status().isUnauthorized());
    }

    private static Jwt monitorJwt() {
        return jwtWith("dw:etl-monitor:read");
    }

    private static Jwt jwtWith(String permission) {
        Instant now = Instant.now();
        return Jwt.withTokenValue("t")
                .header("alg", "none")
                .subject("operator-1")
                .audience(List.of("dw-control-service"))
                .issuedAt(now)
                .expiresAt(now.plusSeconds(300))
                .claim("resource_access", Map.of("dss-permissions", Map.of("roles", List.of(permission))))
                .build();
    }
}
