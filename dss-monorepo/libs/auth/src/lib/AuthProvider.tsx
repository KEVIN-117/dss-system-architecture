'use client';

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  AuthProfileError,
  fetchBffSession,
  forceRefreshBffSession,
  type BffSessionResponse,
} from './auth-api';
import {
  SessionTimeoutDialog,
  type SessionTimeoutDialogProps,
} from './SessionTimeoutDialog';
import {
  useIdleSession,
  type IdleSessionOptions,
  type IdleSessionState,
} from './useIdleSession';
import type {
  AuthActions,
  AuthState,
  AuthUser,
  DSSRole,
} from '@dss-monorepo/auth-models';

type AuthContextValue = AuthState &
  AuthActions & {
    /**
     * Asks the BFF to renew the Keycloak token now and re-reads the session, so
     * role and permission changes show up without signing out. Rejects on failure.
     */
    refreshPermissions: () => Promise<void>;
  };

const AuthContext = createContext<AuthContextValue | null>(null);
const SessionTimeoutContext = createContext<IdleSessionState | null>(null);

export interface AuthProviderProps {
  children: ReactNode;
  /** Origin of the BFF, for example https://bff.example.edu. */
  bffBaseUrl: string;
  /**
   * Idle-session handling. Enabled by default: activity keeps the BFF session
   * alive, inactivity ends it after a warning. Pass `false` to disable.
   */
  sessionTimeout?: false | IdleSessionOptions;
  /** Replaces the built-in warning dialog. */
  renderSessionWarning?: (props: SessionTimeoutDialogProps) => ReactNode;
}

/** Minimum spacing between automatic session re-reads (tab focus, heartbeat). */
const REREAD_MIN_INTERVAL_MS = 60_000;

const INITIAL_STATE: AuthState = {
  isAuthenticated: false,
  isLoading: true,
  error: null,
  user: null,
  // Tokens deliberately never enter React state in the BFF session model.
  token: null,
  lastLogin: null,
  isInitialized: false,
  permissions: [],
};

export function AuthProvider({
  bffBaseUrl,
  children,
  sessionTimeout,
  renderSessionWarning,
}: AuthProviderProps) {
  const [state, setState] = useState<AuthState>(INITIAL_STATE);
  const abortRef = useRef<AbortController | null>(null);
  const lastReadAtRef = useRef(0);
  const rereadInFlightRef = useRef(false);

  useEffect(() => {
    let active = true;
    const abortController = new AbortController();
    abortRef.current = abortController;

    void fetchBffSession(bffBaseUrl, abortController.signal)
      .then((session) => {
        if (!active) return;
        lastReadAtRef.current = Date.now();
        const user: AuthUser = { ...session.user, roles: session.roles };
        setState({
          ...INITIAL_STATE,
          isAuthenticated: user.isActive,
          isLoading: false,
          isInitialized: true,
          user: user.isActive ? user : null,
          error: user.isActive ? null : 'Tu cuenta está inactiva.',
          lastLogin: user.isActive ? new Date() : null,
          permissions: session.permissions,
        });
      })
      .catch((error: unknown) => {
        if (!active || abortController.signal.aborted) return;
        const unauthenticated =
          error instanceof AuthProfileError && error.status === 401;
        setState({
          ...INITIAL_STATE,
          isLoading: false,
          isInitialized: true,
          error: unauthenticated ? null : 'No fue posible verificar tu sesión.',
        });
      });

    return () => {
      active = false;
      abortController.abort();
    };
  }, [bffBaseUrl]);

  const expireSession = useCallback(() => {
    setState({ ...INITIAL_STATE, isLoading: false, isInitialized: true });
  }, []);

  /** Re-reads /api/auth/me and updates user, roles and permissions in place. */
  const rereadSession = useCallback(async (): Promise<void> => {
    const signal = abortRef.current?.signal;
    const session = await fetchBffSession(bffBaseUrl, signal);
    if (signal?.aborted) return;
    lastReadAtRef.current = Date.now();
    setState((previous) => mergeSession(previous, session));
  }, [bffBaseUrl]);

  /** Throttled, silent re-read: transient failures keep the current state. */
  const autoReread = useCallback(() => {
    if (
      rereadInFlightRef.current ||
      Date.now() - lastReadAtRef.current < REREAD_MIN_INTERVAL_MS
    ) {
      return;
    }
    rereadInFlightRef.current = true;
    // Set up front so a failing request does not become a retry storm.
    lastReadAtRef.current = Date.now();
    rereadSession()
      .catch((error: unknown) => {
        if (abortRef.current?.signal.aborted) return;
        if (error instanceof AuthProfileError && error.status === 401) expireSession();
      })
      .finally(() => {
        rereadInFlightRef.current = false;
      });
  }, [expireSession, rereadSession]);

  useEffect(() => {
    if (!state.isAuthenticated) return;
    const onVisibility = () => {
      if (document.visibilityState === 'visible') autoReread();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', autoReread);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', autoReread);
    };
  }, [state.isAuthenticated, autoReread]);

  const refreshPermissions = useCallback(async (): Promise<void> => {
    try {
      await forceRefreshBffSession(bffBaseUrl, abortRef.current?.signal);
      await rereadSession();
    } catch (error) {
      if (error instanceof AuthProfileError && error.status === 401) expireSession();
      throw error;
    }
  }, [bffBaseUrl, expireSession, rereadSession]);

  const login = useCallback((requestedReturnTo?: string) => {
    const returnTo = resolveReturnTo(requestedReturnTo);
    window.location.assign(
      `${bffBaseUrl.replace(/\/$/, '')}/api/auth/login?returnTo=${encodeURIComponent(returnTo)}`,
    );
  }, [bffBaseUrl]);

  const logout = useCallback(() => {
    window.location.assign(`${bffBaseUrl.replace(/\/$/, '')}/api/auth/logout`);
  }, [bffBaseUrl]);

  const idleSession = useIdleSession({
    bffBaseUrl,
    enabled: sessionTimeout !== false && state.isAuthenticated,
    // Ends the Keycloak SSO session too, so the next visit asks for credentials.
    onExpired: logout,
    onHeartbeat: autoReread,
    ...(sessionTimeout || {}),
  });

  const register = useCallback((requestedReturnTo?: string) => {
    const returnTo = resolveReturnTo(requestedReturnTo);
    window.location.assign(
      `${bffBaseUrl.replace(/\/$/, '')}/api/auth/login?action=register&returnTo=${encodeURIComponent(returnTo)}`,
    );
  }, [bffBaseUrl]);

  const getToken = useCallback(
    async (): Promise<string | undefined> => undefined,
    [],
  );
  const getUser = useCallback((): AuthUser | null => state.user, [state.user]);
  const hasRole = useCallback(
    (role: DSSRole): boolean => state.user?.roles.includes(role) ?? false,
    [state.user],
  );
  const hasPermission = useCallback(
    (permission: string): boolean => state.permissions.includes(permission),
    [state.permissions],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      ...state,
      login,
      logout,
      register,
      getToken,
      getUser,
      hasRole,
      hasPermission,
      refreshPermissions,
    }),
    [
      state,
      login,
      logout,
      register,
      getToken,
      getUser,
      hasRole,
      hasPermission,
      refreshPermissions,
    ],
  );

  let warning: ReactNode = null;
  if (idleSession.secondsLeft !== null) {
    const warningProps: SessionTimeoutDialogProps = {
      secondsLeft: idleSession.secondsLeft,
      reason: idleSession.reason,
      onContinue: idleSession.extend,
      onLogout: logout,
    };
    warning = renderSessionWarning ? (
      renderSessionWarning(warningProps)
    ) : (
      <SessionTimeoutDialog {...warningProps} />
    );
  }

  return (
    <AuthContext.Provider value={value}>
      <SessionTimeoutContext.Provider value={idleSession}>
        {children}
        {warning}
      </SessionTimeoutContext.Provider>
    </AuthContext.Provider>
  );
}

