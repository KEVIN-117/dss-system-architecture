-- 0075: OLAP oferta académica. dw.fact_cursado.programa_oferta_sk is the program that
-- owns the materia (pln_materias.id_programa), a role-playing use of dw.dim_programa
-- next to programa_sk (the student's program). Real-data measurement M1: 3.82 % of
-- clean cursados belong to a materia owned by another program (shared service
-- program OJO). DEFAULT -1 (technical UNKNOWN member of dim_programa) keeps
-- etl_control.publish_hop_staged_run valid; Hop fills the real key in OLAP-104.
-- The OLAP base is recreated with the same 19 columns as 0072 plus the new key last.

DO $$
BEGIN
    IF to_regclass('dw.mv_fact_cursado_olap') IS NULL
       OR to_regclass('dw.dim_programa') IS NULL
       OR NOT EXISTS (SELECT 1 FROM information_schema.columns
                      WHERE table_schema = 'dw' AND table_name = 'fact_cursado'
                        AND column_name = 'docente_sk') THEN
        RAISE EXCEPTION '0075 requires 0004, 0071 and 0072';
    END IF;
END;
$$;

SET ROLE dw_owner;

ALTER TABLE dw.fact_cursado ADD COLUMN IF NOT EXISTS programa_oferta_sk BIGINT NOT NULL DEFAULT -1;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'fk_fact_cursado_programa_oferta'
          AND conrelid = 'dw.fact_cursado'::regclass
    ) THEN
        ALTER TABLE dw.fact_cursado
            ADD CONSTRAINT fk_fact_cursado_programa_oferta
            FOREIGN KEY (programa_oferta_sk) REFERENCES dw.dim_programa (programa_sk)
            ON DELETE RESTRICT NOT VALID;
    END IF;
END;
$$;

ALTER TABLE dw.fact_cursado VALIDATE CONSTRAINT fk_fact_cursado_programa_oferta;

CREATE INDEX IF NOT EXISTS idx_fact_cursado_programa_oferta_sk ON dw.fact_cursado (programa_oferta_sk);

COMMENT ON COLUMN dw.fact_cursado.programa_oferta_sk IS
    '0075: programa dueño de la materia (pln_materias.id_programa), distinto de programa_sk cuando el estudiante cursa una materia de otro programa; -1 hasta que OLAP-104 (Hop) lo cargue.';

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
    CASE WHEN f.es_reprobado IS TRUE THEN f.estudiante_sk END AS estudiante_reprobado_sk,
    -- 0075
    f.programa_oferta_sk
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
       m.grupo_degenerado, m.docente_sk, m.estudiante_reprobado_sk,
       m.programa_oferta_sk
FROM dw.mv_fact_cursado_olap m;

ALTER MATERIALIZED VIEW dw.mv_fact_cursado_olap OWNER TO dw_owner;
ALTER VIEW dw.vw_fact_cursado_olap OWNER TO dw_owner;

REVOKE ALL ON dw.mv_fact_cursado_olap, dw.vw_fact_cursado_olap FROM PUBLIC;
GRANT SELECT ON dw.mv_fact_cursado_olap, dw.vw_fact_cursado_olap TO dw_reader;

COMMENT ON MATERIALIZED VIEW dw.mv_fact_cursado_olap IS
    '0075: narrow OLAP base of fact_cursado (adds programa_oferta_sk to the 0072 columns); refreshed by mature_hop_retention_labels at each publication.';
COMMENT ON VIEW dw.vw_fact_cursado_olap IS
    '0075: OLAP coursework fact over mv_fact_cursado_olap, with grupo_degenerado, docente_sk, estudiante_reprobado_sk and programa_oferta_sk.';

RESET ROLE;
