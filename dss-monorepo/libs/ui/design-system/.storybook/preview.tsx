import type { Preview } from '@storybook/react-vite';
import { useLayoutEffect } from 'react';
import { applyAppearance } from '../src/theme/appearance';
import '../src/styles/globals.css';

/**
 * Mirrors the real DOM contract (`<html class="dark" data-theme data-palette>`)
 * so Radix portals, which render into document.body, receive the same tokens.
 */
function StoryTheme({
  theme,
  isDark,
  palette,
}: {
  theme: string;
  isDark: boolean;
  palette: 'pizarra' | 'indigo';
}) {
  useLayoutEffect(() => {
    const root = document.documentElement;
    applyAppearance({ mode: isDark ? 'dark' : 'light', palette }, root, false);
    root.setAttribute('data-theme', theme);
    document.body.classList.add('bg-background', 'text-foreground');
  }, [theme, isDark, palette]);
  return null;
}

const preview: Preview = {
  tags: ['autodocs'],
  globalTypes: {
    theme: {
      description: 'Paleta funcional del DSS',
      defaultValue: 'admin',
      toolbar: {
        title: 'Theme',
        icon: 'paintbrush',
        items: [
          { value: 'admin', title: 'Admin' },
          { value: 'rector', title: 'Rector' },
          { value: 'decano', title: 'Decano' },
          { value: 'director', title: 'Director' },
        ],
        dynamicTitle: true,
      },
    },
    colorMode: {
      description: 'Modo Claro / Oscuro',
      defaultValue: 'dark',
      toolbar: {
        title: 'Mode',
        icon: 'circlehollow',
        items: [
          { value: 'light', icon: 'sun', title: 'Light' },
          { value: 'dark', icon: 'moon', title: 'Dark' },
        ],
        dynamicTitle: true,
      },
    },
    palette: {
      description: 'Paleta oscura',
      defaultValue: 'pizarra',
      toolbar: {
        title: 'Paleta',
        icon: 'paintbrush',
        items: [
          { value: 'pizarra', title: 'Pizarra' },
          { value: 'indigo', title: 'Índigo' },
        ],
        dynamicTitle: true,
      },
    },
  },
  decorators: [
    (Story, context) => {
      const theme = context.globals.theme || 'admin';
      const colorMode = context.globals.colorMode || 'dark';
      const palette: 'pizarra' | 'indigo' =
        context.globals.palette === 'indigo' ? 'indigo' : 'pizarra';
      const isDark = colorMode === 'dark';

      return (
        <>
          <StoryTheme theme={theme} isDark={isDark} palette={palette} />
          <div className="p-6">
            <Story />
          </div>
        </>
      );
    },
  ],
};

export default preview;
