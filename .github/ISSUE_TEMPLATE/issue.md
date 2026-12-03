---
name: Issue
about: Feature, bug, deuda técnica, spike o seguridad (formato único de DSS-Chronos)
title: "PREFIJO-N: "
labels: ["status:needs-refinement"]
---

**Tipo:** Feature | Bug | Tech-debt | Spike | Seguridad — Backend / Frontend / Infra
**Área:** <servicios o apps afectados>
**Prioridad:** Alta | Media | Baja (<motivo si no es obvio>)
**Tamaño:** S | M
**Depende de:** <ID (#nnn)> | Ninguna — si está abierta: `Bloqueado por #nnn`
**Relacionada:** <ID (#nnn)>, <doc o decisión, p. ej. D3 en docs/...>

## Historia de Usuario / User Story
**Como** <rol>,
**Quiero** <capacidad>,
**Para** <beneficio>.

## Contexto
<Situación actual y problema, con referencias concretas al código o a los docs.
Si es un bug o un hallazgo: cómo se reproduce y por qué importa.>

## Objetivo
<Una o dos frases con el resultado esperado.>

## Alcance
- **<servicio/app>:**
  - <cambio concreto>
- **Permiso:** `recurso:acción` (nuevo o existente) y alcance académico si aplica.
- **Auditoría / Logs:** <qué se registra y qué nunca>
- **Docs:** <contratos OpenAPI, docs/..., guías>

## Fuera de alcance
- <lo que este issue NO hace>

## Criterios de aceptación
- [ ] **Dado** <estado inicial>, **cuando** <acción>, **entonces** <resultado verificable>.
- [ ] **Dado** un usuario sin `recurso:acción`, **cuando** llama a <endpoint/vista>, **entonces** responde 403 (y 401 sin sesión).
- [ ] (Bug) Un test reproduce el bug: falla antes del arreglo y pasa después.
- [ ] Tests nuevos que fallan antes y pasan después; `ArchitectureTest` / lint / typecheck en verde.

## Preguntas abiertas
- <solo si queda en `status:needs-refinement`>

Referencias: `<Clase>`, `<archivo>`, `<doc>`.
