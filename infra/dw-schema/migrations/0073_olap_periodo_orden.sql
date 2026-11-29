-- 0073: OLAP-103 period ordering/short label/cut date for vw_dim_periodo_olap.
-- Existing columns, order and WHERE are those of 0050; new columns are appended
-- (vw_dim_gestion_olap depends on this view).

DO $$
BEGIN
    IF to_regclass('dw.vw_dim_periodo_olap') IS NULL THEN
        RAISE EXCEPTION '0073 requires 0050 (vw_dim_periodo_olap)';
    END IF;
END;
$$;

SET ROLE dw_owner;

CREATE OR REPLACE VIEW dw.vw_dim_periodo_olap AS
SELECT pa.periodo_academico_sk,
       coalesce(pa.gestion, 0)::smallint AS gestion,
       coalesce(pa.gestion::text, 'Sin gestión') AS gestion_nombre,
       coalesce(pa.periodo, 0)::smallint AS periodo,
       CASE WHEN pa.periodo IS NULL THEN 'Sin periodo' ELSE 'Periodo ' || pa.periodo END AS periodo_nombre,
       -- 0073
       (coalesce(pa.gestion, 0)::integer * 10 + coalesce(pa.periodo, 0))::integer AS periodo_orden,
       (coalesce(pa.gestion, 0)::text || '-' || coalesce(pa.periodo, 0)::text) AS periodo_corto,
       pa.effective_at::date AS fecha_cierre
FROM dw.dim_periodo_academico pa
JOIN etl_control.academic_period_closure c ON c.closure_id = pa.closure_id
WHERE pa.member_type = 'STANDARD'
  AND (c.status = 'PROCESADO' OR (c.status = 'REABIERTO' AND c.processed_run_id IS NOT NULL));

REVOKE ALL ON dw.vw_dim_periodo_olap FROM PUBLIC;
GRANT SELECT ON dw.vw_dim_periodo_olap TO dw_reader;

COMMENT ON VIEW dw.vw_dim_periodo_olap IS
    '0073: OLAP period dimension, standard cuts whose closure has a publication; adds periodo_orden, periodo_corto and fecha_cierre.';

RESET ROLE;
