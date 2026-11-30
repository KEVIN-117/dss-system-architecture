package chronos.dw.admin.adapter.out.persistence.closure;

import chronos.dw.admin.adapter.out.persistence.SqlOrderBy;
import chronos.dw.admin.application.model.ClosurePage;
import chronos.dw.admin.application.port.out.FindPendingClosurePort;
import chronos.dw.admin.application.port.out.LoadAcademicClosuresPort;
import chronos.dw.admin.application.port.out.ManageAcademicClosuresPort;
import chronos.dw.admin.application.port.out.QueryAcademicClosurePort;
import chronos.dw.admin.domain.model.AcademicClosureEventSortField;
import chronos.dw.admin.domain.model.AcademicClosureSearchCriteria;
import chronos.dw.admin.domain.model.AcademicClosureSortField;
import chronos.dw.admin.domain.model.AcademicPeriodClosure;
import chronos.dw.admin.domain.model.AcademicPeriodClosureEvent;
import chronos.dw.admin.domain.model.ClosureStatus;
import chronos.dw.admin.domain.model.SortOrder;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/** Read-only PostgreSQL adapter for the academic closure calendar. */
@Repository
public class JdbcAcademicClosureRepository
        implements LoadAcademicClosuresPort,
                QueryAcademicClosurePort,
                ManageAcademicClosuresPort,
                FindPendingClosurePort {

    private static final String SELECT_COLUMNS =
            """
            SELECT closure_id, gestion, periodo, status, effective_at, authorized_by_subject,
                   created_by_subject, closure_reason, version, processed_run_id, processed_at,
                   created_at, updated_at
            FROM etl_control.academic_period_closure
            """;

    private final JdbcTemplate jdbcTemplate;
    private final AcademicPeriodClosureRowMapper rowMapper = new AcademicPeriodClosureRowMapper();
    private final AcademicPeriodClosureEventRowMapper eventRowMapper = new AcademicPeriodClosureEventRowMapper();

    public JdbcAcademicClosureRepository(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    @Override
    @Transactional(readOnly = true)
    public ClosurePage<AcademicPeriodClosure> load(AcademicClosureSearchCriteria criteria, int page, int size) {
        List<Object> parameters = new ArrayList<>();
        String whereClause = whereClause(criteria, parameters);

        Long totalResult = jdbcTemplate.queryForObject(
                "SELECT count(*) FROM etl_control.academic_period_closure" + whereClause,
                Long.class,
                parameters.toArray());
        long totalElements = totalResult == null ? 0 : totalResult;

        List<Object> pageParameters = new ArrayList<>(parameters);
        pageParameters.add(size);
        pageParameters.add((long) page * size);
        List<AcademicPeriodClosure> items = jdbcTemplate.query(
                SELECT_COLUMNS + whereClause + " ORDER BY " + closureOrderBy(criteria.sort()) + " LIMIT ? OFFSET ?",
                rowMapper,
                pageParameters.toArray());

        long totalPages = totalElements / size + (totalElements % size == 0 ? 0 : 1);
        return new ClosurePage<>(items, page, size, totalElements, totalPages);
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<AcademicPeriodClosure> findOldestClosedPendingProcessing() {
        return jdbcTemplate
                .query(
                        SELECT_COLUMNS + " WHERE status = 'CERRADO' ORDER BY gestion, periodo, closure_id LIMIT 1",
                        rowMapper)
                .stream()
                .findFirst();
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<AcademicPeriodClosure> findById(long closureId) {
        return jdbcTemplate.query(SELECT_COLUMNS + " WHERE closure_id = ?", rowMapper, closureId).stream()
                .findFirst();
    }

    @Override
    public AcademicPeriodClosure create(int gestion, int periodo, String actorSubject, String reason) {
        return jdbcTemplate
                .query(
                        "SELECT * FROM etl_control.create_academic_period_closure("
                                + "?::smallint, ?::smallint, ?::varchar, ?::text)",
                        rowMapper,
                        gestion,
                        periodo,
                        actorSubject,
                        reason)
                .stream()
                .findFirst()
                .orElseThrow(() -> new IllegalStateException("Closure creation returned no record"));
    }

    @Override
    public AcademicPeriodClosure transition(
            long closureId, ClosureStatus target, String actorSubject, String reason, Instant effectiveAt) {
        OffsetDateTime effectiveAtValue =
                effectiveAt == null ? null : OffsetDateTime.ofInstant(effectiveAt, ZoneOffset.UTC);
        return jdbcTemplate
                .query(
                        "SELECT * FROM etl_control.request_academic_period_closure_transition("
                                + "?::bigint, ?::varchar, ?::varchar, ?::text, ?::timestamptz)",
                        rowMapper,
                        closureId,
                        target.name(),
                        actorSubject,
                        reason,
                        effectiveAtValue)
                .stream()
                .findFirst()
                .orElseThrow(() -> new IllegalStateException("Closure transition returned no record"));
    }

    @Override
    @Transactional(readOnly = true)
    public ClosurePage<AcademicPeriodClosureEvent> loadEvents(
            long closureId, List<SortOrder<AcademicClosureEventSortField>> sort, int page, int size) {
        Long totalResult = jdbcTemplate.queryForObject(
                "SELECT count(*) FROM etl_control.academic_period_closure_event WHERE closure_id = ?",
                Long.class,
                closureId);
        long totalElements = totalResult == null ? 0 : totalResult;
        List<AcademicPeriodClosureEvent> items = jdbcTemplate.query(
                "SELECT event_id, closure_id, from_status, to_status, actor_subject, reason, run_id, occurred_at"
                        + " FROM etl_control.academic_period_closure_event WHERE closure_id = ?"
                        + " ORDER BY " + eventOrderBy(sort) + " LIMIT ? OFFSET ?",
                eventRowMapper,
                closureId,
                size,
                (long) page * size);
        long totalPages = totalElements / size + (totalElements % size == 0 ? 0 : 1);
        return new ClosurePage<>(items, page, size, totalElements, totalPages);
    }

    private static final String DEFAULT_CLOSURE_ORDER = "gestion DESC, periodo DESC, closure_id DESC";
    private static final Set<String> NULLABLE_CLOSURE_COLUMNS = Set.of("effective_at");
    private static final String DEFAULT_EVENT_ORDER = "occurred_at DESC, event_id DESC";
    private static final Set<String> NULLABLE_EVENT_COLUMNS = Set.of("from_status");

    /**
     * ORDER BY of the closure calendar, assembled only from the allowlist. Default (no sort): newest period first.
     * Sorting by {@code gestion} keeps {@code periodo} as its secondary criterion in the same direction (a period is
     * the pair gestion/periodo); {@code effective_at} sorts NULLS LAST; {@code closure_id} is the final tie-breaker.
     */
    static String closureOrderBy(List<SortOrder<AcademicClosureSortField>> sort) {
        return SqlOrderBy.build(
                sort,
                field -> switch (field) {
                    case GESTION -> List.of("gestion", "periodo");
                    case PERIODO -> List.of("periodo");
                    case STATUS -> List.of("status");
                    case EFFECTIVE_AT -> List.of("effective_at");
                    case UPDATED_AT -> List.of("updated_at");
                },
                NULLABLE_CLOSURE_COLUMNS,
                DEFAULT_CLOSURE_ORDER,
                "closure_id");
    }

    /**
     * ORDER BY of the events of one closure, assembled only from the allowlist. Default: newest event first;
     * {@code from_status} (null for the first event) sorts NULLS LAST; {@code event_id} is the final tie-breaker.
     */
    static String eventOrderBy(List<SortOrder<AcademicClosureEventSortField>> sort) {
        return SqlOrderBy.build(
                sort,
                field -> List.of(
                        switch (field) {
                            case OCCURRED_AT -> "occurred_at";
                            case FROM_STATUS -> "from_status";
                            case TO_STATUS -> "to_status";
                            case ACTOR_SUBJECT -> "actor_subject";
                        }),
                NULLABLE_EVENT_COLUMNS,
                DEFAULT_EVENT_ORDER,
                "event_id");
    }

    private static String whereClause(AcademicClosureSearchCriteria criteria, List<Object> parameters) {
        StringBuilder where = new StringBuilder(" WHERE TRUE");
        if (criteria.gestion() != null) {
            where.append(" AND gestion = ?");
            parameters.add(criteria.gestion());
        }
        if (criteria.periodo() != null) {
            where.append(" AND periodo = ?");
            parameters.add(criteria.periodo());
        }
        if (criteria.status() != null) {
            where.append(" AND status = ?");
            parameters.add(criteria.status().name());
        }
        return where.toString();
    }
}
