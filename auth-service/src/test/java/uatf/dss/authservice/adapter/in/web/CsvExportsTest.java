package uatf.dss.authservice.adapter.in.web;

import org.junit.jupiter.api.Test;
import uatf.dss.authservice.application.service.AdminAuditRecorder;
import uatf.dss.authservice.domain.exception.upstream.ExportAuditUnavailableException;
import uatf.dss.authservice.domain.model.audit.AuditActor;
import uatf.dss.authservice.domain.model.audit.AuditTargetType;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class CsvExportsTest {

    private static final AdminAuditRecorder.Operation OPERATION = new AdminAuditRecorder.Operation(
            new AuditActor("kc-1", "ana.admin", "203.0.113.9"), "USERS_EXPORTED", AuditTargetType.USER, null,
            () -> Map.of("filters", ""));

    private final AdminAuditRecorder.PendingAudit audit = mock(AdminAuditRecorder.PendingAudit.class);

    @Test
    void successCompletesTheAuditWithTheRowCountAfterTheBytesAreWritten() throws Exception {
        var out = new ByteArrayOutputStream();

        CsvExports.audited(audit, stream -> {
            stream.write('x');
            verify(audit, never()).succeeded(any());
            return 5L;
        }).writeTo(out);

        assertThat(out.toByteArray()).containsExactly('x');
        verify(audit).succeeded(Map.of("rows", 5L));
        verify(audit, never()).failed(any());
    }

    @Test
    void ioFailureCompletesTheAuditAsFailureAndIsRethrown() {
        IOException broken = new IOException("Broken pipe");

        assertThatThrownBy(() -> CsvExports.audited(audit, stream -> {
            throw broken;
        }).writeTo(new ByteArrayOutputStream()))
                .isInstanceOf(UncheckedIOException.class).hasCause(broken);

        verify(audit).failed(any(UncheckedIOException.class));
        verify(audit, never()).succeeded(any());
    }

    @Test
    void anyOtherFailureCompletesTheAuditAsFailureAndIsRethrown() {
        IllegalStateException failure = new IllegalStateException("query failed");

        assertThatThrownBy(() -> CsvExports.audited(audit, stream -> {
            throw failure;
        }).writeTo(new ByteArrayOutputStream())).isSameAs(failure);

        verify(audit).failed(failure);
        verify(audit, never()).succeeded(any());
    }

    @Test
    void beginAuditFailureBecomesAServiceUnavailableError() {
        AdminAuditRecorder recorder = mock(AdminAuditRecorder.class);
        when(recorder.begin(OPERATION)).thenThrow(new IllegalStateException("db down"));

        assertThatThrownBy(() -> CsvExports.beginAudit(recorder, OPERATION))
                .isInstanceOf(ExportAuditUnavailableException.class)
                .hasMessage("No se pudo registrar la auditoría de la exportación; inténtalo más tarde.")
                .extracting(e -> ((ExportAuditUnavailableException) e).getHttpStatus()).isEqualTo(503);
    }

    @Test
    void beginAuditReturnsTheHandleOnSuccess() {
        AdminAuditRecorder recorder = mock(AdminAuditRecorder.class);
        when(recorder.begin(OPERATION)).thenReturn(audit);

        assertThat(CsvExports.beginAudit(recorder, OPERATION)).isSameAs(audit);
    }
}
