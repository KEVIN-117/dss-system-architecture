package uatf.dss.authservice.application.service;

import uatf.dss.authservice.application.port.in.AdminAuditCursor;
import uatf.dss.authservice.application.port.in.AdminAuditPage;
import uatf.dss.authservice.application.port.in.ListAdminAuditQuery;
import uatf.dss.authservice.application.port.in.ListAdminAuditUseCase;
import uatf.dss.authservice.application.port.in.ScrollAdminAuditUseCase;
import uatf.dss.authservice.application.port.out.AdminAuditLogRepository;
import uatf.dss.authservice.domain.exception.validation.ValidationException;
import uatf.dss.authservice.domain.model.audit.AdminAuditEntry;

import java.util.List;

public class ListAdminAuditService implements ListAdminAuditUseCase, ScrollAdminAuditUseCase {

    private final AdminAuditLogRepository repository;
    private final int maxPageSize;

    /**
     * @param maxPageSize largest page size the listing accepts; must match {@code MAX_PAGE_SIZE} of the
     *                    design-system and {@code AUDIT_LIST_POLICY.maxSize} of the BFF
     */
    public ListAdminAuditService(AdminAuditLogRepository repository, int maxPageSize) {
        if (maxPageSize < 1) {
            throw new IllegalArgumentException("maxPageSize must be at least 1");
        }
        this.repository = repository;
        this.maxPageSize = maxPageSize;
    }

    @Override
    public AdminAuditPage execute(ListAdminAuditQuery query) {
        if (query.size() > maxPageSize) {
            throw new ValidationException("El tamaño de página debe estar entre 1 y " + maxPageSize + ".");
        }
        if ((long) query.page() * query.size() > Integer.MAX_VALUE) {
            throw new ValidationException("La página solicitada está fuera de rango.");
        }
        validateRange(query);
        return repository.search(query);
    }

    @Override
    public List<AdminAuditEntry> execute(ListAdminAuditQuery query, AdminAuditCursor after, int limit) {
        validateRange(query);
        return repository.scroll(query, after, limit);
    }

    private static void validateRange(ListAdminAuditQuery query) {
        if (query.from() != null && query.to() != null && !query.from().isBefore(query.to())) {
            throw new ValidationException("El inicio del rango de fechas debe ser anterior al final.");
        }
    }
}
