'use client';

import { useEffect, type MouseEvent } from 'react';
import { Moon, Sun } from 'lucide-react';
import { Button } from './button';
import { cn } from '../lib/utils';
import { useAppearance } from '../theme/use-appearance';
import {
  ensureThemeTransitionStyle,
  runThemeTransition,
} from '../theme/view-transition';

/**
 * Binary light/dark switch that keeps the chosen dark palette.
 *
 * @deprecated Use `AppearanceMenu`, which also offers the palettes and the
 * system mode.
 */
export function ThemeToggle({ className }: { className?: string }) {
  const { isDark, setMode } = useAppearance();

  useEffect(() => {
    ensureThemeTransitionStyle();
  }, []);

  const toggleTheme = (event: MouseEvent<HTMLButtonElement>) => {
    runThemeTransition(event.currentTarget, () =>
      setMode(isDark ? 'light' : 'dark'),
    );
  };

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className={cn('size-11 shrink-0 text-muted-foreground', className)}
      aria-label={isDark ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
      aria-pressed={isDark}
      onClick={toggleTheme}
    >
      {isDark ? (
        <Sun aria-hidden="true" className="size-5" />
      ) : (
        <Moon aria-hidden="true" className="size-5" />
      )}
    </Button>
  );
}
