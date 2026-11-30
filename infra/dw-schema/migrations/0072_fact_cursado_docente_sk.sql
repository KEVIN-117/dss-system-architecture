-- 0072: OLAP-103 teacher key on dw.fact_cursado (contrato 11, asignaciones docentes).
-- DEFAULT -1 keeps etl_control.publish_hop_staged_run valid (its INSERT column list
-- has no docente_sk); Hop fills the real key in OLAP-104.

DO $$
BEGIN
    IF to_regclass('dw.dim_docente') IS NULL OR to_regclass('dw.fact_cursado') IS NULL THEN
        RAISE EXCEPTION '0072 requires 0071 (dw.dim_docente)';
    END IF;
END;
$$;

SET ROLE dw_owner;

ALTER TABLE dw.fact_cursado ADD COLUMN IF NOT EXISTS docente_sk BIGINT NOT NULL DEFAULT -1;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'fk_fact_cursado_docente'
          AND conrelid = 'dw.fact_cursado'::regclass
    ) THEN
        ALTER TABLE dw.fact_cursado
            ADD CONSTRAINT fk_fact_cursado_docente
            FOREIGN KEY (docente_sk) REFERENCES dw.dim_docente (docente_sk)
            ON DELETE RESTRICT NOT VALID;
    END IF;
END;
$$;

ALTER TABLE dw.fact_cursado VALIDATE CONSTRAINT fk_fact_cursado_docente;

CREATE INDEX IF NOT EXISTS idx_fact_cursado_docente_sk ON dw.fact_cursado (docente_sk);

COMMENT ON COLUMN dw.fact_cursado.docente_sk IS
    '0072: docente de la asignación (contrato 11), resuelto por la materia y su pln_materias.id_programa; -1 = sin asignación docente hasta que OLAP-104 la cargue.';

RESET ROLE;
