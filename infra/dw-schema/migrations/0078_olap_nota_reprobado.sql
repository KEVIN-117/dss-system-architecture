-- 0078: OLAP-105 nota_reprobado. Appends one column to dw.vw_fact_cursado_olap so
-- Mondrian can average the grade of failed enrolments only: nota_efectiva when the
-- row is reprobado (conteo_reprobado > 0), NULL otherwise. AVG ignores NULLs, so the
-- measure "Nota promedio de reprobados" needs no calculated member.
-- Only the view is recreated; dw.mv_fact_cursado_olap is untouched (no refresh, no
-- dependency drop). CREATE OR REPLACE VIEW keeps the 20 existing columns in order.

DO $$
BEGIN
    IF to_regclass('dw.mv_fact_cursado_olap') IS NULL
       OR to_regclass('dw.vw_fact_cursado_olap') IS NULL
       OR NOT EXISTS (SELECT 1 FROM information_schema.columns
                      WHERE table_schema = 'dw' AND table_name = 'vw_fact_cursado_olap'
                        AND column_name = 'programa_oferta_sk') THEN
        RAISE EXCEPTION '0078 requires 0076';
    END IF;
END;
$$;

SET ROLE dw_owner;

CREATE OR REPLACE VIEW dw.vw_fact_cursado_olap AS
SELECT m.fact_cursado_id, m.estudiante_sk, m.programa_sk, m.materia_sk, m.periodo_academico_sk,
       m.conteo_intento, m.conteo_calificado, m.conteo_aprobado, m.conteo_reprobado,
       m.conteo_repeticion, m.conteo_abandono, m.nota_final, m.conteo_repeticion_conocida,
       m.conteo_abandono_conocido, m.nota_efectiva, m.conteo_con_resultado,
       m.grupo_degenerado, m.docente_sk, m.estudiante_reprobado_sk,
       m.programa_oferta_sk,
       -- 0078
       CASE WHEN m.conteo_reprobado > 0 THEN m.nota_efectiva END AS nota_reprobado
FROM dw.mv_fact_cursado_olap m;

ALTER VIEW dw.vw_fact_cursado_olap OWNER TO dw_owner;

REVOKE ALL ON dw.vw_fact_cursado_olap FROM PUBLIC;
GRANT SELECT ON dw.vw_fact_cursado_olap TO dw_reader;

COMMENT ON VIEW dw.vw_fact_cursado_olap IS
    '0078: OLAP coursework fact over mv_fact_cursado_olap (0076 columns plus nota_reprobado: nota_efectiva of failed enrolments, NULL otherwise).';

RESET ROLE;
