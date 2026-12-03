package chronos.dw.admin.adapter.in.rest.closure;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import chronos.dw.admin.adapter.in.rest.StrictPageableHandlerMethodArgumentResolver;
import chronos.dw.admin.adapter.in.rest.error.ApiExceptionHandler;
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
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

/** Ordering contract of GET /api/v1/academic-closures and /{closureId}/events. */
class AcademicClosureControllerTest {

    private static final String PATH = "/api/v1/academic-closures";
    private static final Instant NOW = Instant.parse("2026-11-23T06:00:00Z");

    private final List<AcademicClosureSearchCriteria> closureCriteria = new ArrayList<>();
    private final List<List<SortOrder<AcademicClosureEventSortField>>> eventSorts = new ArrayList<>();
    private final List<Pageable> closurePageables = new ArrayList<>();
    private final List<Pageable> eventPageables = new ArrayList<>();
    private AcademicPeriodClosure closure;
    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        closure = new AcademicPeriodClosure(
                7, 2026, 2, ClosureStatus.PENDIENTE, null, null, "admin", "inicio", 1, null, null, NOW, NOW);
        AcademicClosureController controller = new AcademicClosureController(
                (criteria, pageable) -> {
                    closureCriteria.add(criteria);
                    closurePageables.add(pageable);
                    return new PageImpl<>(List.of(closure), pageable, 45);
                },
                closureId -> Optional.of(closure),
                (closureId, sort, pageable) -> {
                    eventSorts.add(sort);
                    eventPageables.add(pageable);
                    return new PageImpl<>(List.of(), pageable, 0);
                },
                null,
                null,
                null);
        mockMvc = MockMvcBuilders.standaloneSetup(controller)
                .setControllerAdvice(new ApiExceptionHandler())
                .setCustomArgumentResolvers(new StrictPageableHandlerMethodArgumentResolver(500))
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

    @Test
    void closuresKeepTheJsonShapeOfTheWholePage() throws Exception {
        mockMvc.perform(get(PATH).param("page", "1").param("size", "20"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].closureId").value(7))
                .andExpect(jsonPath("$.page").value(1))
                .andExpect(jsonPath("$.size").value(20))
                .andExpect(jsonPath("$.totalElements").value(45))
                .andExpect(jsonPath("$.totalPages").value(3))
                .andExpect(jsonPath("$.content").doesNotExist())
                .andExpect(jsonPath("$.pageable").doesNotExist());
    }

    @Test
    void closuresDefaultToPageZeroSizeTwentyWithoutSpringSort() throws Exception {
        mockMvc.perform(get(PATH).param("sort", "status,desc")).andExpect(status().isOk());

        assertThat(closurePageables.get(0).getPageNumber()).isZero();
        assertThat(closurePageables.get(0).getPageSize()).isEqualTo(20);
        assertThat(closurePageables.get(0).getSort().isUnsorted()).isTrue();
    }

    @Test
    void closuresAcceptTheMaximumSizeOf500() throws Exception {
        mockMvc.perform(get(PATH).param("size", "500")).andExpect(status().isOk());

        assertThat(closurePageables.get(0).getPageSize()).isEqualTo(500);
    }

    @Test
    void closuresRejectInvalidPagingWithBadRequest() throws Exception {
        for (String[] invalid :
                new String[][] {{"size", "501"}, {"size", "0"}, {"page", "-1"}, {"page", "abc"}, {"size", "abc"}}) {
            mockMvc.perform(get(PATH).param(invalid[0], invalid[1]))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.code").value("BAD_REQUEST"));
        }
        assertThat(closurePageables).isEmpty();
    }

    @Test
    void eventsDefaultToPageZeroSizeTwentyAndAcceptTheMaximum() throws Exception {
        mockMvc.perform(get(PATH + "/7/events")).andExpect(status().isOk());
        mockMvc.perform(get(PATH + "/7/events").param("size", "500")).andExpect(status().isOk());

        assertThat(eventPageables.get(0).getPageNumber()).isZero();
        assertThat(eventPageables.get(0).getPageSize()).isEqualTo(20);
        assertThat(eventPageables.get(1).getPageSize()).isEqualTo(500);
        assertThat(eventPageables.get(1).getSort().isUnsorted()).isTrue();
    }

    @Test
    void eventsRejectInvalidPagingWithBadRequest() throws Exception {
        for (String[] invalid : new String[][] {{"size", "501"}, {"size", "0"}, {"page", "-1"}}) {
            mockMvc.perform(get(PATH + "/7/events").param(invalid[0], invalid[1]))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.code").value("BAD_REQUEST"));
        }
        assertThat(eventPageables).isEmpty();
    }

    @Test
    void eventsShapeTheEmptyPageLikeToday() throws Exception {
        mockMvc.perform(get(PATH + "/7/events"))
                .andExpect(jsonPath("$.items.length()").value(0))
                .andExpect(jsonPath("$.page").value(0))
                .andExpect(jsonPath("$.size").value(20))
                .andExpect(jsonPath("$.totalElements").value(0))
                .andExpect(jsonPath("$.totalPages").value(0));
    }
}
