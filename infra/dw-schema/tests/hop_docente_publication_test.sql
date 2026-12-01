-- OLAP-104 / 0077: Hop publication of dim_docente and of fact_cursado.docente_sk /
-- programa_oferta_sk. Covers the DIM_DOCENTE whitelists and key reservation, the non-raising
-- resolvers, the chunk API merging the keys, and the atomic publisher inserting them.
-- Synthetic rows only; the whole test rolls back.
BEGIN;

INSERT INTO etl_control.academic_period_closure (
    gestion, periodo, created_by_subject, closure_reason
) VALUES (2093, 91, 'dsa:test', 'Prueba de publicación de docentes')
ON CONFLICT (gestion, periodo) DO NOTHING;

SELECT etl_control.transition_academic_period_closure(
    2093::smallint, 91::smallint, 'CERRADO'::varchar(16), 'dsa:test'::varchar(255),
    'Cierre de prueba para docentes', clock_timestamp() - interval '1 minute'
);

SELECT etl_control.create_hop_etl_execution(
    'a7600000-0000-0000-0000-000000000001'::uuid,
    'CIERRE_ACADEMICO'::varchar(24),
    (SELECT closure_id FROM etl_control.academic_period_closure
     WHERE gestion = 2093 AND periodo = 91),
    NULL, NULL, NULL, NULL, 'Prueba de publicación de docentes'
);
SELECT etl_control.start_hop_etl_execution(
    'a7600000-0000-0000-0000-000000000001'::uuid, 'Inicio prueba de docentes'
);

SET LOCAL ROLE dw_hop_runtime;

DO $$
DECLARE
    c_run CONSTANT UUID := 'a7600000-0000-0000-0000-000000000001';
    v_effective DATE;
    v_key BIGINT;
    v_period BIGINT;
    v_again BIGINT;
    v_staged BIGINT;
    v_failed BOOLEAN;
    v_i INTEGER;
