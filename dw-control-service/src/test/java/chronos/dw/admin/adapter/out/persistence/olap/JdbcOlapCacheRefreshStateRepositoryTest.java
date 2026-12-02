package chronos.dw.admin.adapter.out.persistence.olap;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;

/** The functions live in PostgreSQL (migration 0080), so only the SQL contract is checked here. */
class JdbcOlapCacheRefreshStateRepositoryTest {

    private final JdbcTemplate jdbc = mock(JdbcTemplate.class);
    private final JdbcOlapCacheRefreshStateRepository repository = new JdbcOlapCacheRefreshStateRepository(jdbc);

    @Test
    @SuppressWarnings("unchecked")
    void claimReturnsEmptyWhenTheFunctionReturnsNoRow() {
        when(jdbc.query(anyString(), any(RowMapper.class), eq("uatf-dw"), eq(120)))
                .thenReturn(List.of());

        assertThat(repository.claim("uatf-dw", 120)).isEmpty();
    }

    @Test
    void completeMapsTheFunctionResult() {
        UUID token = UUID.randomUUID();
        when(jdbc.queryForObject(
                        eq("SELECT etl_control.complete_olap_cache_refresh("
                                + "?::varchar, ?::uuid, ?::timestamptz, ?::boolean, ?::integer, ?::text)"),
                        eq(Boolean.class),
                        any(Object[].class)))
                .thenReturn(false, true);

        Instant watermark = Instant.parse("2026-11-30T15:00:00Z");
        assertThat(repository.complete("uatf-dw", token, watermark, true, 200, null))
                .isFalse();
        assertThat(repository.complete("uatf-dw", token, watermark, false, 500, "x"))
                .isTrue();
    }
}
