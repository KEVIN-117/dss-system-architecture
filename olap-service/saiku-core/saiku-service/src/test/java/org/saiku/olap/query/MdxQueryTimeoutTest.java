/*
 *   Copyright 2026 Spicule Ltd
 *   Apache License, Version 2.0.
 */
package org.saiku.olap.query;

import static org.junit.Assert.assertEquals;

import java.lang.reflect.Proxy;
import java.util.ArrayList;
import java.util.List;
import org.junit.Test;
import org.olap4j.OlapConnection;
import org.olap4j.OlapStatement;
import org.saiku.olap.dto.SaikuCube;

/** OLAP-108: the legacy MDX query path applies the configured statement time limit too. */
public class MdxQueryTimeoutTest {

    private final List<String> calls = new ArrayList<>();

    private MdxQuery query() {
        final OlapStatement stmt = (OlapStatement) Proxy.newProxyInstance(
                OlapStatement.class.getClassLoader(), new Class<?>[] {OlapStatement.class}, (p, m, a) -> {
                    switch (m.getName()) {
                        case "setQueryTimeout":
                            calls.add("setQueryTimeout=" + a[0]);
                            return null;
                        case "executeOlapQuery":
                            calls.add("executeOlapQuery");
                            return null;
                        default:
                            return m.getReturnType() == boolean.class ? (Object) false : null;
                    }
                });
        final OlapConnection con = (OlapConnection) Proxy.newProxyInstance(
                OlapConnection.class.getClassLoader(), new Class<?>[] {OlapConnection.class}, (p, m, a) -> {
                    if ("createStatement".equals(m.getName())) {
                        return stmt;
                    }
                    return m.getReturnType() == boolean.class ? (Object) false : null;
                });
        SaikuCube cube = new SaikuCube("conn", "conn/cat/sch/Sales", "Sales", "Sales", "cat", "sch");
        return new MdxQuery(con, cube, "legacy", "SELECT FROM [Sales]");
    }

    @Test
    public void setsTheQueryTimeoutBeforeExecuting() throws Exception {
        MdxQuery q = query();
        q.setQueryTimeoutSeconds(3);

        q.execute();

        assertEquals(List.of("setQueryTimeout=3", "executeOlapQuery"), calls);
    }

    @Test
    public void skipsTheTimeoutWhenDisabled() throws Exception {
        MdxQuery q = query();
        q.setQueryTimeoutSeconds(0);

        q.execute();

        assertEquals(List.of("executeOlapQuery"), calls);
    }
}
