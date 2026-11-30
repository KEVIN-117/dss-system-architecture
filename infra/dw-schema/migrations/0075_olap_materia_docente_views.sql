-- 0075: OLAP-103 subject and teacher dimension views for Mondrian.
-- No etl_control calls: dw_reader has no USAGE on that schema.

DO $$
BEGIN
    IF to_regclass('dw.dim_docente') IS NULL THEN
        RAISE EXCEPTION '0075 requires 0071 (dw.dim_docente)';
    END IF;
END;
$$;

SET ROLE dw_owner;

-- One row per dim_materia member (technical ones included); LEFT JOIN keeps every subject.
CREATE OR REPLACE VIEW dw.vw_dim_materia_olap AS
SELECT m.materia_sk,
       m.id_materia,
       m.sigla,
       m.materia,
       CASE m.member_type
            WHEN 'UNKNOWN' THEN 'Sin materia identificada'
            WHEN 'NOT_APPLICABLE' THEN 'No aplica'
            ELSE coalesce(m.sigla || ' — ' || m.materia, m.materia, m.sigla, 'Sin materia identificada')
       END AS materia_etiqueta,
       m.id_programa,
       coalesce(p.id_facultad, -1) AS facultad_codigo,
       coalesce(p.facultad, 'Sin facultad') AS facultad,
       coalesce(p.id_programa, '---') AS carrera_codigo,
       coalesce(p.programa, 'Sin carrera') AS carrera,
       m.id_plan,
       m.ciclo,
       m.nivel_academico,
       m.creditos
FROM dw.dim_materia m
LEFT JOIN dw.dim_programa p
       ON p.id_programa = m.id_programa AND p.member_type = 'STANDARD';

CREATE OR REPLACE VIEW dw.vw_dim_docente_olap AS
SELECT d.docente_sk,
       d.id_docente,
       CASE d.member_type
            WHEN 'UNKNOWN' THEN 'Sin docente asignado'
            WHEN 'NOT_APPLICABLE' THEN 'No aplica'
            ELSE coalesce(d.nombre_completo, 'Sin docente asignado')
       END AS docente,
       d.abre_titulo,
       d.tiempo_codigo,
       coalesce(d.dedicacion, 'Sin dedicación registrada') AS dedicacion,
       d.id_programa_adscripcion
FROM dw.dim_docente d;

ALTER VIEW dw.vw_dim_materia_olap OWNER TO dw_owner;
ALTER VIEW dw.vw_dim_docente_olap OWNER TO dw_owner;

REVOKE ALL ON dw.vw_dim_materia_olap, dw.vw_dim_docente_olap FROM PUBLIC;
GRANT SELECT ON dw.vw_dim_materia_olap, dw.vw_dim_docente_olap TO dw_reader;

COMMENT ON VIEW dw.vw_dim_materia_olap IS
    '0075: OLAP subject dimension, one row per dim_materia member with its owning program/faculty.';
COMMENT ON VIEW dw.vw_dim_docente_olap IS
    '0075: OLAP teacher dimension. Names are exposed to dw_reader/Mondrian; the academic scope and k>=5 rule are enforced in the BFF.';

RESET ROLE;
