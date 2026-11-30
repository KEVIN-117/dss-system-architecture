package chronos.dw.admin.domain.model;

import java.util.List;

/**
 * Optional filters of the launch history; {@code null} means "any". An empty {@code sort} keeps the default order
 * (newest request first).
 */
public record EtlLaunchSearchCriteria(
        String processCode,
        EtlLaunchStatus status,
        EtlLaunchTrigger trigger,
        Long scheduleId,
        List<SortOrder<EtlLaunchSortField>> sort) {

    public EtlLaunchSearchCriteria {
        sort = sort == null ? List.of() : List.copyOf(sort);
    }

    public EtlLaunchSearchCriteria(
            String processCode, EtlLaunchStatus status, EtlLaunchTrigger trigger, Long scheduleId) {
        this(processCode, status, trigger, scheduleId, List.of());
    }

    public static EtlLaunchSearchCriteria none() {
        return new EtlLaunchSearchCriteria(null, null, null, null);
    }
}
