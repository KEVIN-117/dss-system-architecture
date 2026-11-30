import './global.css';
import { Providers } from './providers';
import { PortalBoundary } from './components/portal-frame';
import type { ReactNode } from 'react';
import Script from 'next/script';
import { getAppearanceInitScript } from '@dss-monorepo/design-system/theme';

export const metadata = {
  title: 'Analítica de facultad | DSS UATF',
  description: 'Indicadores académicos del contexto asignado al Decano.',
};

function requiredAuthEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `Admin portal is missing ${name} authentication configuration`,
    );
  }
  return value;
}

const authConfig = { bffBaseUrl: requiredAuthEnv('NEXT_PUBLIC_BFF_URL') };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="es"
      data-theme="decano"
      className="dark"
      data-palette="pizarra"
      suppressHydrationWarning
    >
      <head>
        <Script id="dss-theme-init" strategy="beforeInteractive">
          {getAppearanceInitScript({ defaultMode: 'dark' })}
        </Script>
      </head>
      <body>
        <Providers bffBaseUrl={authConfig.bffBaseUrl}>
          <PortalBoundary>{children}</PortalBoundary>
        </Providers>
      </body>
    </html>
  );
}
