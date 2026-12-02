package chronos.dw.admin.domain.model;

import java.time.Instant;
import java.util.UUID;

/**
 * Lease on the OLAP cache refresh of one publication watermark.
 *
 * @param claimToken proves ownership when the refresh is completed
 * @param watermark newest successful ETL publication ({@code max(ended_at)}) this refresh covers
 * @param refreshedWatermark watermark of the last successful refresh, or {@code null} when none yet
 */
public record OlapCacheRefreshClaim(UUID claimToken, Instant watermark, Instant refreshedWatermark) {}
