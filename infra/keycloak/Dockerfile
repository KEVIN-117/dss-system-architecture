# === Stage 1: Build optimizado ===
FROM quay.io/keycloak/keycloak:26.7.4 AS builder

# Build-time options (locked at build)
ENV KC_DB=postgres
ENV KC_HEALTH_ENABLED=true
ENV KC_METRICS_ENABLED=true
# Si se usa Traefik como proxy:
# ENV KC_HTTP_RELATIVE_PATH=/auth

# Copiar el provider SPI del webhook
COPY providers/ /opt/keycloak/providers/
COPY themes/ /opt/keycloak/themes/
COPY realm/ /opt/keycloak/data/import/

# Ejecutar build de Quarkus para preparar la imagen optimizada.

RUN /opt/keycloak/bin/kc.sh build

# === Stage 2: Instalar dependencias extra (curl, ping) en ubi-micro ===
FROM registry.access.redhat.com/ubi9/ubi:latest AS ubi-micro-build
RUN mkdir -p /mnt/rootfs && \
    dnf install --installroot /mnt/rootfs --releasever 9 --setopt install_weak_deps=False --nodocs -y curl iputils coreutils-single && \
    dnf --installroot /mnt/rootfs clean all && \
    rm -rf /mnt/rootfs/etc /mnt/rootfs/var /mnt/rootfs/run /mnt/rootfs/tmp

# === Stage 3: Runtime optimizado ===
FROM quay.io/keycloak/keycloak:26.7.4

COPY --from=builder /opt/keycloak/ /opt/keycloak/

# Runtime-only config vía env vars (KC_*)
# No hardcodear secretos aquí

# Copiamos curl e iputils desde el stage ubi-micro-build
USER root
COPY --from=ubi-micro-build /mnt/rootfs /
USER keycloak

# Migraciones del realm: dss-entrypoint.sh arranca kc.sh y, en start/start-dev, aplica en segundo plano los
# scripts nuevos o modificados de migrations/ (dss-migrate.sh). Se controla con DSS_KEYCLOAK_MIGRATIONS
# (apply | dry-run | off); ver docs/envs/keycloak.md.
COPY --chmod=0755 migrations/ /opt/keycloak/migrations/
COPY --chmod=0755 bin/dss-entrypoint.sh bin/dss-migrate.sh /opt/keycloak/bin/

ENTRYPOINT ["/opt/keycloak/bin/dss-entrypoint.sh"]

# Default: producción. Override en docker-compose para dev.
CMD ["start", "--optimized"]
