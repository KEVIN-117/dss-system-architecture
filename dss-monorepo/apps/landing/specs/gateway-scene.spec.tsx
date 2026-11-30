import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { GatewayScene } from '../src/components/auth/GatewayScene';

const CAPTIONS = {
  pending: 'Verificando sesión',
  done: 'Acceso concedido',
  error: 'No se pudo abrir tu portal',
} as const;

describe('GatewayScene', () => {
  afterEach(cleanup);

  it.each(Object.entries(CAPTIONS))('renders the %s scene', (scene, caption) => {
    const { container } = render(
      <GatewayScene scene={scene as keyof typeof CAPTIONS}>
        <p>contenido</p>
      </GatewayScene>,
    );

    expect(container.querySelector('main')?.getAttribute('data-scene')).toBe(scene);
    const active = container.querySelector('[data-active="true"]');
    expect(active?.textContent).toBe(caption);
    expect(screen.getByText(caption)).toBeTruthy();
    expect(screen.getByText('contenido')).toBeTruthy();

    const images = Array.from(container.querySelectorAll('img'));
    expect(images).toHaveLength(1);
    expect(images[0].getAttribute('src')).toContain('dsa.png');
  });

  it('defaults to the pending scene', () => {
    const { container } = render(
      <GatewayScene>
        <p>x</p>
      </GatewayScene>,
    );
    expect(container.querySelector('main')?.getAttribute('data-scene')).toBe('pending');
  });
});
