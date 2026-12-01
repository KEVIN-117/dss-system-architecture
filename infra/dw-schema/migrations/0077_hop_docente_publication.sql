-- 0077: OLAP-104 (#454) Hop loads dw.dim_docente and resolves docente_sk / programa_oferta_sk
-- on dw.fact_cursado (contratos 10 y 11 v2).
--
-- What changes, always by redefining the current objects (applied migrations are never edited):
--   * DIM_DOCENTE becomes a ninth publication batch (publication table check, staging
--     whitelist, sealing whitelist) placed with the dimensions, before the facts.
--   * reserve/resolve_hop_dimension_key know the 'docente' dimension (identity sequence of 0071).
--   * assert_hop_source_manifests / mark_hop_run_staging_ready require eleven manifests
--     (the nine of DW-001 plus academico.docentes and academico.dct_asignaciones) and nine batches.
--   * publish_hop_staged_run upserts DIM_DOCENTE (SCD1, contrato 10) and inserts
--     fact_cursado.docente_sk / programa_oferta_sk, which the 0011 column list silently dropped.
--     A prepared row without those keys falls back to -1 (UNKNOWN), never to NULL.
--   * The FACT_CURSADO chunk API merges the two keys into the staged rows after the existing
--     logic (0039/0042/0044/0060) ran. The assignment lookup itself (contrato 11 v2: owner
--     program, then student program, then -1) runs in Hop's OLTP read, because the DW database
--     cannot read academico.*; the DW only maps natural keys to surrogate keys and never raises.
--   * 0071 comments cited public.docentes; the OLTP table is academico.docentes.
--
-- Existing definitions are patched from pg_get_functiondef (same technique as 0045/0056/0058) so
-- every earlier patch of those functions is kept.

DO $$
BEGIN
    IF to_regclass('dw.dim_docente') IS NULL
       OR to_regclass('etl_work.hop_publication_batch') IS NULL
       OR NOT EXISTS (SELECT 1 FROM information_schema.columns
                      WHERE table_schema = 'dw' AND table_name = 'fact_cursado'
                        AND column_name = 'docente_sk')
       OR NOT EXISTS (SELECT 1 FROM information_schema.columns
                      WHERE table_schema = 'dw' AND table_name = 'fact_cursado'
                        AND column_name = 'programa_oferta_sk')
       OR to_regprocedure('etl_control.publish_hop_staged_run(uuid,uuid,text)') IS NULL
       OR to_regprocedure('etl_control.mark_hop_run_staging_ready(uuid)') IS NULL
       OR to_regprocedure('etl_control.assert_hop_source_manifests(uuid)') IS NULL
       OR to_regprocedure('etl_control.stage_hop_fact_coursework_batch(uuid,jsonb)') IS NULL THEN
        RAISE EXCEPTION '0077 requires 0011, 0016, 0060, 0071, 0072 and 0076';
    END IF;
END;
$$;

SET ROLE dw_owner;

-- 1. DIM_DOCENTE is an accepted publication target.
ALTER TABLE etl_work.hop_publication_batch DROP CONSTRAINT IF EXISTS ck_hop_publication_target;
ALTER TABLE etl_work.hop_publication_batch ADD CONSTRAINT ck_hop_publication_target CHECK (
    target_code IN (
        'DIM_ESTUDIANTE', 'DIM_PROGRAMA', 'DIM_MATERIA', 'DIM_PERIODO_ACADEMICO',
        'DIM_ADMISION', 'DIM_DOCENTE', 'FACT_ADMISION', 'FACT_CURSADO', 'FACT_RETENCION_DESERCION'
    )
);

-- 2. Patch the current definitions in place (idempotent: skipped once DIM_DOCENTE is present).
DO $$
DECLARE
    v_fn TEXT;
    v_def TEXT;
    v_patches TEXT[];
    v_needle TEXT;
    v_i INTEGER;
    v_occurrences INTEGER;
    c_list_old CONSTANT TEXT := $q$'DIM_ADMISION', 'FACT_ADMISION'$q$;
    c_list_new CONSTANT TEXT := $q$'DIM_ADMISION', 'DIM_DOCENTE', 'FACT_ADMISION'$q$;
BEGIN
    FOREACH v_fn IN ARRAY ARRAY[
        'etl_control.stage_hop_publication_row(uuid,character varying,bigint,character varying,text,jsonb)',
        'etl_control.seal_hop_publication_batch(uuid,character varying,bigint)',
        'etl_control.reserve_hop_dimension_key(character varying)',
        'etl_control.resolve_hop_dimension_key(character varying,text)',
        'etl_control.mark_hop_run_staging_ready(uuid)',
        'etl_control.publish_hop_staged_run(uuid,uuid,text)'
    ] LOOP
        v_def := pg_get_functiondef(v_fn::regprocedure);
        IF position('DIM_DOCENTE' IN v_def) > 0 OR position('dim_docente' IN v_def) > 0 THEN
            CONTINUE;
        END IF;

        v_patches := CASE v_fn
            WHEN 'etl_control.stage_hop_publication_row(uuid,character varying,bigint,character varying,text,jsonb)' THEN
                ARRAY[c_list_old, c_list_new]
            WHEN 'etl_control.seal_hop_publication_batch(uuid,character varying,bigint)' THEN
                ARRAY[c_list_old, c_list_new]
            WHEN 'etl_control.reserve_hop_dimension_key(character varying)' THEN
                ARRAY[
                    $q$        WHEN 'admision' THEN 'dw.dim_admision_admision_sk_seq'$q$,
                    $q$        WHEN 'admision' THEN 'dw.dim_admision_admision_sk_seq'
        WHEN 'docente' THEN 'dw.dim_docente_docente_sk_seq'$q$
                ]
            WHEN 'etl_control.resolve_hop_dimension_key(character varying,text)' THEN
                ARRAY[
                    $q$        ELSE
            RAISE EXCEPTION 'Dimensión no autorizada para resolver surrogate key'$q$,
                    $q$        WHEN 'docente' THEN
            SELECT docente_sk INTO v_key
            FROM dw.dim_docente
            WHERE member_type = 'STANDARD' AND id_docente = p_natural_key::INTEGER;
        ELSE
            RAISE EXCEPTION 'Dimensión no autorizada para resolver surrogate key'$q$
                ]
            WHEN 'etl_control.mark_hop_run_staging_ready(uuid)' THEN
                ARRAY[
                    c_list_old, c_list_new,
                    $q$status = 'COMPLETO') <> 9$q$, $q$status = 'COMPLETO') <> 11$q$,
                    $q$requiere nueve manifiestos completos$q$, $q$requiere once manifiestos completos$q$,
                    $q$requiere ocho lotes sellados$q$, $q$requiere nueve lotes sellados$q$,
                    $q$'required_source_manifests', 9,$q$, $q$'required_source_manifests', 11,$q$,
                    $q$'complete_source_manifests', 9,$q$, $q$'complete_source_manifests', 11,$q$
                ]
            WHEN 'etl_control.publish_hop_staged_run(uuid,uuid,text)' THEN
                ARRAY[
                    c_list_old, c_list_new,
                    $q$v_expected[1:5]$q$, $q$v_expected[1:6]$q$,
                    $q$requiere los ocho lotes preparados$q$, $q$requiere los nueve lotes preparados$q$,
                    $q$            END CASE;$q$,
                    $q$            WHEN 'DIM_DOCENTE' THEN
                INSERT INTO dw.dim_docente
                SELECT (jsonb_populate_record(NULL::dw.dim_docente, r.record_data)).*
                FROM etl_work.hop_publication_row r
                WHERE r.run_id = p_run_id AND r.target_code = v_target AND r.operation IN ('INSERT','UPSERT')
                ON CONFLICT (docente_sk) DO UPDATE SET
                    member_type=EXCLUDED.member_type, technical_label=EXCLUDED.technical_label,
                    id_docente=EXCLUDED.id_docente, nombre_completo=EXCLUDED.nombre_completo,
                    abre_titulo=EXCLUDED.abre_titulo, estado=EXCLUDED.estado,
                    tiempo_codigo=EXCLUDED.tiempo_codigo, dedicacion=EXCLUDED.dedicacion,
                    id_programa_adscripcion=EXCLUDED.id_programa_adscripcion,
                    source_run_id=p_run_id, updated_at=clock_timestamp();
            END CASE;$q$,
                    $q$es_reprobado, es_abandono, es_repeticion, conteo_intento, run_id$q$,
                    $q$es_reprobado, es_abandono, es_repeticion, conteo_intento, run_id,
        docente_sk, programa_oferta_sk /* 0077 */$q$,
                    $q$x.es_abandono, x.es_repeticion, x.conteo_intento, p_run_id$q$,
                    $q$x.es_abandono, x.es_repeticion, x.conteo_intento, p_run_id,
        coalesce(x.docente_sk, -1), coalesce(x.programa_oferta_sk, -1)$q$
                ]
        END CASE;

        FOR v_i IN 1..cardinality(v_patches) BY 2 LOOP
            v_needle := v_patches[v_i];
            v_occurrences := (length(v_def) - length(replace(v_def, v_needle, ''))) / length(v_needle);
            IF v_occurrences <> 1 THEN
                RAISE EXCEPTION '0077 expected exactly one occurrence of % in %, found %',
                    left(v_needle, 60), v_fn, v_occurrences;
            END IF;
            v_def := replace(v_def, v_needle, v_patches[v_i + 1]);
        END LOOP;
        EXECUTE v_def;
    END LOOP;
