package uatf.dss.authservice.adapter.in.web;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

import uatf.dss.authservice.application.service.AdminAuditRecorder;
import uatf.dss.authservice.domain.exception.upstream.ExportAuditUnavailableException;

import java.io.IOException;
import java.io.OutputStream;
import java.io.UncheckedIOException;
import java.time.Clock;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.function.Consumer;

/** Shared plumbing of the CSV export endpoints: response headers, file name and the compact filter description. */
final class CsvExports {

    static final MediaType CSV = new MediaType("text", "csv", java.nio.charset.StandardCharsets.UTF_8);
    /** Rows read per query while streaming; bounded memory regardless of the cap. */
    static final int BATCH_SIZE = 100;

    private static final ZoneId ZONE = ZoneId.of("America/La_Paz");
    private static final DateTimeFormatter STAMP = DateTimeFormatter.ofPattern("yyyyMMdd-HHmm");

    private static final Logger log = LoggerFactory.getLogger(CsvExports.class);

    private CsvExports() {
    }

    /** Writes the CSV to {@code out} and returns how many data rows it wrote. */
    @FunctionalInterface
    interface CsvBody {
        long write(OutputStream out) throws IOException;
    }

    /**
     * Commits the {@code PENDING} audit row of an export. Fail closed: if it cannot be written the export is
     * refused with a 503 before any byte is sent.
     */
    static AdminAuditRecorder.PendingAudit beginAudit(AdminAuditRecorder recorder, AdminAuditRecorder.Operation operation) {
        try {
            return recorder.begin(operation);
        } catch (RuntimeException failure) {
            log.error("No se pudo registrar la auditoría previa de '{}'; la exportación se rechaza", operation.action(),
                    failure);
            throw new ExportAuditUnavailableException();
        }
    }

    /** The streamed body: completes the audit row with the row count, or with the failure that interrupted it. */
    static StreamingResponseBody audited(AdminAuditRecorder.PendingAudit audit, CsvBody csv) {
        return out -> {
            long written;
            try {
                written = csv.write(out);
            } catch (IOException failure) {
                var wrapped = new UncheckedIOException(failure);
                audit.failed(wrapped);
                throw wrapped;
            } catch (RuntimeException failure) {
                audit.failed(failure);
                throw failure;
            }
            audit.succeeded(Map.of("rows", written));
        };
    }

    static ResponseEntity<StreamingResponseBody> response(String resource, Clock clock, StreamingResponseBody body) {
        String filename = resource + "-" + STAMP.format(clock.instant().atZone(ZONE)) + ".csv";
        return ResponseEntity.ok()
                .contentType(CSV)
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + filename + "\"")
                .cacheControl(CacheControl.noStore())
                .body(body);
    }

    /** {@code key=value; key=value} of the non-empty parameters, for the audit trail. */
    static String describe(Consumer<Map<String, Object>> collector) {
        Map<String, Object> params = new LinkedHashMap<>();
        collector.accept(params);
        StringBuilder text = new StringBuilder();
        params.forEach((key, value) -> {
            if (value == null || value.toString().isBlank()) return;
            if (!text.isEmpty()) text.append("; ");
            text.append(key).append('=').append(value);
        });
        return text.toString();
    }
}
