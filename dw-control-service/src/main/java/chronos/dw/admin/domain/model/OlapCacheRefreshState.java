package chronos.dw.admin.domain.model;

import java.time.Instant;

/** Persisted progress of the OLAP cache refresh of one connection. */
public record OlapCacheRefreshState(
        String connectionName,
        Instant refreshedWatermark,
        Instant lastSuccessAt,
        Instant lastAttemptAt,
        String lastError) {}
