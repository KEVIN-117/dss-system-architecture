package uatf.dss.authservice.application.port.in;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

/**
 * Position of the last row already delivered by a keyset scan of the user directory: the value of every sort key of
 * the query plus the row {@code id}, the final tie-breaker. A sort field may span several keys ({@code NAME} orders by
 * last name, then first name), so {@code sortValues} holds one value per expanded key, in order. A value may
 * be {@code null} (users without a first or last name).
 */
public record AdminUserCursor(List<Object> sortValues, UUID id) {

    public AdminUserCursor {
        Objects.requireNonNull(id, "id");
        sortValues = Collections.unmodifiableList(new ArrayList<>(sortValues));
    }

    /**
 * The cursor that continues right after {@code last} for the given effective sort. The EMAIL value comes from the
 * normalized (lowercase) {@code Email} value object, so it assumes stored emails are lowercase: every write goes
 * through the domain.
 */
    public static AdminUserCursor after(AdminUserDirectoryEntry last, List<SortOrder<AdminUserSortField>> effectiveSort) {
        List<Object> values = new ArrayList<>();
        for (SortOrder<AdminUserSortField> order : effectiveSort) {
            switch (order.field()) {
                case USERNAME -> values.add(last.username());
                case NAME -> {
                    values.add(last.lastName());
                    values.add(last.firstName());
                }
                case EMAIL -> values.add(last.email());
                case ACTIVE -> values.add(last.isActive());
            }
        }
        return new AdminUserCursor(values, last.id());
    }
}
