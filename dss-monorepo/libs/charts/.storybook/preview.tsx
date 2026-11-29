import type { Preview } from '@storybook/react-vite';
import { useLayoutEffect } from 'react';
import '@dss-monorepo/design-system/styles/globals.css';

/** Puts theme state on <html>/<body> so portaled content inherits it. */
function StoryTheme({
  theme,
  dark,
  palette,
}: {
  theme: string;
  dark: boolean;
  palette: string;
}) {
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', dark);
    root.setAttribute('data-theme', theme);
    root.setAttribute('data-palette', palette);
    root.style.colorScheme = dark ? 'dark' : 'light';
    document.body.classList.add('bg-background', 'text-foreground');
  }, [theme, dark, palette]);
  return null;
}

const preview: Preview = {
  tags: ['autodocs'],
  initialGlobals: { theme: 'admin', colorMode: 'light', palette: 'pizarra' },
  globalTypes: {
    theme: {
      description: 'Ámbito del DSS',
      toolbar: {
        title: 'Ámbito',
        items: ['admin', 'rector', 'decano', 'director'],
        dynamicTitle: true,
      },
    },
    colorMode: {
      description: 'Modo de color',
      toolbar: {
        title: 'Modo',
        items: ['light', 'dark'],
        dynamicTitle: true,
      },
    },
    palette: {
      description: 'Paleta oscura',
      toolbar: {
        title: 'Paleta',
        items: [
          { value: 'pizarra', title: 'Pizarra' },
          { value: 'indigo', title: 'Índigo' },
        ],
        dynamicTitle: true,
      },
    },
  },
  decorators: [
    (Story, { globals }) => (
      <>
        <StoryTheme
          theme={globals.theme ?? 'admin'}
          dark={globals.colorMode === 'dark'}
          palette={globals.palette ?? 'pizarra'}
        />
        <div
          style={{
            padding: 24,
            minHeight: '100vh',
            fontFamily: 'var(--font-sans)',
          }}
        >
          <Story />
        </div>
      </>
    ),
  ],
};
export default preview;
