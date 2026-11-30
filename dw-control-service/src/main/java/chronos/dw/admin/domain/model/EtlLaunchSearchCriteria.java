package chronos.dw.admin.domain.model;

import java.time.Instant;
import java.util.List;

/**
 * Optional filters of the launch history; {@code null} means "any". An empty {@code sort} keeps the default order
 * (newest request first). {@code requestedFrom} is inclusive and {@code requestedTo} exclusive, both over the request
 * instant.
 */
public record EtlLaunchSearchCriteria(
        String processCode,
        EtlLaunchStatus status,
        EtlLaunchTrigger trigger,
        Long scheduleId,
        Instant requestedFrom,
        Instant requestedTo,
        List<SortOrder<EtlLaunchSortField>> sort) {

    public EtlLaunchSearchCriteria {
        sort = sort == null ? List.of() : List.copyOf(sort);
    }

    public EtlLaunchSearchCriteria(
            String processCode, EtlLaunchStatus status, EtlLaunchTrigger trigger, Long scheduleId) {
        this(processCode, status, trigger, scheduleId, null, null, List.of());
    }

    public EtlLaunchSearchCriteria(
            String processCode,
            EtlLaunchStatus status,
            EtlLaunchTrigger trigger,
            Long scheduleId,
            List<SortOrder<EtlLaunchSortField>> sort) {
        this(processCode, status, trigger, scheduleId, null, null, sort);
    }

    public static EtlLaunchSearchCriteria none() {
        return new EtlLaunchSearchCriteria(null, null, null, null);
    }
}
