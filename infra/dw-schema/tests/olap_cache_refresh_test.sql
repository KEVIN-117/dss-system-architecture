-- LM-008 (#594): OLAP cache refresh claim/complete commands and privileges.
-- Synthetic data only; always rolled back. Commands run as dw_control_service,
-- the NOLOGIN group of the dw-control-service runtime LOGIN.
BEGIN;

-- Remove executions committed by earlier tests so the fixture controls the watermark.
DELETE FROM etl_control.olap_cache_refresh_attempt;
DELETE FROM etl_control.olap_cache_refresh_state;

CREATE TEMP TABLE olap_refresh_claim (claim_token UUID, watermark TIMESTAMPTZ, refreshed_watermark TIMESTAMPTZ);
GRANT ALL ON olap_refresh_claim TO dw_control_service;

SET LOCAL ROLE dw_control_service;

-- Without a successful publication there is nothing to claim ----------------
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM etl_control.etl_execution WHERE status = 'EXITOSA') THEN
        RAISE NOTICE 'etl_execution already has EXITOSA rows; skipping the empty case';
    ELSIF EXISTS (SELECT 1 FROM etl_control.claim_olap_cache_refresh('olap_test', 60)) THEN
        RAISE EXCEPTION 'Se reclamó un refresco sin publicaciones EXITOSA';
    END IF;
END;
$$;

RESET ROLE;

INSERT INTO etl_control.etl_execution (run_id, execution_kind, status, requested_by, requested_at, started_at, ended_at)
VALUES ('c8000000-0000-0000-0000-000000000001', 'HISTORICA', 'EXITOSA', 'dsa:test',
        '2097-01-01 09:00+00', '2097-01-01 09:01+00', '2097-01-01 10:00+00'),
       ('c8000000-0000-0000-0000-000000000002', 'HISTORICA', 'FALLIDA', 'dsa:test',
        '2097-01-02 09:00+00', '2097-01-02 09:01+00', '2097-01-02 10:00+00');

SET LOCAL ROLE dw_control_service;

-- New watermark -> claim; the failed run does not count --------------------
INSERT INTO olap_refresh_claim SELECT * FROM etl_control.claim_olap_cache_refresh('olap_test', 60);

DO $$
BEGIN
    IF (SELECT count(*) FROM olap_refresh_claim) <> 1
       OR NOT EXISTS (SELECT 1 FROM olap_refresh_claim
                      WHERE claim_token IS NOT NULL
                        AND watermark = '2097-01-01 10:00+00' AND refreshed_watermark IS NULL) THEN
        RAISE EXCEPTION 'La primera reclamación no devolvió la marca de publicación esperada';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM etl_control.olap_cache_refresh_state
                   WHERE connection_name = 'olap_test' AND claim_token IS NOT NULL
                     AND claimed_until > now() AND last_attempt_at IS NOT NULL) THEN
        RAISE EXCEPTION 'La reclamación no dejó el lease registrado';
    END IF;
END;
$$;

-- Second claim while leased -> nothing -------------------------------------
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM etl_control.claim_olap_cache_refresh('olap_test', 60)) THEN
        RAISE EXCEPTION 'Se reclamó un refresco con el lease vigente';
    END IF;
END;
$$;

-- Wrong token -> FALSE and no changes --------------------------------------
DO $$
BEGIN
    IF etl_control.complete_olap_cache_refresh(
           'olap_test', 'c8000000-0000-0000-0000-0000000000ff', '2097-01-01 10:00+00', TRUE, 200, NULL) THEN
        RAISE EXCEPTION 'Un token ajeno cerró el refresco';
    END IF;
    IF EXISTS (SELECT 1 FROM etl_control.olap_cache_refresh_attempt)
       OR EXISTS (SELECT 1 FROM etl_control.olap_cache_refresh_state
                  WHERE connection_name = 'olap_test' AND (refreshed_watermark IS NOT NULL OR claim_token IS NULL)) THEN
        RAISE EXCEPTION 'Un token ajeno modificó el estado';
    END IF;
END;
$$;

-- Failure keeps the watermark, records the error and releases the claim -----
DO $$
DECLARE
    v_token UUID := (SELECT claim_token FROM olap_refresh_claim);
