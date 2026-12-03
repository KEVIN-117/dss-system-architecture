package uatf.dss.authservice.adapter.out.persistence.audit;

import jakarta.persistence.criteria.CriteriaBuilder;
import jakarta.persistence.criteria.Predicate;
import jakarta.persistence.criteria.Root;
import uatf.dss.authservice.adapter.out.persistence.KeysetPredicate;
import uatf.dss.authservice.application.port.in.AdminAuditCursor;
import uatf.dss.authservice.application.port.in.AdminAuditSortField;
import uatf.dss.authservice.application.port.in.SortOrder;

import java.util.ArrayList;
import java.util.List;

/**
 * Keyset predicate "rows strictly after the cursor" for the order of the audit listing: the sort keys with their
 * direction, then {@code id DESC}. The actor is the only nullable key; the expansion itself is {@link KeysetPredicate}
 * and the order it follows is the one applied by {@link AdminAuditSpecifications}.
 */
final class AdminAuditKeyset {

    private AdminAuditKeyset() {
    }

    static Predicate after(List<SortOrder<AdminAuditSortField>> sort, AdminAuditCursor cursor,
                           Root<AdminAuditLogEntity> root, CriteriaBuilder cb) {
        List<KeysetPredicate.Key> keys = new ArrayList<>();
        for (int i = 0; i < sort.size(); i++) {
            SortOrder<AdminAuditSortField> order = sort.get(i);
            keys.add(new KeysetPredicate.Key(root.get(AdminAuditSpecifications.property(order.field())),
                    order.ascending(), order.field() == AdminAuditSortField.ACTOR, cursor.sortValues().get(i)));
        }
        keys.add(new KeysetPredicate.Key(root.get("id"), false, false, cursor.id()));
        return KeysetPredicate.after(keys, cb);
    }
}
