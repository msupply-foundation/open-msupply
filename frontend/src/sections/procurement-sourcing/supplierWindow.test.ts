import { describe, expect, it, vi } from 'vitest';
import commonEn from '@/intl/locales/en/common.json';
import type { InvitedSupplier, TenderStatus } from './invitedSuppliers';
import {
  canSave,
  changedFields,
  dateErrors,
  dateLimits,
  detailsReadOnly,
  draftFrom,
  followSaved,
  openingTab,
  saveOutcome,
  supplierLine,
  contactName,
  detailsFromHsh,
  supplierPageHref,
  updateVariables,
  windowTabs,
  type SupplierDraft,
} from './supplierDetails';
import type { UpdateTenderSupplierResult } from './tenderSuppliers.generated';

// The supplier window (spec/procurement/sourcing ui-surface SR3). The tests
// run in node, so `t` answers with the key and the values it was given, such
// as `key(USD)`, which shows what a message names; the English words are
// checked in the catalogue.

vi.mock('@/intl', async original => ({
  ...(await original<typeof import('@/intl')>()),
  t: (key: string, values?: Record<string, unknown>) =>
    values ? `${key}(${Object.values(values).join('|')})` : key,
}));

const en = commonEn as Record<string, string>;

const STATUSES: TenderStatus[] = [
  'PLANNING',
  'CONFIRMED',
  'ADVERTISED',
  'RESPONSES_RECEIVED',
  'EVALUATION',
  'NEGOTIATION_AND_AWARD',
  'FINALISED',
];

const TODAY = '2027-03-10';

const supplier = (extra: Partial<InvitedSupplier> = {}): InvitedSupplier => ({
  id: 'ts-1',
  addedBy: 'USER',
  dateSent: null,
  dateResponded: null,
  supplierReference: null,
  validUntilDate: null,
  supplierComment: null,
  notes: null,
  quotesFileName: null,
  quotesLoadedDatetime: null,
  canBeRemoved: true,
  supplier: {
    id: 'name-1',
    code: 'SUP01',
    name: 'Acme Pharma',
    email: 'orders@example.com',
    phone: '+679 330 0000',
    hshId: null,
    hshCode: null,
    hshName: null,
    currency: { code: 'USD' },
  },
  counts: {
    linesBid: 0,
    quotes: 0,
    preferred: 0,
    acceptable: 0,
    disqualified: 0,
  },
  ...extra,
});

const EMPTY: SupplierDraft = draftFrom(supplier());
const draft = (extra: Partial<SupplierDraft>): SupplierDraft => ({
  ...EMPTY,
  ...extra,
});

type Response = UpdateTenderSupplierResult['updateTenderSupplier'];
const rejection = (
  __typename: Extract<Response, { error: unknown }>['error']['__typename'],
  description = 'refused'
): Response => ({
  __typename: 'UpdateTenderSupplierError',
  error: { __typename, description },
});

// ── Details and dates ───────────────────────────────────────────────────────

describe('OMS-REG-PRCM-SRC-03.1 saving the dates, reference, valid-until date and notes keeps them', () => {
  const edited = draft({
    dateSent: '2027-03-01',
    dateResponded: '2027-03-05',
    supplierReference: 'Q-7781',
    validUntilDate: '2027-06-30',
    notes: 'Called them on Monday',
  });

  it('sends each changed detail, with the user’s timezone offset', () => {
    expect(updateVariables('store', 'ts-1', edited, EMPTY, 13)).toEqual({
      storeId: 'store',
      input: {
        id: 'ts-1',
        dateSent: { value: '2027-03-01' },
        dateResponded: { value: '2027-03-05' },
        supplierReference: { value: 'Q-7781' },
        validUntilDate: { value: '2027-06-30' },
        notes: { value: 'Called them on Monday' },
      },
      timezoneOffset: 13,
    });
  });

  it('can save them, and reads them back from the saved supplier', () => {
    expect(canSave(edited, EMPTY, TODAY, false, false)).toBe(true);
    const node = supplier({
      dateSent: '2027-03-01',
      dateResponded: '2027-03-05',
      supplierReference: 'Q-7781',
      validUntilDate: '2027-06-30',
      notes: 'Called them on Monday',
    });
    expect(
      saveOutcome({ __typename: 'TenderSupplierNode', ...node }, edited)
    ).toEqual({ kind: 'saved' });
    expect(changedFields(edited, draftFrom(node))).toEqual([]);
  });

  it('sends only what changed, and a cleared detail as empty', () => {
    const saved = draftFrom(
      supplier({ supplierReference: 'Q-1', notes: 'old' })
    );
    expect(
      updateVariables(
        'store',
        'ts-1',
        { ...saved, notes: '  ', dateSent: '2027-03-01' },
        saved,
        0
      ).input
    ).toEqual({
      id: 'ts-1',
      dateSent: { value: '2027-03-01' },
      notes: { value: null },
    });
  });
});

