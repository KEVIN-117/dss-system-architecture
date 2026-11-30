package chronos.dw.admin.adapter.in.rest;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import chronos.dw.admin.domain.model.EtlLaunchSortField;
import chronos.dw.admin.domain.model.SortOrder;
import java.util.List;
import org.junit.jupiter.api.Test;

class SortParamsTest {

    @Test
    void absentSortIsEmptySoTheDefaultOrderApplies() {
        assertThat(SortParams.parse(null, EtlLaunchSortField.class)).isEmpty();
        assertThat(SortParams.parse(new String[0], EtlLaunchSortField.class)).isEmpty();
    }

    @Test
    void parsesFieldsAndDirectionsInOrder() {
        List<SortOrder<EtlLaunchSortField>> sort = SortParams.parse(
                new String[] {"status,asc", "requestedAt,DESC", "processCode"}, EtlLaunchSortField.class);

        assertThat(sort)
                .containsExactly(
                        new SortOrder<>(EtlLaunchSortField.STATUS, true),
                        new SortOrder<>(EtlLaunchSortField.REQUESTED_AT, false),
                        new SortOrder<>(EtlLaunchSortField.PROCESS_CODE, true));
    }

    @Test
    void rejectsFieldsOutsideTheAllowlistIncludingSqlText() {
        assertThatThrownBy(() -> SortParams.parse(new String[] {"hopExecutionId,asc"}, EtlLaunchSortField.class))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> SortParams.parse(new String[] {"status; DROP TABLE x,asc"}, EtlLaunchSortField.class))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> SortParams.parse(new String[] {"STATUS,asc"}, EtlLaunchSortField.class))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void rejectsBadDirectionsFormatsDuplicatesAndTooManyCriteria() {
        assertThatThrownBy(() -> SortParams.parse(new String[] {"status,up"}, EtlLaunchSortField.class))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> SortParams.parse(new String[] {"status,asc,desc"}, EtlLaunchSortField.class))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> SortParams.parse(new String[] {" "}, EtlLaunchSortField.class))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> SortParams.parse(new String[] {"status,asc", "status,desc"}, EtlLaunchSortField.class))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> SortParams.parse(
                        new String[] {"status", "trigger", "processCode", "requestedAt"}, EtlLaunchSortField.class))
                .isInstanceOf(IllegalArgumentException.class);
    }
}
