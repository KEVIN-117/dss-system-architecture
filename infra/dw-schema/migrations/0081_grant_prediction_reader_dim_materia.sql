-- PRED-116: allow the read-only prediction DW role to read dw.dim_materia
-- for COURSE_FAILURE and COURSE_FINAL_GRADE dataset extraction.
DO $$
BEGIN
    IF to_regclass('dw.dim_materia') IS NULL THEN
        RAISE EXCEPTION '0081 requires dw.dim_materia';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dw_prediction_reader') THEN
        RAISE EXCEPTION '0081 requires the dw_prediction_reader role from 0031';
    END IF;
END;
$$;

GRANT SELECT ON TABLE dw.dim_materia TO dw_prediction_reader;
