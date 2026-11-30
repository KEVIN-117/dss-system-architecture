package chronos.dw.admin.adapter.out.persistence.launch;

import static org.assertj.core.api.Assertions.assertThat;

import chronos.dw.admin.domain.model.EtlLaunchSortField;
import chronos.dw.admin.domain.model.SortOrder;
import java.util.List;
import org.junit.jupiter.api.Test;

class JdbcEtlLaunchRepositoryOrderByTest {

    @Test
    void noSortIsExactlyTheHistoricalDefaultOrder() {
        assertThat(JdbcEtlLaunchRepository.orderBy(List.of())).isEqualTo("requested_at DESC, launch_id DESC");
    }

    @Test
    void mapsEveryAllowedFieldToItsColumnWithTheIdAsLastTieBreaker() {
        assertThat(order(EtlLaunchSortField.REQUESTED_AT, true)).isEqualTo("requested_at ASC, launch_id ASC");
        assertThat(order(EtlLaunchSortField.STATUS, false)).isEqualTo("status DESC, launch_id DESC");
        assertThat(order(EtlLaunchSortField.PROCESS_CODE, true)).isEqualTo("process_code ASC, launch_id ASC");
        assertThat(order(EtlLaunchSortField.TRIGGER, false)).isEqualTo("trigger_kind DESC, launch_id DESC");
    }

    @Test
    void nullableTimestampsSortNullsLastInBothDirections() {
        assertThat(order(EtlLaunchSortField.STARTED_AT, true)).isEqualTo("started_at ASC NULLS LAST, launch_id ASC");
        assertThat(order(EtlLaunchSortField.STARTED_AT, false)).isEqualTo("started_at DESC NULLS LAST, launch_id DESC");
        assertThat(order(EtlLaunchSortField.FINISHED_AT, true)).isEqualTo("finished_at ASC NULLS LAST, launch_id ASC");
        assertThat(order(EtlLaunchSortField.FINISHED_AT, false))
                .isEqualTo("finished_at DESC NULLS LAST, launch_id DESC");
    }

    @Test
    void multipleCriteriaKeepTheirOrderAndTheTieBreakerFollowsTheFirstDirection() {
        String orderBy = JdbcEtlLaunchRepository.orderBy(List.of(
                new SortOrder<>(EtlLaunchSortField.PROCESS_CODE, true),
                new SortOrder<>(EtlLaunchSortField.REQUESTED_AT, false)));

        assertThat(orderBy).isEqualTo("process_code ASC, requested_at DESC, launch_id ASC");
    }

    private static String order(EtlLaunchSortField field, boolean ascending) {
        return JdbcEtlLaunchRepository.orderBy(List.of(new SortOrder<>(field, ascending)));
    }
}
