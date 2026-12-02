package uatf.dss.authservice.application.port.in;

import uatf.dss.authservice.domain.model.audit.AdminAuditEntry;

import java.util.List;

/** Keyset scan of the audit log, used by the CSV export: stable even if rows are inserted between batches. */
public interface ScrollAdminAuditUseCase {

    /**
     * Up to {@code limit} entries that follow {@code after} (the start when {@code null}) with the filters and order
     * of {@code query}; its {@code page} and {@code size} are ignored.
     */
    List<AdminAuditEntry> execute(ListAdminAuditQuery query, AdminAuditCursor after, int limit);
}
