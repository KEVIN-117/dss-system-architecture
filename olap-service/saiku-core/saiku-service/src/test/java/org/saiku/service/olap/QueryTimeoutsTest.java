/*
 *   Copyright 2026 Spicule Ltd
 *   Apache License, Version 2.0.
 */
package org.saiku.service.olap;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import mondrian.olap.QueryTimeoutException;
import org.junit.Test;
import org.olap4j.OlapException;

/** OLAP-108: recognises Mondrian's query-timeout exception anywhere in a cause chain. */
public class QueryTimeoutsTest {

    @Test
    public void detectsTheTimeoutItself() {
        assertTrue(QueryTimeouts.isTimeout(new QueryTimeoutException("timed out")));
    }

    @Test
    public void detectsANestedTimeoutCause() {
        Throwable chain = new RuntimeException(
                "Can't execute query", new IllegalStateException("wrapper", new QueryTimeoutException("timed out")));
        assertTrue(QueryTimeouts.isTimeout(chain));
    }

    @Test
    public void doesNotConfuseOtherErrors() {
        assertFalse(QueryTimeouts.isTimeout(new RuntimeException("boom", new IllegalArgumentException("bad"))));
        assertFalse(QueryTimeouts.isTimeout(null));
    }

    @Test
    public void detectsTheShapeMondrianOlap4jActuallyProduces() {
        // MondrianOlap4jStatement rethrows a timeout as OlapException(message) with no cause.
        Throwable chain = new RuntimeException(
                "Can't execute query: abc", new OlapException("Query timeout of 25 seconds reached"));
        assertTrue(QueryTimeouts.isTimeout(chain));
        assertTrue(QueryTimeouts.isTimeout(new OlapException("Query timeout of 1,000 seconds reached")));
    }

    @Test
    public void acceptsNonBreakingSpacesAsThousandsSeparators() {
        assertTrue(QueryTimeouts.isTimeout(new OlapException("Query timeout of 1 000 seconds reached")));
        assertTrue(QueryTimeouts.isTimeout(new OlapException("Query timeout of 1 000 seconds reached")));
        assertTrue(QueryTimeouts.isTimeout(new OlapException("Query timeout of 1 000 seconds reached")));
    }

    @Test
    public void otherOlapExceptionsAreNotTimeouts() {
        assertFalse(QueryTimeouts.isTimeout(new OlapException("Query canceled")));
        assertFalse(QueryTimeouts.isTimeout(new OlapException("mondrian gave exception while executing query")));
        assertFalse(QueryTimeouts.isTimeout(new OlapException("Query timeout of many seconds reached")));
        assertFalse(QueryTimeouts.isTimeout(new OlapException((String) null)));
    }

    @Test
    public void survivesACyclicCauseChain() {
        RuntimeException a = new RuntimeException("a");
        RuntimeException b = new RuntimeException("b", a);
        a.initCause(b);
        assertFalse(QueryTimeouts.isTimeout(a));
    }
}