describe('OMS-REG-PRCM-SRC-03.2 a date sent later than today is rejected', () => {
  it('is shown at the date sent as "Cannot be in the future"', () => {
    expect(dateErrors(draft({ dateSent: '2027-03-11' }), EMPTY, TODAY)).toEqual(
      { dateSent: 'tender.date-in-future' }
    );
    expect(en['tender.date-in-future']).toBe('Cannot be in the future');
  });

  it('accepts today', () => {
    expect(dateErrors(draft({ dateSent: TODAY }), EMPTY, TODAY)).toEqual({});
  });

  it('shows the server’s rejection at the date sent', () => {
    expect(
      saveOutcome(rejection('DateSentInFuture'), draft({ dateSent: TODAY }))
    ).toEqual({
      kind: 'field',
      field: 'dateSent',
      message: 'tender.date-in-future',
    });
  });

  it('offers no date sent after today', () => {
    expect(dateLimits(EMPTY, TODAY).dateSent).toEqual({ max: TODAY });
  });
});

describe('OMS-REG-PRCM-SRC-03.3 a date responded later than today is rejected', () => {
  it('is shown at the date responded as "Cannot be in the future"', () => {
    expect(
      dateErrors(draft({ dateResponded: '2027-04-01' }), EMPTY, TODAY)
    ).toEqual({ dateResponded: 'tender.date-in-future' });
  });

  it('shows the server’s rejection at the date responded', () => {
    expect(saveOutcome(rejection('DateRespondedInFuture'), EMPTY)).toEqual({
      kind: 'field',
      field: 'dateResponded',
      message: 'tender.date-in-future',
    });
  });

  it('offers no date responded after today', () => {
    expect(dateLimits(EMPTY, TODAY).dateResponded.max).toBe(TODAY);
  });
});

describe('OMS-REG-PRCM-SRC-03.4 a date responded earlier than the date sent is rejected', () => {
  it('is shown at the date responded as "Before the date sent"', () => {
    expect(
      dateErrors(
        draft({ dateSent: '2027-03-05', dateResponded: '2027-03-04' }),
        EMPTY,
        TODAY
      )
    ).toEqual({ dateResponded: 'tender.sourcing.before-date-sent' });
    expect(en['tender.sourcing.before-date-sent']).toBe('Before the date sent');
  });

  it('accepts a response on the day it was sent', () => {
    expect(
      dateErrors(
        draft({ dateSent: '2027-03-05', dateResponded: '2027-03-05' }),
        EMPTY,
        TODAY
      )
    ).toEqual({});
  });

  it('flags it when the date sent is moved after a saved response', () => {
    const saved = draft({
      dateSent: '2027-03-01',
      dateResponded: '2027-03-04',
    });
    expect(
      dateErrors({ ...saved, dateSent: '2027-03-06' }, saved, TODAY)
    ).toEqual({ dateResponded: 'tender.sourcing.before-date-sent' });
  });

  it('offers no date responded before the date sent', () => {
    expect(
      dateLimits(draft({ dateSent: '2027-03-05' }), TODAY).dateResponded.min
    ).toBe('2027-03-05');
  });

  it('shows the server’s rejection at the date responded', () => {
    expect(
      saveOutcome(rejection('DateRespondedBeforeDateSent'), EMPTY)
    ).toEqual({
      kind: 'field',
      field: 'dateResponded',
      message: 'tender.sourcing.before-date-sent',
    });
  });
});