BEGIN
    SELECT c.effective_at::date INTO v_effective
    FROM etl_control.academic_period_closure c WHERE c.gestion = 2093 AND c.periodo = 91;

    -- Source manifests: the gate now needs the nine DW-001 sources plus docentes and dct_asignaciones.
    FOR v_i IN 1..11 LOOP
        PERFORM etl_control.register_etl_source_manifest(c_run,
            (ARRAY['public.uatf_datos', 'academico.alumnos', 'public.postulantes',
                   'academico.alm_programas', 'academico.pln_materias', 'academico.notas_planilla',
                   'academico.alm_programas_facultades', 'public.prs_colegios',
                   'public.lugar_localidad', 'academico.docentes',
                   'academico.dct_asignaciones'])[v_i]::varchar(150),
            'v1'::varchar(64),
            (ARRAY['public', 'academico', 'public', 'academico', 'academico', 'academico',
                   'academico', 'public', 'public', 'academico', 'academico'])[v_i]::varchar(63),
            (ARRAY['uatf_datos', 'alumnos', 'postulantes', 'alm_programas', 'pln_materias',
                   'notas_planilla', 'alm_programas_facultades', 'prs_colegios',
                   'lugar_localidad', 'docentes', 'dct_asignaciones'])[v_i]::varchar(63),
            repeat('a', 64)::char(64), 'fixture-order'::text, 'COMPLETO'::varchar(16),
            repeat('b', 64)::char(64), NULL::smallint, NULL::smallint,
            NULL::timestamptz, 0::bigint, '{}'::jsonb);
    END LOOP;
    PERFORM etl_control.register_etl_execution_step(c_run, s.code::varchar(100), s.phase::varchar(20),
        'EXITOSO'::varchar(16), s.ord::smallint, 'fixture'::text, 'test'::varchar(255), '{}'::jsonb)
    FROM (VALUES ('extract', 'EXTRACCION', 1), ('transform', 'TRANSFORMACION', 2),
                 ('validate', 'VALIDACION', 3)) AS s(code, phase, ord);

    -- Key reservation / resolution for the new dimension.
    IF etl_control.resolve_hop_dimension_key('docente', NULL) IS NOT NULL THEN
        RAISE EXCEPTION 'Describe-only resolve of docente must return NULL without side effects';
    END IF;
    v_key := etl_control.resolve_hop_dimension_key('docente', '940100001');
    IF v_key IS NULL OR v_key <= 0 THEN
        RAISE EXCEPTION 'docente must reserve a positive surrogate key, got %', v_key;
    END IF;
    IF etl_control.reserve_hop_dimension_key('docente') <= v_key THEN
        RAISE EXCEPTION 'docente keys must come from the dim_docente identity sequence';
    END IF;

    -- DIM_DOCENTE is an accepted target for UPSERT but never for CLOSE.
    v_failed := FALSE;
    BEGIN
        PERFORM etl_control.stage_hop_publication_row(
            c_run, 'DIM_DOCENTE'::varchar(40), 99, 'CLOSE'::varchar(12), '1', '{"docente_sk": 1}'::jsonb);
    EXCEPTION WHEN insufficient_privilege THEN
        v_failed := TRUE;
    END;
    IF NOT v_failed THEN
        RAISE EXCEPTION 'DIM_DOCENTE must not accept CLOSE rows';
    END IF;
    PERFORM etl_control.stage_hop_publication_row(
        c_run, 'DIM_DOCENTE'::varchar(40), 1, 'UPSERT'::varchar(12), '940100001',
        jsonb_build_object(
            'docente_sk', v_key, 'member_type', 'STANDARD', 'technical_label', NULL,
            'id_docente', 940100001, 'nombre_completo', 'Docente Sintetico Uno',
            'abre_titulo', 'Lic.', 'estado', 'A', 'tiempo_codigo', 'TC',
            'dedicacion', 'Tiempo completo', 'id_programa_adscripcion', 'TOF',
            'source_run_id', c_run, 'created_at', clock_timestamp(), 'updated_at', clock_timestamp()));
    v_again := etl_control.resolve_hop_dimension_key('docente', '940100001');
    -- Not yet published: the resolver reserves again (the publisher is what makes it permanent).
    IF v_again IS NULL OR v_again = v_key THEN
        RAISE EXCEPTION 'An unpublished teacher must reserve a fresh key, got % and %', v_key, v_again;
    END IF;

    -- Dimensions the FACT_CURSADO batch resolves from this run.
    PERFORM etl_control.stage_hop_publication_row(
        c_run, 'DIM_PROGRAMA'::varchar(40), 1, 'UPSERT'::varchar(12), 'TSB',
        jsonb_build_object('programa_sk', etl_control.resolve_hop_dimension_key('programa', 'TSB'),
                           'member_type', 'STANDARD', 'id_programa', 'TSB', 'programa', 'Programa del estudiante',
                           'source_run_id', c_run, 'created_at', clock_timestamp(), 'updated_at', clock_timestamp()));
    PERFORM etl_control.stage_hop_publication_row(
        c_run, 'DIM_PROGRAMA'::varchar(40), 2, 'UPSERT'::varchar(12), 'TOF',
        jsonb_build_object('programa_sk', etl_control.resolve_hop_dimension_key('programa', 'TOF'),
                           'member_type', 'STANDARD', 'id_programa', 'TOF', 'programa', 'Programa dueño de la materia',
                           'source_run_id', c_run, 'created_at', clock_timestamp(), 'updated_at', clock_timestamp()));
    PERFORM etl_control.stage_hop_publication_row(
        c_run, 'DIM_MATERIA'::varchar(40), 1, 'UPSERT'::varchar(12), '976',
        jsonb_build_object('materia_sk', etl_control.resolve_hop_dimension_key('materia', '976'),
                           'member_type', 'STANDARD', 'id_materia', 976,
                           'source_run_id', c_run, 'created_at', clock_timestamp(), 'updated_at', clock_timestamp()));
    v_period := etl_control.resolve_hop_dimension_key('periodo_academico', '2093-91');
    PERFORM etl_control.stage_hop_publication_row(
        c_run, 'DIM_PERIODO_ACADEMICO'::varchar(40), 1, 'UPSERT'::varchar(12), '2093-91',
        jsonb_build_object('periodo_academico_sk', v_period,
                           'member_type', 'STANDARD', 'gestion', 2093, 'periodo', 91,
                           'source_run_id', c_run, 'created_at', clock_timestamp(), 'updated_at', clock_timestamp()));
    PERFORM etl_control.prepare_hop_student_scd2(c_run, jsonb_build_object(
        'id_alumno', 940100001, 'id_ra', 'RA76A', 'fec_inscripcion', v_effective - 30,
        'estado_academico', 'A', 'tipo_alumno', 'N', '_demographic_match', true));

    -- The chunk API merges both keys. Row 1: teacher and owner program known. Row 2: no
    -- assignment. Row 3: teacher/program not in any dimension. Row 4: id_docente_asignado = 0.
    v_staged := etl_control.stage_hop_fact_coursework_batch(c_run, jsonb_build_array(
        jsonb_build_object('row_ordinal', 1, 'source_data', jsonb_build_object(
            'id_matricula', 7601, 'id_gestion', 2093, 'id_periodo', 91, 'id_alumno', 940100001,
            'id_programa', 'TSB', 'id_materia', 976, 'grupo', 1, 'nota', 70, 'estado', 'A',
            'id_docente_asignado', 940100001, 'id_programa_materia', 'TOF')),
        jsonb_build_object('row_ordinal', 2, 'source_data', jsonb_build_object(
            'id_matricula', 7602, 'id_gestion', 2093, 'id_periodo', 91, 'id_alumno', 940100001,
            'id_programa', 'TSB', 'id_materia', 976, 'grupo', 2, 'nota', 70, 'estado', 'A',
            'id_docente_asignado', NULL, 'id_programa_materia', NULL)),
        jsonb_build_object('row_ordinal', 3, 'source_data', jsonb_build_object(
            'id_matricula', 7603, 'id_gestion', 2093, 'id_periodo', 91, 'id_alumno', 940100001,
            'id_programa', 'TSB', 'id_materia', 976, 'grupo', 3, 'nota', 70, 'estado', 'A',
            'id_docente_asignado', 940100099, 'id_programa_materia', 'ZZZ')),
        jsonb_build_object('row_ordinal', 4, 'source_data', jsonb_build_object(
            'id_matricula', 7604, 'id_gestion', 2093, 'id_periodo', 91, 'id_alumno', 940100001,
            'id_programa', 'TSB', 'id_materia', 976, 'grupo', 4, 'nota', 70, 'estado', 'A',
            'id_docente_asignado', 0, 'id_programa_materia', 'TSB'))));
    IF v_staged <> 4 THEN
        RAISE EXCEPTION 'Batch staging returned %, expected 4', v_staged;
    END IF;
    -- A fifth row staged without the OLAP keys must publish with -1, never NULL.
    PERFORM etl_control.stage_hop_publication_row(c_run, 'FACT_CURSADO'::varchar(40), 5, 'INSERT'::varchar(12), '7605',
        jsonb_build_object('estudiante_sk', -1, 'programa_sk', -1, 'materia_sk', -1,
            'periodo_academico_sk', v_period,
            'id_matricula_origen', 7605, 'estado_origen', 'A', 'conteo_intento', 1));
