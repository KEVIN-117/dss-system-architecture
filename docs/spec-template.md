# Spec: <OBS-xxx> — <título corto>

## Objetivo
<Una o dos frases: qué problema resuelve y para quién (rol: rector, decano, director, admin).>

## Criterios de aceptación
<!-- Cada uno debe poder verificarse con un test o un comando. -->
- [ ] C1: Dado <contexto>, cuando <acción>, entonces <resultado observable>.
- [ ] C2: ...
- [ ] Seguridad: <qué rol puede / no puede; qué pasa con un token inválido>.

## Fuera de alcance
- <lo que NO se toca en este issue>

## Diseño
- Servicio / app afectada: <auth-service | dw-control-service | olap-service | prediction-service | apps/... | libs/...>
- Archivos a crear o modificar: <rutas>
- Patrón de referencia a seguir: <ruta a un archivo existente bien hecho>
- Contrato (si cambia una API): <método, ruta, request/response, códigos de error con ProblemDetail>
- Datos / migraciones: <o "ninguna">

## Tests a escribir primero
| Criterio | Tipo | Archivo::caso | Comando |
|---|---|---|---|
| C1 | unitario | `...Test#...` | `./mvnw -q test -Dtest='...'` |
| C2 | componente | `....spec.tsx` | `bunx vitest run ...` |

## Verificación (project-explorer)
1. <comando puntual 1>
2. <comando puntual 2>
3. CI del PR: `gh pr checks <n>`

## Riesgos / notas
- <compatibilidad, rendimiento, datos sensibles>
