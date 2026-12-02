package chronos.dw.admin.application.service;

import chronos.dw.admin.application.port.in.RefreshOlapCacheUseCase;
import chronos.dw.admin.application.port.out.OlapCachePort;
import chronos.dw.admin.application.port.out.OlapCacheRefreshStatePort;
import chronos.dw.admin.configuration.OlapRefreshProperties;
import chronos.dw.admin.domain.model.OlapCacheRefreshClaim;
import chronos.dw.admin.domain.model.OlapRefreshResult;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

/**
 * Refreshes the olap-service connection once per new DW publication (LM-008). The publication watermark is
 * {@code max(ended_at)} of the successful executions; several publications between two rounds produce one refresh.
 * The watermark advances only when olap-service answers 2xx with a connection, so failures retry next round.
 */
@Service
@ConditionalOnProperty(prefix = "app.olap.refresh", name = "enabled", havingValue = "true")
public class RefreshOlapCacheService implements RefreshOlapCacheUseCase {

    private static final Logger LOG = LoggerFactory.getLogger(RefreshOlapCacheService.class);

    private final OlapCacheRefreshStatePort state;
    private final OlapCachePort olap;
    private final OlapRefreshProperties properties;

    public RefreshOlapCacheService(
            OlapCacheRefreshStatePort state, OlapCachePort olap, OlapRefreshProperties properties) {
        this.state = state;
        this.olap = olap;
        this.properties = properties;
    }

    @Override
    public Outcome refreshIfPublished() {
        String connection = properties.connection();
        Optional<OlapCacheRefreshClaim> claimed = state.claim(connection, properties.leaseSeconds());
        if (claimed.isEmpty()) {
            return Outcome.NOTHING_TO_REFRESH;
        }
        OlapCacheRefreshClaim claim = claimed.get();
        Instant started = Instant.now();

        OlapRefreshResult result;
        try {
            result = olap.refresh(connection);
        } catch (RuntimeException exception) {
            result = OlapRefreshResult.failure(null, describe(exception));
        }
        Duration elapsed = Duration.between(started, Instant.now());

        String error = result.succeeded() ? null : sanitize(result.error());
        boolean recorded = state.complete(
                connection, claim.claimToken(), claim.watermark(), result.succeeded(), result.httpStatus(), error);

        LOG.info(
                "OLAP cache refresh connection={} watermark={} outcome={} httpStatus={} durationMs={}",
                connection,
                claim.watermark(),
                result.succeeded() ? "SUCCESS" : "FAILURE",
                result.httpStatus(),
                elapsed.toMillis());
        if (!recorded) {
            LOG.warn(
                    "OLAP cache refresh of connection {} (watermark {}) lost its lease before completion; "
                            + "another instance will redo it",
                    connection,
                    claim.watermark());
            return Outcome.LEASE_LOST;
        }
        return result.succeeded() ? Outcome.REFRESHED : Outcome.FAILED;
    }

    private static String describe(RuntimeException exception) {
        String message = exception.getMessage();
        return exception.getClass().getSimpleName() + (message == null ? "" : ": " + message);
    }

    private static String sanitize(String error) {
        if (error == null || error.isBlank()) {
            return "OLAP refresh failed";
        }
        return EtlLogExcerpts.limit(EtlLogExcerpts.sanitize(error).trim());
    }
}
