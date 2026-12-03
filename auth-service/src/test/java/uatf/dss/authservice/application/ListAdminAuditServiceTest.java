package uatf.dss.authservice.application;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import uatf.dss.authservice.application.port.in.ListAdminAuditQuery;
import uatf.dss.authservice.application.port.out.AdminAuditLogRepository;
import uatf.dss.authservice.application.service.ListAdminAuditService;
import uatf.dss.authservice.domain.exception.validation.ValidationException;
import uatf.dss.authservice.domain.model.audit.AdminAuditEntry;

import java.time.Instant;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class ListAdminAuditServiceTest {

    @Mock
    private AdminAuditLogRepository repository;

    private static ListAdminAuditQuery query(Instant from, Instant to) {
        return new ListAdminAuditQuery(null, null, null, List.of(), null, null, from, to, List.of());
    }

    @Test
    void returnsTheRepositoryPageUntouched() {
        var service = new ListAdminAuditService(repository);
        var pageable = PageRequest.of(2, 500);
        Page<AdminAuditEntry> page = new PageImpl<>(List.of(), pageable, 0);
        var query = query(null, null);
        when(repository.search(query, pageable)).thenReturn(page);

        assertThat(service.execute(query, pageable)).isSameAs(page);
    }

    @Test
    void rejectsAnEmptyOrInvertedDateRangeWithoutQuerying() {
        var service = new ListAdminAuditService(repository);
        Instant moment = Instant.parse("2026-11-01T00:00:00Z");

        assertThatThrownBy(() -> service.execute(query(moment, moment), PageRequest.of(0, 20)))
                .isInstanceOf(ValidationException.class)
                .hasMessage("El inicio del rango de fechas debe ser anterior al final.");
        assertThatThrownBy(() -> service.execute(query(moment.plusSeconds(1), moment), PageRequest.of(0, 20)))
                .isInstanceOf(ValidationException.class);
        verify(repository, never()).search(any(), any());
    }

    @Test
    void scrollValidatesTheDateRangeToo() {
        var service = new ListAdminAuditService(repository);
        Instant moment = Instant.parse("2026-11-01T00:00:00Z");

        assertThatThrownBy(() -> service.execute(query(moment, moment), null, 100))
                .isInstanceOf(ValidationException.class);
        verify(repository, never()).scroll(any(), any(), org.mockito.ArgumentMatchers.anyInt());
    }
}
