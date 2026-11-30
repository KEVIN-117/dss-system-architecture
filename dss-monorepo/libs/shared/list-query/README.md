# @dss-monorepo/list-query

Contrato de listas paginadas compartido por el BFF y los portales. TypeScript puro, sin React ni Next.

- `ListQuery` y `Page<T>` describen la petición y la respuesta de cualquier lista.
- `parseListQuery(params, policy)` lee y valida la query contra una lista blanca por recurso (`ListQueryPolicy`): campos ordenables, filtros, tamaño máximo y búsqueda `q`. Rechaza valores inválidos de parámetros conocidos (no los recorta) e ignora los desconocidos.
- `serializeListQuery(query, policy?)` escribe la query como `URLSearchParams`; con `policy` omite los valores por defecto.
- `toPage(raw, sort)` normaliza `{content,…}` (auth-service) y `{items,…}` (dw-control-service) a `Page<T>`.

Formato de URL: `page` (base 0), `size`, `sort=campo,asc|desc` (repetible), `q` y un parámetro por filtro (repetido para listas).

```sh
bun x nx run @dss-monorepo/list-query:test
bun x nx run @dss-monorepo/list-query:typecheck
```