END;
$$;

-- 3. Eleven source manifests: the nine of DW-001 plus the two OLAP sources.
CREATE OR REPLACE FUNCTION etl_control.assert_hop_source_manifests(
    p_run_id UUID
)
RETURNS SMALLINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, etl_control
AS $$
DECLARE
    v_count INTEGER;
BEGIN
    SELECT count(*) INTO v_count
    FROM etl_control.etl_source_manifest m
    WHERE m.run_id = p_run_id;

    IF v_count <> 11 THEN
        RAISE EXCEPTION 'El flujo directo requiere exactamente once manifiestos; encontrados: %', v_count
            USING ERRCODE = '23514';
    END IF;

    IF EXISTS (
        WITH expected(contract_id, source_schema, source_object) AS (
            VALUES
                ('public.uatf_datos', 'public', 'uatf_datos'),
                ('academico.alumnos', 'academico', 'alumnos'),
                ('public.postulantes', 'public', 'postulantes'),
                ('academico.alm_programas', 'academico', 'alm_programas'),
                ('academico.pln_materias', 'academico', 'pln_materias'),
                ('academico.notas_planilla', 'academico', 'notas_planilla'),
                ('academico.alm_programas_facultades', 'academico', 'alm_programas_facultades'),
                ('public.prs_colegios', 'public', 'prs_colegios'),
                ('public.lugar_localidad', 'public', 'lugar_localidad'),
                ('academico.docentes', 'academico', 'docentes'),
                ('academico.dct_asignaciones', 'academico', 'dct_asignaciones')
        )
        SELECT 1
        FROM expected e
        LEFT JOIN etl_control.etl_source_manifest m
          ON m.run_id = p_run_id AND m.source_contract_id = e.contract_id
        WHERE m.manifest_id IS NULL
           OR m.source_schema <> e.source_schema
           OR m.source_object <> e.source_object
           OR m.status <> 'COMPLETO'
           OR m.record_count IS NULL
           OR m.source_schema_sha256 IS NULL
    ) OR EXISTS (
        SELECT 1 FROM etl_control.etl_source_manifest m
        WHERE m.run_id = p_run_id
          AND m.source_contract_id NOT IN (
              'public.uatf_datos', 'academico.alumnos', 'public.postulantes',
              'academico.alm_programas', 'academico.pln_materias',
              'academico.notas_planilla', 'academico.alm_programas_facultades',
              'public.prs_colegios', 'public.lugar_localidad',
              'academico.docentes', 'academico.dct_asignaciones'
          )
    ) THEN
        RAISE EXCEPTION 'Falta un manifiesto completo esperado o hay un contrato fuente no autorizado'
            USING ERRCODE = '23514';
    END IF;

    RETURN 11;
