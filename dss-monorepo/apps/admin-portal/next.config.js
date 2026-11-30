const sharedNextConfig = require('../../next.config.shared');

module.exports = {
  ...sharedNextConfig,
  // Compile workspace libraries from source like the other portals, so admin
  // never serves a stale design-system `dist` (e.g. an old theme control).
  transpilePackages: [
    '@dss-monorepo/auth',
    '@dss-monorepo/auth-models',
    '@dss-monorepo/charts',
    '@dss-monorepo/design-system',
    '@dss-monorepo/list-query',
    '@dss-monorepo/next-table-state',
    '@dss-monorepo/rbac',
  ],
  webpack(config) {
    // Workspace libraries use NodeNext-style `.js` specifiers in TypeScript
    // source; map them back to their TypeScript files during bundling.
    config.resolve.extensionAlias = {
      ...config.resolve.extensionAlias,
      '.js': ['.ts', '.tsx', '.js'],
    };
    return config;
  },
};
