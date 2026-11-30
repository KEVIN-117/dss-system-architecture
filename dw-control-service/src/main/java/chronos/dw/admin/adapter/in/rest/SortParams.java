package chronos.dw.admin.adapter.in.rest;

import chronos.dw.admin.domain.model.SortField;
import chronos.dw.admin.domain.model.SortOrder;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Parses the repeated {@code sort=field,asc|desc} parameter against an allowlist enum. Anything outside the
 * allowlist (unknown field, bad direction, repeated field, too many criteria) raises
 * {@link IllegalArgumentException}, which {@code ApiExceptionHandler} answers as 400 {@code BAD_REQUEST}. The result
 * only holds enum constants, so request text never reaches a query.
 */
public final class SortParams {

    public static final String PARAM = "sort";
    static final int MAX_ORDERS = 3;
    private static final int MAX_LENGTH = 60;

    private SortParams() {}

    /** @param raw every value of the {@code sort} parameter as received (not split by Spring's converters) */
    public static <F extends Enum<F> & SortField> List<SortOrder<F>> parse(String[] raw, Class<F> allowlist) {
        if (raw == null || raw.length == 0) {
            return List.of();
        }
        if (raw.length > MAX_ORDERS) {
            throw new IllegalArgumentException("Se admiten como máximo " + MAX_ORDERS + " criterios de orden.");
        }
        List<SortOrder<F>> orders = new ArrayList<>();
        Set<F> seen = new HashSet<>();
        for (String value : raw) {
            if (value == null || value.isBlank() || value.length() > MAX_LENGTH) {
                throw new IllegalArgumentException(
                        "Orden no válido. Usa sort=campo,asc|desc. Campos permitidos: " + allowed(allowlist) + ".");
            }
            String[] parts = value.split(",", -1);
            if (parts.length > 2) {
                throw new IllegalArgumentException("Orden no válido. Usa sort=campo,asc|desc.");
            }
            String name = parts[0].trim();
            F field = Arrays.stream(allowlist.getEnumConstants())
                    .filter(candidate -> candidate.publicName().equals(name))
                    .findFirst()
                    .orElseThrow(() -> new IllegalArgumentException("Campo de orden no permitido: «" + name
                            + "». Campos permitidos: " + allowed(allowlist) + "."));
            boolean ascending = true;
            if (parts.length == 2) {
                String direction = parts[1].trim().toLowerCase(Locale.ROOT);
                if (direction.equals("desc")) {
                    ascending = false;
                } else if (!direction.equals("asc")) {
                    throw new IllegalArgumentException("Dirección de orden no válida: use asc o desc.");
                }
            }
            if (!seen.add(field)) {
                throw new IllegalArgumentException("El campo de orden «" + name + "» está repetido.");
            }
            orders.add(new SortOrder<>(field, ascending));
        }
        return orders;
    }

    private static <F extends Enum<F> & SortField> String allowed(Class<F> allowlist) {
        return Arrays.stream(allowlist.getEnumConstants())
                .map(SortField::publicName)
                .collect(Collectors.joining(", "));
    }
}