END;
$$;

-- 4. Non-raising resolvers for the fact keys. A key that is not staged in this run and not in
-- the dimension maps to the technical UNKNOWN member (-1); the wrapper below never rejects a
-- cursado for lacking a teacher or an offering program.
CREATE OR REPLACE FUNCTION etl_control.resolve_hop_fact_docente_key(
    p_run_id UUID,
    p_id_docente INTEGER
)
RETURNS BIGINT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, etl_control, etl_work, dw
AS $$
DECLARE
    v_key BIGINT;
BEGIN
    IF p_id_docente IS NULL OR p_id_docente = 0 THEN
        RETURN -1;
    END IF;

    -- Prefer this run's prepared member so the fact points at the SK the publisher inserts.
    SELECT min((r.record_data->>'docente_sk')::bigint) INTO v_key
    FROM etl_work.hop_publication_row r
    WHERE r.run_id = p_run_id AND r.target_code = 'DIM_DOCENTE'
      AND r.operation IN ('INSERT', 'UPSERT')
      AND r.natural_key = p_id_docente::text
      AND r.record_data->>'member_type' = 'STANDARD';
    IF v_key IS NOT NULL THEN
        RETURN v_key;
    END IF;

    SELECT d.docente_sk INTO v_key
    FROM dw.dim_docente d
    WHERE d.member_type = 'STANDARD' AND d.id_docente = p_id_docente;
    RETURN coalesce(v_key, -1);
