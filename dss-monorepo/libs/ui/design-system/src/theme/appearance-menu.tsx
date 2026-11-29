'use client';

import { useEffect, useRef } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { Button } from '../atoms/button';
import {
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuRoot,
  DropdownMenuTrigger,
} from '../atoms/dropdown';
import { cn } from '../lib/utils';
import { DARK_PALETTES, type DarkPalette, type ThemeMode } from './appearance';
import { useAppearance } from './use-appearance';
import { ensureThemeTransitionStyle, runThemeTransition } from './view-transition';

export type AppearanceChoice = 'light' | 'dark-pizarra' | 'dark-indigo' | 'system';

interface ChoiceDefinition {
  value: AppearanceChoice;
  label: string;
  mode: ThemeMode;
  palette?: DarkPalette;
}

function paletteLabel(palette: DarkPalette): string {
  return DARK_PALETTES.find((item) => item.value === palette)?.label ?? palette;
}

const CHOICES: readonly ChoiceDefinition[] = [
  { value: 'light', label: 'Claro', mode: 'light' },
  {
    value: 'dark-pizarra',
    label: `Oscuro · ${paletteLabel('pizarra')}`,
    mode: 'dark',
    palette: 'pizarra',
  },
  {
    value: 'dark-indigo',
    label: `Oscuro · ${paletteLabel('indigo')}`,
    mode: 'dark',
    palette: 'indigo',
  },
  { value: 'system', label: 'Sistema', mode: 'system' },
];

function currentChoice(mode: ThemeMode, palette: DarkPalette): AppearanceChoice {
  if (mode === 'light') return 'light';
  if (mode === 'system') return 'system';
  return palette === 'indigo' ? 'dark-indigo' : 'dark-pizarra';
}

export function AppearanceMenu({ className }: { className?: string }) {
  const { mode, palette, isDark, setMode, setPalette } = useAppearance();
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    ensureThemeTransitionStyle();
  }, []);

  const choice = currentChoice(mode, palette);

  const select = (value: string) => {
    const next = CHOICES.find((item) => item.value === value);
    if (!next) return;
    runThemeTransition(triggerRef.current, () => {
      if (next.palette) setPalette(next.palette);
      setMode(next.mode);
    });
  };

  const Icon = mode === 'system' ? Monitor : isDark ? Moon : Sun;

  return (
    <DropdownMenuRoot>
      <DropdownMenuTrigger asChild>
        <Button
          ref={triggerRef}
          type="button"
          variant="ghost"
          size="icon"
          className={cn('size-11 shrink-0 text-muted-foreground', className)}
          aria-label="Apariencia: elegir tema"
        >
          <Icon aria-hidden="true" className="size-5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel>Apariencia</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          aria-label="Tema de la interfaz"
          value={choice}
          onValueChange={select}
        >
          {CHOICES.map((item) => (
            <DropdownMenuRadioItem key={item.value} value={item.value}>
              {item.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenuRoot>
  );
}
