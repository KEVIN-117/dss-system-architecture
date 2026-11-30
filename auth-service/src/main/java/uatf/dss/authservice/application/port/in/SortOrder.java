package uatf.dss.authservice.application.port.in;

import java.util.Objects;

/** One validated ordering criterion; {@code field} always comes from an allowlist enum, never from raw input. */
public record SortOrder<F extends SortField>(F field, boolean ascending) {

    public SortOrder {
        Objects.requireNonNull(field, "field");
    }
}
