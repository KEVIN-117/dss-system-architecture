package chronos.dw.admin.application.service;

import chronos.dw.admin.application.port.in.QueryLoadManagerUseCase;
import chronos.dw.admin.application.port.out.EtlLaunchPort;
import chronos.dw.admin.application.port.out.EtlProcessCatalogPort;
import chronos.dw.admin.application.port.out.HopExecutionPort;
import chronos.dw.admin.application.port.out.OlapCacheRefreshStatePort;
import chronos.dw.admin.application.port.out.QueryEtlLaunchesPort;
import chronos.dw.admin.configuration.EtlProperties;
import chronos.dw.admin.configuration.OlapRefreshProperties;
import chronos.dw.admin.domain.exception.EtlLaunchNotFoundException;
import chronos.dw.admin.domain.exception.HopUnavailableException;
import chronos.dw.admin.domain.model.EtlLaunch;
import chronos.dw.admin.domain.model.EtlLaunchSearchCriteria;
import chronos.dw.admin.domain.model.EtlProcess;
import chronos.dw.admin.domain.model.LoadManagerHealth;
import chronos.dw.admin.domain.model.OlapCacheRefreshHealth;
import io.micrometer.core.instrument.Gauge;
import io.micrometer.core.instrument.MeterRegistry;
import java.time.Clock;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;

/** Read side of the Load Manager. The health check also feeds the {@code etl.hop.up} gauge. */
@Service
public class LoadManagerQueryService implements QueryLoadManagerUseCase {

    private static final Logger LOG = LoggerFactory.getLogger(LoadManagerQueryService.class);

    static final int ACTIVE_LIMIT = 50;

    private final EtlProcessCatalogPort catalog;
    private final EtlLaunchPort launches;
    private final QueryEtlLaunchesPort launchQueries;
    private final HopExecutionPort hop;
    private final OperatingWindowPolicy operatingWindow;
    private final EtlProperties properties;
    private final OlapCacheRefreshStatePort olapRefreshState;
    private final OlapRefreshProperties olapRefresh;
    private final Clock clock;
    private final AtomicInteger hopUp = new AtomicInteger(0);

    public LoadManagerQueryService(
            EtlProcessCatalogPort catalog,
            EtlLaunchPort launches,
            QueryEtlLaunchesPort launchQueries,
            HopExecutionPort hop,
            OperatingWindowPolicy operatingWindow,
            EtlProperties properties,
            OlapCacheRefreshStatePort olapRefreshState,
            OlapRefreshProperties olapRefresh,
            Clock clock,
            MeterRegistry meterRegistry) {
        this.catalog = catalog;
        this.launches = launches;
        this.launchQueries = launchQueries;
        this.hop = hop;
        this.operatingWindow = operatingWindow;
        this.properties = properties;
        this.olapRefreshState = olapRefreshState;
        this.olapRefresh = olapRefresh;
        this.clock = clock;
        Gauge.builder("etl.hop.up", hopUp, AtomicInteger::get)
                .description("1 when the last Hop Server status check succeeded")
                .register(meterRegistry);
    }

    @Override
    public List<EtlProcess> processes() {
        return catalog.findAll();
    }

    @Override
    public Page<EtlLaunch> launches(EtlLaunchSearchCriteria criteria, Pageable pageable) {
        return launchQueries.find(criteria == null ? EtlLaunchSearchCriteria.none() : criteria, pageable);
    }

    @Override
    public EtlLaunch launch(UUID launchId) {
        return launches.findById(launchId).orElseThrow(() -> new EtlLaunchNotFoundException(launchId));
    }

    @Override
    public List<EtlLaunch> activeLaunches() {
        return launches.findActive(ACTIVE_LIMIT);
    }

    @Override
    public LoadManagerHealth health() {
        String hopStatus;
        try {
            hopStatus = hop.serverStatus();
        } catch (HopUnavailableException exception) {
            hopStatus = null;
        }
        boolean online = hopStatus != null
                && hopStatus.toLowerCase(java.util.Locale.ROOT).startsWith("online");
        hopUp.set(online ? 1 : 0);
        return new LoadManagerHealth(
                online,
                hopStatus,
                properties.monitoring().enabled(),
                properties.scheduler().enabled(),
                operatingWindow.describe(),
                clock.instant(),
                olapCacheRefresh());
    }

    private OlapCacheRefreshHealth olapCacheRefresh() {
        if (!olapRefresh.enabled()) {
            return OlapCacheRefreshHealth.disabled();
        }
        String connection = olapRefresh.connection();
        try {
            return olapRefreshState
                    .readState(connection)
                    .map(state -> new OlapCacheRefreshHealth(
                            true,
                            connection,
                            state.refreshedWatermark(),
                            state.lastSuccessAt(),
                            state.lastAttemptAt(),
                            state.lastError()))
                    .orElseGet(() -> new OlapCacheRefreshHealth(true, connection, null, null, null, null));
        } catch (DataAccessException exception) {
            LOG.warn("Could not read the OLAP cache refresh state: {}", exception.getMessage());
            return new OlapCacheRefreshHealth(true, connection, null, null, null, null);
        }
    }
}
