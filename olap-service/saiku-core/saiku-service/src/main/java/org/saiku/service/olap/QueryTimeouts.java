/*
 *   Copyright 2026 Spicule Ltd
 *   Apache License, Version 2.0.
 */
package org.saiku.service.olap;

import java.util.Collections;
import java.util.IdentityHashMap;
import java.util.Set;
import mondrian.olap.QueryTimeoutException;

/** Recognises the exception Mondrian raises when a query exceeds its configured time limit. */
public final class QueryTimeouts {

    private QueryTimeouts() {}

    /** True when {@code t} or any exception in its cause chain is a Mondrian query timeout. */
    public static boolean isTimeout(Throwable t) {
        Set<Throwable> seen = Collections.newSetFromMap(new IdentityHashMap<>());
        for (Throwable cur = t; cur != null && seen.add(cur); cur = cur.getCause()) {
            if (cur instanceof QueryTimeoutException) {
                return true;
            }
        }
        return false;
    }
}
