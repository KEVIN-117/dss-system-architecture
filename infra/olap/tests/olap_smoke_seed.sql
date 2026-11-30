-- OLAP-105 smoke fixture. Synthetic, deterministic data for a DISPOSABLE DW that already has
-- every migration applied (run by olap-smoke.yml / run-smoke.sh as a superuser).
-- It covers what the Mondrian checks need:
--   * periods 2023-1, 2024-1, 2024-2, 2025-1, 2025-2 (2023 has no previous gestion);
--   * program CIV is "anual" (only period 1 per gestion), the others are "semestral";
--   * a materia owned by another program (OJO, a shared service program), one with NULL
--     nivel/ciclo, one with NULL sigla and no owner program;
--   * docentes with and without dedicacion/titulo, and rows without docente (-1);
--   * rows without grupo, rows with nota 0 (unknown), and rows rescued by nota_complementaria.
-- Nothing here is personal data.
\set ON_ERROR_STOP on

BEGIN;

-- Runtime login used by olap-home-init (same name as the dev stack, disposable password).
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dw_olap_runtime') THEN
        CREATE ROLE dw_olap_runtime LOGIN PASSWORD '0123456789abcdef';
    END IF;
END;
$$;
GRANT dw_reader TO dw_olap_runtime;
GRANT CONNECT ON DATABASE dw_smoke TO dw_olap_runtime;

SELECT etl_control.create_hop_etl_execution(
    'a1050000-0000-0000-0000-000000000001'::uuid, 'HISTORICA'::varchar(24),
    NULL::bigint, NULL::smallint, NULL::smallint, NULL::timestamptz, NULL::uuid,
    'OLAP-105 smoke fixture'::text);

-- Closed and processed periods (the OLAP period view only exposes PROCESADO closures).
-- New cuts must start PENDIENTE and direct updates are rejected, so this disposable fixture
-- disables that one guard while it marks the cuts as processed.
INSERT INTO etl_control.academic_period_closure (gestion, periodo, created_by_subject, closure_reason)
SELECT g, p, 'smoke:test', 'OLAP-105 smoke'
FROM (VALUES (2023, 1), (2024, 1), (2024, 2), (2025, 1), (2025, 2)) AS v(g, p);

ALTER TABLE etl_control.academic_period_closure DISABLE TRIGGER trg_academic_period_closure_direct_update;
UPDATE etl_control.academic_period_closure
SET status = 'PROCESADO',
    effective_at = make_timestamptz(gestion, CASE WHEN periodo = 1 THEN 7 ELSE 12 END, 15, 0, 0, 0, 'UTC'),
    authorized_by_subject = 'smoke:test',
    processed_run_id = 'a1050000-0000-0000-0000-000000000001',
    processed_at = clock_timestamp()
WHERE created_by_subject = 'smoke:test';
ALTER TABLE etl_control.academic_period_closure ENABLE TRIGGER trg_academic_period_closure_direct_update;

INSERT INTO dw.dim_periodo_academico (member_type, gestion, periodo, closure_id, effective_at)
SELECT 'STANDARD', c.gestion, c.periodo, c.closure_id, c.effective_at
FROM etl_control.academic_period_closure c
WHERE c.processed_run_id = 'a1050000-0000-0000-0000-000000000001'
ORDER BY c.gestion DESC, c.periodo DESC;  -- surrogate keys run backwards: ordering must come from periodo_orden

INSERT INTO dw.dim_programa (member_type, id_programa, programa, id_facultad, facultad, sede, regimen) VALUES
    ('STANDARD', 'INF', 'Ingeniería Informática', 1, 'Facultad de Tecnología', '1', 'S'),
    ('STANDARD', 'CIV', 'Ingeniería Civil', 1, 'Facultad de Tecnología', '1', 'A'),
    ('STANDARD', 'DER', 'Derecho', 2, 'Facultad de Derecho', '1', 'S'),
    ('STANDARD', 'OJO', 'Programa de servicio', 3, 'Facultad de Ciencias Puras', '1', 'S');

-- id_materia 9501..9506; 9505 has no nivel/ciclo, 9506 has no sigla and no owner program.
INSERT INTO dw.dim_materia (member_type, id_materia, sigla, materia, id_programa, id_plan, ciclo, nivel_academico) VALUES
    ('STANDARD', 9501, 'MAT101', 'Cálculo I', 'OJO', 1, 1, 1),
    ('STANDARD', 9502, 'INF201', 'Programación', 'INF', 1, 2, 1),
    ('STANDARD', 9503, 'CIV101', 'Estática', 'CIV', 1, 1, 1),
    ('STANDARD', 9504, 'DER301', 'Derecho Civil', 'DER', 1, 3, 2),
    ('STANDARD', 9505, 'INF999', 'Seminario sin nivel', 'INF', 1, NULL, NULL),
    ('STANDARD', 9506, NULL, 'Materia sin sigla ni dueño', NULL, NULL, 4, 2);

