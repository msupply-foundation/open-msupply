import { describe, expect, it } from 'vitest';
import { noticeAtPageTop, noticeSurface } from './pageNotice';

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

// OMS-REG-PRCM-SRC-04.20: on Source the message is in the tab's own flow.
describe('where the success message after a status move sits', () => {
  it('is in the Source tab’s own flow there', () => {
    expect(noticeAtPageTop('source')).toBe(false);
  });

  it('is at the top of the page on every other tab', () => {
    for (const tab of ['summary', 'plan', 'items', 'evaluate'] as const)
      expect(noticeAtPageTop(tab)).toBe(true);
  });
});
