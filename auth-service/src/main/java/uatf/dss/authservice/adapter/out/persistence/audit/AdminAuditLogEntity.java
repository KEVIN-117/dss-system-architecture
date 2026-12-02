package uatf.dss.authservice.adapter.out.persistence.audit;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;
import org.hibernate.annotations.Immutable;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.Instant;
import java.util.UUID;

/**
 * Read-only view of {@code admin_audit_log} (V7) for the listing and the export. Rows are written with JDBC by
 * {@link AdminAuditLogPersistenceAdapter}; {@link Immutable} keeps Hibernate from ever writing this table.
 */
@Entity
@Table(name = "admin_audit_log")
@Immutable
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class AdminAuditLogEntity {

    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @Column(name = "occurred_at", nullable = false)
    private Instant occurredAt;

    @Column(name = "actor_keycloak_id", length = 64)
    private String actorKeycloakId;

    @Column(name = "actor_username", length = 255)
    private String actorUsername;

    @Column(name = "action", nullable = false, length = 100)
    private String action;

    @Column(name = "target_type", nullable = false, length = 30)
    private String targetType;

    @Column(name = "target_id", length = 255)
    private String targetId;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "before_state")
    private String beforeState;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "after_state")
    private String afterState;

    @Column(name = "ip_address", length = 64)
    private String ipAddress;

    @Column(name = "outcome", nullable = false, length = 20)
    private String outcome;

    @Column(name = "failure_reason", length = 1000)
    private String failureReason;

    @Column(name = "completed_at")
    private Instant completedAt;
}
