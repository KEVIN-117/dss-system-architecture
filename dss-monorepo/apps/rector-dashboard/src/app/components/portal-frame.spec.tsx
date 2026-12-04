import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';

const nav = vi.hoisted(() => ({
  permissions: ['portal:rector', 'prediction:results:read', 'prediction:forecast:read'] as string[],
  groups: [] as { title: string; items: { title: string; href: string }[] }[],
}));
vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('next/image', () => ({ default: () => null }));
vi.mock('@dss-monorepo/auth', () => ({
  useAuth: () => ({
    user: { firstName: 'Ana', lastName: 'Pérez', email: 'ana@example.test' },
    logout: vi.fn(),
    refreshPermissions: vi.fn(),
    hasPermission: (permission: string) => nav.permissions.includes(permission),
  }),
  ProtectedRoute: ({ children }: { children: ReactNode }) => <>{children}</>,
  LandingLoginRedirect: () => null,
}));
vi.mock('@dss-monorepo/rbac', () => ({
  Can: ({ permission, children, fallback }: { permission: string; children: ReactNode; fallback: ReactNode }) => (
    <>{nav.permissions.includes(permission) ? children : fallback}</>
  ),
}));
vi.mock('@dss-monorepo/academic-analytics/olap-sidebar', () => ({
  OlapSidebarProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  useOlapSidebar: () => ({ setTarget: vi.fn(), expanded: false, setExpanded: vi.fn() }),
}));
vi.mock('@dss-monorepo/academic-analytics/panel/navigation', () => ({ analyticsNavigation: () => [] }));
vi.mock('@dss-monorepo/academic-analytics/panel/academic-scope', () => ({
  AcademicScopeProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  AcademicScopeHeader: () => null,
}));
vi.mock('@dss-monorepo/design-system/portal', () => ({
  AccessDenied: () => null,
  Loader: () => null,
  DashboardTemplate: ({ children, navGroups }: { children: ReactNode; navGroups: typeof nav.groups }) => {
    nav.groups = navGroups;
    return <div>{children}</div>;
  },
}));
import { PortalBoundary } from './portal-frame';

function links(): string[] {
  return nav.groups.flatMap((group) => group.items.map((item) => item.href));
}

describe('rector portal navigation (EXP-011)', () => {
  it('links the predictions only for holders of prediction:results:read', () => {
    nav.permissions = ['portal:rector', 'prediction:results:read', 'prediction:forecast:read'];
    let view = render(<PortalBoundary><p>Resumen</p></PortalBoundary>);
    expect(links()).toContain('/predictions');
    view.unmount();

    nav.permissions = ['portal:rector', 'analytics:read', 'analytics:global', 'prediction:export', 'prediction:forecast:read'];
    view = render(<PortalBoundary><p>Resumen</p></PortalBoundary>);
    expect(links()).not.toContain('/predictions');
    // The forecasts are another permission and stay.
    expect(links()).toContain('/predictions/pronosticos');
    view.unmount();
  });
});
