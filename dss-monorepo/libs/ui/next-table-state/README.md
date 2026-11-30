# @dss-monorepo/next-table-state

Adaptador de Next (`useSearchParams`, `useRouter`, `usePathname`) para `useDataTableUrlState` del design system. Lo comparten admin-portal y rector-dashboard.

- `useTableUrlState({ prefix?, defaults? })` guarda página, tamaño, orden, búsqueda y filtros de columna de un `DataTable` en la URL. Se esparce sobre la tabla: `<DataTable {...useTableUrlState({ defaults })} />`. Las rutas que lo usan van dentro de `<React.Suspense>` (`useSearchParams`).
- `@dss-monorepo/next-table-state/testing` exporta `navigationMock(pathname, { query?, push? })`, un reemplazo en memoria de `next/navigation` para specs de componentes:
  `vi.mock('next/navigation', async () => (await import('@dss-monorepo/next-table-state/testing')).navigationMock('/roles'))`.
  Va en un subpath aparte para que no entre en el bundle de las apps.

`next`, `react` y `@dss-monorepo/design-system` son peerDependencies.

```sh
bun x nx run @dss-monorepo/next-table-state:test
```
