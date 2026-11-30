import type { Metadata } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import Script from 'next/script';
import { getAppearanceInitScript } from '@dss-monorepo/design-system/theme';
import './global.css';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

export const metadata: Metadata = {
  title: 'DSS Académico | Universidad Autónoma Tomás Frías',
  description:
    'Sistema de Apoyo a la Decisión de la UATF: Data Warehouse, cubos OLAP, machine learning e IA para anticipar el rendimiento y la deserción estudiantil.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="es"
      data-theme="dsa"
      data-palette="pizarra"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <Script id="dss-theme-init" strategy="beforeInteractive">
          {getAppearanceInitScript({ defaultMode: 'system' })}
        </Script>
      </head>
      <body className="min-h-full flex flex-col">
        {children}
      </body>
    </html>
  );
}
