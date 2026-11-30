package uatf.dss.authservice.domain.exception.validation;

import uatf.dss.authservice.domain.exception.DomainException;

/** An export matches more rows than the configured cap; nothing is streamed (422). */
public class ExportLimitExceededException extends DomainException {

    public ExportLimitExceededException(int maxRows) {
        super("La exportación supera el máximo de " + maxRows + " filas; aplica más filtros.");
    }

    @Override
    public int getHttpStatus() {
        return 422;
    }
}
