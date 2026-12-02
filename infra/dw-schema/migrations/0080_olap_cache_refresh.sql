-- LM-008 (#594): automatic refresh of the OLAP cache after each publication.
-- dw-control-service watches the last successful publication (max ended_at of
-- an EXITOSA etl_execution) and asks the OLAP engine to refresh its cache once
-- per publication and per OLAP connection. This file keeps the per-connection
-- watermark, a lease so only one service instance refreshes at a time, and the
-- attempt history. The service reads through dw_control_reader and changes the
-- state only through these SECURITY DEFINER functions, granted to dw_control_api.
--
-- Error codes, mapped by dw-control-service:
--   22023 invalid_parameter_value  -> invalid call (programming error)

DO $$
BEGIN
    IF to_regclass('etl_control.etl_execution') IS NULL THEN
        RAISE EXCEPTION '0080 requires etl_control.etl_execution from 0003';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dw_owner')
       OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dw_control_reader')
       OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dw_control_api')
       OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dw_control_service') THEN
        RAISE EXCEPTION '0080 requires dw_owner and the dw-control-service roles from 0023-0024';
    END IF;
END;
$$;

SET ROLE dw_owner;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS etl_control.olap_cache_refresh_state (
    connection_name VARCHAR(100) PRIMARY KEY,
    refreshed_watermark TIMESTAMPTZ NULL,
    claim_token UUID NULL,
    claimed_until TIMESTAMPTZ NULL,
    last_attempt_at TIMESTAMPTZ NULL,
    last_success_at TIMESTAMPTZ NULL,
    last_error TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_olap_cache_refresh_state_name CHECK (btrim(connection_name) <> '')
);

CREATE TABLE IF NOT EXISTS etl_control.olap_cache_refresh_attempt (
    attempt_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    connection_name VARCHAR(100) NOT NULL
        REFERENCES etl_control.olap_cache_refresh_state (connection_name) ON DELETE RESTRICT,
    watermark TIMESTAMPTZ NOT NULL,
    attempted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    outcome VARCHAR(10) NOT NULL,
    http_status INTEGER NULL,
    error TEXT NULL,
    CONSTRAINT ck_olap_cache_refresh_attempt_outcome CHECK (outcome IN ('EXITOSO', 'FALLIDO')),
    CONSTRAINT ck_olap_cache_refresh_attempt_http_status CHECK (http_status BETWEEN 100 AND 599),
    CONSTRAINT ck_olap_cache_refresh_attempt_error CHECK (char_length(error) <= 2000)
);

CREATE INDEX IF NOT EXISTS idx_olap_cache_refresh_attempt_connection
    ON etl_control.olap_cache_refresh_attempt (connection_name, attempted_at DESC);

-- ---------------------------------------------------------------------------
-- Commands
-- ---------------------------------------------------------------------------

-- Hands the pending publication of one OLAP connection to one caller. Returns
-- no row when there is nothing to refresh (no publication yet, already
-- refreshed) or another instance holds an unexpired lease.
CREATE OR REPLACE FUNCTION etl_control.claim_olap_cache_refresh(
    p_connection_name VARCHAR,
    p_lease_seconds INTEGER
)
RETURNS TABLE (claim_token UUID, watermark TIMESTAMPTZ, refreshed_watermark TIMESTAMPTZ)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, etl_control
AS $$
#variable_conflict use_column
DECLARE
    v_watermark TIMESTAMPTZ;
    v_state etl_control.olap_cache_refresh_state;
    v_token UUID;
BEGIN
    IF btrim(COALESCE(p_connection_name, '')) = '' OR length(p_connection_name) > 100 THEN
        RAISE EXCEPTION 'El nombre de la conexión OLAP es obligatorio (máximo 100 caracteres)'
            USING ERRCODE = '22023';
    END IF;
    IF p_lease_seconds IS NULL OR p_lease_seconds < 10 OR p_lease_seconds > 3600 THEN
        RAISE EXCEPTION 'El lease debe estar entre 10 y 3600 segundos' USING ERRCODE = '22023';
    END IF;

    SELECT max(execution.ended_at) INTO v_watermark
    FROM etl_control.etl_execution AS execution
    WHERE execution.status = 'EXITOSA' AND execution.ended_at IS NOT NULL;

    INSERT INTO etl_control.olap_cache_refresh_state (connection_name)
    VALUES (p_connection_name)
    ON CONFLICT (connection_name) DO NOTHING;

    SELECT * INTO v_state
    FROM etl_control.olap_cache_refresh_state AS state
    WHERE state.connection_name = p_connection_name
    FOR UPDATE;

    IF v_watermark IS NULL
       OR (v_state.refreshed_watermark IS NOT NULL AND v_watermark <= v_state.refreshed_watermark)
       OR (v_state.claim_token IS NOT NULL AND v_state.claimed_until > clock_timestamp()) THEN
        RETURN;
    END IF;

    v_token := gen_random_uuid();
    UPDATE etl_control.olap_cache_refresh_state AS state
    SET claim_token = v_token,
        claimed_until = clock_timestamp() + make_interval(secs => p_lease_seconds),
        last_attempt_at = clock_timestamp(),
        updated_at = clock_timestamp()
    WHERE state.connection_name = p_connection_name;

    RETURN QUERY SELECT v_token, v_watermark, v_state.refreshed_watermark;
END;
$$;

-- Closes a claimed refresh: records the attempt, advances the watermark on
-- success and releases the claim. Returns FALSE (and changes nothing) when the
-- claim is no longer this caller's (stale token or lost lease).
CREATE OR REPLACE FUNCTION etl_control.complete_olap_cache_refresh(
    p_connection_name VARCHAR,
    p_claim_token UUID,
    p_watermark TIMESTAMPTZ,
    p_succeeded BOOLEAN,
    p_http_status INTEGER,
    p_error TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, etl_control
AS $$
DECLARE
    v_state etl_control.olap_cache_refresh_state;
BEGIN
    IF btrim(COALESCE(p_connection_name, '')) = '' OR length(p_connection_name) > 100 THEN
        RAISE EXCEPTION 'El nombre de la conexión OLAP es obligatorio (máximo 100 caracteres)'
            USING ERRCODE = '22023';
    END IF;
    IF p_claim_token IS NULL OR p_watermark IS NULL OR p_succeeded IS NULL THEN
        RAISE EXCEPTION 'El token, la marca de publicación y el resultado son obligatorios'
            USING ERRCODE = '22023';
    END IF;
    IF p_http_status IS NOT NULL AND p_http_status NOT BETWEEN 100 AND 599 THEN
        RAISE EXCEPTION 'El estado HTTP debe estar entre 100 y 599' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_state
    FROM etl_control.olap_cache_refresh_state AS state
    WHERE state.connection_name = p_connection_name
    FOR UPDATE;

    IF NOT FOUND OR v_state.claim_token IS DISTINCT FROM p_claim_token THEN
        RETURN FALSE;
    END IF;

    INSERT INTO etl_control.olap_cache_refresh_attempt (
        connection_name, watermark, outcome, http_status, error
    ) VALUES (
        p_connection_name, p_watermark,
        CASE WHEN p_succeeded THEN 'EXITOSO' ELSE 'FALLIDO' END,
        p_http_status, left(p_error, 2000)
    );

    UPDATE etl_control.olap_cache_refresh_state AS state
    SET refreshed_watermark = CASE
            WHEN p_succeeded THEN GREATEST(COALESCE(state.refreshed_watermark, p_watermark), p_watermark)
            ELSE state.refreshed_watermark
        END,
        last_success_at = CASE WHEN p_succeeded THEN clock_timestamp() ELSE state.last_success_at END,
        last_error = CASE WHEN p_succeeded THEN NULL ELSE left(p_error, 2000) END,
        claim_token = NULL,
        claimed_until = NULL,
        updated_at = clock_timestamp()
    WHERE state.connection_name = p_connection_name;

    RETURN TRUE;
END;
$$;

RESET ROLE;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

REVOKE ALL ON FUNCTION etl_control.claim_olap_cache_refresh(VARCHAR, INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION etl_control.complete_olap_cache_refresh(VARCHAR, UUID, TIMESTAMPTZ, BOOLEAN, INTEGER, TEXT) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
    etl_control.claim_olap_cache_refresh(VARCHAR, INTEGER),
    etl_control.complete_olap_cache_refresh(VARCHAR, UUID, TIMESTAMPTZ, BOOLEAN, INTEGER, TEXT)
TO dw_control_api;

REVOKE ALL ON etl_control.olap_cache_refresh_state,
    etl_control.olap_cache_refresh_attempt
FROM PUBLIC, dw_control_reader, dw_control_api, dw_control_service;

GRANT SELECT ON etl_control.olap_cache_refresh_state,
    etl_control.olap_cache_refresh_attempt
TO dw_control_reader;

REVOKE ALL ON ALL SEQUENCES IN SCHEMA etl_control FROM dw_control_reader, dw_control_api, dw_control_service;

DO $$
DECLARE
    v_table TEXT;
    v_privilege TEXT;
    v_function REGPROCEDURE;
BEGIN
    FOREACH v_table IN ARRAY ARRAY[
        'etl_control.olap_cache_refresh_state', 'etl_control.olap_cache_refresh_attempt'
    ] LOOP
        IF NOT has_table_privilege('dw_control_service', v_table, 'SELECT') THEN
            RAISE EXCEPTION 'dw_control_service must read %', v_table;
        END IF;
        FOREACH v_privilege IN ARRAY ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'] LOOP
            IF has_table_privilege('dw_control_service', v_table, v_privilege) THEN
                RAISE EXCEPTION 'dw_control_service must not have % on %', v_privilege, v_table;
            END IF;
        END LOOP;
    END LOOP;

    FOR v_function IN
        SELECT p.oid::REGPROCEDURE
        FROM pg_proc AS p
        JOIN pg_namespace AS n ON n.oid = p.pronamespace
        WHERE n.nspname = 'etl_control'
          AND p.proname IN ('claim_olap_cache_refresh', 'complete_olap_cache_refresh')
    LOOP
        IF NOT has_function_privilege('dw_control_service', v_function, 'EXECUTE') THEN
            RAISE EXCEPTION 'dw_control_service must execute %', v_function;
        END IF;
        IF has_function_privilege('dw_control_reader', v_function, 'EXECUTE')
           OR has_function_privilege('dw_hop_runtime', v_function, 'EXECUTE') THEN
            RAISE EXCEPTION '% must be reserved for dw_control_api', v_function;
        END IF;
    END LOOP;
END;
$$;

COMMENT ON TABLE etl_control.olap_cache_refresh_state IS
    'LM-008: marca de publicación ya refrescada en la caché OLAP y lease de refresco por conexión.';
COMMENT ON TABLE etl_control.olap_cache_refresh_attempt IS
    'LM-008: historial de intentos de refresco de la caché OLAP.';
COMMENT ON FUNCTION etl_control.claim_olap_cache_refresh(VARCHAR, INTEGER) IS
    'LM-008: entrega la publicación pendiente de refrescar a una sola instancia mediante un lease; sin filas si no hay nada que hacer.';
COMMENT ON FUNCTION etl_control.complete_olap_cache_refresh(VARCHAR, UUID, TIMESTAMPTZ, BOOLEAN, INTEGER, TEXT) IS
    'LM-008: registra el intento, avanza la marca si tuvo éxito y libera el lease; FALSE si el lease ya no es de quien llama.';
