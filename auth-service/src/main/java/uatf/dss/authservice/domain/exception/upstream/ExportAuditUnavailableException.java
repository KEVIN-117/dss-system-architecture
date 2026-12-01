package uatf.dss.authservice.domain.exception.upstream;

import uatf.dss.authservice.domain.exception.DomainException;

/** The audit record of an export could not be written, so nothing is streamed. Maps to 503 Service Unavailable. */
public class ExportAuditUnavailableException extends DomainException {

    public ExportAuditUnavailableException() {
        super("No se pudo registrar la auditoría de la exportación; inténtalo más tarde.");
    }

    @Override
    public int getHttpStatus() {
        return 503;
    }
}
