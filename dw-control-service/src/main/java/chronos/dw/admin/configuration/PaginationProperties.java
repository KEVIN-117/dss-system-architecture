package chronos.dw.admin.configuration;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.ConstructorBinding;

/**
 * Paging limits of the listing endpoints ({@code app.pagination.*}, LM-009).
 *
 * @param maxPageSize largest {@code size} a listing accepts; a bigger one answers 400. 500 when unset.
 */
@ConfigurationProperties(prefix = "app.pagination")
public record PaginationProperties(Integer maxPageSize) {

    public static final int DEFAULT_MAX_PAGE_SIZE = 500;

    @ConstructorBinding
    public PaginationProperties {
        maxPageSize = maxPageSize == null ? DEFAULT_MAX_PAGE_SIZE : maxPageSize;
        if (maxPageSize < 1) {
            throw new IllegalArgumentException(
                    "app.pagination.max-page-size (APP_PAGINATION_MAX_PAGE_SIZE) must be at least 1");
        }
    }
}