describe('OMS-REG-PRCM-SRC-03.5 a valid-until date no later than the date responded is rejected', () => {
  const answered = { dateSent: '2027-03-01', dateResponded: '2027-03-05' };

  it('is shown at the valid-until date as "Must be after the date responded"', () => {
    for (const validUntilDate of ['2027-03-05', '2027-03-04'])
      expect(
        dateErrors(draft({ ...answered, validUntilDate }), EMPTY, TODAY)
      ).toEqual({ validUntilDate: 'tender.sourcing.after-date-responded' });
    expect(en['tender.sourcing.after-date-responded']).toBe(
      'Must be after the date responded'
    );
  });

  it('accepts the day after the response', () => {
    expect(
      dateErrors(
        draft({ ...answered, validUntilDate: '2027-03-06' }),
        EMPTY,
        TODAY
      )
    ).toEqual({});
  });

  it('offers only dates after the date responded', () => {
    expect(dateLimits(draft(answered), TODAY).validUntilDate.min).toBe(
      '2027-03-06'
    );
  });

  it('shows the server’s rejection at the valid-until date', () => {
    expect(
      saveOutcome(rejection('ValidUntilDateNotAfterResponse'), draft(answered))
    ).toEqual({
      kind: 'field',
      field: 'validUntilDate',
      message: 'tender.sourcing.after-date-responded',
    });
  });
});

describe('OMS-REG-PRCM-SRC-03.6 with no date responded, a valid-until date no later than the date sent is rejected', () => {
  it('is shown at the valid-until date as "Must be after the date sent"', () => {
    expect(
      dateErrors(
        draft({ dateSent: '2027-03-01', validUntilDate: '2027-03-01' }),
        EMPTY,
        TODAY
      )
    ).toEqual({ validUntilDate: 'tender.sourcing.after-date-sent' });
    expect(en['tender.sourcing.after-date-sent']).toBe(
      'Must be after the date sent'
    );
  });

  it('offers only dates after the date sent', () => {
    expect(
      dateLimits(draft({ dateSent: '2027-02-28' }), TODAY).validUntilDate.min
    ).toBe('2027-03-01');
  });

  it('shows the server’s rejection in the same words', () => {
    expect(
      saveOutcome(
        rejection('ValidUntilDateNotAfterResponse'),
        draft({ dateSent: '2027-03-01' })
      )
    ).toMatchObject({ message: 'tender.sourcing.after-date-sent' });
  });
});

describe('OMS-REG-PRCM-SRC-03.7 changing the response details adds a log entry', () => {
  it('names the entry on the Log tab', () => {
    expect(en['log.tender-supplier-updated']).toBe(
      "Supplier's response details changed"
    );
  });

  it('sends only the changed details, so the entry holds just those', () => {
    const saved = draftFrom(supplier({ supplierReference: 'Q-1' }));
    expect(
      changedFields({ ...saved, supplierReference: 'Q-2' }, saved)
    ).toEqual(['supplierReference']);
  });
});

describe('OMS-REG-PRCM-SRC-03.8 changing the response details on a finalised tender is rejected', () => {
  it('shows the details read only at Finalised', () => {
    expect(detailsReadOnly('FINALISED', true)).toBe(true);
    expect(canSave(draft({ notes: 'late' }), EMPTY, TODAY, true, false)).toBe(
      false
    );
  });

  it('shows the server’s rejection in the window', () => {
    expect(
      saveOutcome(
        rejection('TenderIsFinalised', 'The tender is finalised'),
        EMPTY
      )
    ).toEqual({ kind: 'rejected', message: 'The tender is finalised' });
  });
});

describe('OMS-REG-PRCM-SRC-03.15 the reference and valid-until date can be saved while the tender is in Planning', () => {
  it('is editable in Planning, with the create and edit ability', () => {
    expect(detailsReadOnly('PLANNING', true)).toBe(false);
  });

  it('sends the reference and valid-until date', () => {
    const edited = draft({
      supplierReference: 'RFQ-12',
      validUntilDate: '2027-05-01',
    });
    expect(canSave(edited, EMPTY, TODAY, false, false)).toBe(true);
    expect(updateVariables('store', 'ts-1', edited, EMPTY, 0).input).toEqual({
      id: 'ts-1',
      supplierReference: { value: 'RFQ-12' },
      validUntilDate: { value: '2027-05-01' },
    });
  });
});

describe('OMS-REG-PRCM-SRC-03.16 saving the supplier’s comment on their whole response keeps it', () => {
  it('sends the comment', () => {
    expect(
      updateVariables(
        'store',
        'ts-1',
        draft({ supplierComment: 'Prices hold for bulk orders' }),
        EMPTY,
        0
      ).input
    ).toEqual({
      id: 'ts-1',
      supplierComment: { value: 'Prices hold for bulk orders' },
    });
  });

  it('starts from the saved comment', () => {
    expect(
      draftFrom(supplier({ supplierComment: 'Prices hold' })).supplierComment
    ).toBe('Prices hold');
    expect(en['tender.sourcing.supplier-comment-hint']).toBe(
      'What the supplier said about their whole response.'
    );
  });
});

