package chronos.dw.admin.adapter.out.persistence.launch;

import static org.assertj.core.api.Assertions.assertThat;

import chronos.dw.admin.domain.model.EtlLaunchSearchCriteria;
import chronos.dw.admin.domain.model.EtlLaunchStatus;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;

class JdbcEtlLaunchRepositoryWhereTest {

    private static final Instant FROM = Instant.parse("2026-01-01T04:00:00Z");
    private static final Instant TO = Instant.parse("2026-01-02T04:00:00Z");

    @Test
    void noCriteriaAddsNoCondition() {
        List<Object> parameters = new ArrayList<>();

        assertThat(JdbcEtlLaunchRepository.whereClause(EtlLaunchSearchCriteria.none(), parameters))
                .isEqualTo(" WHERE TRUE");
        assertThat(parameters).isEmpty();
    }

    @Test
    void dateRangeIsInclusiveOnFromAndExclusiveOnToAndBound() {
        List<Object> parameters = new ArrayList<>();
        var criteria = new EtlLaunchSearchCriteria(null, null, null, null, FROM, TO, List.of());

        String where = JdbcEtlLaunchRepository.whereClause(criteria, parameters);

        assertThat(where).isEqualTo(" WHERE TRUE AND requested_at >= ? AND requested_at < ?");
        assertThat(parameters).containsExactly(Timestamp.from(FROM), Timestamp.from(TO));
    }

    @Test
    void singleBoundsAreIndependent() {
        List<Object> parameters = new ArrayList<>();
        var onlyFrom = new EtlLaunchSearchCriteria(null, null, null, null, FROM, null, List.of());
        var onlyTo = new EtlLaunchSearchCriteria(null, null, null, null, null, TO, List.of());

        assertThat(JdbcEtlLaunchRepository.whereClause(onlyFrom, parameters))
                .isEqualTo(" WHERE TRUE AND requested_at >= ?");
        parameters.clear();
        assertThat(JdbcEtlLaunchRepository.whereClause(onlyTo, parameters))
                .isEqualTo(" WHERE TRUE AND requested_at < ?");
    }

    @Test
    void dateRangeCombinesWithTheOtherFiltersWithAnd() {
        List<Object> parameters = new ArrayList<>();
        var criteria =
                new EtlLaunchSearchCriteria("CATALOG_SYNC", EtlLaunchStatus.SUCCEEDED, null, null, FROM, TO, null);

        String where = JdbcEtlLaunchRepository.whereClause(criteria, parameters);

        assertThat(where)
                .isEqualTo(" WHERE TRUE AND process_code = ? AND status = ?"
                        + " AND requested_at >= ? AND requested_at < ?");
        assertThat(parameters).hasSize(4);
    }
}
