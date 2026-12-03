package uatf.dss.authservice.application.port.in;

import uatf.dss.authservice.domain.model.audit.AuditOutcome;
import uatf.dss.authservice.domain.model.audit.AuditTargetType;

import java.time.Instant;
import java.util.List;

/**
 * Filters for the administrative audit log. Every filter is optional; {@code from} is inclusive and {@code to}
 * exclusive. {@code actor} matches the actor's Keycloak id or username exactly. {@code q} is a case-insensitive
 * "contains" over the actor (username or Keycloak id), the action code and the target id. {@code targetTypes}
 * matches any of the given types (empty: all). Paging is not part of the query: it travels as a {@code Pageable}. {@code sort} empty means the default order: occurrence time
 * descending, then id descending.
 */
public record ListAdminAuditQuery(
        String actor,
        String action,
        String q,
        List<AuditTargetType> targetTypes,
        String targetId,
        AuditOutcome outcome,
        Instant from,
        Instant to,
        List<SortOrder<AdminAuditSortField>> sort) {

    public ListAdminAuditQuery {
        targetTypes = targetTypes == null ? List.of() : List.copyOf(targetTypes);
        sort = sort == null ? List.of() : List.copyOf(sort);
    }

    /** The requested order, or occurrence time descending when none was requested. The id tie-break is implicit. */
    public List<SortOrder<AdminAuditSortField>> effectiveSort() {
        return sort.isEmpty() ? List.of(new SortOrder<>(AdminAuditSortField.OCCURRED_AT, false)) : sort;
    }
}