END;
$$;

CREATE OR REPLACE FUNCTION etl_control.resolve_hop_fact_programa_oferta_key(
    p_run_id UUID,
    p_id_programa TEXT
)
RETURNS BIGINT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, etl_control, etl_work, dw
AS $$
DECLARE
    v_key BIGINT;
    v_id_programa TEXT := nullif(btrim(p_id_programa), '');
BEGIN
    IF v_id_programa IS NULL THEN
        RETURN -1;
    END IF;

    SELECT min((r.record_data->>'programa_sk')::bigint) INTO v_key
    FROM etl_work.hop_publication_row r
    WHERE r.run_id = p_run_id AND r.target_code = 'DIM_PROGRAMA'
      AND r.operation IN ('INSERT', 'UPSERT')
      AND r.natural_key = v_id_programa
      AND r.record_data->>'member_type' = 'STANDARD';
    IF v_key IS NOT NULL THEN
        RETURN v_key;
    END IF;

    SELECT p.programa_sk INTO v_key
    FROM dw.dim_programa p
    WHERE p.member_type = 'STANDARD' AND btrim(p.id_programa) = v_id_programa;
    RETURN coalesce(v_key, -1);
END;
$$;

-- 5. FACT_CURSADO chunk API: keep the 0060 behavior under a new name and merge the OLAP keys.
DO $$
BEGIN
    IF to_regprocedure('etl_control.stage_hop_fact_coursework_batch_partials(uuid,jsonb)') IS NULL THEN
        ALTER FUNCTION etl_control.stage_hop_fact_coursework_batch(UUID, JSONB)
            RENAME TO stage_hop_fact_coursework_batch_partials;
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION etl_control.stage_hop_fact_coursework_batch(
    p_run_id UUID,
    p_rows JSONB
)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, etl_control, etl_work, dw
AS $$
DECLARE
    v_inserted BIGINT;
    v_teacher_keys JSONB;
    v_offering_keys JSONB;
BEGIN
    -- Validation, dimension keys, SCD2 student and partial-grade sanitation (0039-0060).
    v_inserted := etl_control.stage_hop_fact_coursework_batch_partials(p_run_id, p_rows);

    -- docente_sk: one resolver call per distinct teacher; absent, 0 or unmapped -> -1.
    SELECT coalesce(jsonb_object_agg(k, etl_control.resolve_hop_fact_docente_key(p_run_id, k::integer)), '{}'::jsonb)
    INTO v_teacher_keys
    FROM (SELECT DISTINCT e->'source_data'->>'id_docente_asignado' AS k
          FROM jsonb_array_elements(p_rows) AS e
          WHERE (e->'source_data'->>'id_docente_asignado') ~ '^[0-9]{1,9}$') AS s;

    -- programa_oferta_sk: program that owns the materia; absent or unmapped -> -1.
    SELECT coalesce(jsonb_object_agg(k, etl_control.resolve_hop_fact_programa_oferta_key(p_run_id, k)), '{}'::jsonb)
    INTO v_offering_keys
    FROM (SELECT DISTINCT btrim(e->'source_data'->>'id_programa_materia') AS k
          FROM jsonb_array_elements(p_rows) AS e
          WHERE nullif(btrim(e->'source_data'->>'id_programa_materia'), '') IS NOT NULL) AS s;

    UPDATE etl_work.hop_publication_row r
    SET record_data = r.record_data || jsonb_build_object(
        'docente_sk', coalesce((v_teacher_keys->>c.teacher)::bigint, -1),
        'programa_oferta_sk', coalesce((v_offering_keys->>c.offering)::bigint, -1)
    )
    FROM (
        SELECT (e->'source_data'->>'id_matricula')::integer AS id_matricula,
               e->'source_data'->>'id_docente_asignado' AS teacher,
               btrim(e->'source_data'->>'id_programa_materia') AS offering
        FROM jsonb_array_elements(p_rows) AS e
    ) AS c
    WHERE r.run_id = p_run_id AND r.target_code = 'FACT_CURSADO' AND r.operation = 'INSERT'
      AND r.natural_key = c.id_matricula::text;
    RETURN v_inserted;
