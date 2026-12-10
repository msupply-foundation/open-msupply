import { describe, expect, it } from 'vitest';
import { textElement } from './Text';

/*
 * Text's heading variants render a real heading element, ranked by `level`
 * (h2 by default), whatever size they are drawn at (WCAG 2.2: the outline
 * follows the page, not the look). Text renders through Dynamic, which the
 * repo's fake DOM can't build, so the element choice is tested on its own.
 */
describe('textElement', () => {
  it('leadHeading renders an h2 by default, as heading does', () => {
    expect(textElement('leadHeading')).toBe('h2');
    expect(textElement('heading')).toBe('h2');
  });

  it('leadHeading follows level, as heading does', () => {
    expect(textElement('leadHeading', 3)).toBe('h3');
    expect(textElement('heading', 3)).toBe('h3');
  });

  it('as overrides the element', () => {
    expect(textElement('leadHeading', 3, 'p')).toBe('p');
  });

  it('body text is a paragraph, and level is ignored for it', () => {
    expect(textElement('body')).toBe('p');
    expect(textElement('body', 3)).toBe('p');
  });
});
