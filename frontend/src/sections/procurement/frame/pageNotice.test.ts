import { describe, expect, it } from 'vitest';
import { noticeSurface } from './pageNotice';

// Where the success notice after a status move sits (spec/procurement
// ui-surface S1 › the page's success message).
describe('the page notice sits on the open tab’s own ground', () => {
  it('is on the shade over the panel tabs', () => {
    expect(noticeSurface('plan')).toBe('shaded');
    expect(noticeSurface('summary')).toBe('shaded');
  });

  it('is on white over the table tabs, not in a grey band above them', () => {
    expect(noticeSurface('items')).toBe('white');
    expect(noticeSurface('evaluate')).toBe('white');
  });
});
