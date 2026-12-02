package uatf.dss.authservice.adapter.out.persistence.audit;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;

import java.util.UUID;

public interface SpringDataAdminAuditLogRepository
        extends JpaRepository<AdminAuditLogEntity, UUID>, JpaSpecificationExecutor<AdminAuditLogEntity> {
}
