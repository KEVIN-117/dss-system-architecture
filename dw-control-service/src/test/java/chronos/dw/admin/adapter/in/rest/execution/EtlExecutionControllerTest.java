package chronos.dw.admin.adapter.in.rest.execution;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import chronos.dw.admin.adapter.in.rest.error.ApiExceptionHandler;
import chronos.dw.admin.application.model.ExecutionPage;
import chronos.dw.admin.domain.model.EtlExecutionSearchCriteria;
import chronos.dw.admin.domain.model.EtlExecutionSortField;
import chronos.dw.admin.domain.model.SortOrder;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

/** Ordering contract of GET /api/v1/etl/executions (sort allowlist, defaults, 400 on invalid input). */
class EtlExecutionControllerTest {

    private static final String PATH = "/api/v1/etl/executions";

    private final List<EtlExecutionSearchCriteria> received = new ArrayList<>();
    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        EtlExecutionController controller = new EtlExecutionController(
                (criteria, page, size) -> {
                    received.add(criteria);
                    return new ExecutionPage<>(List.of(), page, size, 0, 0);
                },
                runId -> {
                    throw new UnsupportedOperationException();
                });
        mockMvc = MockMvcBuilders.standaloneSetup(controller)
                .setControllerAdvice(new ApiExceptionHandler())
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
}
