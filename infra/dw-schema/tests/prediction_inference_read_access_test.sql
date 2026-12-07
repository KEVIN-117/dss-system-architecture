DO $$
DECLARE
    required_table text;
BEGIN
    FOREACH required_table IN ARRAY ARRAY[
        'dw.fact_cursado',
        'dw.fact_retencion_desercion',
        'dw.dim_estudiante',
        'dw.dim_programa',
        'dw.dim_periodo_academico',
        'dw.dim_materia',
        'dw.fact_admision',
        'etl_control.academic_period_closure',
        'etl_control.etl_execution'
    ] LOOP
        IF NOT has_table_privilege('dw_prediction_reader', required_table, 'SELECT') THEN
            RAISE EXCEPTION 'Prediction runtime lacks SELECT on %', required_table;
        END IF;
    END LOOP;
    IF has_table_privilege('dw_prediction_reader', 'dw.fact_cursado', 'INSERT')
       OR has_table_privilege('dw_prediction_reader', 'dw.fact_retencion_desercion', 'UPDATE')
       OR has_table_privilege('dw_prediction_reader', 'ml_workspace.training_job', 'INSERT')
       OR has_table_privilege('dw_prediction_reader', 'dw.dim_docente', 'SELECT') THEN
        RAISE EXCEPTION 'Prediction runtime has an unexpected DW privilege';
    END IF;
END;
$$;

SELECT 'Prediction inference grants are read-only and table-scoped' AS result;
