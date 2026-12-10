import { beforeAll, describe, expect, it, vi } from 'vitest';
import { setDictionaries, setLocale } from '@/intl/intl';
import commonEn from '@/intl/locales/en/common.json';
import {
  toConfirmText,
  toConfirmWords,
  type ToConfirmContent,
  type ToConfirmGap,
} from './toConfirm';
import {
  planToConfirm,
  type PlanNotice,
} from '../../procurement-plan/planDetails';
import { itemsToConfirm } from '../../procurement-items/itemsList';

/*
 * The "To confirm" notice on Plan, Items and Source: its words, the label in
 * bold, which gaps are links and what pressing each one asks for. The suite
 * runs without a DOM; that it is a compact warning alert is checked in the
 * procurement e2e suite.
 */

beforeAll(() => {
  setDictionaries({ en: commonEn });
  setLocale('en');
});

const PLAN: PlanNotice = {
  missing: [
    { field: 'description', label: 'Description' },
    { field: 'method', label: 'Method' },
    { field: 'incoterm', label: 'Incoterm' },
  ],
  deadlineOrder: true,
};

const allGaps = (content: ToConfirmContent): ToConfirmGap[] => [
  ...content.gaps,
  ...(content.after ? [content.after] : []),
];

const links = (content: ToConfirmContent) =>
  allGaps(content).filter(gap => gap.onFix);

const NO_ACTIONS = {
  canAdd: true,
  onShowIncomplete: () => undefined,
  onAddItem: () => undefined,
};

describe('OMS-REG-PRCM-10.13 the page notice leads "To confirm", its label in bold', () => {
  it('reads "To confirm, fill in:" on Plan', () => {
    const plan = planToConfirm(PLAN, true, () => undefined);
    expect(toConfirmWords(plan.sentence).lead).toBe('To confirm, fill in:');
    expect(toConfirmText(plan)).toBe(
      'To confirm, fill in: Description, Method, and Incoterm. Quote deadline is before the advertisement date.'
    );
  });

  it('reads "To confirm:" when only the deadline order is left on Plan', () => {
    const plan = planToConfirm(
      { missing: [], deadlineOrder: true },
      true,
      () => undefined
    );
    expect(toConfirmWords(plan.sentence).lead).toBe('To confirm:');
    expect(toConfirmText(plan)).toBe(
      'To confirm: Quote deadline is before the advertisement date.'
    );
  });

  it('reads "To confirm:" on Items and Source', () => {
    const items = itemsToConfirm(
      [{ kind: 'incomplete', count: 1 }],
      NO_ACTIONS
    );
    expect(toConfirmWords(items.sentence).lead).toBe('To confirm:');
    expect(toConfirmText(items)).toBe(
      'To confirm: 1 item is missing a total quantity.'
    );
    expect(
      toConfirmText(itemsToConfirm([{ kind: 'noLines' }], NO_ACTIONS))
    ).toBe('To confirm: no items added.');
    const source: ToConfirmContent = {
      sentence: 'tender.sourcing.to-confirm-suppliers',
      gaps: [],
    };
    expect(toConfirmWords(source.sentence)).toEqual({
      before: '',
      lead: 'To confirm:',
      rest: ' no suppliers added.',
      tail: '',
    });
    expect(toConfirmText(source)).toBe('To confirm: no suppliers added.');
  });
});

describe('OMS-REG-PRCM-10.14, .16 each missing detail is a link to where it is fixed', () => {
  it('links every missing detail and the deadline sentence', () => {
    expect(
      links(planToConfirm(PLAN, true, () => undefined)).map(link => [
        link.text,
        link.testId,
      ])
    ).toEqual([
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
    for (const link of links(planToConfirm(PLAN, true, onFix))) link.onFix?.();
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
    const plain = planToConfirm(PLAN, false, () => undefined);
    expect(links(plain)).toEqual([]);
    expect(toConfirmText(plain)).toBe(
      toConfirmText(planToConfirm(PLAN, true, () => undefined))
    );
  });
});

describe("OMS-REG-PRCM-10.15 Items' gap in the notice is a link to where it is fixed", () => {
  it('shows the incomplete lines', () => {
    const onShowIncomplete = vi.fn();
    const [incomplete] = links(
      itemsToConfirm([{ kind: 'incomplete', count: 2 }], {
        ...NO_ACTIONS,
        onShowIncomplete,
      })
    );
    expect(incomplete?.testId).toBe('tender-items-gap-link-incomplete');
    expect(incomplete?.text).toBe('2 items are missing a total quantity');
    incomplete?.onFix?.();
    expect(onShowIncomplete).toHaveBeenCalledOnce();
  });

  it('adds an item when there are none, while the user can', () => {
    const onAddItem = vi.fn();
    const [add] = links(
      itemsToConfirm([{ kind: 'noLines' }], { ...NO_ACTIONS, onAddItem })
    );
    expect(add?.testId).toBe('tender-items-gap-link-no-items');
    add?.onFix?.();
    expect(onAddItem).toHaveBeenCalledOnce();
    expect(
      links(
        itemsToConfirm([{ kind: 'noLines' }], { ...NO_ACTIONS, canAdd: false })
      )
    ).toEqual([]);
  });
});

describe('OMS-REG-PRCM-10.13 the bold label is marked in the string, not found by its punctuation', () => {
  it('takes the label from its marks, wherever a language puts it and whatever punctuation comes before', () => {
    // An abbreviation's full stop and a colon before the label: cutting at
    // either would bold the wrong words.
    setDictionaries({
      en: {
        ...commonEn,
        'tender.items.to-confirm':
          'Hinweis: z. B. {{start}}zum Bestätigen fehlt{{end}} {{gaps}}.',
      },
    });
    expect(toConfirmWords('tender.items.to-confirm')).toEqual({
      before: 'Hinweis: z. B. ',
      lead: 'zum Bestätigen fehlt',
      rest: ' ',
      tail: '.',
    });
    setDictionaries({ en: commonEn });
  });
});
