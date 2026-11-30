import type { Metadata } from 'next';
import Script from 'next/script';
import { getAppearanceInitScript } from '@dss-monorepo/design-system/theme';
import { Providers } from './providers';
import { getBffBaseUrl } from '../lib/auth-config';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'Espacio de análisis OLAP | DSS',
    template: '%s | Espacio de análisis OLAP',
  },
  description:
    'Espacio de análisis OLAP para explorar cubos, tableros y aplicaciones.',
};

const bffBaseUrl = getBffBaseUrl();

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="es"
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
        <Providers bffBaseUrl={bffBaseUrl}>{children}</Providers>
      </body>
    </html>
  );
}
