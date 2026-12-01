package uatf.dss.authservice.domain.model.audit;

/**
 * Result of an audited operation. {@code PENDING} is used for operations executed in Keycloak and for CSV exports:
 * the row is committed before the remote call (or before the first byte of the export is sent), so an interrupted
 * operation stays visible instead of disappearing, and an export never happens without a durable record.
 */
public enum AuditOutcome {
    PENDING,
    SUCCESS,
    FAILURE
}
