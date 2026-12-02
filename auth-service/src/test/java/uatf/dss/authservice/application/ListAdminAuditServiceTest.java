package uatf.dss.authservice.application;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import uatf.dss.authservice.application.port.in.AdminAuditPage;
import uatf.dss.authservice.application.port.in.ListAdminAuditQuery;
import uatf.dss.authservice.application.port.out.AdminAuditLogRepository;
import uatf.dss.authservice.application.service.ListAdminAuditService;
import uatf.dss.authservice.domain.exception.validation.ValidationException;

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

    private static ListAdminAuditQuery pageOf(int size) {
        return new ListAdminAuditQuery(null, null, null, List.of(), null, null, null, null, List.of(), 0, size);
    }

    @Test
    void acceptsPageSizesUpToTheConfiguredMaximum() {
        var service = new ListAdminAuditService(repository, 500);
        var page = new AdminAuditPage(List.of(), 0, 500, 0, 0);
        when(repository.search(any())).thenReturn(page);

        assertThat(service.execute(pageOf(500))).isSameAs(page);
    }

    @Test
    void rejectsPageSizesAboveTheConfiguredMaximumWithoutQuerying() {
        var service = new ListAdminAuditService(repository, 500);

        assertThatThrownBy(() -> service.execute(pageOf(501)))
                .isInstanceOf(ValidationException.class)
                .hasMessage("El tamaño de página debe estar entre 1 y 500.");
        verify(repository, never()).search(any());
    }

    @Test
    void rejectsPagesWhoseOffsetOverflowsAnIntWithoutQuerying() {
        var service = new ListAdminAuditService(repository, 500);
        var query = new ListAdminAuditQuery(null, null, null, List.of(), null, null, null, null, List.of(), 4_294_968, 500);

        assertThatThrownBy(() -> service.execute(query))
                .isInstanceOf(ValidationException.class)
                .hasMessage("La página solicitada está fuera de rango.");
        verify(repository, never()).search(any());
    }

    @Test
    void usesTheMaximumItIsConfiguredWith() {
        var service = new ListAdminAuditService(repository, 50);

        assertThatThrownBy(() -> service.execute(pageOf(51)))
                .isInstanceOf(ValidationException.class)
                .hasMessage("El tamaño de página debe estar entre 1 y 50.");
    }

    @Test
    void refusesANonPositiveMaximum() {
        assertThatThrownBy(() -> new ListAdminAuditService(repository, 0))
                .isInstanceOf(IllegalArgumentException.class);
    }
}
