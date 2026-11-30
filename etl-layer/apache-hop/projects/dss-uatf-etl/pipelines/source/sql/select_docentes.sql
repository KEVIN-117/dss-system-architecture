-- Contract 10 v2: full snapshot of academico.docentes, explicit columns, no PII beyond the name parts
-- used to build nombre_completo. The dedication lookup (docentes.tiempo -> docentes_tiempo.descripcion)
-- is resolved by pl_dim_docente_mvp, not here: source queries carry no joins.
SELECT
    id_docente,
    nombres,
    paterno,
    materno,
    abre_titulo,
    estado,
    tiempo,
    id_programa
FROM academico.docentes
ORDER BY id_docente ASC;
