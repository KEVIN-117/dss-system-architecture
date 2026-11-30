package chronos.dw.admin.adapter.out.persistence.closure;

import static org.assertj.core.api.Assertions.assertThat;

import chronos.dw.admin.domain.model.AcademicClosureEventSortField;
import chronos.dw.admin.domain.model.AcademicClosureSortField;
import chronos.dw.admin.domain.model.SortOrder;
import java.util.List;
import org.junit.jupiter.api.Test;

class JdbcAcademicClosureRepositoryOrderByTest {

    @Test
    void noSortIsExactlyTheHistoricalDefaultOrders() {
        assertThat(JdbcAcademicClosureRepository.closureOrderBy(List.of()))
                .isEqualTo("gestion DESC, periodo DESC, closure_id DESC");
        assertThat(JdbcAcademicClosureRepository.eventOrderBy(List.of())).isEqualTo("occurred_at DESC, event_id DESC");
    }

    @Test
    void sortingByGestionKeepsPeriodoAsSecondaryInTheSameDirection() {
        assertThat(closure(AcademicClosureSortField.GESTION, true))
                .isEqualTo("gestion ASC, periodo ASC, closure_id ASC");
        assertThat(closure(AcademicClosureSortField.GESTION, false))
                .isEqualTo("gestion DESC, periodo DESC, closure_id DESC");
    }

    @Test
    void periodoAndOtherClosureFieldsMapToTheirColumns() {
        assertThat(closure(AcademicClosureSortField.PERIODO, true)).isEqualTo("periodo ASC, closure_id ASC");
        assertThat(closure(AcademicClosureSortField.STATUS, false)).isEqualTo("status DESC, closure_id DESC");
        assertThat(closure(AcademicClosureSortField.UPDATED_AT, true)).isEqualTo("updated_at ASC, closure_id ASC");
    }

    @Test
    void effectiveAtSortsNullsLastInBothDirections() {
        assertThat(closure(AcademicClosureSortField.EFFECTIVE_AT, true))
                .isEqualTo("effective_at ASC NULLS LAST, closure_id ASC");
        assertThat(closure(AcademicClosureSortField.EFFECTIVE_AT, false))
                .isEqualTo("effective_at DESC NULLS LAST, closure_id DESC");
    }

    @Test
    void gestionFollowedByPeriodoDoesNotRepeatTheColumn() {
        String orderBy = JdbcAcademicClosureRepository.closureOrderBy(List.of(
                new SortOrder<>(AcademicClosureSortField.GESTION, true),
                new SortOrder<>(AcademicClosureSortField.PERIODO, false)));

        assertThat(orderBy).isEqualTo("gestion ASC, periodo ASC, closure_id ASC");
    }

    @Test
    void mapsEveryEventFieldWithTheEventIdAsLastTieBreaker() {
        assertThat(event(AcademicClosureEventSortField.OCCURRED_AT, true)).isEqualTo("occurred_at ASC, event_id ASC");
        assertThat(event(AcademicClosureEventSortField.TO_STATUS, false)).isEqualTo("to_status DESC, event_id DESC");
        assertThat(event(AcademicClosureEventSortField.ACTOR_SUBJECT, true))
                .isEqualTo("actor_subject ASC, event_id ASC");
        assertThat(event(AcademicClosureEventSortField.FROM_STATUS, true))
                .isEqualTo("from_status ASC NULLS LAST, event_id ASC");
        assertThat(event(AcademicClosureEventSortField.FROM_STATUS, false))
                .isEqualTo("from_status DESC NULLS LAST, event_id DESC");
    }

    private static String closure(AcademicClosureSortField field, boolean ascending) {
        return JdbcAcademicClosureRepository.closureOrderBy(List.of(new SortOrder<>(field, ascending)));
    }

    private static String event(AcademicClosureEventSortField field, boolean ascending) {
        return JdbcAcademicClosureRepository.eventOrderBy(List.of(new SortOrder<>(field, ascending)));
    }
}