END;
$$;

RESET ROLE;

DO $$
DECLARE
    c_run CONSTANT UUID := 'a7600000-0000-0000-0000-000000000001';
    v_teacher BIGINT;
    v_owner BIGINT;
BEGIN
    SELECT (record_data->>'docente_sk')::bigint INTO STRICT v_teacher
    FROM etl_work.hop_publication_row
    WHERE run_id = c_run AND target_code = 'DIM_DOCENTE';
    SELECT (record_data->>'programa_sk')::bigint INTO STRICT v_owner
    FROM etl_work.hop_publication_row
    WHERE run_id = c_run AND target_code = 'DIM_PROGRAMA' AND natural_key = 'TOF';

    -- Internal non-raising resolvers (owner only): this run's staged member, then -1.
    IF etl_control.resolve_hop_fact_docente_key(c_run, 940100001) <> v_teacher
       OR etl_control.resolve_hop_fact_docente_key(c_run, NULL) <> -1
       OR etl_control.resolve_hop_fact_docente_key(c_run, 0) <> -1
       OR etl_control.resolve_hop_fact_docente_key(c_run, 940100099) <> -1 THEN
        RAISE EXCEPTION 'resolve_hop_fact_docente_key must map staged teachers and return -1 otherwise';
    END IF;
    IF etl_control.resolve_hop_fact_programa_oferta_key(c_run, NULL) <> -1
       OR etl_control.resolve_hop_fact_programa_oferta_key(c_run, '  ') <> -1
       OR etl_control.resolve_hop_fact_programa_oferta_key(c_run, 'ZZZ') <> -1 THEN
        RAISE EXCEPTION 'resolve_hop_fact_programa_oferta_key must return -1 for missing or unknown programs';
    END IF;

    IF (SELECT record_data->>'docente_sk' FROM etl_work.hop_publication_row
        WHERE run_id = c_run AND target_code = 'FACT_CURSADO' AND natural_key = '7601') <> v_teacher::text
       OR (SELECT record_data->>'programa_oferta_sk' FROM etl_work.hop_publication_row
           WHERE run_id = c_run AND target_code = 'FACT_CURSADO' AND natural_key = '7601') <> v_owner::text THEN
        RAISE EXCEPTION 'Row 7601 must carry the staged teacher and offering program';
    END IF;
    IF (SELECT count(*) FROM etl_work.hop_publication_row
        WHERE run_id = c_run AND target_code = 'FACT_CURSADO'
          AND natural_key IN ('7602', '7603', '7604')
          AND record_data->>'docente_sk' = '-1'
          AND record_data->>'programa_oferta_sk' = CASE natural_key
              WHEN '7604' THEN (SELECT record_data->>'programa_sk' FROM etl_work.hop_publication_row
                                WHERE run_id = c_run AND target_code = 'DIM_PROGRAMA' AND natural_key = 'TSB')
              ELSE '-1' END) <> 3 THEN
        RAISE EXCEPTION 'Rows without a resolvable assignment must stage docente_sk = -1 (and -1 offering when unknown)';
    END IF;
