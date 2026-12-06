/*
 *   Copyright 2026 Spicule Ltd
 *   Apache License, Version 2.0.
 */
package org.saiku.service.olap;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertSame;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import java.lang.reflect.InvocationHandler;
import java.lang.reflect.Method;
import java.lang.reflect.Proxy;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import mondrian.olap.QueryTimeoutException;
import org.junit.Before;
import org.junit.Test;
import org.olap4j.CellSet;
import org.olap4j.OlapConnection;
import org.olap4j.OlapException;
import org.olap4j.OlapStatement;
import org.saiku.olap.dto.SaikuCube;
import org.saiku.olap.query2.ThinQuery;
import org.saiku.service.util.QueryContext;
import org.saiku.service.util.QueryContext.ObjectKey;

/**
 * OLAP-108: {@link ThinQueryService} applies a configurable per-query timeout to the olap4j
 * statement and always closes it, so a cut query never leaves a statement alive.
 */
public class ThinQueryServiceTimeoutTest {

    private final List<String> calls = new ArrayList<>();
    private Throwable executeFailure;
    private Throwable closeFailure;
    private CellSet executeResult;
    private ThinQueryService service;
    private ThinQuery query;

    private static Object proxy(Class<?> type, InvocationHandler h) {
        return Proxy.newProxyInstance(type.getClassLoader(), new Class<?>[] {type}, h);
    }

    @Before
    public void setUp() {
        executeResult = (CellSet) proxy(CellSet.class, (p, m, a) -> defaultValue(m));
        final OlapStatement stmt = (OlapStatement) proxy(OlapStatement.class, (p, m, a) -> {
            switch (m.getName()) {
                case "setQueryTimeout":
                    calls.add("setQueryTimeout=" + a[0]);
                    return null;
                case "executeOlapQuery":
                    calls.add("executeOlapQuery");
                    if (executeFailure != null) {
                        throw executeFailure;
                    }
                    return executeResult;
                case "close":
                    calls.add("close");
                    if (closeFailure != null) {
                        throw closeFailure;
                    }
                    return null;
                default:
                    return defaultValue(m);
            }
        });
        final OlapConnection con = (OlapConnection) proxy(OlapConnection.class, (p, m, a) -> {
            if ("createStatement".equals(m.getName())) {
                return stmt;
            }
            return defaultValue(m);
        });
        OlapDiscoverService discover = new OlapDiscoverService() {
            @Override
            public OlapConnection getNativeConnection(String name) {
                return con;
            }

            @Override
            public Map<String, Object> getProperties(SaikuCube cube) {
                return new HashMap<>();
            }
        };
        service = new ThinQueryService();
        service.setOlapDiscoverService(discover);

        SaikuCube cube = new SaikuCube("conn", "conn/cat/sch/Sales", "Sales", "Sales", "", "sch");
        query = new ThinQuery("q-timeout", cube, "SELECT FROM [Sales]");
    }

    private static Object defaultValue(Method m) {
        Class<?> r = m.getReturnType();
        if (r == boolean.class) return false;
        if (r == int.class) return 0;
        if (r == long.class) return 0L;
        return null;
    }

    @Test
    public void setsTheQueryTimeoutOnTheStatement() throws Exception {
        service.setQueryTimeoutSeconds(1);

        CellSet cs = service.executeInternalQuery(query);

        assertSame(executeResult, cs);
        assertEquals(List.of("setQueryTimeout=1", "executeOlapQuery", "close"), calls);
    }

    @Test
    public void skipsTheTimeoutWhenDisabled() throws Exception {
        service.setQueryTimeoutSeconds(0);

        service.executeInternalQuery(query);

        assertFalse("0 means no limit: setQueryTimeout is never called", calls.contains("setQueryTimeout=0"));
        assertEquals(List.of("executeOlapQuery", "close"), calls);
    }

    /** The exact shape MondrianOlap4jStatement produces on a timeout: no cause, no SQLState. */
    private static OlapException mondrianTimeout() {
        return new OlapException("Query timeout of 1 seconds reached");
    }

