package chronos.dw.admin.adapter.in.rest.execution;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import chronos.dw.admin.adapter.in.rest.StrictPageableHandlerMethodArgumentResolver;
import chronos.dw.admin.adapter.in.rest.error.ApiExceptionHandler;
import chronos.dw.admin.domain.model.EtlExecutionSearchCriteria;
import chronos.dw.admin.domain.model.EtlExecutionSortField;
import chronos.dw.admin.domain.model.SortOrder;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

/** Ordering contract of GET /api/v1/etl/executions (sort allowlist, defaults, 400 on invalid input). */
class EtlExecutionControllerTest {

    private static final String PATH = "/api/v1/etl/executions";

    private final List<EtlExecutionSearchCriteria> received = new ArrayList<>();
    private final List<Pageable> pageables = new ArrayList<>();
    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        EtlExecutionController controller = new EtlExecutionController(
                (criteria, pageable) -> {
                    received.add(criteria);
                    pageables.add(pageable);
                    return new PageImpl<>(List.of(), pageable, 45);
                },
                runId -> {
                    throw new UnsupportedOperationException();
                });
        mockMvc = MockMvcBuilders.standaloneSetup(controller)
                .setControllerAdvice(new ApiExceptionHandler())
                .setCustomArgumentResolvers(new StrictPageableHandlerMethodArgumentResolver(500))
                .build();
    }

    @Test
    void withoutSortTheCriteriaCarryNoOrderSoTheDefaultApplies() throws Exception {
        mockMvc.perform(get(PATH)).andExpect(status().isOk());

        assertThat(received).hasSize(1);
        assertThat(received.get(0).sort()).isEmpty();
    }

    @Test
    void everyAllowedFieldIsAcceptedInBothDirections() throws Exception {
        for (EtlExecutionSortField field : EtlExecutionSortField.values()) {
            received.clear();
            mockMvc.perform(get(PATH).param("sort", field.publicName() + ",asc"))
                    .andExpect(status().isOk());
            mockMvc.perform(get(PATH).param("sort", field.publicName() + ",desc"))
                    .andExpect(status().isOk());

            assertThat(received.get(0).sort()).containsExactly(new SortOrder<>(field, true));
            assertThat(received.get(1).sort()).containsExactly(new SortOrder<>(field, false));
        }
    }

    @Test
    void repeatedSortKeepsTheClientOrder() throws Exception {
        mockMvc.perform(get(PATH).param("sort", "status,asc").param("sort", "requestedAt,desc"))
                .andExpect(status().isOk());

        assertThat(received.get(0).sort())
                .containsExactly(
                        new SortOrder<>(EtlExecutionSortField.STATUS, true),
                        new SortOrder<>(EtlExecutionSortField.REQUESTED_AT, false));
    }

    @Test
    void rejectedSortIsABadRequestWithTheStandardCodeAndNeverReachesTheUseCase() throws Exception {
        for (String invalid : List.of("requestedBy,asc", "status,up", "status,asc,desc", "status;--,asc")) {
            mockMvc.perform(get(PATH).param("sort", invalid))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.code").value("BAD_REQUEST"));
        }
        mockMvc.perform(get(PATH).param("sort", "status").param("sort", "status,desc"))
                .andExpect(status().isBadRequest());
        mockMvc.perform(get(PATH)
                        .param("sort", "status")
                        .param("sort", "gestion")
                        .param("sort", "periodo")
                        .param("sort", "requestedAt"))
                .andExpect(status().isBadRequest());

        assertThat(received).isEmpty();
    }

    @Test
    void keepsTheJsonShapeOfThePage() throws Exception {
        mockMvc.perform(get(PATH).param("page", "1").param("size", "20"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(0))
                .andExpect(jsonPath("$.page").value(1))
                .andExpect(jsonPath("$.size").value(20))
                .andExpect(jsonPath("$.totalElements").value(45))
                .andExpect(jsonPath("$.totalPages").value(3))
                .andExpect(jsonPath("$.content").doesNotExist());
    }

    @Test
    void defaultsToPageZeroSizeTwentyWithoutSpringSort() throws Exception {
        mockMvc.perform(get(PATH).param("sort", "status,desc")).andExpect(status().isOk());

        assertThat(pageables.get(0).getPageNumber()).isZero();
        assertThat(pageables.get(0).getPageSize()).isEqualTo(20);
        assertThat(pageables.get(0).getSort().isUnsorted()).isTrue();
    }

    @Test
    void acceptsTheMaximumSizeOf500() throws Exception {
        mockMvc.perform(get(PATH).param("size", "500")).andExpect(status().isOk());

        assertThat(pageables.get(0).getPageSize()).isEqualTo(500);
    }

    @Test
    void rejectsInvalidPagingWithBadRequest() throws Exception {
        for (String[] invalid :
                new String[][] {{"size", "501"}, {"size", "0"}, {"page", "-1"}, {"page", "abc"}, {"size", "abc"}}) {
            mockMvc.perform(get(PATH).param(invalid[0], invalid[1]))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.code").value("BAD_REQUEST"));
        }
        assertThat(pageables).isEmpty();
    }
}
