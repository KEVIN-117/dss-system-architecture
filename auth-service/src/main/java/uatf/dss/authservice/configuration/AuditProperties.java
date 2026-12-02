package uatf.dss.authservice.configuration;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Administrative audit settings.
 *
 * @param maxPageSize largest {@code size} accepted by {@code GET /admin/iam/audit}; must match
 *                    {@code MAX_PAGE_SIZE} of the design-system and {@code AUDIT_LIST_POLICY.maxSize} of the BFF
 */
@ConfigurationProperties(prefix = "app.audit")
public record AuditProperties(Integer maxPageSize) {

    public static final int DEFAULT_MAX_PAGE_SIZE = 500;

    public AuditProperties {
        maxPageSize = maxPageSize == null ? DEFAULT_MAX_PAGE_SIZE : maxPageSize;
        if (maxPageSize < 1) {
            throw new IllegalArgumentException("app.audit.max-page-size must be at least 1");
        }
    }
}
