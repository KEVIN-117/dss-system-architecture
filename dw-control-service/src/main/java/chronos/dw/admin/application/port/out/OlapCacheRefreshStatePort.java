package chronos.dw.admin.application.port.out;

import chronos.dw.admin.domain.model.OlapCacheRefreshClaim;
import chronos.dw.admin.domain.model.OlapCacheRefreshState;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

/** Persisted OLAP cache refresh progress in etl_control (claim/lease like the schedules). */
public interface OlapCacheRefreshStatePort {

    /**
     * Claims the refresh of the newest publication watermark.
     *
     * @return empty when nothing new was published or another instance holds the lease
     */
    Optional<OlapCacheRefreshClaim> claim(String connectionName, int leaseSeconds);

    /**
     * Records the attempt; the refreshed watermark advances only on success.
     *
     * @return {@code false} when the lease was lost
     */
    boolean complete(
            String connectionName,
            UUID claimToken,
            Instant watermark,
            boolean succeeded,
            Integer httpStatus,
            String error);

    Optional<OlapCacheRefreshState> readState(String connectionName);
}
