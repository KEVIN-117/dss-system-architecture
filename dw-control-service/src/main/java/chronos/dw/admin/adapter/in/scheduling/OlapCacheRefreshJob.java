package chronos.dw.admin.adapter.in.scheduling;

import chronos.dw.admin.application.port.in.RefreshOlapCacheUseCase;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Periodic OLAP cache refresh after DW publications (LM-008). Safe with several instances (claim/lease). */
@Component
@ConditionalOnProperty(prefix = "app.olap.refresh", name = "enabled", havingValue = "true")
public class OlapCacheRefreshJob {

    private static final Logger LOG = LoggerFactory.getLogger(OlapCacheRefreshJob.class);

    private final RefreshOlapCacheUseCase refresh;

    public OlapCacheRefreshJob(RefreshOlapCacheUseCase refresh) {
        this.refresh = refresh;
    }

    @Scheduled(
            initialDelayString = "${app.olap.refresh.interval-ms:60000}",
            fixedDelayString = "${app.olap.refresh.interval-ms:60000}")
    public void refreshOlapCache() {
        try {
            refresh.refreshIfPublished();
        } catch (RuntimeException exception) {
            LOG.warn("OLAP cache refresh round failed: {}", exception.getMessage());
        }
    }
}
