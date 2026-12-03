package uatf.dss.authservice.application.port.in;

import java.util.List;

/**
 * Filters and order of the administrative user directory; paging travels apart, as a {@code Pageable}.
 * {@code sort} empty means the default order: username, then id.
 */
public record ListAdminUsersQuery(
        String query,
        Boolean active,
        String role,
        Integer facultyId,
        String careerId,
        List<SortOrder<AdminUserSortField>> sort) {

    public ListAdminUsersQuery {
        sort = sort == null ? List.of() : List.copyOf(sort);
    }

    public ListAdminUsersQuery(String query, Boolean active, String role, Integer facultyId, String careerId) {
        this(query, active, role, facultyId, careerId, List.of());
    }

    /** The requested order, or username ascending when none was requested. The id tie-break is implicit. */
    public List<SortOrder<AdminUserSortField>> effectiveSort() {
        return sort.isEmpty() ? List.of(new SortOrder<>(AdminUserSortField.USERNAME, true)) : sort;
    }
}
