-- OLAP oferta academica test: fact_cursado.programa_oferta_sk and its exposure in the OLAP base.

BEGIN;

DO $$
DECLARE
    v_cols TEXT[];
    v_fact BIGINT;
    v_mv BIGINT;
    v_vw BIGINT;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_attribute a
        JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
        WHERE a.attrelid = 'dw.fact_cursado'::regclass
          AND a.attname = 'programa_oferta_sk' AND a.attnotnull
          AND regexp_replace(pg_get_expr(d.adbin, d.adrelid), '[()'']|::(bigint|integer)', '', 'g') = '-1'
    ) THEN
        RAISE EXCEPTION 'fact_cursado.programa_oferta_sk debe ser NOT NULL DEFAULT -1';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'fk_fact_cursado_programa_oferta'
          AND conrelid = 'dw.fact_cursado'::regclass
          AND confrelid = 'dw.dim_programa'::regclass
          AND contype = 'f' AND convalidated
    ) THEN
        RAISE EXCEPTION 'fk_fact_cursado_programa_oferta no existe o no está validada';
    END IF;

    IF to_regclass('dw.idx_fact_cursado_programa_oferta_sk') IS NULL THEN
        RAISE EXCEPTION 'Falta idx_fact_cursado_programa_oferta_sk';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_index
        WHERE indexrelid = to_regclass('dw.uq_mv_fact_cursado_olap_id')
          AND indrelid = 'dw.mv_fact_cursado_olap'::regclass
          AND indisunique
    ) THEN
        RAISE EXCEPTION 'Falta el índice único uq_mv_fact_cursado_olap_id';
    END IF;

    -- programa_oferta_sk es la última columna de la vista materializada y de la vista.
    SELECT array_agg(a.attname::text ORDER BY a.attnum) INTO v_cols
    FROM pg_attribute a
    WHERE a.attrelid = 'dw.mv_fact_cursado_olap'::regclass AND a.attnum > 0 AND NOT a.attisdropped;
    IF v_cols[array_length(v_cols, 1)] <> 'programa_oferta_sk'
       OR v_cols[17:19] <> ARRAY['grupo_degenerado', 'docente_sk', 'estudiante_reprobado_sk'] THEN
        RAISE EXCEPTION 'Columnas inesperadas en mv_fact_cursado_olap: %', v_cols;
    END IF;

    SELECT array_agg(column_name::text ORDER BY ordinal_position) INTO v_cols
    FROM information_schema.columns
    WHERE table_schema = 'dw' AND table_name = 'vw_fact_cursado_olap';
    -- 0077 appends nota_reprobado after programa_oferta_sk (the view has 21 columns).
    IF v_cols[array_length(v_cols, 1)] <> 'nota_reprobado'
       OR v_cols[array_length(v_cols, 1) - 1] <> 'programa_oferta_sk'
       OR array_length(v_cols, 1) <> 21
       OR v_cols[17:19] <> ARRAY['grupo_degenerado', 'docente_sk', 'estudiante_reprobado_sk'] THEN
        RAISE EXCEPTION 'Columnas inesperadas en vw_fact_cursado_olap: %', v_cols;
    END IF;

    SELECT COUNT(*) INTO v_fact FROM dw.fact_cursado;
    SELECT COUNT(*) INTO v_mv FROM dw.mv_fact_cursado_olap;
    SELECT COUNT(*) INTO v_vw FROM dw.vw_fact_cursado_olap;
    IF v_fact <> v_vw OR v_mv <> v_vw THEN
        RAISE EXCEPTION 'vw_fact_cursado_olap (%) no coincide con fact_cursado (%) y la vista materializada (%)',
            v_vw, v_fact, v_mv;
    END IF;

    IF EXISTS (
        SELECT 1 FROM information_schema.role_table_grants
        WHERE table_schema = 'dw'
          AND table_name IN ('mv_fact_cursado_olap', 'vw_fact_cursado_olap')
          AND grantee = 'PUBLIC'
    ) THEN
        RAISE EXCEPTION 'PUBLIC tiene privilegios sobre la base OLAP de cursado';
    END IF;
    IF NOT has_table_privilege('dw_reader', 'dw.vw_fact_cursado_olap', 'SELECT')
       OR NOT has_table_privilege('dw_reader', 'dw.mv_fact_cursado_olap', 'SELECT') THEN
        RAISE EXCEPTION 'dw_reader debe leer la base OLAP de cursado';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM etl_control.schema_migration WHERE version = '0075') THEN
        RAISE EXCEPTION 'La migración 0075 no fue registrada por el runner';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM etl_control.schema_migration WHERE version = '0077') THEN
        RAISE EXCEPTION 'La migración 0077 no fue registrada por el runner';
    END IF;

    -- 0077: nota_reprobado = nota_efectiva solo en filas reprobadas; NULL en el resto.
    IF EXISTS (
        SELECT 1 FROM dw.vw_fact_cursado_olap
        WHERE nota_reprobado IS DISTINCT FROM (CASE WHEN conteo_reprobado > 0 THEN nota_efectiva END)
    ) THEN
        RAISE EXCEPTION 'vw_fact_cursado_olap.nota_reprobado no coincide con nota_efectiva de las filas reprobadas';
    END IF;
END;
$$;

ROLLBACK;
