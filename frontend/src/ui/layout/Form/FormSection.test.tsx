import { createRoot } from 'solid-js';
import { afterEach, describe, expect, it } from 'vitest';
// No DOM here: fakeDom is imported first, so it's installed before Solid loads.
import '../../utils/fakeDom';
import { FakeElement } from '../../utils/fakeDom';
import { FormSection } from './FormSection';

/*
 * FormSection's `description`: a line under the heading, kept with it in a
 * group of its own so the section's gap down to the fields doesn't part them
 * (the tender Plan tab's Documents examples). Without one, the heading is the
 * section's first child, as before.
 */
let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
});

const render = (build: () => unknown): FakeElement =>
  createRoot(d => {
    dispose = d;
    return build();
  }) as FakeElement;

const elements = (el: FakeElement) =>
  el.childNodes.filter((c): c is FakeElement => c instanceof FakeElement);

describe('FormSection description', () => {
  it('sets the description under the heading, the two grouped before the fields', () => {
    const section = render(() => (
      <FormSection
        title="Documents"
        headingLevel="h3"
        description="For example: business case, budget approval."
      >
        <input />
      </FormSection>
    ));
    const [head, field] = elements(section);
    const [heading, description] = elements(head!);
    expect(heading?.tagName).toBe('h3');
    expect(heading?.textContent).toBe('Documents');
    expect(description?.tagName).toBe('p');
    expect(description?.textContent).toBe(
      'For example: business case, budget approval.'
    );
    expect(field?.tagName).toBe('input');
  });

  it('without one, the heading is the first child and there is no line', () => {
    const section = render(() => (
      <FormSection title="Batch & Dates">
        <input />
      </FormSection>
    ));
    const [heading, field] = elements(section);
    expect(heading?.tagName).toBe('h2');
    expect(field?.tagName).toBe('input');
    expect(section.textContent).toBe('Batch & Dates');
  });
});