/** Idle-session state for portals that render their own countdown UI. */
export function useSessionTimeout(): IdleSessionState {
  const context = useContext(SessionTimeoutContext);
  if (!context) throw new Error('useSessionTimeout must be used within an AuthProvider');
  return context;
}

/** Obtiene el contexto de sesión del BFF. */
export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
}

/** Keeps the previous state object when nothing changed, to avoid re-rendering the portal. */
function mergeSession(previous: AuthState, session: BffSessionResponse): AuthState {
  const user: AuthUser = { ...session.user, roles: session.roles };
  if (!user.isActive) {
    return {
      ...INITIAL_STATE,
      isLoading: false,
      isInitialized: true,
      error: 'Tu cuenta está inactiva.',
    };
  }
  if (
    previous.isAuthenticated &&
    JSON.stringify(previous.user) === JSON.stringify(user) &&
    JSON.stringify(previous.permissions) === JSON.stringify(session.permissions)
  ) {
    return previous;
  }
  return {
    ...INITIAL_STATE,
    isAuthenticated: true,
    isLoading: false,
    isInitialized: true,
    user,
    lastLogin: previous.lastLogin ?? new Date(),
    permissions: session.permissions,
  };
}

/** Keeps the original protected location after the callback failure screen. */
function getCurrentPortalReturnTo(): string {
  const current = new URL(window.location.href);
  const requested = current.searchParams.get('returnTo');
  if (!requested) {
    return current.toString();
  }

  try {
    const target = new URL(requested, current.origin);
    return target.origin === current.origin
      ? target.toString()
      : current.toString();
  } catch {
    return current.toString();
  }
}

function resolveReturnTo(requestedReturnTo?: string): string {
  // React click handlers receive a MouseEvent. Treat any accidental non-string
  // argument as an omitted return target instead of coercing it to
  // "[object Object]" and redirecting to a broken local path.
  if (typeof requestedReturnTo !== 'string' || !requestedReturnTo.trim()) {
    return getCurrentPortalReturnTo();
  }

  const current = new URL(window.location.href);
  try {
    const target = new URL(requestedReturnTo, current.origin);
    return target.origin === current.origin ? target.toString() : current.toString();
  } catch {
    return current.toString();
  }
}
