# syntax=docker/dockerfile:1.7
# seed-loader: imagen one-shot que publica un dataset OLTP sintético validado en un Postgres existente.
# Contexto de build: loader/.build (lo arma loader/build.sh: manifest.json, tables.tsv, dataset.env,
# oltp/*.csv.gz y load.sh). No contiene el generador ni seed_oltp.sql (se carga con COPY).
FROM postgres:15-alpine

ARG DATASET_ID
LABEL org.opencontainers.image.title="dss-oltp-seed-loader" \
      org.opencontainers.image.description="Carga one-shot de un dataset OLTP sintetico validado (COPY) en un Postgres de prueba" \
      dss.seed.dataset_id="${DATASET_ID}"

COPY payload/ /payload/
COPY load.sh /usr/local/bin/load.sh

# Verifica el payload en el build: sha256 del manifest y de cada CSV (descomprimido) contra el manifest.
RUN set -eu; \
    sed -i 's/\r$//' /usr/local/bin/load.sh; chmod 0755 /usr/local/bin/load.sh; \
    ARG_ID="${DATASET_ID:-}"; . /payload/dataset.env; \
    [ "$(sha256sum /payload/manifest.json | cut -d' ' -f1)" = "$MANIFEST_SHA256" ] || { echo "manifest.json no coincide con dataset.env" >&2; exit 1; }; \
    [ -z "$ARG_ID" ] || [ "$ARG_ID" = "$DATASET_ID" ] || { echo "DATASET_ID del build no coincide con el manifest" >&2; exit 1; }; \
    n=0; while IFS="$(printf '\t')" read -r tbl rows sha file cols; do \
      got="$(zcat "/payload/oltp/$file" | sha256sum | cut -d' ' -f1)"; \
      [ "$got" = "$sha" ] || { echo "sha256 distinto para $file" >&2; exit 1; }; n=$((n+1)); \
    done < /payload/tables.tsv; \
    echo "payload verificado: $n archivos"; \
    chmod -R a+rX /payload

USER postgres
ENV PAYLOAD_DIR=/payload \
    SEED_LOADER_ALLOWED_DBS=jachasun_test,jachasun
ENTRYPOINT ["/usr/local/bin/load.sh"]
