#!/usr/bin/env bash
# Crea o actualiza las etiquetas de issues de DSS-Chronos. Es idempotente: se puede correr varias veces.
# Uso: scripts/gh-labels.sh            (repo actual)
#      scripts/gh-labels.sh owner/repo
set -euo pipefail
repo_args=()
[[ $# -ge 1 ]] && repo_args=(--repo "$1")

label() { gh label create "$1" --color "$2" --description "$3" --force "${repo_args[@]}"; }

# Tipo
label "type:feature"   "1D76DB" "Historia de usuario / funcionalidad nueva"
label "type:bug"       "D73A4A" "Algo no funciona como debería"
label "type:tech-debt" "FBCA04" "Mejora interna sin cambio visible"
label "type:spike"     "C5DEF5" "Investigación con tiempo acotado"
label "type:security"  "B60205" "Hallazgo o mejora de seguridad"

# Estado (complementa las columnas del tablero)
label "status:needs-refinement" "EDEDED" "Falta información para pasar a Ready"
label "status:ready"            "0E8A16" "Cumple la Definition of Ready"
label "status:blocked"          "B60205" "Bloqueado por otro issue o factor externo"

# Componente
label "svc:auth-service"       "5319E7" "auth-service (Spring Boot)"
label "svc:dw-control-service" "5319E7" "dw-control-service (Spring Boot)"
label "svc:olap-service"       "5319E7" "olap-service (Saiku, Spring 6.2)"
label "svc:prediction-service" "5319E7" "prediction-service (FastAPI/Celery)"
label "svc:bff"                "0052CC" "BFF Next.js"
label "svc:web"                "0052CC" "Portales web (apps)"
label "svc:libs"               "0052CC" "Librerías compartidas (libs)"
label "svc:etl"                "006B75" "Apache Hop"
label "svc:keycloak"           "006B75" "Keycloak / keycloak-webhook"
label "svc:infra"              "006B75" "Infraestructura / CI"
label "svc:docs"               "BFDADC" "Documentación"

# Tamaño
label "size:S" "C2E0C6" "Menos de medio día"
label "size:M" "FEF2C0" "Hasta 2 días, un servicio"

# Prioridad
label "prio:alta"  "B60205" "Prioridad alta"
label "prio:media" "FBCA04" "Prioridad media"
label "prio:baja"  "C2E0C6" "Prioridad baja"

# Otros
label "security" "B60205" "Afecta datos, permisos o autenticación"

echo "Etiquetas listas."
