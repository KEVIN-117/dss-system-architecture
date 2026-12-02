package chronos.dw.admin.application.service;

import static org.assertj.core.api.Assertions.assertThat;

import chronos.dw.admin.application.port.in.RefreshOlapCacheUseCase.Outcome;
import chronos.dw.admin.application.port.out.OlapCachePort;
import chronos.dw.admin.application.port.out.OlapCacheRefreshStatePort;
import chronos.dw.admin.configuration.OlapRefreshProperties;
import chronos.dw.admin.domain.model.OlapCacheRefreshClaim;
import chronos.dw.admin.domain.model.OlapCacheRefreshState;
import chronos.dw.admin.domain.model.OlapRefreshResult;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class RefreshOlapCacheServiceTest {

    private static final Instant WATERMARK = Instant.parse("2026-11-30T15:00:00Z");

    private final FakeState state = new FakeState();
    private final FakeOlap olap = new FakeOlap();
    private RefreshOlapCacheService service;

    @BeforeEach
    void setUp() {
        OlapRefreshProperties properties = new OlapRefreshProperties(
                true,
                "http://olap-service:8080",
                "uatf-dw",
                null,
                null,
                120,
                null,
                null,
                "http://keycloak:8080/token",
                "dw-control-olap-refresh",
                "s3cret");
        service = new RefreshOlapCacheService(state, olap, properties);
    }

    @Test
    void newWatermarkRefreshesAndCompletesWithSuccess() {
        state.claim = Optional.of(new OlapCacheRefreshClaim(UUID.randomUUID(), WATERMARK, null));
        olap.result = OlapRefreshResult.success(200);

        assertThat(service.refreshIfPublished()).isEqualTo(Outcome.REFRESHED);

        assertThat(olap.calls).containsExactly("uatf-dw");
        assertThat(state.leaseSeconds).isEqualTo(120);
        assertThat(state.completions).hasSize(1);
        Completion completion = state.completions.get(0);
        assertThat(completion.succeeded).isTrue();
        assertThat(completion.watermark).isEqualTo(WATERMARK);
        assertThat(completion.httpStatus).isEqualTo(200);
        assertThat(completion.error).isNull();
    }

    @Test
    void noClaimMeansNoHttpCall() {
        state.claim = Optional.empty();

        assertThat(service.refreshIfPublished()).isEqualTo(Outcome.NOTHING_TO_REFRESH);

        assertThat(olap.calls).isEmpty();
        assertThat(state.completions).isEmpty();
    }

    @Test
    void httpFailureIsRecordedAsFailureWithItsStatus() {
        state.claim = Optional.of(new OlapCacheRefreshClaim(UUID.randomUUID(), WATERMARK, null));
        olap.result = OlapRefreshResult.failure(500, "olap-service answered HTTP 500");

        assertThat(service.refreshIfPublished()).isEqualTo(Outcome.FAILED);

        Completion completion = state.completions.get(0);
        assertThat(completion.succeeded).isFalse();
        assertThat(completion.httpStatus).isEqualTo(500);
        assertThat(completion.error).contains("HTTP 500");
    }

    @Test
    void emptyConnectionListIsAFailureReportedByTheClient() {
        state.claim = Optional.of(new OlapCacheRefreshClaim(UUID.randomUUID(), WATERMARK, null));
        olap.result = OlapRefreshResult.failure(200, "olap-service answered an empty connection list");

        assertThat(service.refreshIfPublished()).isEqualTo(Outcome.FAILED);

        assertThat(state.completions.get(0).succeeded).isFalse();
    }

    @Test
    void clientExceptionIsRecordedAndNotThrown() {
        state.claim = Optional.of(new OlapCacheRefreshClaim(UUID.randomUUID(), WATERMARK, null));
        olap.failure = new IllegalStateException("boom password=hunter2");

        assertThat(service.refreshIfPublished()).isEqualTo(Outcome.FAILED);

        Completion completion = state.completions.get(0);
        assertThat(completion.succeeded).isFalse();
        assertThat(completion.httpStatus).isNull();
        assertThat(completion.error).contains("IllegalStateException").doesNotContain("hunter2");
    }

    @Test
    void lostLeaseIsReportedWithoutThrowing() {
        state.claim = Optional.of(new OlapCacheRefreshClaim(UUID.randomUUID(), WATERMARK, null));
        olap.result = OlapRefreshResult.success(200);
        state.completeResult = false;

        assertThat(service.refreshIfPublished()).isEqualTo(Outcome.LEASE_LOST);
    }

    private record Completion(
            String connection, UUID token, Instant watermark, boolean succeeded, Integer httpStatus, String error) {}

    private static final class FakeState implements OlapCacheRefreshStatePort {
        Optional<OlapCacheRefreshClaim> claim = Optional.empty();
        boolean completeResult = true;
        int leaseSeconds;
        final List<Completion> completions = new ArrayList<>();

        @Override
        public Optional<OlapCacheRefreshClaim> claim(String connectionName, int leaseSeconds) {
            this.leaseSeconds = leaseSeconds;
            return claim;
        }

        @Override
        public boolean complete(
                String connectionName,
                UUID claimToken,
                Instant watermark,
                boolean succeeded,
                Integer httpStatus,
                String error) {
            completions.add(new Completion(connectionName, claimToken, watermark, succeeded, httpStatus, error));
            return completeResult;
        }

        @Override
        public Optional<OlapCacheRefreshState> readState(String connectionName) {
            return Optional.empty();
        }
    }

    private static final class FakeOlap implements OlapCachePort {
        OlapRefreshResult result = OlapRefreshResult.success(200);
        RuntimeException failure;
        final List<String> calls = new ArrayList<>();

        @Override
        public OlapRefreshResult refresh(String connectionName) {
            calls.add(connectionName);
            if (failure != null) {
                throw failure;
            }
            return result;
        }
    }
}
