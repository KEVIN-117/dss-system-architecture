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

    public ListAdminAuditService(AdminAuditLogRepository repository) {
        this.repository = repository;
    }

    @Override
    public AdminAuditPage execute(ListAdminAuditQuery query) {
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
