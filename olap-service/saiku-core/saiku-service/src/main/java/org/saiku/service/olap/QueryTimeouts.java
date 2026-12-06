/*
 *   Copyright 2026 Spicule Ltd
 *   Apache License, Version 2.0.
 */
package org.saiku.service.olap;

import java.util.Collections;
import java.util.IdentityHashMap;
import java.util.Set;
import java.util.regex.Pattern;
import mondrian.olap.QueryTimeoutException;
import org.olap4j.OlapException;

/** Recognises the exception Mondrian raises when a query exceeds its configured time limit. */
public final class QueryTimeouts {

    /**
     * Mondrian's {@code QueryTimeout} message template ("Query timeout of {0,number} seconds
     * reached"). {@code MondrianOlap4jStatement} turns the timeout into a bare
     * {@code OlapException(message)}: no cause and no SQLState, so the text is the only signal.
     */
    private static final Pattern MONDRIAN_TIMEOUT_MESSAGE =
            Pattern.compile("^Query timeout of [\\d.,\\s\\u00a0\\u202f]+ seconds reached$");

    private QueryTimeouts() {}

    /** True when {@code message} is the text Mondrian's olap4j layer uses for a query timeout. */
    public static boolean isMondrianTimeoutMessage(String message) {
        return message != null
                && MONDRIAN_TIMEOUT_MESSAGE.matcher(message.trim()).matches();
    }

    /**
     * True when {@code t} or any exception in its cause chain is a Mondrian query timeout, either
     * as {@link QueryTimeoutException} or as the olap4j {@link OlapException} that wraps it.
     */
    public static boolean isTimeout(Throwable t) {
        Set<Throwable> seen = Collections.newSetFromMap(new IdentityHashMap<>());
        for (Throwable cur = t; cur != null && seen.add(cur); cur = cur.getCause()) {
            if (cur instanceof QueryTimeoutException
                    || (cur instanceof OlapException && isMondrianTimeoutMessage(cur.getMessage()))) {
                return true;
            }
        }
        return false;
    }
}
