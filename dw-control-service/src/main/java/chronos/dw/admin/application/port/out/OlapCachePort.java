package chronos.dw.admin.application.port.out;

import chronos.dw.admin.domain.model.OlapRefreshResult;

/** olap-service connection refresh (reloads the Mondrian connection and invalidates its result cache). */
public interface OlapCachePort {

    /** Never throws: transport and token problems are reported as a failed result. */
    OlapRefreshResult refresh(String connectionName);
}
