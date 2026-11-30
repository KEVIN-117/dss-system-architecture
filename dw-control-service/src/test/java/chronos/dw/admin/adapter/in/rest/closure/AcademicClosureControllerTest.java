package chronos.dw.admin.adapter.in.rest.closure;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import chronos.dw.admin.adapter.in.rest.error.ApiExceptionHandler;
import chronos.dw.admin.application.model.ClosurePage;
import chronos.dw.admin.domain.model.AcademicClosureEventSortField;
import chronos.dw.admin.domain.model.AcademicClosureSearchCriteria;
import chronos.dw.admin.domain.model.AcademicClosureSortField;
import chronos.dw.admin.domain.model.AcademicPeriodClosure;
import chronos.dw.admin.domain.model.ClosureStatus;
import chronos.dw.admin.domain.model.SortOrder;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

/** Ordering contract of GET /api/v1/academic-closures and /{closureId}/events. */
class AcademicClosureControllerTest {

    private static final String PATH = "/api/v1/academic-closures";
    private static final Instant NOW = Instant.parse("2026-11-23T06:00:00Z");

    private final List<AcademicClosureSearchCriteria> closureCriteria = new ArrayList<>();
    private final List<List<SortOrder<AcademicClosureEventSortField>>> eventSorts = new ArrayList<>();
    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        AcademicPeriodClosure closure = new AcademicPeriodClosure(
                7, 2026, 2, ClosureStatus.PENDIENTE, null, null, "admin", "inicio", 1, null, null, NOW, NOW);
        AcademicClosureController controller = new AcademicClosureController(
                (criteria, page, size) -> {
                    closureCriteria.add(criteria);
                    return new ClosurePage<>(List.of(), page, size, 0, 0);
                },
                closureId -> Optional.of(closure),
                (closureId, sort, page, size) -> {
                    eventSorts.add(sort);
                    return new ClosurePage<>(List.of(), page, size, 0, 0);
                },
                null,
                null,
                null);
        mockMvc = MockMvcBuilders.standaloneSetup(controller)
                .setControllerAdvice(new ApiExceptionHandler())
                .build();
    }

    @Test
    void closuresWithoutSortKeepTheDefaultOrder() throws Exception {
        mockMvc.perform(get(PATH)).andExpect(status().isOk());

        assertThat(closureCriteria.get(0).sort()).isEmpty();
    }

    @Test
    void everyAllowedClosureFieldIsAcceptedInBothDirections() throws Exception {
        for (AcademicClosureSortField field : AcademicClosureSortField.values()) {
            closureCriteria.clear();
            mockMvc.perform(get(PATH).param("sort", field.publicName() + ",asc"))
                    .andExpect(status().isOk());
            mockMvc.perform(get(PATH).param("sort", field.publicName() + ",desc"))
                    .andExpect(status().isOk());

            assertThat(closureCriteria.get(0).sort()).containsExactly(new SortOrder<>(field, true));
            assertThat(closureCriteria.get(1).sort()).containsExactly(new SortOrder<>(field, false));
        }
    }

    @Test
    void rejectedClosureSortIsABadRequest() throws Exception {
        for (String invalid : List.of("reason,asc", "gestion,sideways", "gestion,asc,desc")) {
            mockMvc.perform(get(PATH).param("sort", invalid))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.code").value("BAD_REQUEST"));
        }
        assertThat(closureCriteria).isEmpty();
    }

    @Test
    void eventsWithoutSortKeepTheDefaultOrder() throws Exception {
        mockMvc.perform(get(PATH + "/7/events")).andExpect(status().isOk());

        assertThat(eventSorts.get(0)).isEmpty();
    }

    @Test
    void everyAllowedEventFieldIsAcceptedInBothDirections() throws Exception {
        for (AcademicClosureEventSortField field : AcademicClosureEventSortField.values()) {
            eventSorts.clear();
            mockMvc.perform(get(PATH + "/7/events").param("sort", field.publicName() + ",asc"))
                    .andExpect(status().isOk());
            mockMvc.perform(get(PATH + "/7/events").param("sort", field.publicName() + ",desc"))
                    .andExpect(status().isOk());

            assertThat(eventSorts.get(0)).containsExactly(new SortOrder<>(field, true));
            assertThat(eventSorts.get(1)).containsExactly(new SortOrder<>(field, false));
        }
    }

    @Test
    void rejectedEventSortIsABadRequest() throws Exception {
        for (String invalid : List.of("reason,asc", "occurredAt,up")) {
            mockMvc.perform(get(PATH + "/7/events").param("sort", invalid))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.code").value("BAD_REQUEST"));
        }
        assertThat(eventSorts).isEmpty();
    }
}
