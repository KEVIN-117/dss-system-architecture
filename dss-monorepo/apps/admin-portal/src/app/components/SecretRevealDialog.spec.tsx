import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SecretRevealDialog } from './SecretRevealDialog';

afterEach(cleanup);

describe('SecretRevealDialog', () => {
  it('keeps the client-secret wording by default', () => {
    render(<SecretRevealDialog secret={{ clientId: 'portal-becas', value: 's3cret' }} onClose={vi.fn()} />);

    expect(screen.getByRole('dialog', { name: 'Secreto de portal-becas' })).toBeTruthy();
    expect((screen.getByLabelText('Secreto') as HTMLInputElement).value).toBe('s3cret');
    expect(screen.getByText(/tendrás que rotarlo/)).toBeTruthy();
  });

  it('accepts custom wording and drops the value when closed', () => {
    const onClose = vi.fn();
    const props = { title: 'Contraseña temporal de @ana', label: 'Contraseña temporal', inputId: 'temp-pw', description: 'Entrégala por un canal seguro.', warning: 'No se volverá a mostrar.' };
    const { rerender } = render(<SecretRevealDialog {...props} secret={{ value: 'Xy7#abc' }} onClose={onClose} />);

    expect(screen.getByRole('dialog', { name: 'Contraseña temporal de @ana' })).toBeTruthy();
    const input = screen.getByLabelText('Contraseña temporal') as HTMLInputElement;
    expect(input.id).toBe('temp-pw');
    expect(input.value).toBe('Xy7#abc');
    expect(screen.getByText('Entrégala por un canal seguro.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Ya lo guardé' }));
    expect(onClose).toHaveBeenCalled();

    rerender(<SecretRevealDialog {...props} secret={null} onClose={onClose} />);
    expect(screen.queryByDisplayValue('Xy7#abc')).toBeNull();
  });
});
