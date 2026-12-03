package uatf.dss.authservice.application.port.in;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;

public interface ListAdminUsersUseCase {
    /** The order comes from {@code query}; the {@code Sort} of {@code pageable} is ignored. */
    Page<AdminUserDirectoryEntry> execute(ListAdminUsersQuery query, Pageable pageable);
}
