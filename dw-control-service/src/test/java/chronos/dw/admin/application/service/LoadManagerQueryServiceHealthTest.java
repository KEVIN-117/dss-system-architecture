package chronos.dw.admin.application.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import chronos.dw.admin.application.port.out.HopExecutionPort;
import chronos.dw.admin.application.port.out.OlapCacheRefreshStatePort;
import chronos.dw.admin.configuration.EtlProperties;
import chronos.dw.admin.configuration.OlapRefreshProperties;
import chronos.dw.admin.domain.model.LoadManagerHealth;
import chronos.dw.admin.domain.model.OlapCacheRefreshState;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataAccessResourceFailureException;

class LoadManagerQueryServiceHealthTest {

    private static final Instant NOW = Instant.parse("2026-12-01T12:00:00Z");

    private final OlapCacheRefreshStatePort state = mock(OlapCacheRefreshStatePort.class);
    private final HopExecutionPort hop = mock(HopExecutionPort.class);

    private LoadManagerQueryService service(OlapRefreshProperties olap) {
        EtlProperties etl = new EtlProperties(null, null, null);
        return new LoadManagerQueryService(
                null,
                null,
                null,
                hop,
                new OperatingWindowPolicy(etl),
                etl,
                state,
                olap,
                Clock.fixed(NOW, ZoneOffset.UTC),
                new SimpleMeterRegistry());
    }

    private static OlapRefreshProperties enabled() {
        return new OlapRefreshProperties(
                true, "http://olap:8080", "uatf-dw", null, null, null, null, null, "http://kc/t", "c", "s");
    }

    @Test
    void healthIncludesTheRefreshStateWhenEnabled() {
        Instant watermark = Instant.parse("2026-11-30T15:00:00Z");
        when(hop.serverStatus()).thenReturn("Online");
        when(state.readState("uatf-dw"))
                .thenReturn(Optional.of(new OlapCacheRefreshState("uatf-dw", watermark, NOW, NOW, null)));

        LoadManagerHealth health = service(enabled()).health();

        assertThat(health.olapCacheRefresh().enabled()).isTrue();
        assertThat(health.olapCacheRefresh().connection()).isEqualTo("uatf-dw");
        assertThat(health.olapCacheRefresh().refreshedWatermark()).isEqualTo(watermark);
        assertThat(health.olapCacheRefresh().lastSuccessAt()).isEqualTo(NOW);
        assertThat(health.olapCacheRefresh().lastError()).isNull();
    }

    @Test
    void healthHasNullsWhenDisabled() {
        when(hop.serverStatus()).thenReturn("Online");

        LoadManagerHealth health = service(OlapRefreshProperties.disabled()).health();

        assertThat(health.olapCacheRefresh().enabled()).isFalse();
        assertThat(health.olapCacheRefresh().connection()).isNull();
        assertThat(health.olapCacheRefresh().refreshedWatermark()).isNull();
    }

    @Test
    void healthSurvivesAStateReadFailure() {
        when(hop.serverStatus()).thenReturn("Online");
        when(state.readState("uatf-dw")).thenThrow(new DataAccessResourceFailureException("db down"));

        LoadManagerHealth health = service(enabled()).health();

        assertThat(health.olapCacheRefresh().enabled()).isTrue();
        assertThat(health.olapCacheRefresh().lastAttemptAt()).isNull();
    }
}
