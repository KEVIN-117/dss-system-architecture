package uatf.dss.authservice.application.port.out;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import uatf.dss.authservice.application.port.in.AdminAuditCursor;
import uatf.dss.authservice.application.port.in.ListAdminAuditQuery;
import uatf.dss.authservice.domain.model.audit.AdminAuditEntry;

import java.util.List;

/**
 * Stores the administrative audit log. The two write modes make the audit trail survive failures:
 * <ul>
 *     <li>{@link #append} joins the caller's transaction, so a successful local change and its audit row commit
 *     or roll back together.</li>
 *     <li>{@link #appendIndependently} and {@link #completeIndependently} commit in their own transaction, so the
 *     row survives a rollback of the caller (failed operations, operations executed in Keycloak).</li>
 * </ul>
 */
public interface AdminAuditLogRepository {

    void append(AdminAuditEntry entry);

    void appendIndependently(AdminAuditEntry entry);

    /** Overwrites outcome, after-state, failure reason and completion time of an existing entry. */
    void completeIndependently(AdminAuditEntry entry);

    /** The order comes from {@code query}; the {@code Sort} of {@code pageable} is ignored. */
    Page<AdminAuditEntry> search(ListAdminAuditQuery query, Pageable pageable);

    /**
     * Keyset scan: up to {@code limit} entries after {@code after} (the start when {@code null}), with the filters
     * and order of {@code filters}.
     */
    List<AdminAuditEntry> scroll(ListAdminAuditQuery filters, AdminAuditCursor after, int limit);
}