END;
$$;

ALTER FUNCTION etl_control.resolve_hop_fact_docente_key(UUID, INTEGER) OWNER TO dw_owner;
ALTER FUNCTION etl_control.resolve_hop_fact_programa_oferta_key(UUID, TEXT) OWNER TO dw_owner;
ALTER FUNCTION etl_control.assert_hop_source_manifests(UUID) OWNER TO dw_owner;
ALTER FUNCTION etl_control.stage_hop_fact_coursework_batch(UUID, JSONB) OWNER TO dw_owner;
ALTER FUNCTION etl_control.stage_hop_fact_coursework_batch_partials(UUID, JSONB) OWNER TO dw_owner;

-- 6. 0071 cited public.docentes; the contract source is academico.docentes.
COMMENT ON TABLE dw.dim_docente IS
    '0071/0077: dimensión de docente (contrato 10, academico.docentes). Dato personal: el nombre solo se muestra dentro del alcance académico con k>=5, regla aplicada por el BFF. docente_sk = -1 significa sin asignación docente.';
COMMENT ON COLUMN dw.dim_docente.id_docente IS
    '0071/0077: clave natural academico.docentes.id_docente (miembros STANDARD).';

RESET ROLE;

REVOKE ALL ON FUNCTION etl_control.resolve_hop_fact_docente_key(UUID, INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION etl_control.resolve_hop_fact_programa_oferta_key(UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION etl_control.assert_hop_source_manifests(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION etl_control.stage_hop_fact_coursework_batch(UUID, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION etl_control.stage_hop_fact_coursework_batch_partials(UUID, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION etl_control.stage_hop_fact_coursework_batch_partials(UUID, JSONB) FROM dw_hop_runtime;
GRANT EXECUTE ON FUNCTION etl_control.stage_hop_fact_coursework_batch(UUID, JSONB) TO dw_hop_runtime;

COMMENT ON FUNCTION etl_control.resolve_hop_fact_docente_key(UUID, INTEGER) IS
    '0077: surrogate key of the teacher staged in this run (DIM_DOCENTE) or published in dw.dim_docente; -1 when absent, 0 or unknown. Never raises.';
COMMENT ON FUNCTION etl_control.resolve_hop_fact_programa_oferta_key(UUID, TEXT) IS
    '0077: programa_sk of the program that owns the materia (staged DIM_PROGRAMA first, then dw.dim_programa); -1 when absent or unknown. Never raises.';
COMMENT ON FUNCTION etl_control.stage_hop_fact_coursework_batch_partials(UUID, JSONB) IS
    'FACT_CURSADO batch staging with partial-grade sanitation (0060). Called only by stage_hop_fact_coursework_batch().';
COMMENT ON FUNCTION etl_control.stage_hop_fact_coursework_batch(UUID, JSONB) IS
    'Stages a chunk of FACT_CURSADO rows (0039-0060) and merges docente_sk (source id_docente_asignado, resolved by contrato 11 v2 in Hop) and programa_oferta_sk (source id_programa_materia); both default to -1 (0077).';
COMMENT ON FUNCTION etl_control.assert_hop_source_manifests(UUID) IS
    'Internal gate requiring the exact eleven approved contracts (nine DW-001 plus docentes and dct_asignaciones), complete with counts and source schema hashes.';
COMMENT ON FUNCTION etl_control.publish_hop_staged_run(UUID, UUID, TEXT) IS
    'Atomic Hop publisher. Revalidates and locks the fencing lease, applies nine sealed prepared batches (six dimensions, three facts), replaces only the requested fact scope, releases the lease and completes the execution in one transaction.';

DO $$
BEGIN
    IF has_function_privilege('dw_hop_runtime', 'etl_control.stage_hop_fact_coursework_batch_partials(uuid,jsonb)', 'EXECUTE')
       OR NOT has_function_privilege('dw_hop_runtime', 'etl_control.stage_hop_fact_coursework_batch(uuid,jsonb)', 'EXECUTE')
       OR has_function_privilege('dw_hop_runtime', 'etl_control.resolve_hop_fact_docente_key(uuid,integer)', 'EXECUTE') THEN
        RAISE EXCEPTION '0077 privileges are not as expected';
    END IF;
END;
$$;
