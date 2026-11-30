import './global.css';
import { getAppearanceInitScript } from '@dss-monorepo/design-system/theme';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import Shell, { type NavData } from '../components/shell';
import { docs, groups } from '../content/catalog';
import { getApiCatalog } from '../lib/api-catalog';
import { buildSearchIndex } from '../lib/content';

export const metadata: Metadata = {
  title: { default: 'Documentación DSS · UATF', template: '%s · Documentación DSS' },
  description:
    'Manual de uso y referencia técnica del Sistema de Soporte a Decisiones de la UATF.',
};

// Applies the saved or system appearance before the first paint (shared engine;
// it also migrates the legacy `dss-docs-theme` key once).
const themeScript = getAppearanceInitScript({ defaultMode: 'system' });

function navigation(): NavData {
  return {
    groups: groups.map((group) => ({
      id: group.id,
      title: group.title,
      items: docs
        .filter((doc) => doc.group === group.id)
        .map((doc) => ({ href: `/docs/${doc.slug}`, title: doc.title, restricted: doc.classification === 'restricted' })),
    })),
    services: getApiCatalog().map((service) => ({
      id: service.id,
      name: service.name,
      href: `/reference/${service.id}`,
      operations: service.operations.map((operation) => ({
        href: `/reference/${service.id}/${operation.referenceSlug}`,
        method: operation.method,
        title: operation.summary,
      })),
    })),
  };
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="es" data-palette="pizarra" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <Shell nav={navigation()} index={buildSearchIndex()}>
          {children}
        </Shell>
      </body>
    </html>
  );
}