INSERT INTO dw.dim_docente (member_type, id_docente, nombre_completo, abre_titulo, tiempo_codigo, dedicacion) VALUES
    ('STANDARD', 9601, 'Docente Uno', 'Dr.', 'TC', 'Tiempo completo'),
    ('STANDARD', 9602, 'Docente Dos', NULL, 'TH', 'Tiempo horario'),
    ('STANDARD', 9603, 'Docente Tres', 'Lic.', NULL, NULL),
    ('STANDARD', 9604, 'Docente Cuatro', NULL, 'TH', 'Tiempo horario');

INSERT INTO dw.dim_estudiante (member_type, id_alumno, fec_inscripcion, estado_academico, tipo_alumno,
                               valid_from, valid_to, is_current, attribute_hash_scd2)
SELECT 'STANDARD', 9700000 + g, DATE '2020-01-01', 'A', 'R',
       TIMESTAMPTZ '2020-01-01 00:00:00+00', NULL, TRUE, repeat('e', 64)
FROM generate_series(1, 12) AS g;

INSERT INTO dw.dim_admision (member_type, id_acceso) VALUES ('STANDARD', 'PS');

-- Rendimiento: 12 students x periods x 3 subjects. Student s belongs to program ((s-1)%3)+1
-- of (INF, CIV, DER); CIV is annual, so it only has period 1 of each gestion.
INSERT INTO dw.fact_cursado (
    estudiante_sk, programa_sk, materia_sk, periodo_academico_sk, id_matricula_origen,
    grupo_degenerado, nota_final, nota_complementaria, estado_origen,
    es_aprobado, es_reprobado, es_abandono, es_repeticion, run_id, docente_sk, programa_oferta_sk)
SELECT e.estudiante_sk, pr.programa_sk, m.materia_sk, pa.periodo_academico_sk,
       9800000 + row_number() OVER (ORDER BY s.n, pa.gestion, pa.periodo, k.n),
       CASE WHEN m.id_materia = 9506 THEN NULL ELSE ((s.n % 3) + 1)::smallint END,
       g.nota_final, g.nota_comp, 'A',
       etl_control.coursework_pass_outcome(g.nota_final, g.nota_comp, NULL),
       NOT etl_control.coursework_pass_outcome(g.nota_final, g.nota_comp, NULL),
       g.nota_final = 0 AND g.nota_comp IS NULL,
       FALSE,
       'a1050000-0000-0000-0000-000000000001',
       COALESCE(d.docente_sk, -1),
       COALESCE(po.programa_sk, -1)
FROM generate_series(1, 12) AS s(n)
CROSS JOIN generate_series(0, 2) AS k(n)
CROSS JOIN dw.dim_periodo_academico pa
JOIN dw.dim_estudiante e ON e.id_alumno = 9700000 + s.n
JOIN dw.dim_programa pr ON pr.id_programa = (ARRAY['INF', 'CIV', 'DER'])[((s.n - 1) % 3) + 1]
JOIN dw.dim_materia m ON m.id_materia = 9500 + 1 + ((s.n + k.n + (pa.gestion - 2023) * 2 + pa.periodo) % 6)
LEFT JOIN dw.dim_docente d ON d.id_docente = CASE m.id_materia
        WHEN 9501 THEN 9601 WHEN 9502 THEN 9601 WHEN 9503 THEN 9602 WHEN 9504 THEN 9603
        WHEN 9506 THEN 9602 END   -- 9505 stays without docente (-1)
LEFT JOIN dw.dim_programa po ON po.id_programa = m.id_programa AND po.member_type = 'STANDARD'
CROSS JOIN LATERAL (
    SELECT ((s.n * 17 + k.n * 7 + pa.gestion * 3 + pa.periodo * 23 + m.id_materia) % 100)::numeric AS nota_final,
           NULL::numeric AS nota_comp
) g0
CROSS JOIN LATERAL (
    SELECT g0.nota_final,
           CASE WHEN k.n = 2 AND g0.nota_final BETWEEN 30 AND 50 THEN g0.nota_final + 8 END AS nota_comp
) g
WHERE NOT (pr.id_programa = 'CIV' AND pa.periodo = 2);

