package uatf.dss.authservice.adapter.in.web;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Paging limits of the listing endpoints ({@code app.pagination.*}, IAM-029).
 *
 * @param maxPageSize largest {@code size} a listing accepts; a bigger one answers 400. 500 when unset. Keep it equal
 *                    to {@code MAX_PAGE_SIZE} of the design-system and the {@code maxSize} of the BFF policies.
 */
@ConfigurationProperties(prefix = "app.pagination")
public record PaginationProperties(Integer maxPageSize) {

    public static final int DEFAULT_MAX_PAGE_SIZE = 500;

    public PaginationProperties {
        maxPageSize = maxPageSize == null ? DEFAULT_MAX_PAGE_SIZE : maxPageSize;
        if (maxPageSize < 1) {
            throw new IllegalArgumentException(
                    "app.pagination.max-page-size (APP_PAGINATION_MAX_PAGE_SIZE) must be at least 1");
        }
    }
}
