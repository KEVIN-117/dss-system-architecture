import * as React from 'react';
import { ShieldX } from 'lucide-react';

export interface InsufficientPermissionProps
  extends React.HTMLAttributes<HTMLElement> {
  /** Human-readable name of the portal the user is already inside. */
  portalName: string;
}

/**
 * Content-area state for an authenticated user who is already inside a portal
 * (sidebar and header rendered) but lacks the permission for one section. For
 * a user who cannot enter the portal at all use the full-screen `AccessDenied`.
 * It renders no landmark of its own: the host template provides the `<main>`.
 */
export function InsufficientPermission({
  portalName,
  className,
  ...props
}: InsufficientPermissionProps) {
  const titleId = React.useId();
  return (
    <div
      className={`flex min-h-[60vh] items-center justify-center p-4 text-foreground sm:p-6${className ? ` ${className}` : ''}`}
      {...props}
    >
      <section
        role="alert"
        aria-labelledby={titleId}
        className="flex w-full max-w-xl flex-col items-center gap-6 py-8 text-center"
      >
        <p className="flex items-center gap-2 font-mono text-[0.7rem] font-medium tracking-[0.14em] text-destructive uppercase">
          <ShieldX className="size-4" aria-hidden="true" />
          Error 403 · Acceso restringido
        </p>

        <div className="space-y-3">
          <h1
            id={titleId}
            className="font-heading text-2xl leading-tight font-semibold tracking-tight text-balance text-foreground sm:text-3xl"
          >
            No tienes acceso a esta sección
          </h1>
          <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
            Tu cuenta no tiene permiso para ver esta sección del portal{' '}
            <span className="font-medium text-foreground">{portalName}</span>.
          </p>
        </div>

        <div className="space-y-1">
          <p className="text-sm font-medium text-foreground">
            ¿Necesitas acceso?
          </p>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Solicita al administrador que revise los roles asignados a tu
            cuenta. Si el permiso se acaba de asignar, pulsa «Actualizar
            permisos» en el menú de tu cuenta.
          </p>
        </div>
      </section>
    </div>
  );
}
