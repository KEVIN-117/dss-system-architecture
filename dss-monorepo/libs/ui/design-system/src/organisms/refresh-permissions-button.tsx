'use client';

import * as React from 'react';
import { cn } from 'cn';
import { RefreshCw } from 'lucide-react';
import { Button, type ButtonProps } from '../atoms/button';

export interface RefreshPermissionsButtonProps {
  /** Renews the session and re-reads roles and permissions. Rejects on failure. */
  onRefresh: () => Promise<void>;
  variant?: ButtonProps['variant'];
  size?: ButtonProps['size'];
  /** Extra classes for the button. */
  className?: string;
  /** `stacked` puts the status under the button (menus); `inline` beside it. */
  layout?: 'stacked' | 'inline';
}

type RefreshStatus = 'idle' | 'busy' | 'success' | 'error';

const SUCCESS_VISIBLE_MS = 4000;

/**
 * "Actualizar permisos" action with a busy state and a short, announced
 * result, so a user can pick up role changes without signing out.
 */
export function RefreshPermissionsButton({
  onRefresh,
  variant = 'ghost',
  size = 'default',
  className,
  layout = 'stacked',
}: RefreshPermissionsButtonProps) {
  const [status, setStatus] = React.useState<RefreshStatus>('idle');
  const mountedRef = React.useRef(true);
  const timerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const run = async () => {
    if (status === 'busy') return;
    if (timerRef.current) clearTimeout(timerRef.current);
    setStatus('busy');
    try {
      await onRefresh();
      if (!mountedRef.current) return;
      setStatus('success');
      timerRef.current = setTimeout(() => {
        if (mountedRef.current) setStatus('idle');
      }, SUCCESS_VISIBLE_MS);
    } catch {
      if (mountedRef.current) setStatus('error');
    }
  };

  return (
    <div
      className={cn(
        layout === 'stacked'
          ? 'flex flex-col gap-1'
          : 'flex flex-wrap items-center gap-2',
      )}
    >
      <Button
        type="button"
        variant={variant}
        size={size}
        loading={status === 'busy'}
        iconLeft={
          status === 'busy' ? undefined : <RefreshCw aria-hidden="true" />
        }
        onClick={() => void run()}
        className={cn(layout === 'stacked' && 'min-h-11 justify-start', className)}
      >
        Actualizar permisos
      </Button>
      <p
        role={status === 'error' ? 'alert' : 'status'}
        aria-live="polite"
        className={cn(
          'text-sm leading-5',
          status === 'error' ? 'text-destructive' : 'text-muted-foreground',
          status === 'idle' || status === 'busy' ? 'sr-only' : '',
        )}
      >
        {status === 'success' && 'Permisos actualizados'}
        {status === 'error' &&
          'No se pudieron actualizar los permisos. Intenta de nuevo.'}
      </p>
    </div>
  );
}