END;
$$;

-- Seal the nine batches, publish, and check the published keys.
DO $$
DECLARE
    c_run CONSTANT UUID := 'a7600000-0000-0000-0000-000000000001';
    v_token UUID;
BEGIN
    PERFORM etl_control.seal_hop_publication_batch(c_run, t.target_code::varchar(40),
        (SELECT count(*) FROM etl_work.hop_publication_row r
         WHERE r.run_id = c_run AND r.target_code = t.target_code))
    FROM (VALUES ('DIM_ESTUDIANTE'), ('DIM_PROGRAMA'), ('DIM_MATERIA'), ('DIM_PERIODO_ACADEMICO'),
                 ('DIM_ADMISION'), ('DIM_DOCENTE'), ('FACT_ADMISION'), ('FACT_CURSADO'),
                 ('FACT_RETENCION_DESERCION')) AS t(target_code);
    IF (SELECT count(*) FROM etl_work.hop_publication_batch WHERE run_id = c_run) <> 9 THEN
        RAISE EXCEPTION 'The publication needs nine sealed batches';
    END IF;
    v_token := (etl_control.acquire_hop_publication_lock(c_run, 300)).lock_token;
    PERFORM etl_control.begin_hop_publication(c_run, v_token, 'Fixture docentes');
    PERFORM etl_control.publish_hop_staged_run(c_run, v_token, 'Fixture docentes publicada');
