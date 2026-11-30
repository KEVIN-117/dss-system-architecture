package uatf.dss.authservice.adapter.in.web;

import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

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

    private CsvExports() {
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
