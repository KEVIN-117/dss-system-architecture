-- 0072: OLAP-103 expose grupo, docente and a distinct-failed-student key in the
-- OLAP coursework base. The first 16 columns keep name, type and order (0051);
-- the new ones are appended. The refresh in mature_hop_retention_labels refers to
-- dw.mv_fact_cursado_olap by name, so names stay identical.

DO $$
BEGIN
    IF to_regclass('dw.mv_fact_cursado_olap') IS NULL
       OR NOT EXISTS (SELECT 1 FROM information_schema.columns
                      WHERE table_schema = 'dw' AND table_name = 'fact_cursado'
                        AND column_name = 'docente_sk') THEN
        RAISE EXCEPTION '0072 requires 0051 and 0071';
    END IF;
END;
$$;

SET ROLE dw_owner;

DROP MATERIALIZED VIEW IF EXISTS dw.mv_fact_cursado_olap CASCADE;
CREATE MATERIALIZED VIEW dw.mv_fact_cursado_olap AS
SELECT f.fact_cursado_id,
    f.estudiante_sk,
    f.programa_sk,
    f.materia_sk,
    f.periodo_academico_sk,
    f.conteo_intento,
    (CASE WHEN f.nota_final IS NOT NULL THEN f.conteo_intento::integer ELSE 0 END)::smallint AS conteo_calificado,
    (CASE WHEN f.es_aprobado IS TRUE THEN f.conteo_intento::integer ELSE 0 END)::smallint AS conteo_aprobado,
    (CASE WHEN f.es_reprobado IS TRUE THEN f.conteo_intento::integer ELSE 0 END)::smallint AS conteo_reprobado,
    (CASE WHEN f.es_repeticion IS TRUE THEN f.conteo_intento::integer ELSE 0 END)::smallint AS conteo_repeticion,
    (CASE WHEN f.es_abandono IS TRUE THEN f.conteo_intento::integer ELSE 0 END)::smallint AS conteo_abandono,
    f.nota_final,
    (CASE WHEN f.es_repeticion IS NOT NULL THEN f.conteo_intento::integer ELSE 0 END)::smallint AS conteo_repeticion_conocida,
    (CASE WHEN f.es_abandono IS NOT NULL THEN f.conteo_intento::integer ELSE 0 END)::smallint AS conteo_abandono_conocido,
    CASE WHEN GREATEST(f.nota_final, f.nota_complementaria, f.nota_examen_mesa) > 0
         THEN GREATEST(f.nota_final, f.nota_complementaria, f.nota_examen_mesa) END AS nota_efectiva,
    (CASE WHEN f.es_aprobado IS NOT NULL THEN f.conteo_intento::integer ELSE 0 END)::smallint AS conteo_con_resultado,
    -- 0072
    f.grupo_degenerado,
    f.docente_sk,
    CASE WHEN f.es_reprobado IS TRUE THEN f.estudiante_sk END AS estudiante_reprobado_sk
FROM dw.fact_cursado f;

CREATE UNIQUE INDEX uq_mv_fact_cursado_olap_id ON dw.mv_fact_cursado_olap (fact_cursado_id);
CREATE INDEX idx_mv_fact_cursado_olap_period ON dw.mv_fact_cursado_olap (periodo_academico_sk, programa_sk);
CREATE INDEX idx_mv_fact_cursado_olap_docente ON dw.mv_fact_cursado_olap (docente_sk);
ANALYZE dw.mv_fact_cursado_olap;

CREATE OR REPLACE VIEW dw.vw_fact_cursado_olap AS
SELECT m.fact_cursado_id, m.estudiante_sk, m.programa_sk, m.materia_sk, m.periodo_academico_sk,
       m.conteo_intento, m.conteo_calificado, m.conteo_aprobado, m.conteo_reprobado,
       m.conteo_repeticion, m.conteo_abandono, m.nota_final, m.conteo_repeticion_conocida,
       m.conteo_abandono_conocido, m.nota_efectiva, m.conteo_con_resultado,
       m.grupo_degenerado, m.docente_sk, m.estudiante_reprobado_sk
FROM dw.mv_fact_cursado_olap m;

ALTER MATERIALIZED VIEW dw.mv_fact_cursado_olap OWNER TO dw_owner;
ALTER VIEW dw.vw_fact_cursado_olap OWNER TO dw_owner;

REVOKE ALL ON dw.mv_fact_cursado_olap, dw.vw_fact_cursado_olap FROM PUBLIC;
GRANT SELECT ON dw.mv_fact_cursado_olap, dw.vw_fact_cursado_olap TO dw_reader;

COMMENT ON MATERIALIZED VIEW dw.mv_fact_cursado_olap IS
    '0072: narrow OLAP base of fact_cursado (adds grupo, docente and failed-student key); refreshed by mature_hop_retention_labels at each publication.';
COMMENT ON VIEW dw.vw_fact_cursado_olap IS
    '0072: OLAP coursework fact over mv_fact_cursado_olap, with grupo_degenerado, docente_sk and estudiante_reprobado_sk.';

RESET ROLE;
