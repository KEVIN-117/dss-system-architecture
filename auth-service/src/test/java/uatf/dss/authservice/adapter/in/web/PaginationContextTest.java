package uatf.dss.authservice.adapter.in.web;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.ApplicationContext;
import org.springframework.context.annotation.Import;
import org.springframework.data.web.PageableHandlerMethodArgumentResolver;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerAdapter;
import uatf.dss.authservice.TestcontainersConfiguration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * IAM-029: with the real context, the strict resolver is the only {@link PageableHandlerMethodArgumentResolver}.
 * Spring Data's own one would silently correct {@code size=501} and {@code page=-1} instead of answering 400.
 */
@ActiveProfiles("test")
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
@DisplayName("Pageable resolution of the real context")
class PaginationContextTest {

    private static final String PATH = "/admin/iam/audit";

    @Autowired private MockMvc mockMvc;
    @Autowired private ApplicationContext context;
    @Autowired private RequestMappingHandlerAdapter handlerAdapter;

    @Test
    @DisplayName("The strict resolver is the only Pageable resolver, as a bean and in the handler adapter")
    void strictResolverIsTheOnlyPageableResolverOfTheContext() {
        assertThat(context.getBeansOfType(PageableHandlerMethodArgumentResolver.class))
                .hasSize(1)
                .allSatisfy((name, resolver) ->
                        assertThat(resolver).isExactlyInstanceOf(StrictPageableHandlerMethodArgumentResolver.class));

        assertThat(handlerAdapter.getArgumentResolvers())
                .filteredOn(PageableHandlerMethodArgumentResolver.class::isInstance)
                .hasSize(1)
                .allMatch(StrictPageableHandlerMethodArgumentResolver.class::isInstance);
    }

    @Test
    @DisplayName("app.pagination.max-page-size defaults to 500")
    void maxPageSizeDefaultsTo500() {
        assertThat(context.getBean(PaginationProperties.class).maxPageSize()).isEqualTo(500);
    }

    @Test
    @DisplayName("size 500 is served; 501 and a negative page are 400 problem details, not corrections")
    void theLimitsAreEnforcedByTheRealChain() throws Exception {
        var auditRead = jwt().authorities(new SimpleGrantedAuthority("iam:audit:read"));

        mockMvc.perform(get(PATH).param("size", "500").with(auditRead))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.size").value(500));
        mockMvc.perform(get(PATH).param("size", "501").with(auditRead))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.detail").value("El tamaño de página debe estar entre 1 y 500."));
        mockMvc.perform(get(PATH).param("page", "-1").with(auditRead))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.detail").value("La página debe ser un número mayor o igual que 0."));
    }

    @Test
    @DisplayName("Without a token the answer is still 401 and a bad size does not leak a 400")
    void withoutTokenTheAnswerIsStillUnauthorized() throws Exception {
        mockMvc.perform(get(PATH).param("size", "501")).andExpect(status().isUnauthorized());
    }
}
