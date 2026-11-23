/* eslint-disable solid/reactivity -- the stand-ins read their props directly:
 * they record what they were given, which is the assertion here. */
import { createRoot, type JSX } from 'solid-js';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { setDictionaries, setLocale } from '@/intl/intl';
import commonEn from '@/intl/locales/en/common.json';

/*
 * The Plan tab's notice: which missing details are links, and what pressing
 * each one asks for. The Alert and InlineLinkButton are stand-ins that record
 * their words and test ids, so this runs without a DOM.
 */

interface Link {
  link: true;
  testId: string;
  label: string;
  onClick: () => void;
}

// A child as the DOM would resolve it: accessors read, arrays flattened.
const flat = (value: unknown): unknown[] =>
  typeof value === 'function'
    ? flat((value as () => unknown)())
    : Array.isArray(value)
      ? value.flatMap(flat)
      : value === undefined || value === null || value === false
        ? []
        : [value];

vi.mock('@/ui/elements/buttons/InlineLinkButton', () => ({
  InlineLinkButton: (props: {
    testId?: string;
    onClick: () => void;
    children: JSX.Element;
  }): unknown => ({
    link: true,
    testId: props.testId ?? '',
    label: flat(props.children).join(''),
    onClick: props.onClick,
  }),
}));

vi.mock('@/ui/elements/feedback/Alert', () => ({
  Alert: (props: { children?: JSX.Element }): unknown => flat(props.children),
}));

import { PlanGapsNotice } from './PlanGapsNotice';
import type { PlanField, PlanNotice } from './planDetails';

beforeAll(() => {
  setDictionaries({ en: commonEn });
  setLocale('en');
});

const NOTICE: PlanNotice = {
  missing: [
    { field: 'description', label: 'Description' },
    { field: 'method', label: 'Method' },
    { field: 'incoterm', label: 'Incoterm' },
  ],
  deadlineOrder: true,
};

const render = (linked: boolean, onFix: (field: PlanField) => void) =>
  createRoot(dispose => {
    const shown = flat(PlanGapsNotice({ notice: NOTICE, linked, onFix }));
    dispose();
    return shown;
  });

const links = (shown: unknown[]) =>
  shown.filter((part): part is Link => (part as Link)?.link === true);

const text = (shown: unknown[]) =>
  shown
    .map(part => (typeof part === 'string' ? part : (part as Link).label))
    .join('');

describe('OMS-REG-PRCM-10.14, .16 each missing detail is a link to where it is fixed', () => {
  it('links every missing detail and the deadline sentence', () => {
    const shown = render(true, () => undefined);
    expect(links(shown).map(link => [link.label, link.testId])).toEqual([
      ['Description', 'tender-plan-gap-link-description'],
      ['Method', 'tender-plan-gap-link-method'],
      ['Incoterm', 'tender-plan-gap-link-incoterm'],
      [
        'Quote deadline is before the advertisement date.',
        'tender-plan-gap-link-deadline-order',
      ],
    ]);
  });

  it('asks for the field each link names, the deadline for the sentence', () => {
    const onFix = vi.fn();
    for (const link of links(render(true, onFix))) link.onClick();
    expect(onFix.mock.calls).toEqual([
      ['description'],
      ['method'],
      ['incoterm'],
      ['quoteDeadline'],
    ]);
  });
});

describe('OMS-REG-PRCM-10.17 for a user who may not change the tender, the names are plain text', () => {
  it('shows the same words with no links', () => {
    const plain = render(false, () => undefined);
    expect(links(plain)).toEqual([]);
    expect(text(plain)).toBe(text(render(true, () => undefined)));
    expect(text(plain)).toContain(
      'Needed before you confirm: Description, Method, and Incoterm.'
    );
  });
});
