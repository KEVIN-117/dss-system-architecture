/*
 *   Copyright 2026 Spicule Ltd
 *   Apache License, Version 2.0.
 */
package org.saiku.web.rest.resources;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

import jakarta.ws.rs.core.Response;
import java.lang.reflect.Proxy;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import mondrian.olap.QueryTimeoutException;
import org.junit.Before;
import org.junit.Test;
import org.olap4j.OlapConnection;
import org.olap4j.OlapException;
import org.olap4j.OlapStatement;
import org.saiku.olap.dto.SaikuCube;
import org.saiku.olap.dto.resultset.CellDataSet;
import org.saiku.olap.query2.ThinQuery;
import org.saiku.service.olap.OlapDiscoverService;
import org.saiku.service.olap.QueryAdmission;
import org.saiku.service.olap.ThinQueryService;
import org.saiku.service.olap.ai.AiAxisSelection;
import org.saiku.service.olap.ai.AiCubeRef;
import org.saiku.service.olap.ai.AiMeasureSelection;
import org.saiku.service.olap.ai.AiQueryRequest;
import org.saiku.service.olap.ai.AiQueryResponse;
import org.saiku.service.olap.ai.AiSchema;
import org.saiku.service.util.exception.SaikuServiceException;

/** OLAP-108: query timeout (504) and admission control (429) on {@code POST /ai/query}. */
public class AiQueryResourceLimitsTest {

    private AiQueryResource resource;
    private final AtomicInteger executions = new AtomicInteger();
    private final java.util.List<String> deletedQueries = new java.util.concurrent.CopyOnWriteArrayList<>();

    /** Behaviour of the stubbed execute, swapped per test. */
    private interface Execution {
        CellDataSet run() throws Exception;
    }

    private Execution execution;

    @Before
    public void setUp() {
        AiSchema schema = new AiSchema("foodmart/FoodMart/FoodMart/Sales", "Sales", "[FoodMart].[Sales]");
        schema.measures.put(
                AiSchema.key("Store Sales"), new AiSchema.Measure("Store Sales", "[Measures].[Store Sales]"));
        AiSchema.Dimension time = new AiSchema.Dimension("Time", "[Time]");
        AiSchema.Hierarchy timeBy = new AiSchema.Hierarchy("Time By", "[Time].[Time By]");
        timeBy.levels.put(AiSchema.key("Year"), new AiSchema.Level("Year", "[Time].[Time By].[Year]"));
        time.hierarchies.put(AiSchema.key("Time By"), timeBy);
        schema.dimensions.put(AiSchema.key("Time"), time);

        resource = new AiQueryResource();
        resource.setCubeMetadataService(ref -> schema);
        resource.setThinQueryService(new ThinQueryService() {
            @Override
            public void deleteQuery(String queryName) {
                deletedQueries.add(queryName);
            }

            @Override
            public CellDataSet execute(ThinQuery tq) {
                executions.incrementAndGet();
                try {
                    return execution.run();
                } catch (RuntimeException e) {
                    throw e;
                } catch (Exception e) {
                    throw new SaikuServiceException("Can't execute query", e);
                }
            }
        });
        execution = CellDataSet::new;
    }

    private static AiQueryRequest request() {
        AiQueryRequest req = new AiQueryRequest();
        req.setCube(new AiCubeRef("foodmart", "FoodMart", "FoodMart", "Sales"));
        req.setMeasures(Collections.singletonList(new AiMeasureSelection("Store Sales")));
        req.setRows(Collections.singletonList(new AiAxisSelection("Time", "Time By", "Year")));
        return req;
    }

    private static AiQueryResponse body(Response r) {
        return (AiQueryResponse) r.getEntity();
    }

    @Test
    public void answersTimeoutWhenTheQueryIsCut() {
        execution = () -> {
            throw new SaikuServiceException(
                    "Can't execute query: abc", new RuntimeException("wrapper", new QueryTimeoutException("cut")));
        };

        Response resp = resource.executeAi(request(), "records");

        assertEquals(504, resp.getStatus());
        assertEquals(AiQueryResponse.Status.TIMEOUT, body(resp).getStatus());
    }

    @Test
    public void dropsTheQueryContextOfATimedOutQuery() {
        execution = () -> {
            throw new SaikuServiceException("cut", new QueryTimeoutException("cut"));
        };

        assertEquals(504, resource.executeAi(request(), "records").getStatus());
        assertEquals("the failed query's context is released", 1, deletedQueries.size());

        assertEquals(504, resource.executeAi(request(), "records").getStatus());
        assertEquals("every repeated timeout releases its own context", 2, deletedQueries.size());
    }

    @Test
    public void answersRateLimitedWhenTheAiAsyncQueueIsFull() {
        resource.setAsyncQueryService(new org.saiku.service.async.AsyncQueryService() {
            @Override
            public org.saiku.service.async.AsyncQueryHandle submit(
                    ThinQuery query, org.springframework.web.context.request.RequestAttributes attrs) {
                throw new java.util.concurrent.RejectedExecutionException("queue full");
            }
        });

        Response resp = resource.executeAiAsync(request());

        assertEquals(429, resp.getStatus());
        assertEquals(AiQueryResponse.Status.RATE_LIMITED, body(resp).getStatus());
        assertEquals("1", resp.getHeaderString("Retry-After"));
    }