END;
$$;

DO $$
DECLARE
    c_run CONSTANT UUID := 'a7600000-0000-0000-0000-000000000001';
    v_teacher BIGINT;
    v_owner BIGINT;
    v_student BIGINT;
BEGIN
    IF (SELECT status FROM etl_control.etl_execution WHERE run_id = c_run) <> 'EXITOSA' THEN
        RAISE EXCEPTION 'The publisher did not complete the run';
    END IF;
    SELECT docente_sk INTO STRICT v_teacher FROM dw.dim_docente
    WHERE member_type = 'STANDARD' AND id_docente = 940100001
      AND nombre_completo = 'Docente Sintetico Uno' AND abre_titulo = 'Lic.' AND estado = 'A'
      AND tiempo_codigo = 'TC' AND dedicacion = 'Tiempo completo'
      AND id_programa_adscripcion = 'TOF' AND source_run_id = c_run;
    SELECT programa_sk INTO STRICT v_owner FROM dw.dim_programa WHERE id_programa = 'TOF';
    SELECT programa_sk INTO STRICT v_student FROM dw.dim_programa WHERE id_programa = 'TSB';

    IF (SELECT docente_sk FROM dw.fact_cursado WHERE id_matricula_origen = 7601) <> v_teacher
       OR (SELECT programa_oferta_sk FROM dw.fact_cursado WHERE id_matricula_origen = 7601) <> v_owner
       OR (SELECT programa_sk FROM dw.fact_cursado WHERE id_matricula_origen = 7601) <> v_student THEN
        RAISE EXCEPTION 'fact_cursado 7601 must publish docente_sk / programa_oferta_sk from the staged keys';
    END IF;
    IF (SELECT count(*) FROM dw.fact_cursado
        WHERE id_matricula_origen IN (7602, 7603) AND docente_sk = -1 AND programa_oferta_sk = -1) <> 2
       OR (SELECT count(*) FROM dw.fact_cursado
           WHERE id_matricula_origen = 7604 AND docente_sk = -1 AND programa_oferta_sk = v_student) <> 1
       OR (SELECT count(*) FROM dw.fact_cursado
           WHERE id_matricula_origen = 7605 AND docente_sk = -1 AND programa_oferta_sk = -1) <> 1 THEN
        RAISE EXCEPTION 'Rows with no assignment or without OLAP keys must publish -1';
    END IF;

    -- A later run resolves the published teacher and program from the dimensions; never raises.
    IF etl_control.resolve_hop_fact_docente_key(gen_random_uuid(), 940100001) <> v_teacher
       OR etl_control.resolve_hop_fact_docente_key(gen_random_uuid(), 940100098) <> -1
       OR etl_control.resolve_hop_fact_programa_oferta_key(gen_random_uuid(), 'TOF') <> v_owner
       OR etl_control.resolve_hop_dimension_key('docente', '940100001') <> v_teacher THEN
        RAISE EXCEPTION 'Published teacher and program must resolve from the dimensions';
    END IF;

    -- Runtime privileges: chunk API yes, internal resolvers and unwrapped chunk API no.
    IF NOT has_function_privilege('dw_hop_runtime', 'etl_control.stage_hop_fact_coursework_batch(uuid,jsonb)', 'EXECUTE')
       OR has_function_privilege('dw_hop_runtime', 'etl_control.stage_hop_fact_coursework_batch_partials(uuid,jsonb)', 'EXECUTE')
       OR has_function_privilege('dw_hop_runtime', 'etl_control.resolve_hop_fact_docente_key(uuid,integer)', 'EXECUTE')
       OR has_function_privilege('dw_hop_runtime', 'etl_control.resolve_hop_fact_programa_oferta_key(uuid,text)', 'EXECUTE') THEN
        RAISE EXCEPTION 'Unexpected runtime privileges on the teacher publication functions';
    END IF;
END;
$$;

ROLLBACK;

SELECT 'Hop docente publication test passed' AS result;