BEGIN
    IF NOT etl_control.complete_olap_cache_refresh(
           'olap_test', v_token, '2097-01-01 10:00+00', FALSE, 503, repeat('x', 2500)) THEN
        RAISE EXCEPTION 'El cierre fallido con token válido devolvió FALSE';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM etl_control.olap_cache_refresh_state
                   WHERE connection_name = 'olap_test' AND refreshed_watermark IS NULL
                     AND claim_token IS NULL AND claimed_until IS NULL
                     AND last_success_at IS NULL AND char_length(last_error) = 2000)
       OR NOT EXISTS (SELECT 1 FROM etl_control.olap_cache_refresh_attempt
                      WHERE connection_name = 'olap_test' AND outcome = 'FALLIDO'
                        AND http_status = 503 AND char_length(error) = 2000
                        AND watermark = '2097-01-01 10:00+00') THEN
        RAISE EXCEPTION 'El fallo no quedó registrado como se esperaba';
    END IF;
    -- the released token cannot be reused
    IF etl_control.complete_olap_cache_refresh(
           'olap_test', v_token, '2097-01-01 10:00+00', TRUE, 200, NULL) THEN
        RAISE EXCEPTION 'Un token liberado volvió a cerrar el refresco';
    END IF;
END;
$$;

-- After a failure the same publication is claimable again -------------------
DELETE FROM olap_refresh_claim;
INSERT INTO olap_refresh_claim SELECT * FROM etl_control.claim_olap_cache_refresh('olap_test', 60);

-- Success advances the watermark and clears the claim -----------------------
DO $$
DECLARE
    v_token UUID := (SELECT claim_token FROM olap_refresh_claim);
BEGIN
    IF v_token IS NULL THEN
        RAISE EXCEPTION 'No se pudo reclamar de nuevo tras el fallo';
    END IF;
    IF NOT etl_control.complete_olap_cache_refresh(
           'olap_test', v_token, '2097-01-01 10:00+00', TRUE, 200, NULL) THEN
        RAISE EXCEPTION 'El cierre exitoso con token válido devolvió FALSE';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM etl_control.olap_cache_refresh_state
                   WHERE connection_name = 'olap_test'
                     AND refreshed_watermark = '2097-01-01 10:00+00'
                     AND claim_token IS NULL AND claimed_until IS NULL
                     AND last_success_at IS NOT NULL AND last_error IS NULL)
       OR (SELECT count(*) FROM etl_control.olap_cache_refresh_attempt
           WHERE connection_name = 'olap_test' AND outcome = 'EXITOSO' AND http_status = 200) <> 1 THEN
        RAISE EXCEPTION 'El éxito no avanzó la marca o no limpió el claim';
    END IF;
END;
$$;

-- Same watermark afterwards -> nothing --------------------------------------
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM etl_control.claim_olap_cache_refresh('olap_test', 60)) THEN
        RAISE EXCEPTION 'Se reclamó una publicación ya refrescada';
    END IF;
END;
$$;

-- A newer publication is claimable and reports the previous watermark -------
RESET ROLE;
INSERT INTO etl_control.etl_execution (run_id, execution_kind, status, requested_by, requested_at, started_at, ended_at)
VALUES ('c8000000-0000-0000-0000-000000000003', 'HISTORICA', 'EXITOSA', 'dsa:test',
        '2097-01-03 09:00+00', '2097-01-03 09:01+00', '2097-01-03 10:00+00');
SET LOCAL ROLE dw_control_service;

DELETE FROM olap_refresh_claim;
INSERT INTO olap_refresh_claim SELECT * FROM etl_control.claim_olap_cache_refresh('olap_test', 60);

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM olap_refresh_claim
                   WHERE watermark = '2097-01-03 10:00+00' AND refreshed_watermark = '2097-01-01 10:00+00') THEN
        RAISE EXCEPTION 'La nueva publicación no se reclamó con la marca previa';
    END IF;
END;
$$;

-- Expired lease can be reclaimed; the old holder loses -----------------------
RESET ROLE;
UPDATE etl_control.olap_cache_refresh_state
SET claimed_until = clock_timestamp() - interval '1 second'
WHERE connection_name = 'olap_test';
SET LOCAL ROLE dw_control_service;