    @Test
    public void answersRateLimitedWhenNoSlotIsFree() throws Exception {
        QueryAdmission admission = new QueryAdmission(1, 0);
        resource.setQueryAdmission(admission);
        CountDownLatch inside = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        execution = () -> {
            inside.countDown();
            release.await(10, TimeUnit.SECONDS);
            return new CellDataSet();
        };
        ExecutorService pool = Executors.newSingleThreadExecutor();
        Response resp;
        try {
            Future<?> first = pool.submit(() -> {
                try {
                    resource.executeAi(request(), "records");
                } catch (RuntimeException ignored) {
                    // the empty result set may not render; only the admission outcome matters here
                }
            });
            assertTrue("first query is running", inside.await(10, TimeUnit.SECONDS));

            resp = resource.executeAi(request(), "records");

            release.countDown();
            first.get(10, TimeUnit.SECONDS);
        } finally {
            release.countDown();
            pool.shutdownNow();
        }
        assertEquals(429, resp.getStatus());
        assertEquals(AiQueryResponse.Status.RATE_LIMITED, body(resp).getStatus());
        assertNotNull("tells the client when to retry", resp.getHeaderString("Retry-After"));
        assertEquals("the refused query never ran", 1, executions.get());
    }

    @Test
    public void releasesTheSlotWhenTheQueryFails() {
        QueryAdmission admission = new QueryAdmission(1, 0);
        resource.setQueryAdmission(admission);
        execution = () -> {
            throw new IllegalStateException("boom");
        };
        assertEquals(500, resource.executeAi(request(), "records").getStatus());

        execution = () -> {
            throw new SaikuServiceException("cut", new QueryTimeoutException("cut"));
        };
        assertEquals(504, resource.executeAi(request(), "records").getStatus());

        assertTrue("the slot is free after a failure and after a timeout", admission.tryAcquire());
        admission.release();
    }

    @Test
    public void doesNotTakeASlotForAnInvalidQuery() {
        QueryAdmission admission = new QueryAdmission(1, 0);
        resource.setQueryAdmission(admission);
        assertTrue("the only slot is busy", admission.tryAcquire());
        AiQueryRequest bad = request();
        bad.setMeasures(Collections.singletonList(new AiMeasureSelection("Bogus")));

        Response resp = resource.executeAi(bad, "records");

        assertEquals("validation runs before admission, so this is a 400 and not a 429", 400, resp.getStatus());
        assertEquals(AiQueryResponse.Status.VALIDATION_ERROR, body(resp).getStatus());
        assertEquals("and nothing ran", 0, executions.get());
        admission.release();
        assertTrue("the busy slot was not consumed or released by the rejected request", admission.tryAcquire());
    }

    /**
     * End to end across the real ThinQueryService: the olap4j statement fails exactly as
     * MondrianOlap4jStatement does on a timeout (OlapException with only the message), and the
     * resource must still answer 504 TIMEOUT.
     */
    @Test
    public void answersTimeoutForTheRealMondrianOlap4jShape() {
        final OlapStatement stmt = (OlapStatement) Proxy.newProxyInstance(
                OlapStatement.class.getClassLoader(), new Class<?>[] {OlapStatement.class}, (p, m, a) -> {
                    if ("executeOlapQuery".equals(m.getName())) {
                        throw new OlapException("Query timeout of 1 seconds reached");
                    }
                    return m.getReturnType() == boolean.class ? (Object) false : null;
                });
        final OlapConnection con = (OlapConnection) Proxy.newProxyInstance(
                OlapConnection.class.getClassLoader(), new Class<?>[] {OlapConnection.class}, (p, m, a) -> {
                    if ("createStatement".equals(m.getName())) {
                        return stmt;
                    }
                    return m.getReturnType() == boolean.class ? (Object) false : null;
                });
        ThinQueryService real = new ThinQueryService();
        real.setQueryTimeoutSeconds(1);
        real.setOlapDiscoverService(new OlapDiscoverService() {
            @Override
            public OlapConnection getNativeConnection(String name) {
                return con;
            }

            @Override
            public Map<String, Object> getProperties(SaikuCube cube) {
                return new HashMap<>();
            }
        });
        resource.setThinQueryService(real);

        Response resp = resource.executeAi(request(), "records");

        assertEquals(504, resp.getStatus());
        assertEquals(AiQueryResponse.Status.TIMEOUT, body(resp).getStatus());
    }

    @Test
    public void refusalBodiesDoNotRevealTheQueryOrTheCaller() {
        QueryAdmission admission = new QueryAdmission(1, 0);
        resource.setQueryAdmission(admission);
        assertTrue(admission.tryAcquire());
        AiQueryResponse limited = body(resource.executeAi(request(), "records"));
        admission.release();
        execution = () -> {
            throw new SaikuServiceException("cut", new QueryTimeoutException("SELECT secret FROM [Sales]"));
        };
        AiQueryResponse timeout = body(resource.executeAi(request(), "records"));

        for (AiQueryResponse r : new AiQueryResponse[] {limited, timeout}) {
            String text = String.valueOf(r.getError());
            assertFalse(text.contains("SELECT"));
            assertTrue(r.getMetadata() == null || r.getMetadata().getGeneratedMdx() == null);
        }
    }
}
