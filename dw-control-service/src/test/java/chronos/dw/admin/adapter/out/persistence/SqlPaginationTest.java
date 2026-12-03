package chronos.dw.admin.adapter.out.persistence;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.IntStream;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/** Shared LIMIT/OFFSET + count policy of the paginated listings (LM-009). */
class SqlPaginationTest {

    private static final String SELECT = "SELECT item_id, grp FROM pagination_item WHERE grp = ?";
    private static final String COUNT = "SELECT count(*) FROM pagination_item WHERE grp = ?";
    private static final String ORDER = "item_id ASC";
    private static final RowMapper<Integer> ID = (resultSet, row) -> resultSet.getInt("item_id");

    private final AtomicInteger countQueries = new AtomicInteger();
    private JdbcTemplate jdbcTemplate;

    @BeforeEach
    void createTable() {
        var dataSource = new DriverManagerDataSource(
                "jdbc:h2:mem:sql-pagination-" + System.nanoTime() + ";MODE=PostgreSQL;DB_CLOSE_DELAY=-1", "sa", "");
        jdbcTemplate = new JdbcTemplate(dataSource) {
            @Override
            public <T> T queryForObject(String sql, Class<T> requiredType, Object... args) {
                countQueries.incrementAndGet();
                return super.queryForObject(sql, requiredType, args);
            }
        };
        jdbcTemplate.execute("CREATE TABLE pagination_item (item_id INT PRIMARY KEY, grp INT NOT NULL)");
    }

    @AfterEach
    void dropTable() {
        jdbcTemplate.execute("DROP TABLE pagination_item");
    }

    private void insert(int rows) {
        IntStream.rangeClosed(1, rows)
                .forEach(id -> jdbcTemplate.update("INSERT INTO pagination_item VALUES (?, 1)", id));
    }

    private Page<Integer> page(int page, int size) {
        return SqlPagination.page(jdbcTemplate, SELECT, ORDER, List.of(1), ID, COUNT, PageRequest.of(page, size));
    }

    @Test
    void readsTheRequestedWindowUsingLimitAndOffset() {
        insert(25);

        Page<Integer> result = page(1, 10);

        assertThat(result.getContent()).containsExactly(11, 12, 13, 14, 15, 16, 17, 18, 19, 20);
        assertThat(result.getNumber()).isEqualTo(1);
        assertThat(result.getSize()).isEqualTo(10);
    }

    @Test
    void usesALongOffsetForVeryDeepPages() {
        insert(25);

        Page<Integer> result = page(300_000_000, 10);

        assertThat(result.getContent()).isEmpty();
        assertThat(countQueries).hasValue(1);
        assertThat(result.getTotalElements()).isEqualTo(25);
    }

    @Test
    void skipsTheCountOnAnIncompleteFirstPage() {
        insert(25);

        Page<Integer> result = page(0, 50);

        assertThat(countQueries).hasValue(0);
        assertThat(result.getTotalElements()).isEqualTo(25);
        assertThat(result.getTotalPages()).isEqualTo(1);
    }

    @Test
    void runsTheCountOnAFullPage() {
        insert(25);

        Page<Integer> first = page(0, 10);

        assertThat(countQueries).hasValue(1);
        assertThat(first.getTotalElements()).isEqualTo(25);
        assertThat(first.getTotalPages()).isEqualTo(3);
    }

    @Test
    void derivesTheTotalOfAPartialLastPageWithoutCounting() {
        insert(25);

        Page<Integer> last = page(2, 10);

        assertThat(countQueries).hasValue(0);
        assertThat(last.getContent()).hasSize(5);
        assertThat(last.getTotalElements()).isEqualTo(25);
        assertThat(last.getTotalPages()).isEqualTo(3);
    }

    @Test
    void countsExactPagesWhenTheTotalIsDivisible() {
        insert(20);

        Page<Integer> result = page(1, 10);

        assertThat(result.getTotalElements()).isEqualTo(20);
        assertThat(result.getTotalPages()).isEqualTo(2);
    }

    @Test
    void returnsAnEmptyPageWithZeroPagesWhenThereAreNoRows() {
        Page<Integer> result = page(0, 10);

        assertThat(result.getContent()).isEmpty();
        assertThat(result.getTotalElements()).isZero();
        assertThat(result.getTotalPages()).isZero();
    }
}
