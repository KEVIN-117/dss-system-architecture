package uatf.dss.authservice.application.port.in;

import uatf.dss.authservice.domain.model.audit.AdminAuditEntry;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

/**
 * Position of the last row already delivered by a keyset scan of the audit log: the value of every sort key of the
 * query (in the same order as {@link ListAdminAuditQuery#effectiveSort()}) plus the row {@code id}, the final
 * tie-breaker. A sort value may be {@code null} (the actor of system rows).
 */
public record AdminAuditCursor(List<Object> sortValues, UUID id) {

    public AdminAuditCursor {
        Objects.requireNonNull(id, "id");
        sortValues = Collections.unmodifiableList(new ArrayList<>(sortValues));
    }

    /** The cursor that continues right after {@code last} for the given effective sort. */
    public static AdminAuditCursor after(AdminAuditEntry last, List<SortOrder<AdminAuditSortField>> effectiveSort) {
        List<Object> values = new ArrayList<>();
        for (SortOrder<AdminAuditSortField> order : effectiveSort) {
            values.add(switch (order.field()) {
                case OCCURRED_AT -> last.occurredAt();
                case ACTOR -> last.actor().username();
                case ACTION -> last.action();
                case OUTCOME -> last.outcome().name();
            });
        }
        return new AdminAuditCursor(values, last.id());
    }
}
