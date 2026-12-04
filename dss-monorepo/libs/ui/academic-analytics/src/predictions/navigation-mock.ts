// Re-exported locally so specs can `await import()` it inside `vi.mock` factories: a dynamic import of
// the package itself would make Nx treat it as lazy-loaded and flag every static import in the lib.
export { navigationMock } from '@dss-monorepo/next-table-state/testing';
