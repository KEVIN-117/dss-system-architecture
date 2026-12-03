package uatf.dss.authservice.adapter.out.persistence.audit;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;
import uatf.dss.authservice.application.port.in.AdminAuditCursor;
import uatf.dss.authservice.application.port.in.ListAdminAuditQuery;
import uatf.dss.authservice.application.port.out.AdminAuditLogRepository;
import uatf.dss.authservice.domain.model.audit.AdminAuditEntry;
import uatf.dss.authservice.domain.model.audit.AuditActor;
import uatf.dss.authservice.domain.model.audit.AuditOutcome;
import uatf.dss.authservice.domain.model.audit.AuditTargetType;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * {@link AdminAuditLogRepository} on the {@code admin_audit_log} table (V7), with JSON snapshots in {@code jsonb}.
 * Reads (listing and keyset scan) go through Spring Data JPA; writes stay on JDBC so that their transaction
 * semantics (joined or REQUIRES_NEW) are untouched.
 */
@Repository
public class AdminAuditLogPersistenceAdapter implements AdminAuditLogRepository {

    private static final TypeReference<Map<String, Object>> JSON_OBJECT = new TypeReference<>() {
    };
    private static final String COLUMNS = "id, occurred_at, actor_keycloak_id, actor_username, action, target_type, "
            + "target_id, before_state, after_state, ip_address, outcome, failure_reason, completed_at";

    private final JdbcTemplate jdbcTemplate;
    private final SpringDataAdminAuditLogRepository springData;
    private final JsonMapper jsonMapper;

    public AdminAuditLogPersistenceAdapter(JdbcTemplate jdbcTemplate, SpringDataAdminAuditLogRepository springData,
                                           JsonMapper jsonMapper) {
        this.jdbcTemplate = jdbcTemplate;
        this.springData = springData;
        this.jsonMapper = jsonMapper;
    }

    @Override
    @Transactional(propagation = Propagation.REQUIRED)
    public void append(AdminAuditEntry entry) {
        insert(entry);
    }

    @Override
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void appendIndependently(AdminAuditEntry entry) {
        insert(entry);
    }

    @Override
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void completeIndependently(AdminAuditEntry entry) {
        int updated = jdbcTemplate.update("""
                        UPDATE admin_audit_log
                           SET outcome = ?, after_state = CAST(? AS jsonb), failure_reason = ?, completed_at = ?
                         WHERE id = ?""",
                entry.outcome().name(), json(entry.after()), entry.failureReason(), timestamp(entry.completedAt()),
                entry.id());
        if (updated == 0) {
            insert(entry);
        }
    }

    @Override
    @Transactional(readOnly = true)
    public Page<AdminAuditEntry> search(ListAdminAuditQuery query, Pageable pageable) {
        // Only page and size are taken from the caller: the order is fixed by the specification.
        return springData.findAll(AdminAuditSpecifications.page(query),
                PageRequest.of(pageable.getPageNumber(), pageable.getPageSize())).map(this::toEntry);
    }

    @Override
    @Transactional(readOnly = true)
    public List<AdminAuditEntry> scroll(ListAdminAuditQuery filters, AdminAuditCursor after, int limit) {
        List<AdminAuditLogEntity> rows = springData.findBy(AdminAuditSpecifications.scroll(filters, after),
                query -> query.limit(limit).all());
        return rows.stream().map(this::toEntry).toList();
    }

    private void insert(AdminAuditEntry entry) {
        jdbcTemplate.update("INSERT INTO admin_audit_log (" + COLUMNS + ") VALUES "
                        + "(?, ?, ?, ?, ?, ?, ?, CAST(? AS jsonb), CAST(? AS jsonb), ?, ?, ?, ?)",
                entry.id(), timestamp(entry.occurredAt()), entry.actor().keycloakId(), entry.actor().username(),
                entry.action(), entry.targetType().name(), entry.targetId(), json(entry.before()), json(entry.after()),
                entry.actor().ipAddress(), entry.outcome().name(), entry.failureReason(),
                timestamp(entry.completedAt()));
    }

    private AdminAuditEntry toEntry(AdminAuditLogEntity row) {
        return new AdminAuditEntry(
                row.getId(),
                row.getOccurredAt(),
                new AuditActor(row.getActorKeycloakId(), row.getActorUsername(), row.getIpAddress()),
                row.getAction(),
                AuditTargetType.valueOf(row.getTargetType()),
                row.getTargetId(),
                map(row.getBeforeState()),
                map(row.getAfterState()),
                AuditOutcome.valueOf(row.getOutcome()),
                row.getFailureReason(),
                row.getCompletedAt());
    }

    private String json(Map<String, Object> value) {
        return value == null ? null : jsonMapper.writeValueAsString(value);
    }

    private Map<String, Object> map(String json) {
        return json == null ? null : jsonMapper.readValue(json, JSON_OBJECT);
    }

    private static Timestamp timestamp(Instant instant) {
        return instant == null ? null : Timestamp.from(instant);
    }
}
