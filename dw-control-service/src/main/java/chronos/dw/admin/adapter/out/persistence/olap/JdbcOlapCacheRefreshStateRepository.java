package chronos.dw.admin.adapter.out.persistence.olap;

import chronos.dw.admin.application.port.out.OlapCacheRefreshStatePort;
import chronos.dw.admin.domain.model.OlapCacheRefreshClaim;
import chronos.dw.admin.domain.model.OlapCacheRefreshState;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/**
 * Adapter for the OLAP cache refresh progress in etl_control (migration 0080). The claim and the completion go
 * through the audited functions, with the same lease style as {@code claim_due_etl_schedules}.
 */
@Repository
public class JdbcOlapCacheRefreshStateRepository implements OlapCacheRefreshStatePort {

    private final JdbcTemplate jdbcTemplate;

    public JdbcOlapCacheRefreshStateRepository(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    @Override
    public Optional<OlapCacheRefreshClaim> claim(String connectionName, int leaseSeconds) {
        return jdbcTemplate
                .query(
                        "SELECT claim_token, watermark, refreshed_watermark"
                                + " FROM etl_control.claim_olap_cache_refresh(?::varchar, ?::integer)",
                        (rs, row) -> new OlapCacheRefreshClaim(
                                rs.getObject("claim_token", UUID.class),
                                instant(rs, "watermark"),
                                instant(rs, "refreshed_watermark")),
                        connectionName,
                        leaseSeconds)
                .stream()
                .findFirst();
    }

    @Override
    public boolean complete(
            String connectionName,
            UUID claimToken,
            Instant watermark,
            boolean succeeded,
            Integer httpStatus,
            String error) {
        Boolean completed = jdbcTemplate.queryForObject(
                "SELECT etl_control.complete_olap_cache_refresh("
                        + "?::varchar, ?::uuid, ?::timestamptz, ?::boolean, ?::integer, ?::text)",
                Boolean.class,
                connectionName,
                claimToken,
                OffsetDateTime.ofInstant(watermark, ZoneOffset.UTC),
                succeeded,
                httpStatus,
                error);
        return Boolean.TRUE.equals(completed);
    }

    @Override
    public Optional<OlapCacheRefreshState> readState(String connectionName) {
        return jdbcTemplate
                .query(
                        "SELECT connection_name, refreshed_watermark, last_success_at, last_attempt_at, last_error"
                                + " FROM etl_control.olap_cache_refresh_state WHERE connection_name = ?",
                        (rs, row) -> new OlapCacheRefreshState(
                                rs.getString("connection_name"),
                                instant(rs, "refreshed_watermark"),
                                instant(rs, "last_success_at"),
                                instant(rs, "last_attempt_at"),
                                rs.getString("last_error")),
                        connectionName)
                .stream()
                .findFirst();
    }

    private static Instant instant(ResultSet resultSet, String column) throws SQLException {
        Timestamp timestamp = resultSet.getTimestamp(column);
        return timestamp == null ? null : timestamp.toInstant();
    }
}
