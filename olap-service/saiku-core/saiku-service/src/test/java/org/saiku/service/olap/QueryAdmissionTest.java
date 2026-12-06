/*
 *   Copyright 2026 Spicule Ltd
 *   Apache License, Version 2.0.
 */
package org.saiku.service.olap;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/** OLAP-108: global (not per-user) admission control for MDX queries. */
public class QueryAdmissionTest {

    @Test
    public void grantsUpToMaxConcurrentThenRefuses() {
        QueryAdmission admission = new QueryAdmission(2, 0);
        assertTrue(admission.tryAcquire());
        assertTrue(admission.tryAcquire());
        assertFalse(admission.tryAcquire());
    }

    @Test
    public void releaseFreesASlot() {
        QueryAdmission admission = new QueryAdmission(1, 0);
        assertTrue(admission.tryAcquire());
        assertFalse(admission.tryAcquire());
        admission.release();
        assertTrue(admission.tryAcquire());
    }

    @Test
    public void waitsForASlotWithinTheAdmissionWindow() throws Exception {
        final QueryAdmission admission = new QueryAdmission(1, 2000);
        assertTrue(admission.tryAcquire());
        Thread releaser = new Thread(() -> {
            try {
                Thread.sleep(100);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            admission.release();
        });
        releaser.start();
        assertTrue("a slot freed inside the wait window is granted", admission.tryAcquire());
        releaser.join();
    }

    @Test
    public void givesUpAfterTheAdmissionWindow() {
        QueryAdmission admission = new QueryAdmission(1, 50);
        assertTrue(admission.tryAcquire());
        assertFalse(admission.tryAcquire());
    }

    @Test
    public void refusesWhenInterruptedAndKeepsTheInterruptFlag() {
        QueryAdmission admission = new QueryAdmission(1, 5000);
        assertTrue(admission.tryAcquire());
        Thread.currentThread().interrupt();
        try {
            assertFalse(admission.tryAcquire());
            assertTrue(Thread.currentThread().isInterrupted());
        } finally {
            Thread.interrupted();
        }
    }

    @Test
    public void nonPositiveMaxConcurrentFallsBackToTheDefault() {
        QueryAdmission admission = new QueryAdmission(0, 0);
        for (int i = 0; i < QueryAdmission.DEFAULT_MAX_CONCURRENT; i++) {
            assertTrue(admission.tryAcquire());
        }
        assertFalse(admission.tryAcquire());
    }
}