describe('OMS-REG-PRCM-SRC-03.10 a date out of order is shown at its field, and Save stays off until it is corrected', () => {
  const outOfOrder = draft({
    dateSent: '2027-03-05',
    dateResponded: '2027-03-01',
  });

  it('keeps Save disabled while a date is out of order', () => {
    expect(Object.keys(dateErrors(outOfOrder, EMPTY, TODAY))).toEqual([
      'dateResponded',
    ]);
    expect(canSave(outOfOrder, EMPTY, TODAY, false, false)).toBe(false);
  });

  it('enables Save once it is corrected', () => {
    const corrected = { ...outOfOrder, dateResponded: '2027-03-06' };
    expect(dateErrors(corrected, EMPTY, TODAY)).toEqual({});
    expect(canSave(corrected, EMPTY, TODAY, false, false)).toBe(true);
  });

  it('keeps Save disabled until a detail is changed, and while saving', () => {
    expect(canSave(EMPTY, EMPTY, TODAY, false, false)).toBe(false);
    expect(canSave(draft({ notes: 'x' }), EMPTY, TODAY, false, true)).toBe(
      false
    );
  });

  it('never flags a saved date the user didn’t change', () => {
    // A date sent saved before a clock change, now "tomorrow", and the
    // user only edits the notes.
    const saved = draft({ dateSent: '2027-03-11' });
    const edited = { ...saved, notes: 'Called' };
    expect(dateErrors(edited, saved, TODAY)).toEqual({});
    expect(canSave(edited, saved, TODAY, false, false)).toBe(true);
  });
});

describe('OMS-REG-PRCM-SRC-03.14 without the create and edit ability, the details are read-only values', () => {
  it('is read only at every status', () => {
    for (const status of STATUSES)
      expect(detailsReadOnly(status, false)).toBe(true);
  });

  it('is editable with the ability until Finalised', () => {
    for (const status of STATUSES.filter(s => s !== 'FINALISED'))
      expect(detailsReadOnly(status, true)).toBe(false);
  });

  it('never saves when read only', () => {
    expect(canSave(draft({ notes: 'x' }), EMPTY, TODAY, true, false)).toBe(
      false
    );
  });
});

// ── The supplier ────────────────────────────────────────────────────────────

describe('OMS-REG-PRCM-SRC-03.11 the window shows the supplier’s code, contact, email, phone and the currency it quotes in', () => {
  it('reads them in order under the name', () => {
    expect(supplierLine(supplier().supplier, 'Hannah Cole')).toBe(
      'SUP01 · Hannah Cole · orders@example.com · +679 330 0000 · tender.sourcing.quotes-in(USD)'
    );
    expect(supplierLine(supplier().supplier)).toBe(
      'SUP01 · orders@example.com · +679 330 0000 · tender.sourcing.quotes-in(USD)'
    );
    expect(en['tender.sourcing.quotes-in']).toBe('quotes in {{currency}}');
  });

  it('gives the currencies of the supplier’s quotes once it has some, in the order first quoted', () => {
    // A supplier on Health Supply Hub picks its currency, so its quotes can be
    // in another currency than its record's
    expect(
      supplierLine(supplier().supplier, undefined, ['AUD', 'AUD', 'USD'])
    ).toBe(
      'SUP01 · orders@example.com · +679 330 0000 · tender.sourcing.quotes-in(AUD, USD)'
    );
    expect(
      supplierLine({ ...supplier().supplier, currency: null }, undefined, [
        'AUD',
      ])
    ).toBe(
      'SUP01 · orders@example.com · +679 330 0000 · tender.sourcing.quotes-in(AUD)'
    );
    // No quotes yet: the record's usual currency
    expect(supplierLine(supplier().supplier, undefined, [])).toBe(
      'SUP01 · orders@example.com · +679 330 0000 · tender.sourcing.quotes-in(USD)'
    );
  });

  it('leaves out what the record doesn’t have', () => {
    expect(
      supplierLine({
        ...supplier().supplier,
        email: null,
        phone: '',
        currency: null,
      })
    ).toBe('SUP01');
  });
});

