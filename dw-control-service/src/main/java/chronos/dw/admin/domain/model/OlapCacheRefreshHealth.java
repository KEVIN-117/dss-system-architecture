package chronos.dw.admin.domain.model;

import java.time.Instant;

/**
 * OLAP cache refresh status for the Load Manager health. Everything but {@code enabled} is {@code null} when the
 * refresh is disabled or has never run.
 */
public record OlapCacheRefreshHealth(
        boolean enabled,
        String connection,
        Instant refreshedWatermark,
        Instant lastSuccessAt,
        Instant lastAttemptAt,
        String lastError) {

    public static OlapCacheRefreshHealth disabled() {
        return new OlapCacheRefreshHealth(false, null, null, null, null, null);
    }
}
