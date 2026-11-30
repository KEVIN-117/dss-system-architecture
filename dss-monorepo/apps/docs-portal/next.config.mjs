import createMDX from '@next/mdx';
import sharedConfig from '../../next.config.shared.js';

const withMDX = createMDX({
  extension: /\.mdx?$/,
  options: {
    // GitHub-flavoured Markdown: tables, task lists and autolinks in guides.
    remarkPlugins: ['remark-gfm'],
  },
});

export default withMDX({
  ...sharedConfig,
  // Compile the design-system from source (like the other portals).
  transpilePackages: ['@dss-monorepo/design-system'],
  webpack(config) {
    // Workspace libraries use NodeNext-style `.js` specifiers in TypeScript
    // source; map them back to their TypeScript files during bundling.
    config.resolve.extensionAlias = {
      ...config.resolve.extensionAlias,
      '.js': ['.ts', '.tsx', '.js'],
    };
    return config;
  },
  pageExtensions: ['js', 'jsx', 'md', 'mdx', 'ts', 'tsx'],
  async redirects() {
    return [{ source: '/docs/administracion', destination: '/docs/guia-portal-administracion', permanent: true }];
  },
  // The API catalog and the search index read these files with `fs` at request
  // time. Next.js cannot trace dynamic reads, so they are copied explicitly into
  // the standalone output used by the Docker image.
  outputFileTracingIncludes: {
    '/**': ['./openapi/**/*.yaml', './src/content/**/*.mdx'],
  },
});
