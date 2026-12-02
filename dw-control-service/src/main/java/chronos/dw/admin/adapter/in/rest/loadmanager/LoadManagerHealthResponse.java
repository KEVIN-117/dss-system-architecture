package chronos.dw.admin.adapter.in.rest.loadmanager;

import chronos.dw.admin.domain.model.LoadManagerHealth;
import chronos.dw.admin.domain.model.OlapCacheRefreshHealth;
import java.time.Instant;

/** Hop Server reachability, the Load Manager switches of this instance and the OLAP cache refresh status. */
public record LoadManagerHealthResponse(
        boolean hopOnline,
        String hopStatus,
        boolean monitoringEnabled,
        boolean schedulerEnabled,
        String operatingWindow,
        Instant checkedAt,
        OlapCacheRefresh olapCacheRefresh) {

    static LoadManagerHealthResponse from(LoadManagerHealth health) {
        return new LoadManagerHealthResponse(
                health.hopOnline(),
                health.hopStatus(),
                health.monitoringEnabled(),
                health.schedulerEnabled(),
                health.operatingWindow(),
                health.checkedAt(),
                OlapCacheRefresh.from(health.olapCacheRefresh()));
    }

    /** Automatic OLAP cache refresh after each publication; fields are null when disabled or never run. */
    public record OlapCacheRefresh(
            boolean enabled,
            String connection,
            Instant refreshedWatermark,
            Instant lastSuccessAt,
            Instant lastAttemptAt,
            String lastError) {

        static OlapCacheRefresh from(OlapCacheRefreshHealth health) {
            OlapCacheRefreshHealth value = health == null ? OlapCacheRefreshHealth.disabled() : health;
            return new OlapCacheRefresh(
                    value.enabled(),
                    value.connection(),
                    value.refreshedWatermark(),
                    value.lastSuccessAt(),
                    value.lastAttemptAt(),
                    value.lastError());
        }
    }
}
