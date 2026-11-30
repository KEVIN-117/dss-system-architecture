-- TBL-103.4 (#534): audit trail of CSV exports of published predictions.
--
-- prediction-service has no general admin audit; every export attempt (who, which program and cut, with which
-- filters, how many rows, and the outcome) leaves one append-only row here. Rows hold no student data: only the
-- search/filter text the caller sent. The runtime role can append and read them, never change or delete them.

DO $$
BEGIN
    IF to_regclass('ml_workspace.prediction_batch') IS NULL THEN
        RAISE EXCEPTION '0070 requires ml_workspace.prediction_batch from 0034';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dw_prediction_runtime') THEN
        RAISE EXCEPTION '0070 requires the dw_prediction_runtime role from 0026';
    END IF;
END;
$$;

SET ROLE dw_owner;

CREATE TABLE ml_workspace.prediction_export_audit (
    export_id UUID PRIMARY KEY,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    actor_subject TEXT NOT NULL CHECK (btrim(actor_subject) <> ''),
    actor_username TEXT,
    program_ref TEXT NOT NULL,
    closure_id TEXT NOT NULL,
    event_code TEXT NOT NULL,
    filters TEXT NOT NULL DEFAULT '',
    row_count INTEGER NOT NULL DEFAULT 0 CHECK (row_count >= 0),
    outcome TEXT NOT NULL CONSTRAINT prediction_export_audit_outcome_check
        CHECK (outcome IN ('SUCCESS', 'FAILURE', 'DENIED')),
    failure_reason TEXT
);
CREATE INDEX prediction_export_audit_occurred_idx ON ml_workspace.prediction_export_audit (occurred_at DESC);
CREATE INDEX prediction_export_audit_actor_idx ON ml_workspace.prediction_export_audit (actor_subject, occurred_at DESC);

REVOKE ALL ON ml_workspace.prediction_export_audit FROM PUBLIC, dw_ml_writer, dw_prediction_reader, dw_reader;
GRANT USAGE ON SCHEMA ml_workspace TO dw_prediction_runtime;
GRANT SELECT, INSERT ON ml_workspace.prediction_export_audit TO dw_prediction_runtime;

COMMENT ON TABLE ml_workspace.prediction_export_audit IS
    'TBL-103.4 append-only audit of prediction CSV exports: actor, program/cut, filters, row count and outcome.';

RESET ROLE;
