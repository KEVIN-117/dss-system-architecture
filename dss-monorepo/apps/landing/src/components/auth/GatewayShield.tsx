import Image from 'next/image';
import type { CSSProperties } from 'react';

import type { SceneState } from './GatewayScene';

const CAPTION: Record<SceneState, string> = {
  pending: 'Verificando sesión',
  done: 'Acceso concedido',
  error: 'No se pudo abrir tu portal',
};

const FADE = 'transition-[opacity,border-color,border-width,box-shadow,background-color,filter] duration-600 ease-out';

/**
 * Animated DSA shield scene (same visual language as the landing hero stage).
 * Purely decorative: the panel next to it already announces the status.
 */
export function GatewayShield({ scene }: { scene: SceneState }) {
  const isError = scene === 'error';
  const isDone = scene === 'done';
  const isPending = scene === 'pending';

  const style = {
    '--sc': isError ? 'var(--inverse-destructive)' : 'var(--inverse-accent)',
  } as CSSProperties;

  const mainRing = isDone
    ? 'border-2 border-solid border-(--sc) shadow-[0_0_40px_-6px_var(--sc)]'
    : isError
      ? 'border-2 border-dashed border-(--sc)'
      : 'border border-solid border-[color-mix(in_srgb,var(--sc)_30%,transparent)]';

  return (
    <div
      aria-hidden="true"
      data-scene={scene}
      style={style}
      className="pointer-events-none absolute inset-y-0 right-0 hidden w-[50%] items-center justify-center lg:flex lg:mask-[linear-gradient(to_right,transparent,#000_38%)]"
    >
      <div className="relative aspect-square w-[min(30rem,42vw)]">
        <div className="gs-enter-rings absolute inset-0">
          {/* Halo */}
          <div
            className={`gs-breathe absolute left-1/2 top-[44%] h-[70%] w-[70%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[color-mix(in_srgb,var(--sc)_22%,transparent)] blur-[80px] ${FADE}`}
          />
          {/* Anillo principal */}
          <div
            className={`gs-ring absolute left-1/2 top-[44%] h-[60%] w-[60%] -translate-x-1/2 -translate-y-1/2 rounded-full ${mainRing} ${FADE}`}
          />
          {/* Anillo de pulso */}
          <div
            className={`absolute left-1/2 top-[44%] h-[60%] w-[60%] -translate-x-1/2 -translate-y-1/2 ${FADE} ${isPending ? 'opacity-100' : 'opacity-0'}`}
          >
            <div className="size-full rounded-full border border-[color-mix(in_srgb,var(--sc)_55%,transparent)] animate-[pulse-ring_3.6s_ease-out_infinite] motion-reduce:animate-none motion-reduce:opacity-0" />
          </div>
          {/* Puntos en órbita (solo pending/done) */}
          <div
            className={`absolute left-1/2 top-[44%] h-[60%] w-[60%] -translate-x-1/2 -translate-y-1/2 ${FADE} ${isError ? 'opacity-0' : 'opacity-100'}`}
          >
            <div className="gs-orbit size-full">
              <span className="absolute left-1/2 top-0 size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-(--sc) shadow-[0_0_10px_var(--sc)]" />
              <span className="absolute bottom-0 left-1/2 size-1 -translate-x-1/2 translate-y-1/2 rounded-full bg-(--sc) opacity-70" />
            </div>
          </div>
        </div>

        {/* Escudo flotando */}
        <div className="absolute left-1/2 top-[44%] z-10 w-[40%] -translate-x-1/2 -translate-y-1/2">
          <div className="gs-enter">
            <div className="animate-[float-y_6s_ease-in-out_infinite] motion-reduce:animate-none">
              <Image
                src="/images/dsa.png"
                alt=""
                width={500}
                height={500}
                priority
                className={`h-auto w-full drop-shadow-[0_24px_40px_color-mix(in_srgb,var(--sc)_45%,transparent)] ${FADE} ${isError ? 'grayscale-[0.6]' : 'grayscale-0'}`}
              />
            </div>
          </div>
        </div>

        {/* Pedestal */}
        <div className="absolute bottom-[8%] left-1/2 z-0 h-[16%] w-[66%] -translate-x-1/2">
          <div className="absolute inset-0 rounded-[50%] border border-inverse-foreground/10 bg-linear-to-b from-inverse-foreground/10 to-transparent" />
          <div className="absolute inset-x-[34%] top-[30%] h-[26%] rounded-[50%] bg-(--sc) opacity-80 blur-md transition-colors duration-600 ease-out" />
        </div>

        {/* Leyenda decorativa: las tres textos apilados, fundido cruzado */}
        <div className="gs-enter-caption absolute inset-x-0 bottom-0 grid">
          {(Object.keys(CAPTION) as SceneState[]).map((key) => (
            <p
              key={key}
              data-active={key === scene}
              className={`col-start-1 row-start-1 text-center font-mono text-[11px] tracking-[0.18em] text-inverse-muted-foreground uppercase transition-opacity duration-600 ease-out ${key === scene ? 'opacity-100' : 'opacity-0'}`}
            >
              {CAPTION[key]}
            </p>
          ))}
        </div>
      </div>
    </div>
  );
}
