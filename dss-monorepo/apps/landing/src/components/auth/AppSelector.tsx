import type { ComponentType } from 'react';
import type { IconProps } from '@phosphor-icons/react';
// Per-icon imports: the package barrel pulls ~1500 icons and crashes the Vitest worker.
import { Books } from '@phosphor-icons/react/dist/csr/Books';
import { Buildings } from '@phosphor-icons/react/dist/csr/Buildings';
import { Compass } from '@phosphor-icons/react/dist/csr/Compass';
import { GraduationCap } from '@phosphor-icons/react/dist/csr/GraduationCap';
import { ShieldCheck } from '@phosphor-icons/react/dist/csr/ShieldCheck';

import {
  ArrowIcon,
  GatewayEyebrow,
  GatewayScene,
  SCENE_IMAGE_LIST,
  SCENE_IMAGES,
} from './GatewayScene';
import { GatewaySteps } from './GatewaySteps';

export interface AppChoice {
  id: string;
  label: string;
  /** Validated absolute URL, or null when the app has no usable URL configured. */
  url: string | null;
}

const APP_ICONS: Record<string, ComponentType<IconProps>> = {
  admin: ShieldCheck,
  rector: Buildings,
  decano: Books,
  director: GraduationCap,
};

const APP_DESCRIPTIONS: Record<string, string> = {
  admin: 'Usuarios, roles, permisos y auditoría',
  rector: 'Indicadores de toda la universidad',
  decano: 'Indicadores de tu facultad',
  director: 'Indicadores de tu carrera',
};

const ROW_BASE =
  'group flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 text-white transition-[color,background-color,border-color,box-shadow,transform] duration-200 gateway-fade motion-reduce:animate-none motion-reduce:transition-none';

const ROW_LINK =
  'hover:border-dss-cyan-400/40 hover:bg-white/[0.08] hover:shadow-[0_0_24px_-8px] hover:shadow-dss-cyan-400/60 focus-visible:border-dss-cyan-400/40 focus-visible:bg-white/[0.08] focus-visible:shadow-[0_0_24px_-8px] focus-visible:shadow-dss-cyan-400/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dss-cyan-400/70 focus-visible:ring-offset-2 focus-visible:ring-offset-dss-navy-950';

function AppRowContent({
  choice,
  disabled,
}: {
  choice: AppChoice;
  disabled: boolean;
}) {
  const Icon = APP_ICONS[choice.id] ?? Compass;
  const description = APP_DESCRIPTIONS[choice.id];

  return (
    <>
      <span
        aria-hidden="true"
        className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/5 text-dss-cyan-400 ring-1 ring-white/10"
      >
        <Icon weight="duotone" className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-medium text-white">{choice.label}</span>
        {description ? (
          <span className="mt-0.5 block text-xs text-white/55">
            {description}
          </span>
        ) : null}
      </span>
      {disabled ? (
        <span className="shrink-0 font-mono text-[0.65rem] tracking-wider text-white/45 uppercase">
          Sin URL
        </span>
      ) : (
        <span className="shrink-0 text-white/40 transition-[color,transform] duration-200 group-hover:translate-x-0.5 group-hover:text-dss-cyan-400 group-focus-visible:translate-x-0.5 group-focus-visible:text-dss-cyan-400 motion-reduce:transition-none">
          <ArrowIcon />
        </span>
      )}
    </>
  );
}

/** Calm, static counterpart of the status emblem: nothing is loading here. */
function SelectorEmblem() {
  return (
    <span
      aria-hidden="true"
      className="grid size-11 place-items-center rounded-full border border-dss-cyan-400/40 bg-dss-cyan-400/10 text-dss-cyan-400 shadow-[0_0_24px_-4px] shadow-dss-cyan-400/50"
    >
      <Compass weight="duotone" className="size-5" />
    </span>
  );
}

/**
 * Shown when a session holds several `portal:*` permissions (IAM-024): one
 * row per application the user may enter. Apps without a valid URL stay
 * visible but disabled.
 */
export function AppSelector({
  choices,
  logoutHref,
}: {
  choices: readonly AppChoice[];
  logoutHref?: string;
}) {
  return (
    <GatewayScene
      image={SCENE_IMAGES.pending}
      scenes={SCENE_IMAGE_LIST}
      panelProps={{ 'aria-live': 'polite' }}
    >
      <div className="relative flex items-center justify-between">
        <GatewayEyebrow />
        <SelectorEmblem />
      </div>

      <h1 className="relative mt-8 font-heading text-2xl leading-tight font-semibold tracking-tight text-balance sm:text-3xl">
        Elige a qué aplicación entrar
      </h1>
      <p className="relative mt-3 text-sm leading-relaxed text-white/65">
        Tu cuenta tiene acceso a {choices.length} aplicaciones. Elige con cuál
        empezar.
      </p>

      <GatewaySteps step="portal" tone="working" />

      <ul className="relative mt-6 grid gap-2">
        {choices.map((choice, index) => {
          const style = { animationDelay: `${index * 60}ms` };
          return (
            <li key={choice.id}>
              {choice.url ? (
                <a
                  href={choice.url}
                  style={style}
                  className={`${ROW_BASE} ${ROW_LINK}`}
                >
                  <AppRowContent choice={choice} disabled={false} />
                </a>
              ) : (
                <div
                  aria-disabled="true"
                  style={style}
                  className={`${ROW_BASE} opacity-45`}
                >
                  <AppRowContent choice={choice} disabled />
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {logoutHref ? (
        <div className="relative mt-8 flex flex-wrap items-center gap-x-2 border-t border-white/10 pt-5 text-sm text-white/50">
          <span>¿No es tu cuenta?</span>
          <a
            href={logoutHref}
            className="text-sm text-white/70 underline-offset-4 transition-colors hover:text-white hover:underline focus-visible:text-white focus-visible:underline focus-visible:outline-none"
          >
            Cerrar sesión
          </a>
        </div>
      ) : null}
    </GatewayScene>
  );
}