describe('OMS-REG-PRCM-SRC-03.12 Open supplier opens the supplier’s page', () => {
  it('links to the supplier under Replenishment', () => {
    expect(supplierPageHref('store-1', 'name-1')).toBe(
      '/store-1/replenishment/suppliers/name-1'
    );
    expect(en['tender.sourcing.open-supplier']).toBe('Open supplier');
  });
});

describe('OMS-REG-PRCM-SRC-03.13 the window opens on Quotes once the supplier has quotes and the user can view them', () => {
  it('opens on Quotes with quotes and the ability', () => {
    expect(openingTab(3, true)).toBe('quotes');
  });

  it('opens on Details otherwise', () => {
    expect(openingTab(0, true)).toBe('details');
    expect(openingTab(3, false)).toBe('details');
    expect(openingTab(0, false)).toBe('details');
  });
});

describe('OMS-REG-PRCM-SRC-03.17 without the view suppliers’ quotes ability, there is no Quotes or Documents tab', () => {
  it('shows Details only', () => {
    expect(windowTabs(4, false).map(tab => tab.value)).toEqual(['details']);
  });

  it('shows Details, Quotes with its count, then Documents with it', () => {
    expect(windowTabs(4, true)).toEqual([
      {
        value: 'details',
        label: 'tender.sourcing.dates-and-notes',
        testId: 'tab-details',
      },
      {
        value: 'quotes',
        label: 'tender.quote.quotes-count(4)',
        testId: 'tab-quotes',
      },
      { value: 'documents', label: 'label.documents', testId: 'tab-documents' },
    ]);
    expect(en['tender.quote.quotes-count']).toBe('Quotes ({{count}})');
  });
});

describe('OMS-REG-PRCM-SRC-07.17 the date responded loading fills in shows in an open window', () => {
  const before = draftFrom(supplier());
  const after = draftFrom(supplier({ dateResponded: TODAY }));

  it('takes the new date responded into an untouched draft, so Save stays off', () => {
    const followed = { ...before, ...followSaved(before, before, after) };
    expect(followed.dateResponded).toBe(TODAY);
    expect(canSave(followed, after, TODAY, false, false)).toBe(false);
  });

  it('keeps what the user typed in a field they changed', () => {
    const typed = { ...before, dateResponded: '2027-03-01', notes: 'Called' };
    expect(followSaved(typed, before, after)).toEqual({});
  });

  it('carries other re-read fields the user left alone', () => {
    const typed = { ...before, notes: 'Called' };
    const next = draftFrom(
      supplier({ dateResponded: TODAY, supplierReference: 'Q-9' })
    );
    expect(followSaved(typed, before, next)).toEqual({
      dateResponded: TODAY,
      supplierReference: 'Q-9',
    });
  });
});

describe('OMS-REG-PRCM-SRC-03.11 the contact named is the first of the supplier’s contacts with a name', () => {
  it('joins the first and last name', () => {
    expect(
      contactName([
        { firstName: ' ', lastName: '' },
        { firstName: 'Hannah', lastName: 'Cole' },
        { firstName: 'Sam', lastName: 'Lee' },
      ])
    ).toBe('Hannah Cole');
  });

  it('takes a first or last name alone', () => {
    expect(contactName([{ firstName: '', lastName: 'Cole' }])).toBe('Cole');
  });

  it('names none when the supplier has no contact', () => {
    expect(contactName([])).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-SRC-03.18 the first tab is Dates and notes', () => {
  it('reads "Dates and notes"', () => {
    expect(en['tender.sourcing.dates-and-notes']).toBe('Dates and notes');
  });
});

describe('OMS-REG-PRCM-SRC-03.20 what HSH fills in is read only for a supplier that responded there', () => {
  it('is read only on a tender sent through HSH, for a supplier HSH added', () => {
    expect(detailsFromHsh('HSH', 'HSH')).toBe(true);
  });

  it('stays editable for a supplier added by hand, or off HSH', () => {
    expect(detailsFromHsh('HSH', 'USER')).toBe(false);
    expect(detailsFromHsh('OTHER', 'USER')).toBe(false);
    expect(detailsFromHsh(null, 'USER')).toBe(false);
  });

  it('says the dates come from HSH, as HSH sends no reference', () => {
    expect(en['tender.sourcing.dates-from-hsh']).toBe(
      'Dates come from Health Supply Hub.'
    );
  });
});
