-- OLAP-103 integration test: dim_docente, fact_cursado.docente_sk and OLAP views. All fixtures are rolled back.

BEGIN;

CREATE ROLE dw_docente_untrusted_test NOLOGIN;

DO $$
DECLARE
    v_view TEXT;
    v_cols TEXT[];
    v_fact BIGINT;
    v_mv BIGINT;
    v_vw BIGINT;
BEGIN
    -- dim_docente: existencia, propietario y matriz de privilegios.
    IF to_regclass('dw.dim_docente') IS NULL THEN
        RAISE EXCEPTION 'No existe dw.dim_docente';
    END IF;
    IF (SELECT pg_get_userbyid(relowner) FROM pg_class
        WHERE oid = to_regclass('dw.dim_docente')) <> 'dw_owner' THEN
        RAISE EXCEPTION 'dw.dim_docente no pertenece a dw_owner';
    END IF;
    IF NOT has_table_privilege('dw_publisher', 'dw.dim_docente', 'SELECT')
       OR NOT has_table_privilege('dw_publisher', 'dw.dim_docente', 'INSERT')
       OR NOT has_table_privilege('dw_publisher', 'dw.dim_docente', 'UPDATE')
       OR NOT has_table_privilege('dw_publisher', 'dw.dim_docente', 'DELETE')
       OR NOT has_table_privilege('dw_reader', 'dw.dim_docente', 'SELECT')
       OR has_table_privilege('dw_reader', 'dw.dim_docente', 'INSERT')
       OR has_table_privilege('dw_reader', 'dw.dim_docente', 'UPDATE')
       OR has_table_privilege('dw_reader', 'dw.dim_docente', 'DELETE')
       OR has_table_privilege('dw_docente_untrusted_test', 'dw.dim_docente', 'SELECT') THEN
        RAISE EXCEPTION 'La matriz de privilegios de dw.dim_docente es incorrecta';
    END IF;
    IF EXISTS (
        SELECT 1 FROM information_schema.role_table_grants
        WHERE table_schema = 'dw'
          AND table_name IN ('dim_docente', 'mv_fact_cursado_olap', 'vw_fact_cursado_olap',
                             'vw_dim_materia_olap', 'vw_dim_docente_olap', 'vw_dim_periodo_olap')
          AND grantee = 'PUBLIC'
    ) THEN
        RAISE EXCEPTION 'PUBLIC tiene privilegios sobre objetos OLAP-103';
    END IF;

    -- Miembros técnicos exactos.
    IF (SELECT COUNT(*) FROM dw.dim_docente) <> 2
       OR (SELECT COUNT(*) FROM dw.dim_docente
           WHERE (docente_sk, member_type, technical_label) IN (
               (-1, 'UNKNOWN', 'Desconocido'), (0, 'NOT_APPLICABLE', 'No aplica')
           )) <> 2 THEN
        RAISE EXCEPTION 'dim_docente debe contener exactamente los miembros técnicos -1 y 0';
    END IF;

    -- fact_cursado.docente_sk NOT NULL DEFAULT -1 con FK validada.
    IF NOT EXISTS (
        SELECT 1 FROM pg_attribute a
        JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
        WHERE a.attrelid = 'dw.fact_cursado'::regclass
          AND a.attname = 'docente_sk' AND a.attnotnull
          AND regexp_replace(pg_get_expr(d.adbin, d.adrelid), '[()'']|::(bigint|integer)', '', 'g') = '-1'
    ) THEN
        RAISE EXCEPTION 'fact_cursado.docente_sk debe ser NOT NULL DEFAULT -1';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'fk_fact_cursado_docente'
          AND conrelid = 'dw.fact_cursado'::regclass
          AND contype = 'f' AND convalidated
    ) THEN
        RAISE EXCEPTION 'fk_fact_cursado_docente no existe o no está validada';
    END IF;

    -- Índice único requerido por REFRESH CONCURRENTLY.
    IF NOT EXISTS (
        SELECT 1 FROM pg_index
        WHERE indexrelid = to_regclass('dw.uq_mv_fact_cursado_olap_id')
          AND indrelid = 'dw.mv_fact_cursado_olap'::regclass
          AND indisunique
    ) THEN
        RAISE EXCEPTION 'Falta el índice único uq_mv_fact_cursado_olap_id';
    END IF;

    -- Conteos de filas coherentes.
    SELECT COUNT(*) INTO v_fact FROM dw.fact_cursado;
    SELECT COUNT(*) INTO v_mv FROM dw.mv_fact_cursado_olap;
    SELECT COUNT(*) INTO v_vw FROM dw.vw_fact_cursado_olap;
    IF v_fact <> v_vw OR v_mv <> v_vw THEN
        RAISE EXCEPTION 'vw_fact_cursado_olap (%) no coincide con fact_cursado (%) y la vista materializada (%)',
            v_vw, v_fact, v_mv;
    END IF;

    SELECT array_agg(column_name::text ORDER BY ordinal_position) INTO v_cols
    FROM information_schema.columns
    WHERE table_schema = 'dw' AND table_name = 'vw_fact_cursado_olap';
    IF v_cols[1:5] <> ARRAY['fact_cursado_id', 'estudiante_sk', 'programa_sk', 'materia_sk', 'periodo_academico_sk']
       OR v_cols[16] <> 'conteo_con_resultado'
       OR v_cols[17:19] <> ARRAY['grupo_degenerado', 'docente_sk', 'estudiante_reprobado_sk'] THEN
        RAISE EXCEPTION 'Columnas inesperadas en vw_fact_cursado_olap: %', v_cols;
    END IF;

    -- vw_dim_materia_olap no pierde filas.
    IF (SELECT COUNT(*) FROM dw.vw_dim_materia_olap) <> (SELECT COUNT(*) FROM dw.dim_materia) THEN
        RAISE EXCEPTION 'vw_dim_materia_olap perdió o duplicó filas de dim_materia';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM dw.vw_dim_materia_olap
                   WHERE materia_sk = -1 AND materia_etiqueta = 'Sin materia identificada') THEN
        RAISE EXCEPTION 'vw_dim_materia_olap no etiqueta el miembro -1';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM dw.vw_dim_docente_olap
                   WHERE docente_sk = -1 AND docente = 'Sin docente asignado') THEN
        RAISE EXCEPTION 'vw_dim_docente_olap no etiqueta el miembro -1';
    END IF;

    -- vw_dim_periodo_olap conserva las 5 columnas originales y agrega 3.
    SELECT array_agg(column_name::text ORDER BY ordinal_position) INTO v_cols
    FROM information_schema.columns
    WHERE table_schema = 'dw' AND table_name = 'vw_dim_periodo_olap';
    IF v_cols <> ARRAY['periodo_academico_sk', 'gestion', 'gestion_nombre', 'periodo', 'periodo_nombre',
                       'periodo_orden', 'periodo_corto', 'fecha_cierre'] THEN
        RAISE EXCEPTION 'Columnas inesperadas en vw_dim_periodo_olap: %', v_cols;
    END IF;

    -- Migraciones registradas.
    IF (SELECT COUNT(*) FROM etl_control.schema_migration
        WHERE version IN ('0070', '0071', '0072', '0073', '0074')) <> 5 THEN
        RAISE EXCEPTION 'Las migraciones 0070-0074 no fueron registradas por el runner';
    END IF;

    -- dw_reader puede leer las vistas nuevas.
    EXECUTE 'SET LOCAL ROLE dw_reader';
    FOREACH v_view IN ARRAY ARRAY['vw_fact_cursado_olap', 'vw_dim_materia_olap',
                                  'vw_dim_docente_olap', 'vw_dim_periodo_olap'] LOOP
        EXECUTE format('SELECT 1 FROM dw.%I LIMIT 1', v_view);
    END LOOP;
    EXECUTE 'RESET ROLE';
END;
$$;

-- Los miembros técnicos están protegidos.
DO $$
BEGIN
    BEGIN
        UPDATE dw.dim_docente SET nombre_completo = 'X' WHERE docente_sk = -1;
        RAISE EXCEPTION 'Se permitió modificar un miembro técnico de dim_docente';
    EXCEPTION WHEN SQLSTATE '55000' THEN
        NULL;
    END;
END;
$$;

-- Fixture: un docente STANDARD aparece en la vista con su nombre.
INSERT INTO dw.dim_docente (member_type, id_docente, nombre_completo, dedicacion)
VALUES ('STANDARD', 999001, 'Docente de Prueba', NULL);

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM dw.vw_dim_docente_olap
                   WHERE id_docente = 999001 AND docente = 'Docente de Prueba'
                     AND dedicacion = 'Sin dedicación registrada') THEN
        RAISE EXCEPTION 'vw_dim_docente_olap no expone al docente de prueba';
    END IF;
END;
$$;

ROLLBACK;
