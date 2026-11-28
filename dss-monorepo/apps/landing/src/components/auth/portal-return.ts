/**
 * Deep-link support for the shared login. A portal sends its visitor to the
 * landing with `?returnTo=<absolute portal URL>`; the landing carries it
 * through `/auth/callback` and the traffic router reopens it once the user is
 * signed in. Only origins of configured DSS portals are ever accepted, so the
 * parameter cannot be used as an open redirect.
 */

/**
 * Literal `process.env.NEXT_PUBLIC_*` reads: Next.js only inlines those, so
 * `DSS_APPS.urlEnv` cannot be used to look the variable up by name.
 */
export const PORTAL_URLS = {
  admin: process.env.NEXT_PUBLIC_ADMIN_PORTAL_URL,
  rector: process.env.NEXT_PUBLIC_RECTOR_DASHBOARD_URL,
  decano: process.env.NEXT_PUBLIC_DECANO_DASHBOARD_URL,
  director: process.env.NEXT_PUBLIC_DIRECTOR_DASHBOARD_URL,
} as const;

export type PortalApp = keyof typeof PORTAL_URLS;
export type PortalUrls = Partial<Record<PortalApp, string | undefined>>;

function httpOrigin(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) ? url.origin : null;
  } catch {
    return null;
  }
}

/**
 * Returns `returnTo` as an absolute URL when it points at one of the
 * configured portals; anything else (relative paths, other hosts, other
 * schemes) is dropped. With `allowedApps`, only the origins of those apps are
 * accepted, so a deep link into an app the user cannot open is ignored.
 */
export function resolvePortalReturnTo(
  returnTo: string | null | undefined,
  portalUrls: PortalUrls = PORTAL_URLS,
  allowedApps?: readonly PortalApp[],
): string | null {
  const origin = httpOrigin(returnTo ?? undefined);
  if (!origin || !returnTo) return null;

  const allowed = (Object.keys(portalUrls) as PortalApp[])
    .filter((app) => !allowedApps || allowedApps.includes(app))
    .map((app) => httpOrigin(portalUrls[app]));
  return allowed.includes(origin) ? new URL(returnTo).toString() : null;
}

/** Same-origin `/auth/callback` path that carries a validated `returnTo`. */
export function authCallbackPath(returnTo: string | null): string {
  return returnTo
    ? `/auth/callback?returnTo=${encodeURIComponent(returnTo)}`
    : '/auth/callback';
}

/**
 * Validates the `returnTo` of a landing URL. After a failed sign-in the BFF
 * sends the user back with `returnTo` set to this landing's own
 * `/auth/callback?returnTo=<portal URL>`, so that wrapper is unwrapped once.
 */
export function portalReturnToFromLocation(
  location: Pick<Location, 'origin' | 'search'>,
  portalUrls: PortalUrls = PORTAL_URLS,
  allowedApps?: readonly PortalApp[],
): string | null {
  let requested = new URLSearchParams(location.search).get('returnTo');
  try {
    const parsed = requested ? new URL(requested, location.origin) : null;
    if (
      parsed?.origin === location.origin &&
      parsed.pathname === '/auth/callback'
    ) {
      requested = parsed.searchParams.get('returnTo');
    }
  } catch {
    return null;
  }
  return resolvePortalReturnTo(requested, portalUrls, allowedApps);
}

/** Reads and validates `?returnTo=` from the current browser location. */
export function currentPortalReturnTo(
  portalUrls: PortalUrls = PORTAL_URLS,
  allowedApps?: readonly PortalApp[],
): string | null {
  if (typeof window === 'undefined') return null;
  return portalReturnToFromLocation(window.location, portalUrls, allowedApps);
}
