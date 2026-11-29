const STYLE_ID = 'dss-theme-circle-blur';
const VIEW_TRANSITION_CSS = `
html[data-dss-theme-transition='circle-blur']::view-transition-old(root) {
  animation: none;
  mix-blend-mode: normal;
}
html[data-dss-theme-transition='circle-blur']::view-transition-new(root) {
  mix-blend-mode: normal;
  animation: dss-theme-circle-blur 700ms cubic-bezier(0.4, 0, 0.2, 1);
}
@keyframes dss-theme-circle-blur {
  from {
    clip-path: circle(0 at var(--dss-theme-origin, 50% 50%));
    filter: blur(8px);
  }
  to {
    clip-path: circle(150vmax at var(--dss-theme-origin, 50% 50%));
    filter: blur(0);
  }
}
@media (prefers-reduced-motion: reduce) {
  html[data-dss-theme-transition]::view-transition-new(root) {
    animation: none;
  }
}
`;

/** Injects the circle-blur View Transition CSS once. Client only. */
export function ensureThemeTransitionStyle(): void {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) {
    return;
  }
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = VIEW_TRANSITION_CSS;
  document.head.append(style);
}

/**
 * Runs `change` inside a circular View Transition expanding from `origin`.
 * Falls back to calling `change` directly under reduced motion or when the
 * browser lacks View Transitions. `change` must update the DOM synchronously.
 */
export function runThemeTransition(
  origin: HTMLElement | null,
  change: () => void,
): void {
  const reduceMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const transitionDocument = document as Document & {
    startViewTransition?: (callback: () => void) => {
      finished: Promise<void>;
    };
  };
  if (reduceMotion || !origin || !transitionDocument.startViewTransition) {
    change();
    return;
  }
  const root = document.documentElement;
  const bounds = origin.getBoundingClientRect();
  root.style.setProperty(
    '--dss-theme-origin',
    `${bounds.left + bounds.width / 2}px ${bounds.top + bounds.height / 2}px`,
  );
  root.dataset.dssThemeTransition = 'circle-blur';
  const transition = transitionDocument.startViewTransition(change);
  const cleanup = () => {
    delete root.dataset.dssThemeTransition;
    root.style.removeProperty('--dss-theme-origin');
  };
  void transition.finished.then(cleanup, cleanup);
}