-- k>=5 case for the previous-gestion measures: Docente Cuatro teaches 3 students in 2024-1
-- (previous cell below 5) and 6 students in 2025-1 (current cell 5 or more); all fail the subject.
INSERT INTO dw.fact_cursado (
    estudiante_sk, programa_sk, materia_sk, periodo_academico_sk, id_matricula_origen,
    grupo_degenerado, nota_final, estado_origen, es_aprobado, es_reprobado, es_abandono,
    es_repeticion, run_id, docente_sk, programa_oferta_sk)
SELECT e.estudiante_sk, pr.programa_sk, m.materia_sk, pa.periodo_academico_sk,
       9850000 + pa.gestion * 10 + s.n, 1, 30, 'A', FALSE, TRUE, FALSE, FALSE,
       'a1050000-0000-0000-0000-000000000001', d.docente_sk, po.programa_sk
FROM (VALUES (2024, 3), (2025, 6)) AS v(g, cnt)
CROSS JOIN LATERAL generate_series(1, v.cnt) AS s(n)
JOIN dw.dim_periodo_academico pa ON pa.gestion = v.g AND pa.periodo = 1
JOIN dw.dim_estudiante e ON e.id_alumno = 9700000 + s.n
JOIN dw.dim_programa pr ON pr.id_programa = (ARRAY['INF', 'CIV', 'DER'])[((s.n - 1) % 3) + 1]
JOIN dw.dim_materia m ON m.id_materia = 9501
JOIN dw.dim_docente d ON d.id_docente = 9604
JOIN dw.dim_programa po ON po.id_programa = 'OJO';

-- Matrícula / Permanencia: one row per student, program and period of fact_cursado.
INSERT INTO dw.fact_retencion_desercion (
    estudiante_sk, programa_sk, periodo_academico_sk, closure_id, materias_cursadas,
    resultado_retencion, es_desercion, conteo_evaluable, conteo_desercion, run_id,
    tipo_estudiante, gestion_ingreso)
SELECT f.estudiante_sk, f.programa_sk, f.periodo_academico_sk, pa.closure_id, count(*)::integer,
       CASE WHEN pa.gestion = 2025 THEN 'NO_EVALUABLE' ELSE 'RETENIDO' END,
       CASE WHEN pa.gestion = 2025 THEN NULL ELSE FALSE END,
       CASE WHEN pa.gestion = 2025 THEN 0 ELSE 1 END, 0,
       'a1050000-0000-0000-0000-000000000001', 'ANTIGUO', 2020
FROM dw.fact_cursado f
JOIN dw.dim_periodo_academico pa ON pa.periodo_academico_sk = f.periodo_academico_sk
GROUP BY f.estudiante_sk, f.programa_sk, f.periodo_academico_sk, pa.closure_id, pa.gestion;

-- Admisión: ten applications in 2024-1 and 2025-1.
INSERT INTO dw.fact_admision (
    estudiante_sk, programa_sk, periodo_academico_sk, admision_sk, id_alumno_origen,
    id_programa_origen, id_gestion_origen, id_periodo_origen, es_admitido, puntaje_examen, run_id)
SELECT e.estudiante_sk, pr.programa_sk, pa.periodo_academico_sk, ad.admision_sk, 9900000 + g,
       pr.id_programa, pa.gestion, pa.periodo, g % 2 = 0, 40 + g * 5,
       'a1050000-0000-0000-0000-000000000001'
FROM generate_series(1, 10) AS g
JOIN dw.dim_estudiante e ON e.id_alumno = 9700000 + g
JOIN dw.dim_programa pr ON pr.id_programa = (ARRAY['INF', 'CIV', 'DER', 'OJO'])[(g % 4) + 1]
JOIN dw.dim_periodo_academico pa ON pa.gestion = CASE WHEN g <= 5 THEN 2024 ELSE 2025 END AND pa.periodo = 1
CROSS JOIN dw.dim_admision ad WHERE ad.member_type = 'STANDARD';

COMMIT;

REFRESH MATERIALIZED VIEW dw.mv_fact_cursado_olap;
SELECT count(*) AS cursado_rows,
       count(*) FILTER (WHERE conteo_reprobado > 0) AS reprobadas,
       count(*) FILTER (WHERE nota_reprobado IS NOT NULL) AS con_nota_reprobado
FROM dw.vw_fact_cursado_olap;
