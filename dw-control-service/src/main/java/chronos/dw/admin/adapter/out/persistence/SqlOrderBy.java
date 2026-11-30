package chronos.dw.admin.adapter.out.persistence;

import chronos.dw.admin.domain.model.SortField;
import chronos.dw.admin.domain.model.SortOrder;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.function.Function;

/**
 * Builds the {@code ORDER BY} of a listing from validated {@link SortOrder}s. Column names come only from the
 * allowlist enum through {@code columns}; no request text is ever concatenated into the SQL.
 */
public final class SqlOrderBy {

    private SqlOrderBy() {}

    /**
     * @param sort validated criteria; empty returns {@code defaultOrder} unchanged
     * @param columns SQL column(s) of each allowlisted field, most significant first (a field may expand to several)
     * @param nullableColumns columns that may be NULL: they get {@code NULLS LAST} in both directions
     * @param defaultOrder the exact clause used when no sort is requested (without the ORDER BY keyword)
     * @param tieBreaker unique id column appended last, in the direction of the first criterion
     */
    public static <F extends Enum<F> & SortField> String build(
            List<SortOrder<F>> sort,
            Function<F, List<String>> columns,
            Set<String> nullableColumns,
            String defaultOrder,
            String tieBreaker) {
        if (sort == null || sort.isEmpty()) {
            return defaultOrder;
        }
        List<String> terms = new ArrayList<>();
        Set<String> used = new LinkedHashSet<>();
        for (SortOrder<F> order : sort) {
            String direction = order.ascending() ? "ASC" : "DESC";
            for (String column : columns.apply(order.field())) {
                if (used.add(column)) {
                    terms.add(column + " " + direction + (nullableColumns.contains(column) ? " NULLS LAST" : ""));
                }
            }
        }
        if (used.add(tieBreaker)) {
            terms.add(tieBreaker + " " + (sort.get(0).ascending() ? "ASC" : "DESC"));
        }
        return String.join(", ", terms);
    }
}
