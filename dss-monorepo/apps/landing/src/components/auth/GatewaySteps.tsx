import type { GatewayTone } from './GatewayScene';

const GATEWAY_STEPS = [
  { id: 'session', label: 'Sesión' },
  { id: 'role', label: 'Permisos' },
  { id: 'portal', label: 'Portal' },
] as const;

export type GatewayStep = (typeof GATEWAY_STEPS)[number]['id'];
type StepState = 'done' | 'active' | 'error' | 'pending';

const STEP_STATE_LABEL: Record<StepState, string> = {
  done: 'completado',
  active: 'en curso',
  error: 'con error',
  pending: 'pendiente',
};

function stepState(
  index: number,
  currentIndex: number,
  tone: GatewayTone,
): StepState {
  if (index < currentIndex) return 'done';
  if (index > currentIndex) return 'pending';
  return tone === 'error' ? 'error' : 'active';
}

/** Step rail mirroring the real routing sequence: session → permissions → portal. */
export function GatewaySteps({
  step,
  tone,
}: {
  step: GatewayStep;
  tone: GatewayTone;
}) {
  const currentIndex = GATEWAY_STEPS.findIndex((item) => item.id === step);

  return (
    <ol
      className="relative mt-8 flex items-center gap-2"
      aria-label="Progreso del acceso"
    >
      {GATEWAY_STEPS.map((item, index) => {
        const state = stepState(index, currentIndex, tone);
        const labelColor =
          state === 'pending'
            ? 'text-inverse-muted-foreground/70'
            : state === 'error'
              ? 'text-inverse-destructive'
              : 'text-inverse-foreground/85';
        return (
          <li key={item.id} className="flex flex-1 items-center gap-2">
            <StepDot state={state} />
            <span
              className={`text-xs font-medium transition-colors duration-500 ${labelColor}`}
            >
              {item.label}
              <span className="sr-only"> ({STEP_STATE_LABEL[state]})</span>
            </span>
            {index < GATEWAY_STEPS.length - 1 ? (
              <span
                aria-hidden="true"
                className={`h-px flex-1 transition-colors duration-500 ${index < currentIndex ? 'bg-linear-to-r from-inverse-accent/80 to-inverse-accent/30' : 'bg-inverse-foreground/10'}`}
              />
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

function StepDot({ state }: { state: StepState }) {
  if (state === 'done') {
    return (
      <span
        aria-hidden="true"
        className="grid size-5 shrink-0 place-items-center rounded-full bg-inverse-accent/20 text-inverse-accent ring-1 ring-inverse-accent/50"
      >
        <svg
          viewBox="0 0 16 16"
          className="size-3"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="m3.5 8.5 3 3 6-7" />
        </svg>
      </span>
    );
  }
  if (state === 'active') {
    return (
      <span
        aria-hidden="true"
        className="relative grid size-5 shrink-0 place-items-center"
      >
        <span className="absolute inset-0 animate-ping rounded-full bg-inverse-accent/40" />
        <span className="size-2.5 rounded-full bg-inverse-accent shadow-[0_0_10px] shadow-inverse-accent" />
      </span>
    );
  }
  if (state === 'error') {
    return (
      <span
        aria-hidden="true"
        className="grid size-5 shrink-0 place-items-center rounded-full bg-inverse-destructive/20 ring-1 ring-inverse-destructive/60"
      >
        <span className="size-2 rounded-full bg-inverse-destructive" />
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className="grid size-5 shrink-0 place-items-center rounded-full ring-1 ring-inverse-foreground/15"
    >
      <span className="size-1.5 rounded-full bg-inverse-foreground/25" />
    </span>
  );
}
