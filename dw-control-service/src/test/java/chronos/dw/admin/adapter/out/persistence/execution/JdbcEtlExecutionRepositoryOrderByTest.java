package chronos.dw.admin.adapter.out.persistence.execution;

import static org.assertj.core.api.Assertions.assertThat;

import chronos.dw.admin.domain.model.EtlExecutionSortField;
import chronos.dw.admin.domain.model.SortOrder;
import java.util.List;
import org.junit.jupiter.api.Test;

class JdbcEtlExecutionRepositoryOrderByTest {

    @Test
    void noSortIsExactlyTheHistoricalDefaultOrder() {
        assertThat(JdbcEtlExecutionRepository.orderBy(List.of())).isEqualTo("requested_at DESC, run_id DESC");
    }

    @Test
    void mapsEveryAllowedFieldToItsColumnWithTheIdAsLastTieBreaker() {
        assertThat(order(EtlExecutionSortField.REQUESTED_AT, true)).isEqualTo("requested_at ASC, run_id ASC");
        assertThat(order(EtlExecutionSortField.STATUS, false)).isEqualTo("status DESC, run_id DESC");
        assertThat(order(EtlExecutionSortField.EXECUTION_KIND, true)).isEqualTo("execution_kind ASC, run_id ASC");
        assertThat(order(EtlExecutionSortField.GESTION, false))
                .isEqualTo("requested_gestion DESC NULLS LAST, run_id DESC");
        assertThat(order(EtlExecutionSortField.PERIODO, true))
                .isEqualTo("requested_periodo ASC NULLS LAST, run_id ASC");
    }

    @Test
    void nullableTimestampsSortNullsLastInBothDirections() {
        assertThat(order(EtlExecutionSortField.STARTED_AT, true)).isEqualTo("started_at ASC NULLS LAST, run_id ASC");
        assertThat(order(EtlExecutionSortField.STARTED_AT, false)).isEqualTo("started_at DESC NULLS LAST, run_id DESC");
        assertThat(order(EtlExecutionSortField.ENDED_AT, true)).isEqualTo("ended_at ASC NULLS LAST, run_id ASC");
        assertThat(order(EtlExecutionSortField.ENDED_AT, false)).isEqualTo("ended_at DESC NULLS LAST, run_id DESC");
    }

    @Test
    void multipleCriteriaKeepTheirOrderAndTheTieBreakerFollowsTheFirstDirection() {
        String orderBy = JdbcEtlExecutionRepository.orderBy(List.of(
                new SortOrder<>(EtlExecutionSortField.STATUS, false),
                new SortOrder<>(EtlExecutionSortField.REQUESTED_AT, true)));

        assertThat(orderBy).isEqualTo("status DESC, requested_at ASC, run_id DESC");
    }

    private static String order(EtlExecutionSortField field, boolean ascending) {
        return JdbcEtlExecutionRepository.orderBy(List.of(new SortOrder<>(field, ascending)));
    }
}
