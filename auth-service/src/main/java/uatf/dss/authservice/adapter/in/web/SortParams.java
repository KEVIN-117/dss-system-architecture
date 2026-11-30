package uatf.dss.authservice.adapter.in.web;

import uatf.dss.authservice.application.port.in.SortField;
import uatf.dss.authservice.application.port.in.SortOrder;
import uatf.dss.authservice.domain.exception.validation.ValidationException;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Parses the repeated {@code sort=field,asc|desc} parameter against an allowlist enum. Anything outside the
 * allowlist (unknown field, bad direction, repeated field, too many criteria) is a {@link ValidationException}
 * (400). The result only holds enum constants, so user text never reaches a query.
 */
final class SortParams {

    static final String PARAM = "sort";
    private static final int MAX_ORDERS = 3;
    private static final int MAX_LENGTH = 60;

    private SortParams() {
    }

    /** @param raw every value of the {@code sort} parameter, as received (not split by Spring's converters) */
    static <F extends Enum<F> & SortField> List<SortOrder<F>> parse(String[] raw, Class<F> allowlist) {
        if (raw == null || raw.length == 0) return List.of();
        if (raw.length > MAX_ORDERS) {
            throw new ValidationException("Se admiten como máximo " + MAX_ORDERS + " criterios de orden.");
        }
        List<SortOrder<F>> orders = new ArrayList<>();
        Set<F> seen = new HashSet<>();
        for (String value : raw) {
            if (value == null || value.isBlank() || value.length() > MAX_LENGTH) {
                throw new ValidationException("Orden no válido. Usa sort=campo,asc|desc. Campos permitidos: "
                        + allowed(allowlist) + ".");
            }
            String[] parts = value.split(",", -1);
            if (parts.length > 2) {
                throw new ValidationException("Orden no válido. Usa sort=campo,asc|desc.");
            }
            F field = Arrays.stream(allowlist.getEnumConstants())
                    .filter(candidate -> candidate.publicName().equals(parts[0].trim()))
                    .findFirst()
                    .orElseThrow(() -> new ValidationException("Campo de orden no permitido: «" + parts[0].trim()
                            + "». Campos permitidos: " + allowed(allowlist) + "."));
            boolean ascending = true;
            if (parts.length == 2) {
                String direction = parts[1].trim().toLowerCase(Locale.ROOT);
                if (direction.equals("desc")) ascending = false;
                else if (!direction.equals("asc")) {
                    throw new ValidationException("Dirección de orden no válida: use asc o desc.");
                }
            }
            if (!seen.add(field)) {
                throw new ValidationException("El campo de orden «" + field.publicName() + "» está repetido.");
            }
            orders.add(new SortOrder<>(field, ascending));
        }
        return orders;
    }

    private static <F extends Enum<F> & SortField> String allowed(Class<F> allowlist) {
        return Arrays.stream(allowlist.getEnumConstants()).map(SortField::publicName).collect(Collectors.joining(", "));
    }
}
