package uatf.dss.authservice.adapter.out.persistence.audit;

import jakarta.persistence.criteria.CriteriaBuilder;
import jakarta.persistence.criteria.Expression;
import jakarta.persistence.criteria.Path;
import jakarta.persistence.criteria.Predicate;
import jakarta.persistence.criteria.Root;
import uatf.dss.authservice.application.port.in.AdminAuditCursor;
import uatf.dss.authservice.application.port.in.AdminAuditSortField;
import uatf.dss.authservice.application.port.in.SortOrder;

import java.util.ArrayList;
import java.util.List;

/**
 * Keyset predicate "rows strictly after the cursor" for the order of the audit listing: the sort keys with their
 * direction, then {@code id DESC}. It is the lexicographic expansion
 * {@code (k1 after v1) OR (k1 = v1 AND k2 after v2) OR ...}, with NULL handled by hand because the actor is nullable
 * and PostgreSQL places NULLs last in ASC and first in DESC (the order applied by {@link AdminAuditSpecifications}).
 * Spring Data's own keyset scroll cannot be used: it does not support NULL sort values.
 */
final class AdminAuditKeyset {

    private AdminAuditKeyset() {
    }

    static Predicate after(List<SortOrder<AdminAuditSortField>> sort, AdminAuditCursor cursor,
                           Root<AdminAuditLogEntity> root, CriteriaBuilder cb) {
        List<Key> keys = new ArrayList<>();
        for (int i = 0; i < sort.size(); i++) {
            SortOrder<AdminAuditSortField> order = sort.get(i);
            keys.add(new Key(root.get(AdminAuditSpecifications.property(order.field())), order.ascending(),
                    order.field() == AdminAuditSortField.ACTOR, cursor.sortValues().get(i)));
        }
        keys.add(new Key(root.get("id"), false, false, cursor.id()));

        List<Predicate> alternatives = new ArrayList<>();
        List<Predicate> equalPrefix = new ArrayList<>();
        for (Key key : keys) {
            List<Predicate> branch = new ArrayList<>(equalPrefix);
            branch.add(key.isAfter(cb));
            alternatives.add(cb.and(branch.toArray(Predicate[]::new)));
            equalPrefix.add(key.isEqual(cb));
        }
        return cb.or(alternatives.toArray(Predicate[]::new));
    }

    private record Key(Path<?> path, boolean ascending, boolean nullable, Object value) {

        Predicate isEqual(CriteriaBuilder cb) {
            return value == null ? cb.isNull(path) : cb.equal(path, value);
        }

        @SuppressWarnings({"unchecked", "rawtypes"})
        Predicate isAfter(CriteriaBuilder cb) {
            if (value == null) {
                // ASC puts NULLs last: nothing follows them. DESC puts them first: every non-null value follows.
                return ascending ? cb.disjunction() : cb.isNotNull(path);
            }
            Expression<Comparable> column = (Expression<Comparable>) path;
            Comparable bound = (Comparable) value;
            if (!ascending) {
                return cb.lessThan(column, bound);
            }
            Predicate greater = cb.greaterThan(column, bound);
            return nullable ? cb.or(greater, cb.isNull(path)) : greater;
        }
    }
}
