package uatf.dss.authservice.application.port.in;

import java.util.List;

/** A page of any list. Same JSON shape as {@link AdminUserDirectoryPage} and {@link AdminAuditPage}. */
public record PagedResult<T>(
        List<T> content,
        int page,
        int size,
        long totalElements,
        int totalPages) {
}
