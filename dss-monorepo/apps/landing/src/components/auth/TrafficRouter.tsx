'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';

import { useAuth } from '@dss-monorepo/auth';
import { appsForPermissions } from '@dss-monorepo/auth-models';
import { AccessDenied } from '@dss-monorepo/design-system';

import { AppSelector, type AppChoice } from './AppSelector';
import {
  ArrowIcon,
  GatewayEyebrow,
  GatewayScene,
  SCENE_IMAGE_LIST,
  SCENE_IMAGES,
  type GatewayTone,
  type SceneState,
} from './GatewayScene';
import { GatewaySteps, type GatewayStep } from './GatewaySteps';
import {
  currentPortalReturnTo,
  PORTAL_URLS,
  type PortalApp,
  type PortalUrls,
} from './portal-return';

/** Resolves only absolute HTTP(S) destinations configured for a DSS app. */
export function resolvePortalUrl(
  app: PortalApp | null,
  portalUrls: PortalUrls = PORTAL_URLS,
): string | null {
  if (!app || !portalUrls[app]) return null;

  try {
    const target = new URL(portalUrls[app] as string);
    return ['http:', 'https:'].includes(target.protocol)
      ? target.toString()
      : null;
  } catch {
    return null;
  }
}

/**
 * Entry is decided by the `portal:*` permissions (IAM-024): no app denies
 * access, one redirects, several let the user choose.
 */
export function TrafficRouter() {
  const { isAuthenticated, isInitialized, isLoading, user, error, permissions } =
    useAuth();
  const [routingError, setRoutingError] = useState<string | null>(null);
  const apps = useMemo(
    () => appsForPermissions(permissions ?? []),
    [permissions],
  );
  // A deep link is honoured only when it belongs to an app the user can open.
  const returnTo = useMemo(
    () =>
      currentPortalReturnTo(
        PORTAL_URLS,
        apps.map((app) => app.id),
      ),
    [apps],
  );
  const singleApp = apps.length === 1 ? apps[0] : null;
  const configuredTargetUrl = singleApp ? PORTAL_URLS[singleApp.id] : undefined;
  const targetUrl = resolvePortalUrl(singleApp?.id ?? null);
  const ready = !isLoading && isInitialized && isAuthenticated && !!user;

  useEffect(() => {
    if (!ready || apps.length === 0) return;

    if (returnTo) {
      window.location.replace(returnTo);
      return;
    }

    if (!singleApp) return;

    if (!configuredTargetUrl) {
      setRoutingError(
        `No hay una URL configurada para la aplicación ${singleApp.label}.`,
      );
      return;
    }

    if (!targetUrl) {
      setRoutingError('La URL de la aplicación asignada no es válida.');
      return;
    }

    window.location.replace(targetUrl);
  }, [apps, configuredTargetUrl, ready, returnTo, singleApp, targetUrl]);

  if (isLoading || !isInitialized) {
    return (
      <StatusMessage
        tone="working"
        step="session"
        title="Verificando sesión"
        detail="Preparando tu portal DSS…"
      />
    );
  }

  if (!isAuthenticated || !user) {
    return (
      <StatusMessage
        tone="error"
        step="session"
        title="No se pudo completar el inicio de sesión"
        detail={error ?? 'Vuelve a iniciar sesión para continuar.'}
        action={
          <Link
            href="/login"
            className="inline-flex h-10 items-center gap-2 rounded-full border border-inverse-foreground/15 bg-inverse-foreground/10 px-4 text-sm font-medium text-inverse-foreground transition-colors hover:border-inverse-accent/50 hover:bg-inverse-foreground/15"
          >
            Volver al inicio de sesión
            <ArrowIcon />
          </Link>
        }
      />
    );
  }

  if (apps.length === 0) {
    return (
      <AccessDenied portalName="del ecosistema DSS" logoutHref={logoutUrl()} />
    );
  }

  if (routingError) {
    return (
      <StatusMessage
        tone="error"
        step="portal"
        title="No se pudo abrir tu portal"
        detail={routingError}
      />
    );
  }

  if (apps.length > 1 && !returnTo) {
    const choices: AppChoice[] = apps.map((app) => ({
      id: app.id,
      label: app.label,
      url: resolvePortalUrl(app.id),
    }));
    return <AppSelector choices={choices} logoutHref={logoutUrl()} />;
  }

  return (
    <StatusMessage
      tone="working"
      step="portal"
      progress
      title="Redirigiendo"
      detail={`Abriendo ${singleApp?.label.toLowerCase() ?? 'tu aplicación'}…`}
    />
  );
}

