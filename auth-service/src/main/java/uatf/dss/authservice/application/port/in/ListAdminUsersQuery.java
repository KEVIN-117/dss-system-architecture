package uatf.dss.authservice.application.port.in;

import java.util.List;

/** {@code sort} empty means the default order: username, then id. */
public record ListAdminUsersQuery(
        String query,
        Boolean active,
        String role,
        Integer facultyId,
        String careerId,
        List<SortOrder<AdminUserSortField>> sort,
        int page,
        int size) {

    public ListAdminUsersQuery {
        sort = sort == null ? List.of() : List.copyOf(sort);
    }

    public ListAdminUsersQuery(String query, Boolean active, String role, Integer facultyId, String careerId,
                               int page, int size) {
        this(query, active, role, facultyId, careerId, List.of(), page, size);
    }
}
