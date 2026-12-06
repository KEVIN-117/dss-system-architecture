/*
 *   Copyright 2026 Spicule Ltd
 *   Apache License, Version 2.0.
 */
package org.saiku.service.olap;

import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;

/**
 * Global admission control for synchronous MDX queries: at most {@code maxConcurrent} run at once,
 * and a caller that cannot get a slot within {@code admissionWaitMs} is refused so the resource can
 * answer 429 instead of queueing without bound. Holds no per-user state.
 */
public class QueryAdmission {

    public static final int DEFAULT_MAX_CONCURRENT = 16;

    private final Semaphore permits;
    private final long waitMs;

    public QueryAdmission(int maxConcurrent, long admissionWaitMs) {
        this.permits = new Semaphore(maxConcurrent > 0 ? maxConcurrent : DEFAULT_MAX_CONCURRENT, true);
        this.waitMs = Math.max(0L, admissionWaitMs);
    }

    /** Takes a slot, waiting up to the admission window. Every {@code true} must be paired with {@link #release()}. */
    public boolean tryAcquire() {
        try {
            if (waitMs == 0L) {
                return permits.tryAcquire();
            }
            return permits.tryAcquire(waitMs, TimeUnit.MILLISECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        }
    }

    public void release() {
        permits.release();
    }
}