function logoutUrl(): string | undefined {
  const bffBaseUrl = process.env.NEXT_PUBLIC_BFF_URL?.trim();
  return bffBaseUrl
    ? `${bffBaseUrl.replace(/\/$/, '')}/api/auth/logout`
    : undefined;
}

/**
 * Frosted-glass status panel floating over the portal scene. The step rail
 * mirrors the real routing sequence: session → permissions → portal.
 */
function StatusMessage({
  title,
  detail,
  action,
  tone,
  step,
  progress = false,
}: {
  title: string;
  detail: string;
  action?: ReactNode;
  tone: GatewayTone;
  step: GatewayStep;
  progress?: boolean;
}) {
  const isError = tone === 'error';
  const scene: SceneState = isError ? 'error' : progress ? 'done' : 'pending';

  return (
    <GatewayScene
      image={SCENE_IMAGES[scene]}
      scenes={SCENE_IMAGE_LIST}
      tone={tone}
      panelProps={{ 'aria-live': 'polite', 'aria-busy': !isError }}
    >
      <div className="relative flex items-center justify-between">
        <GatewayEyebrow />
        <span key={tone} className="gateway-fade">
          <StatusEmblem tone={tone} />
        </span>
      </div>

      {/* Re-keyed on every message so new copy fades in instead of snapping. */}
      <div key={title} className="gateway-fade">
        <h1 className="relative mt-8 font-heading text-2xl leading-tight font-semibold tracking-tight text-balance sm:text-3xl">
          {title}
        </h1>
        <p className="relative mt-3 text-sm leading-relaxed text-inverse-muted-foreground sm:text-base">
          {detail}
        </p>
      </div>

      <GatewaySteps step={step} tone={tone} />

      {progress ? (
        <div
          aria-hidden="true"
          className="relative mt-6 h-1 overflow-hidden rounded-full bg-inverse-foreground/10"
        >
          <div className="gateway-sweep absolute inset-y-0 w-2/5 rounded-full bg-linear-to-r from-transparent via-inverse-accent to-transparent" />
        </div>
      ) : null}

      {action ? <div className="relative mt-8">{action}</div> : null}
    </GatewayScene>
  );
}

const SPINNER_MASK =
  'radial-gradient(farthest-side, transparent calc(100% - 2.5px), #000 calc(100% - 2px))';

function StatusEmblem({ tone }: { tone: GatewayTone }) {
  if (tone === 'error') {
    return (
      <span
        aria-hidden="true"
        className="grid size-11 place-items-center rounded-full border border-inverse-destructive/40 bg-inverse-destructive/15 text-inverse-destructive shadow-[0_0_24px_-4px] shadow-inverse-destructive/60"
      >
        <svg
          viewBox="0 0 24 24"
          className="size-5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        >
          <circle cx="12" cy="12" r="9" />
          <path d="M12 8v5M12 16.5v.01" />
        </svg>
      </span>
    );
  }

  return (
    <span
      aria-hidden="true"
      className="relative grid size-11 place-items-center"
    >
      <span className="absolute inset-0 rounded-full border border-inverse-foreground/10" />
      <span
        className="gateway-spin absolute inset-0 rounded-full"
        style={{
          background:
            'conic-gradient(from 0deg, transparent 0 55%, color-mix(in srgb, var(--inverse-accent) 40%, transparent) 75%, var(--inverse-accent) 100%)',
          mask: SPINNER_MASK,
          WebkitMask: SPINNER_MASK,
        }}
      />
      <span className="size-2 rounded-full bg-inverse-accent shadow-[0_0_12px] shadow-inverse-accent" />
    </span>
  );
}
