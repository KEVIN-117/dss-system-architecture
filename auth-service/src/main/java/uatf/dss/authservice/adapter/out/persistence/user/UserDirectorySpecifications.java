package uatf.dss.authservice.adapter.out.persistence.user;

import jakarta.persistence.criteria.CriteriaBuilder;
import jakarta.persistence.criteria.CriteriaQuery;
import jakarta.persistence.criteria.JoinType;
import jakarta.persistence.criteria.Order;
import jakarta.persistence.criteria.Predicate;
import jakarta.persistence.criteria.Root;
import org.hibernate.query.criteria.HibernateCriteriaBuilder;
import org.springframework.data.jpa.domain.Specification;
import uatf.dss.authservice.adapter.out.persistence.KeysetPredicate;
import uatf.dss.authservice.adapter.out.persistence.LikePatterns;
import uatf.dss.authservice.application.port.in.AdminUserCursor;
import uatf.dss.authservice.application.port.in.AdminUserSortField;
import uatf.dss.authservice.application.port.in.SortOrder;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Specification of the administrative user directory: the filters, the ORDER BY and, for the CSV export, the keyset
 * predicate after a cursor. The order is fixed here with explicit null precedence equal to PostgreSQL's default (ASC
 * nulls last, DESC nulls first) because Spring Data's {@code Sort.NullHandling} is not honoured when it builds Criteria
 * orders. It only ever comes from the {@link AdminUserSortField} allowlist, then {@code id} ascending.
 */
final class UserDirectorySpecifications {

    private UserDirectorySpecifications() {
    }

    /**
     * @param sort  the effective sort (never empty)
     * @param after the keyset cursor, or {@code null} for a plain (paged) listing and for the first batch
     */
    static Specification<UserEntity> directory(String query, Boolean active, String role, Integer facultyId,
                                               String careerId, List<SortOrder<AdminUserSortField>> sort,
                                               AdminUserCursor after) {
        return (root, criteriaQuery, builder) -> {
            // Users deleted in Keycloak (IAM-010) are kept anonymized for audit references, never listed.
            List<Predicate> predicates = new ArrayList<>();
            predicates.add(builder.isNull(root.get("deletedAt")));
            if (query != null && !query.isBlank()) {
                // Case-insensitive "contains"; the user's %, _ and ! are escaped with '!' and match literally.
                var pattern = builder.lower(builder.literal(LikePatterns.contains(query)));
                predicates.add(builder.or(
                        builder.like(builder.lower(root.<String>get("username")), pattern, LikePatterns.ESCAPE),
                        builder.like(builder.lower(root.<String>get("email")), pattern, LikePatterns.ESCAPE),
                        builder.like(builder.lower(root.<String>get("firstName")), pattern, LikePatterns.ESCAPE),
                        builder.like(builder.lower(root.<String>get("lastName")), pattern, LikePatterns.ESCAPE)));
            }
            if (active != null) {
                predicates.add(builder.equal(root.get("active"), active));
            }
            if (role != null && !role.isBlank()) {
                var roles = root.join("roles", JoinType.INNER);
                criteriaQuery.distinct(true);
                predicates.add(builder.equal(builder.upper(roles.<String>get("name")),
                        role.trim().toUpperCase(Locale.ROOT)));
            }
            if (facultyId != null || (careerId != null && !careerId.isBlank())) {
                var contexts = root.join("academicContexts", JoinType.INNER);
                criteriaQuery.distinct(true);
                if (facultyId != null) {
                    predicates.add(builder.equal(contexts.get("facultyId"), facultyId));
                }
                if (careerId != null && !careerId.isBlank()) {
                    predicates.add(builder.equal(builder.trim(contexts.<String>get("careerId")), careerId.trim()));
                }
            }
            if (after != null) {
                predicates.add(KeysetPredicate.after(keys(sort, after, root), builder));
            }
            applyOrder(sort, root, criteriaQuery, builder);
            return builder.and(predicates.toArray(Predicate[]::new));
        };
    }

    private static void applyOrder(List<SortOrder<AdminUserSortField>> sort, Root<UserEntity> root,
                                   CriteriaQuery<?> criteriaQuery, CriteriaBuilder builder) {
        // Spring Data runs the same specification for the COUNT query, where an ORDER BY is invalid.
        if (Long.class.equals(criteriaQuery.getResultType()) || long.class.equals(criteriaQuery.getResultType())) {
            return;
        }
        HibernateCriteriaBuilder hibernate = (HibernateCriteriaBuilder) builder;
        List<Order> orders = new ArrayList<>();
        for (SortOrder<AdminUserSortField> order : sort) {
            for (String property : properties(order.field())) {
                var column = root.get(property);
                orders.add(order.ascending() ? hibernate.asc(column, false) : hibernate.desc(column, true));
            }
        }
        orders.add(hibernate.asc(root.get("id")));
        criteriaQuery.orderBy(orders);
    }

    private static List<KeysetPredicate.Key> keys(List<SortOrder<AdminUserSortField>> sort, AdminUserCursor cursor,
                                                  Root<UserEntity> root) {
        List<KeysetPredicate.Key> keys = new ArrayList<>();
        int position = 0;
        for (SortOrder<AdminUserSortField> order : sort) {
            for (String property : properties(order.field())) {
                keys.add(new KeysetPredicate.Key(root.get(property), order.ascending(), isNullable(property),
                        cursor.sortValues().get(position++)));
            }
        }
        keys.add(new KeysetPredicate.Key(root.get("id"), true, false, cursor.id()));
        return keys;
    }

    /** Entity attributes behind each allowlisted sort field, in order of precedence; all take the same direction. */
    static List<String> properties(AdminUserSortField field) {
        return switch (field) {
            case USERNAME -> List.of("username");
            case NAME -> List.of("lastName", "firstName");
            case EMAIL -> List.of("email");
            case ACTIVE -> List.of("active");
        };
    }

    private static boolean isNullable(String property) {
        return property.equals("lastName") || property.equals("firstName");
    }
}