    @Test
    public void closesTheStatementWhenTheQueryTimesOut() throws Exception {
        service.setQueryTimeoutSeconds(1);
        executeFailure = mondrianTimeout();

        try {
            service.executeInternalQuery(query);
            fail("the timeout must propagate to the caller");
        } catch (QueryTimeoutException expected) {
            assertSame("the original olap4j failure is kept as the cause", executeFailure, expected.getCause());
        }

        assertTrue("the statement is closed after the cut", calls.contains("close"));
        QueryContext qc = service.getContext("q-timeout");
        assertNotNull(qc);
        assertFalse("the statement is removed from the query context", qc.contains(ObjectKey.STATEMENT));
    }

    @Test
    public void rewritesMondrianTimeoutAsAQueryTimeoutException() throws Exception {
        service.setQueryTimeoutSeconds(1);
        executeFailure = mondrianTimeout();

        try {
            service.executeInternalQuery(query);
            fail("expected a QueryTimeoutException");
        } catch (Exception e) {
            assertTrue("rewritten as the typed Mondrian exception", e instanceof QueryTimeoutException);
            assertSame("the original olap4j failure is the cause", executeFailure, e.getCause());
            assertTrue("recognised by QueryTimeouts", QueryTimeouts.isTimeout(e));
        }
    }

    @Test
    public void leavesOtherOlapExceptionsUntouched() throws Exception {
        service.setQueryTimeoutSeconds(1);
        executeFailure = new OlapException("MDX object '[X]' not found");

        try {
            service.executeInternalQuery(query);
            fail("expected the original OlapException");
        } catch (OlapException expected) {
            assertSame(executeFailure, expected);
        }
    }

    @Test
    public void doesNotRewriteTheMessageWhenNoLimitIsConfigured() throws Exception {
        service.setQueryTimeoutSeconds(0);
        executeFailure = mondrianTimeout();

        try {
            service.executeInternalQuery(query);
            fail("expected the original OlapException");
        } catch (OlapException expected) {
            assertSame(executeFailure, expected);
        }
    }

    @Test
    public void removesTheStatementFromTheContextEvenWhenCloseFails() throws Exception {
        service.setQueryTimeoutSeconds(1);
        closeFailure = new java.sql.SQLException("close failed");

        try {
            service.executeInternalQuery(query);
            fail("the close failure surfaces");
        } catch (java.sql.SQLException expected) {
            assertSame(closeFailure, expected);
        }

        assertFalse(
                "a failing close must not leave the statement in the context",
                service.getContext("q-timeout").contains(ObjectKey.STATEMENT));
    }

    @Test
    public void aTimedOutRerunDoesNotKeepThePreviousResult() throws Exception {
        service.setQueryTimeoutSeconds(1);
        service.executeInternalQuery(query);
        assertSame(executeResult, service.getContext("q-timeout").getOlapResult());

        executeFailure = mondrianTimeout();
        try {
            service.executeInternalQuery(query);
            fail("the rerun times out");
        } catch (QueryTimeoutException expected) {
            // expected
        }

        assertNull(
                "the cellset of the earlier run is not served for the failed one",
                service.getContext("q-timeout").getOlapResult());
    }

    @Test
    public void aSessionRestoredWithoutTheTimeoutFieldKeepsTheDefaultLimit() throws Exception {
        // A session serialized before this field existed deserializes it as absent (null), which
        // must mean "not configured" and never "0 = no limit".
        java.lang.reflect.Field f = ThinQueryService.class.getDeclaredField("queryTimeoutSeconds");
        f.setAccessible(true);
        f.set(service, null);

        service.executeInternalQuery(query);

        assertEquals(
                List.of(
                        "setQueryTimeout=" + ThinQueryService.DEFAULT_QUERY_TIMEOUT_SECONDS,
                        "executeOlapQuery",
                        "close"),
                calls);
    }
}
