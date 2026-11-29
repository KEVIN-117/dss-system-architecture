import type { HTMLAttributes, ReactNode } from 'react';

import { GatewayShield } from './GatewayShield';

export type GatewayTone = 'working' | 'error';

/**
 * Full-bleed portal scene (animated DSA shield) with a frosted-glass panel floating over it. Shared
 * by the login entry point and the post-login traffic router so every step of
 * the authentication journey reads as the same place.
 */
export function GatewayScene({
  scene = 'pending',
  tone,
  panelProps,
  children,
}: {
  /** Which state of the animated shield scene to show. */
  scene?: SceneState;
  /** Panel accent; derived from `scene` (error -> 'error') when omitted. */
  tone?: GatewayTone;
  panelProps?: HTMLAttributes<HTMLElement>;
  children: ReactNode;
}) {
  const isError = (tone ?? (scene === 'error' ? 'error' : 'working')) === 'error';
  const { className: panelClassName, ...restPanelProps } = panelProps ?? {};

  return (
    <main
      data-scene={scene}
      className="relative isolate flex min-h-screen items-end overflow-hidden bg-inverse text-inverse-foreground sm:items-center"
    >
      <div aria-hidden="true" className="absolute inset-0 -z-10">
        <GatewayShield scene={scene} />
        <div className="absolute -left-40 top-1/4 size-144 rounded-full bg-inverse-accent/15 blur-[120px]" />
        <div
          className={`gateway-glow absolute left-[10%] top-1/3 size-88 rounded-full blur-[110px] transition-colors duration-1000 ${isError ? 'bg-inverse-destructive/25' : 'bg-inverse-accent/20'}`}
        />
      </div>

      <section
        {...restPanelProps}
        className={`gateway-rise relative mx-4 mb-6 w-full max-w-md overflow-hidden rounded-3xl border border-inverse-foreground/10 bg-inverse-foreground/6 p-6 shadow-[0_30px_80px_-20px_color-mix(in_srgb,var(--inverse)_90%,black)] backdrop-blur-2xl backdrop-saturate-150 sm:mx-auto sm:mb-0 sm:p-8 lg:ml-[8vw]${panelClassName ? ` ${panelClassName}` : ''}`}
      >
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-8 top-0 h-px bg-linear-to-r from-transparent to-transparent ${isError ? 'via-inverse-destructive/70' : 'via-inverse-accent/70'}`}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-3xl bg-linear-to-br from-inverse-foreground/8 via-transparent to-transparent"
        />
        <div className="relative">{children}</div>
      </section>
    </main>
  );
}

/**
 * Scene shown behind the panel: the traveler waits at the portal while the
 * session resolves, walks through it once the portal is known, and finds it
 * cracked when routing fails.
 */
export type SceneState = 'pending' | 'done' | 'error';

export function ArrowIcon({ className = 'size-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 8h10M9 4l4 4-4 4" />
    </svg>
  );
}

/** Small mono label that opens every gateway panel. */
export function GatewayEyebrow({
  children = 'DSS · Acceso',
}: {
  children?: ReactNode;
}) {
  return (
    <span className="font-mono text-[0.7rem] tracking-[0.18em] text-inverse-muted-foreground uppercase">
      {children}
    </span>
  );
}
