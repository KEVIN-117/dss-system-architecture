-- #560 (0070, 0079): prediction export audit accepts STARTED, links terminal rows and stays append-only.
DO $$
DECLARE
    v_rejected BOOLEAN;
BEGIN
    IF to_regclass('ml_workspace.prediction_export_audit') IS NULL THEN
        RAISE EXCEPTION 'prediction_export_audit is missing';
    END IF;
    IF NOT has_table_privilege('dw_prediction_runtime', 'ml_workspace.prediction_export_audit', 'INSERT')
       OR NOT has_table_privilege('dw_prediction_runtime', 'ml_workspace.prediction_export_audit', 'SELECT')
       OR has_table_privilege('dw_prediction_runtime', 'ml_workspace.prediction_export_audit', 'UPDATE')
       OR has_table_privilege('dw_prediction_runtime', 'ml_workspace.prediction_export_audit', 'DELETE')
       OR has_table_privilege('dw_reader', 'ml_workspace.prediction_export_audit', 'SELECT') THEN
        RAISE EXCEPTION 'prediction_export_audit must be append-only for the runtime role';
    END IF;

    INSERT INTO ml_workspace.prediction_export_audit
        (export_id, actor_subject, program_ref, closure_id, event_code, outcome)
    VALUES ('00000000-0000-4000-8000-000000079001', 'tester', 'SIS', '42', 'PROGRAM_DROPOUT_NEXT_EXPECTED_CLOSURE', 'STARTED');
    INSERT INTO ml_workspace.prediction_export_audit
        (export_id, actor_subject, program_ref, closure_id, event_code, outcome, row_count, started_export_id)
    VALUES ('00000000-0000-4000-8000-000000079002', 'tester', 'SIS', '42', 'PROGRAM_DROPOUT_NEXT_EXPECTED_CLOSURE', 'SUCCESS', 4,
            '00000000-0000-4000-8000-000000079001');

    v_rejected := FALSE;
    BEGIN
        INSERT INTO ml_workspace.prediction_export_audit
            (export_id, actor_subject, program_ref, closure_id, event_code, outcome)
        VALUES ('00000000-0000-4000-8000-000000079003', 'tester', 'SIS', '42', 'PROGRAM_DROPOUT_NEXT_EXPECTED_CLOSURE', 'UNKNOWN');
    EXCEPTION WHEN check_violation THEN
        v_rejected := TRUE;
    END;
    IF NOT v_rejected THEN
        RAISE EXCEPTION 'Unknown export audit outcomes must be rejected';
    END IF;

    v_rejected := FALSE;
    BEGIN
        INSERT INTO ml_workspace.prediction_export_audit
            (export_id, actor_subject, program_ref, closure_id, event_code, outcome, started_export_id)
        VALUES ('00000000-0000-4000-8000-000000079004', 'tester', 'SIS', '42', 'PROGRAM_DROPOUT_NEXT_EXPECTED_CLOSURE', 'FAILURE',
                '00000000-0000-4000-8000-000000079999');
    EXCEPTION WHEN foreign_key_violation THEN
        v_rejected := TRUE;
    END;
    IF NOT v_rejected THEN
        RAISE EXCEPTION 'A terminal row must point to an existing STARTED row';
    END IF;

    DELETE FROM ml_workspace.prediction_export_audit
    WHERE export_id IN ('00000000-0000-4000-8000-000000079002', '00000000-0000-4000-8000-000000079001');
END;
$$;

SELECT 'prediction export audit STARTED outcome, link and grants are valid' AS result;
