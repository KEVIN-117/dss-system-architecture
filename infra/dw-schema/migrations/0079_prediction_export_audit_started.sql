-- Fail-closed export audit (#560): an export must leave a durable record BEFORE its first byte is sent.
--
-- prediction-service now appends a STARTED row once the export is authorized and refuses the export (503) if that
-- row cannot be stored. The terminal row (SUCCESS or FAILURE) points back to it through started_export_id. The
-- table stays append-only: the runtime role keeps SELECT and INSERT only.

DO $$
BEGIN
    IF to_regclass('ml_workspace.prediction_export_audit') IS NULL THEN
        RAISE EXCEPTION '0079 requires ml_workspace.prediction_export_audit from 0070';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dw_prediction_runtime') THEN
        RAISE EXCEPTION '0079 requires the dw_prediction_runtime role from 0026';
    END IF;
END;
$$;

SET ROLE dw_owner;

ALTER TABLE ml_workspace.prediction_export_audit
    DROP CONSTRAINT prediction_export_audit_outcome_check;
ALTER TABLE ml_workspace.prediction_export_audit
    ADD CONSTRAINT prediction_export_audit_outcome_check
        CHECK (outcome IN ('STARTED', 'SUCCESS', 'FAILURE', 'DENIED'));

ALTER TABLE ml_workspace.prediction_export_audit
    ADD COLUMN started_export_id UUID REFERENCES ml_workspace.prediction_export_audit (export_id);

CREATE INDEX prediction_export_audit_started_idx
    ON ml_workspace.prediction_export_audit (started_export_id)
    WHERE started_export_id IS NOT NULL;

COMMENT ON COLUMN ml_workspace.prediction_export_audit.started_export_id IS
    'export_id of the STARTED row this terminal row (SUCCESS or FAILURE) completes; NULL for STARTED and DENIED rows.';
COMMENT ON TABLE ml_workspace.prediction_export_audit IS
    'TBL-103.4 append-only audit of prediction CSV exports: actor, program/cut, filters, row count and outcome. A STARTED row is written before any data is sent (fail-closed); SUCCESS/FAILURE rows link to it.';

RESET ROLE;
