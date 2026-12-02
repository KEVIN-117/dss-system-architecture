package uatf.dss.authservice.adapter.out.persistence.audit;

import jakarta.persistence.criteria.CriteriaBuilder;
import jakarta.persistence.criteria.CriteriaQuery;
import jakarta.persistence.criteria.Order;
import jakarta.persistence.criteria.Predicate;
import jakarta.persistence.criteria.Root;
import org.hibernate.query.criteria.HibernateCriteriaBuilder;
import org.springframework.data.jpa.domain.Specification;
import uatf.dss.authservice.application.port.in.AdminAuditCursor;
import uatf.dss.authservice.application.port.in.AdminAuditSortField;
import uatf.dss.authservice.application.port.in.ListAdminAuditQuery;
import uatf.dss.authservice.application.port.in.SortOrder;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;

/**
 * Specifications of the audit listing. Each one applies the filters of a {@link ListAdminAuditQuery} and fixes the
 * ORDER BY itself, because Spring Data's {@code Sort.NullHandling} is not honoured when it builds Criteria orders:
 * the order is set here with explicit null precedence equal to PostgreSQL's default (ASC nulls last, DESC nulls
 * first). The order only ever comes from the {@link AdminAuditSortField} allowlist, then {@code id DESC}.
 */
final class AdminAuditSpecifications {

    private AdminAuditSpecifications() {
    }

    /** Filters plus order, for {@code findAll(spec, PageRequest.of(page, size))} with an unsorted pageable. */
    static Specification<AdminAuditLogEntity> page(ListAdminAuditQuery query) {
        return (root, criteriaQuery, builder) -> {
            applyOrder(query.effectiveSort(), root, criteriaQuery, builder);
            return builder.and(filters(query, root, builder).toArray(Predicate[]::new));
        };
    }

    /** Filters, keyset predicate after {@code cursor} (none: from the start) and order. */
    static Specification<AdminAuditLogEntity> scroll(ListAdminAuditQuery query, AdminAuditCursor cursor) {
        return (root, criteriaQuery, builder) -> {
            applyOrder(query.effectiveSort(), root, criteriaQuery, builder);
            List<Predicate> predicates = filters(query, root, builder);
            if (cursor != null) {
                predicates.add(AdminAuditKeyset.after(query.effectiveSort(), cursor, root, builder));
            }
            return builder.and(predicates.toArray(Predicate[]::new));
        };
    }

    static List<Predicate> filters(ListAdminAuditQuery query, Root<AdminAuditLogEntity> root, CriteriaBuilder cb) {
        List<Predicate> predicates = new ArrayList<>();
        if (hasText(query.actor())) {
            String actor = query.actor().trim();
            predicates.add(cb.or(cb.equal(root.get("actorKeycloakId"), actor), cb.equal(root.get("actorUsername"), actor)));
        }
        if (hasText(query.action())) {
            predicates.add(cb.equal(root.get("action"), query.action().trim()));
        }
        if (hasText(query.q())) {
            // Case-insensitive "contains"; the user's %, _ and ! are escaped with '!' and match literally.
            var pattern = cb.lower(cb.literal(containsPattern(query.q())));
            predicates.add(cb.or(
                    cb.like(cb.lower(root.<String>get("actorUsername")), pattern, '!'),
                    cb.like(cb.lower(root.<String>get("actorKeycloakId")), pattern, '!'),
                    cb.like(cb.lower(root.<String>get("action")), pattern, '!'),
                    cb.like(cb.lower(root.<String>get("targetId")), pattern, '!')));
        }
        if (!query.targetTypes().isEmpty()) {
            var types = new LinkedHashSet<String>();
            query.targetTypes().forEach(type -> types.add(type.name()));
            predicates.add(root.<String>get("targetType").in(types));
        }
        if (hasText(query.targetId())) {
            predicates.add(cb.equal(root.get("targetId"), query.targetId().trim()));
        }
        if (query.outcome() != null) {
            predicates.add(cb.equal(root.get("outcome"), query.outcome().name()));
        }
        if (query.from() != null) {
            predicates.add(cb.greaterThanOrEqualTo(root.get("occurredAt"), query.from()));
        }
        if (query.to() != null) {
            predicates.add(cb.lessThan(root.get("occurredAt"), query.to()));
        }
        return predicates;
    }

    static void applyOrder(List<SortOrder<AdminAuditSortField>> sort, Root<AdminAuditLogEntity> root,
                           CriteriaQuery<?> criteriaQuery, CriteriaBuilder builder) {
        // Spring Data runs the same specification for the COUNT query, where an ORDER BY is invalid.
        if (Long.class.equals(criteriaQuery.getResultType()) || long.class.equals(criteriaQuery.getResultType())) {
            return;
        }
        HibernateCriteriaBuilder hibernate = (HibernateCriteriaBuilder) builder;
        List<Order> orders = new ArrayList<>();
        for (SortOrder<AdminAuditSortField> order : sort) {
            var column = root.get(property(order.field()));
            orders.add(order.ascending() ? hibernate.asc(column, false) : hibernate.desc(column, true));
        }
        orders.add(hibernate.desc(root.get("id")));
        criteriaQuery.orderBy(orders);
    }

    /** Entity attribute behind each allowlisted sort field. */
    static String property(AdminAuditSortField field) {
        return switch (field) {
            case OCCURRED_AT -> "occurredAt";
            case ACTOR -> "actorUsername";
            case ACTION -> "action";
            case OUTCOME -> "outcome";
        };
    }

    private static String containsPattern(String text) {
        String escaped = text.trim().replace("!", "!!").replace("%", "!%").replace("_", "!_");
        return "%" + escaped + "%";
    }

    private static boolean hasText(String value) {
        return value != null && !value.isBlank();
    }
}
