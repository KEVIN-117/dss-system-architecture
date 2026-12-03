package uatf.dss.authservice.adapter.out.persistence;

import jakarta.persistence.criteria.CriteriaBuilder;
import jakarta.persistence.criteria.Expression;
import jakarta.persistence.criteria.Path;
import jakarta.persistence.criteria.Predicate;

import org.jspecify.annotations.Nullable;

import java.util.ArrayList;
import java.util.List;

/**
 * Keyset predicate "rows strictly after the cursor" for a fixed order: the lexicographic expansion
 * {@code (k1 after v1) OR (k1 = v1 AND k2 after v2) OR ...}, with NULL handled by hand because PostgreSQL places
 * NULLs last in ASC and first in DESC (the order the specifications apply explicitly). Spring Data's own keyset scroll
 * cannot be used: it does not support NULL sort values.
 */
public final class KeysetPredicate {

    private KeysetPredicate() {
    }

    /**
     * One sort key: its column, direction, whether the column may hold NULL, and the value of the last delivered row.
     * The last key of a list must be unique (the row id), so that the order is total.
     */
    public record Key(Path<?> path, boolean ascending, boolean nullable, @Nullable Object value) {

        Predicate isEqual(CriteriaBuilder cb) {
            return value == null ? cb.isNull(path) : cb.equal(path, value);
        }

        @SuppressWarnings({"unchecked", "rawtypes"})
        Predicate isAfter(CriteriaBuilder cb) {
            if (value == null) {
                // ASC puts NULLs last: nothing follows them. DESC puts them first: every non-null value follows.
                return ascending ? cb.disjunction() : cb.isNotNull(path);
            }
            if (value instanceof Boolean flag) {
                // false < true. Compared by equality: it does not rely on the provider ordering booleans.
                return ascending == flag ? cb.disjunction() : cb.equal(path, !flag);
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

    public static Predicate after(List<Key> keys, CriteriaBuilder cb) {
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
}
