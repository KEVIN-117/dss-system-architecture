package uatf.dss.authservice.application.port.in;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import uatf.dss.authservice.domain.model.audit.AdminAuditEntry;

public interface ListAdminAuditUseCase {
    /** The order comes from {@code query}; the {@code Sort} of {@code pageable} is ignored. */
    Page<AdminAuditEntry> execute(ListAdminAuditQuery query, Pageable pageable);
}
