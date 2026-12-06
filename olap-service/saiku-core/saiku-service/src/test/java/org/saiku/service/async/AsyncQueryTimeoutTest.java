/*
 *   Copyright 2026 Spicule Ltd
 *   Apache License, Version 2.0.
 */
package org.saiku.service.async;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.lang.reflect.InvocationHandler;
import java.lang.reflect.Method;
import java.lang.reflect.Proxy;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.CompletionException;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.olap4j.OlapConnection;
import org.olap4j.OlapException;
import org.olap4j.OlapStatement;
import org.saiku.olap.dto.SaikuCube;
import org.saiku.olap.query2.ThinQuery;
import org.saiku.service.olap.OlapDiscoverService;
import org.saiku.service.olap.QueryTimeouts;
import org.saiku.service.olap.ThinQueryService;

/**
 * OLAP-108 (C1): a slow query on the async path is cut at the configured limit, ends as a timeout
 * failure, and the single executor thread is free to run the next query.
 */
public class AsyncQueryTimeoutTest {

    private static final int LIMIT_SECONDS = 1;

    private AsyncQueryService svc;
    private final AtomicInteger executions = new AtomicInteger();
    private final AtomicReference<String> firstThread = new AtomicReference<>();
    private final AtomicReference<String> secondThread = new AtomicReference<>();
    private volatile int appliedLimit = -1;
    private final CountDownLatch neverReleased = new CountDownLatch(1);

    private Object proxy(Class<?> type, InvocationHandler h) {
        return Proxy.newProxyInstance(type.getClassLoader(), new Class<?>[] {type}, h);
    }

    private static Object defaultValue(Method m) {
        Class<?> r = m.getReturnType();
        if (r == boolean.class) return false;
        if (r == int.class) return 0;
        if (r == long.class) return 0L;
        return null;
    }

    @Before
    public void setUp() {
        final OlapStatement stmt = (OlapStatement) proxy(OlapStatement.class, (p, m, a) -> {
            switch (m.getName()) {
                case "setQueryTimeout":
                    appliedLimit = (Integer) a[0];
                    return null;
                case "executeOlapQuery":
                    int n = executions.incrementAndGet();
                    if (n == 1) {
                        firstThread.set(Thread.currentThread().getName());
                        // A slow query: blocks for exactly the configured limit, then fails the way
                        // MondrianOlap4jStatement reports a timeout (message only, no cause).
                        neverReleased.await(appliedLimit, TimeUnit.SECONDS);
                        throw new OlapException("Query timeout of " + appliedLimit + " seconds reached");
                    }
                    secondThread.set(Thread.currentThread().getName());
                    throw new OlapException("second query ran");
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
        ThinQueryService thin = new ThinQueryService();
        thin.setQueryTimeoutSeconds(LIMIT_SECONDS);
        thin.setOlapDiscoverService(new OlapDiscoverService() {
            @Override
            public OlapConnection getNativeConnection(String name) {
                return con;
            }

            @Override
            public Map<String, Object> getProperties(SaikuCube cube) {
                return new HashMap<>();
            }
        });
        ThreadPoolExecutor oneThread =
                new ThreadPoolExecutor(1, 1, 60L, TimeUnit.SECONDS, new LinkedBlockingQueue<>(10), r -> {
                    Thread t = new Thread(r, "olap108-single");
                    t.setDaemon(true);
                    return t;
                });
        svc = new AsyncQueryService(oneThread);
        svc.setThinQueryService(thin);
    }

    @After
    public void tearDown() {
        if (svc != null) {
            svc.shutdown();
        }
    }

    private static ThinQuery query(String name) {
        SaikuCube cube = new SaikuCube("conn", "conn/cat/sch/Sales", "Sales", "Sales", "", "sch");
        return new ThinQuery(name, cube, "SELECT FROM [Sales]");
    }

    @Test
    public void aSlowQueryEndsAsATimeoutAndFreesTheExecutorThread() throws Exception {
        AsyncQueryHandle slow = svc.submit(query("slow"), null);
        AsyncQueryHandle next = svc.submit(query("next"), null);

        Throwable slowFailure = failureOf(slow);
        failureOf(next);

        assertEquals("the limit reached the statement", LIMIT_SECONDS, appliedLimit);
        assertEquals(AsyncQueryHandle.Status.FAILED, slow.getStatus());
        assertTrue("the slow query ended as a timeout", QueryTimeouts.isTimeout(slowFailure));
        assertEquals(AsyncQueryHandle.Status.FAILED, next.getStatus());
        assertEquals("the next query ran", 2, executions.get());
        assertEquals(
                "the same single executor thread ran both: it was released after the cut",
                firstThread.get(),
                secondThread.get());
        assertFalse(QueryTimeouts.isTimeout(failureOf(next)));
    }

    private static Throwable failureOf(AsyncQueryHandle h) throws Exception {
        try {
            h.getFuture().get(15, TimeUnit.SECONDS);
        } catch (java.util.concurrent.ExecutionException e) {
            return e.getCause() instanceof CompletionException && e.getCause().getCause() != null
                    ? e.getCause().getCause()
                    : e.getCause();
        }
        throw new AssertionError("the query was expected to fail");
    }
}