DO $$
DECLARE
    v_old_token UUID := (SELECT claim_token FROM olap_refresh_claim);
    v_new_token UUID;
BEGIN
    SELECT claim_token INTO v_new_token FROM etl_control.claim_olap_cache_refresh('olap_test', 60);
    IF v_new_token IS NULL OR v_new_token = v_old_token THEN
        RAISE EXCEPTION 'No se pudo reclamar tras expirar el lease';
    END IF;
    IF etl_control.complete_olap_cache_refresh(
           'olap_test', v_old_token, '2097-01-03 10:00+00', TRUE, 200, NULL) THEN
        RAISE EXCEPTION 'El titular del lease expirado pudo cerrar el refresco';
    END IF;
    IF NOT etl_control.complete_olap_cache_refresh(
           'olap_test', v_new_token, '2097-01-03 10:00+00', TRUE, 200, NULL) THEN
        RAISE EXCEPTION 'El nuevo titular no pudo cerrar el refresco';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM etl_control.olap_cache_refresh_state
                   WHERE connection_name = 'olap_test' AND refreshed_watermark = '2097-01-03 10:00+00') THEN
        RAISE EXCEPTION 'La marca no avanzó tras el nuevo titular';
    END IF;
END;
$$;

-- Argument validation ---------------------------------------------------------
DO $$
BEGIN
    BEGIN
        PERFORM * FROM etl_control.claim_olap_cache_refresh('  ', 60);
        RAISE EXCEPTION 'Aceptó un nombre en blanco';
    EXCEPTION WHEN invalid_parameter_value THEN NULL;
    END;
    BEGIN
        PERFORM * FROM etl_control.claim_olap_cache_refresh('olap_test', 5);
        RAISE EXCEPTION 'Aceptó un lease menor a 10 segundos';
    EXCEPTION WHEN invalid_parameter_value THEN NULL;
    END;
    BEGIN
        PERFORM * FROM etl_control.claim_olap_cache_refresh('olap_test', 3601);
        RAISE EXCEPTION 'Aceptó un lease mayor a 3600 segundos';
    EXCEPTION WHEN invalid_parameter_value THEN NULL;
    END;
END;
$$;

-- Privileges ------------------------------------------------------------------
DO $$
BEGIN
    PERFORM count(*) FROM etl_control.olap_cache_refresh_state;
    PERFORM count(*) FROM etl_control.olap_cache_refresh_attempt;
    BEGIN
        INSERT INTO etl_control.olap_cache_refresh_state (connection_name) VALUES ('directo');
        RAISE EXCEPTION 'dw_control_service escribió el estado sin pasar por las funciones';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
END;
$$;
RESET ROLE;

SET LOCAL ROLE dw_control_reader;
DO $$
BEGIN
    PERFORM count(*) FROM etl_control.olap_cache_refresh_state;
    PERFORM count(*) FROM etl_control.olap_cache_refresh_attempt;
    BEGIN
        PERFORM * FROM etl_control.claim_olap_cache_refresh('olap_test', 60);
        RAISE EXCEPTION 'dw_control_reader reclamó un refresco';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        PERFORM etl_control.complete_olap_cache_refresh(
            'olap_test', 'c8000000-0000-0000-0000-0000000000ff', now(), TRUE, 200, NULL);
        RAISE EXCEPTION 'dw_control_reader cerró un refresco';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
END;
$$;
RESET ROLE;

DO $$
BEGIN
    IF has_function_privilege('public', 'etl_control.claim_olap_cache_refresh(varchar, integer)', 'EXECUTE')
       OR has_function_privilege('public',
            'etl_control.complete_olap_cache_refresh(varchar, uuid, timestamptz, boolean, integer, text)', 'EXECUTE')
       OR has_function_privilege('dw_hop_runtime', 'etl_control.claim_olap_cache_refresh(varchar, integer)', 'EXECUTE')
       OR has_table_privilege('public', 'etl_control.olap_cache_refresh_state', 'SELECT')
       OR has_table_privilege('public', 'etl_control.olap_cache_refresh_attempt', 'SELECT') THEN
        RAISE EXCEPTION 'PUBLIC o dw_hop_runtime tienen acceso al refresco de caché OLAP';
    END IF;
END;
$$;

ROLLBACK;

\echo 'OLAP cache refresh tests passed'
