package chronos.dw.admin.adapter.out.persistence;

import java.util.ArrayList;
import java.util.List;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.support.PageableExecutionUtils;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;

/**
 * Reads one page of a JDBC listing: appends {@code ORDER BY ... LIMIT ? OFFSET ?} from the {@link Pageable} and builds
 * the {@link Page}. The count query only runs when the content alone cannot tell the total (see
 * {@link PageableExecutionUtils#getPage}).
 */
public final class SqlPagination {

    private SqlPagination() {}

    /**
     * @param selectSql the SELECT with its WHERE and no ORDER BY
     * @param orderBy the ORDER BY clause built by {@link SqlOrderBy} (without the keyword)
     * @param parameters bound values of {@code selectSql}; the same ones feed {@code countSql}
     * @param countSql the {@code SELECT count(*)} with the same WHERE
     */
    public static <T> Page<T> page(
            JdbcTemplate jdbcTemplate,
            String selectSql,
            String orderBy,
            List<Object> parameters,
            RowMapper<T> rowMapper,
            String countSql,
            Pageable pageable) {
        List<Object> pageParameters = new ArrayList<>(parameters);
        pageParameters.add(pageable.getPageSize());
        pageParameters.add(pageable.getOffset());
        List<T> content = jdbcTemplate.query(
                selectSql + " ORDER BY " + orderBy + " LIMIT ? OFFSET ?", rowMapper, pageParameters.toArray());
        return PageableExecutionUtils.getPage(content, pageable, () -> {
            Long total = jdbcTemplate.queryForObject(countSql, Long.class, parameters.toArray());
            return total == null ? 0 : total;
        });
    }
}
