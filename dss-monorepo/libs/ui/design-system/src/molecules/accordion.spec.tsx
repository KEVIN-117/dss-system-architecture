import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from './accordion';
import type { HeadingLevel } from './chart-frame';

afterEach(cleanup);

function renderAccordion(headingLevel?: HeadingLevel) {
  render(
    <Accordion type="single" collapsible>
      <AccordionItem value="data">
        <AccordionTrigger headingLevel={headingLevel}>Ver datos en tabla</AccordionTrigger>
        <AccordionContent>Contenido</AccordionContent>
      </AccordionItem>
    </Accordion>,
  );
  return screen.getByRole('button', { name: 'Ver datos en tabla' });
}

function expectNativeButtonOpensOnActivation(trigger: HTMLElement) {
  expect(trigger.tagName).toBe('BUTTON');
  expect(trigger.hasAttribute('disabled')).toBe(false);
  trigger.focus();
  expect(document.activeElement).toBe(trigger);
  expect(trigger.getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByText('Contenido')).toBeNull();
  fireEvent.click(trigger);
  expect(trigger.getAttribute('aria-expanded')).toBe('true');
  expect(trigger.parentElement?.getAttribute('data-state')).toBe('open');
  expect(screen.getByText('Contenido')).toBeTruthy();
}

describe('AccordionTrigger heading level', () => {
  it('wraps a focusable native button in an h3 by default', () => {
    const trigger = renderAccordion();
    expect(trigger.parentElement?.tagName).toBe('H3');
    expect(screen.getByRole('heading', { level: 3 })).toBeTruthy();
    expectNativeButtonOpensOnActivation(trigger);
  });

  it('wraps a focusable native button at the requested heading level', () => {
    const trigger = renderAccordion(4);
    expect(trigger.parentElement?.tagName).toBe('H4');
    expect(screen.getByRole('heading', { level: 4 })).toBeTruthy();
    expect(screen.queryByRole('heading', { level: 3 })).toBeNull();
    expectNativeButtonOpensOnActivation(trigger);
  });
});
