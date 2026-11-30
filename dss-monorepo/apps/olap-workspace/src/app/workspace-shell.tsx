'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  AppWindow,
  ArrowLeft,
  Code2,
  Database,
  LayoutDashboard,
  LogOut,
  Search,
} from 'lucide-react';
import { ProtectedRoute, useAuth } from '@dss-monorepo/auth';
import {
  AccessDenied,
  Button,
  RefreshPermissionsButton,
  AppearanceMenu,
} from '@dss-monorepo/design-system';
import { appsForPermissions } from '@dss-monorepo/auth-models';
import { Can, hasPermission } from '@dss-monorepo/rbac';
import { getBffBaseUrl } from '../lib/auth-config';

// Literal `process.env.NEXT_PUBLIC_*` reads: Next.js only inlines those.
const portalUrls: Record<string, string | undefined> = {
  admin: process.env.NEXT_PUBLIC_ADMIN_PORTAL_URL,
  rector: process.env.NEXT_PUBLIC_RECTOR_DASHBOARD_URL,
  decano: process.env.NEXT_PUBLIC_DECANO_DASHBOARD_URL,
  director: process.env.NEXT_PUBLIC_DIRECTOR_DASHBOARD_URL,
};

function httpUrl(configured: string | undefined): string | null {
  if (!configured) return null;
  try {
    const url = new URL(configured);
    return url.protocol === 'http:' || url.protocol === 'https:'
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

/**
 * IAM-024: "back to my portal" follows the portal:* permissions. This app has no landing URL
 * configured, so a user with several apps goes back to the first one (in DSS_APPS order).
 */
function getPortalUrl(permissions: readonly string[]): string | null {
  const [first] = appsForPermissions(permissions);
  return first ? httpUrl(portalUrls[first.id]) : null;
}

export function WorkspaceShell({ children }: { children: ReactNode }) {
  const { user, permissions, logout, login, refreshPermissions } = useAuth();
  const pathname = usePathname() ?? '';
  const portalUrl = getPortalUrl(permissions);
  // IAM-014: the technical Saiku tools (dashboards, MDX editor, apps) follow the olap:admin permission;
  // everyone else is an academic analyst limited to the scoped analysis view.
  const isAcademicAnalyst = !hasPermission(user ? permissions : [], 'olap:admin');
  const navItems = isAcademicAnalyst
    ? [
        {
          title: 'Análisis OLAP',
          href: '/analysis',
          icon: <Search aria-hidden="true" className="size-4" />,
        },
      ]
    : [
        {
          title: 'Inicio',
          href: '/',
          icon: <LayoutDashboard aria-hidden="true" className="size-4" />,
        },
        {
          title: 'Tableros',
          href: '/dashboards',
          icon: <Database aria-hidden="true" className="size-4" />,
        },
        {
          title: 'Análisis OLAP',
          href: '/analysis',
          icon: <Search aria-hidden="true" className="size-4" />,
        },
        {
          title: 'Editor de MDX',
          href: '/workbench',
          icon: <Code2 aria-hidden="true" className="size-4" />,
        },
        {
          title: 'Aplicaciones',
          href: '/apps',
          icon: <AppWindow aria-hidden="true" className="size-4" />,
        },
      ];

  return (
    <ProtectedRoute unauthenticatedFallback={<LoginRequired onLogin={login} />}>
      <Can
        permissions={['analytics:read', 'olap:admin']}
        fallback={
          <AccessDenied
            portalName="Espacio de análisis OLAP"
            logoutHref={`${getBffBaseUrl()}/api/auth/logout`}
          />
        }
      >
        <div className="flex min-h-screen flex-col bg-background text-foreground">
          <header className="border-b border-border bg-card">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3 px-4 py-3 sm:px-6">
              <Link
                href={isAcademicAnalyst ? '/analysis' : '/'}
                className="shrink-0 rounded-sm text-sm font-bold tracking-tight focus-visible:outline-2 focus-visible:outline-ring"
              >
                UATF <span className="text-primary">/</span> OLAP
              </Link>
              <nav
                aria-label="Navegación principal"
                className="order-last flex w-full min-w-0 gap-1 overflow-x-auto sm:order-none sm:w-auto sm:flex-1"
              >
                {navItems.map((item) => {
                  const active =
                    item.href === '/'
                      ? pathname === '/'
                      : pathname === item.href ||
                        pathname.startsWith(`${item.href}/`);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={active ? 'page' : undefined}
                      className={`inline-flex min-h-9 shrink-0 items-center gap-2 rounded-md px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring ${active ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}
                    >
                      {item.icon}
                      {item.title}
                    </Link>
                  );
                })}
              </nav>
              <div className="ml-auto flex items-center gap-2">
                <AppearanceMenu />
                <span className="hidden max-w-40 truncate text-sm text-muted-foreground md:block">
                  {user ? `${user.firstName} ${user.lastName}`.trim() : ''}
                </span>
                {portalUrl && (
                  <a
                    href={portalUrl}
                    className="inline-flex min-h-9 items-center gap-2 rounded-md border border-border px-3 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <ArrowLeft aria-hidden="true" className="size-4" />
                    <span>Volver a mi portal</span>
                  </a>
                )}
                {!portalUrl && (
                  <span className="hidden text-xs text-muted-foreground lg:block" role="status">
                    Portal de regreso no configurado
                  </span>
                )}
                <RefreshPermissionsButton
                  variant="outline"
                  size="sm"
                  layout="inline"
                  onRefresh={refreshPermissions}
                />
                <Button variant="outline" size="sm" onClick={logout}>
                  <LogOut aria-hidden="true" className="size-4" />
                  Cerrar sesión
                </Button>
              </div>
            </div>
          </header>
          <div className="min-w-0 flex-1">{children}</div>
        </div>
      </Can>
    </ProtectedRoute>
  );
}

function LoginRequired({ onLogin }: { onLogin: () => void }) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-8 text-center">
      <Database aria-hidden="true" className="size-8 text-primary" />
      <h1 className="text-2xl font-semibold">Inicia sesión para continuar</h1>
      <p className="max-w-md text-sm text-muted-foreground">
        El Espacio de análisis OLAP usa la sesión segura del BFF para cargar tus cubos,
        tableros y aplicaciones.
      </p>
      <Button onClick={onLogin}>Iniciar sesión</Button>
    </main>
  );
}
