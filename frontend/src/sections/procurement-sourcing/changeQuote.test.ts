import { describe, expect, it, vi } from 'vitest';
import commonEn from '@/intl/locales/en/common.json';
import { describeChange } from '@/domain/activityLog/changeDetails';
import {
  displayString,
  editString,
  processInput,
  type NumberFieldConstraints,
} from '@/ui/elements/inputs/numberFieldLogic';
import {
  canSaveQuote,
  PRICE_DECIMAL_PLACES,
  quoteChange,
  quoteDraft,
  quoteFieldErrors,
  saveOutcome,
  type QuoteDraft,
} from './changeQuote';
import {
  canDeleteQuote,
  deleteOutcome,
  deleteQuoteVariables,
  quoteActionsShown,
  type QuoteDetail,
} from './quoteDetails';
import type { UpdateTenderQuoteResult } from './tenderSuppliers.generated';

// The Change quote window and Delete quote (spec/procurement/sourcing
// ui-surface SR4, SR5; rules § a quote's details, § changing a supplier's
// quotes). `t` answers with the key; the English words are checked in the
// catalogue.

vi.mock('@/intl', async original => ({
  ...(await original<typeof import('@/intl')>()),
  t: (key: string, values?: Record<string, unknown>) =>
    values ? `${key}(${Object.values(values).join('|')})` : key,
}));

const en = commonEn as Record<string, string>;

const quote = (extra: Partial<QuoteDetail> = {}): QuoteDetail => ({
  id: 'q-1',
  tenderSupplierId: 'ts-1',
  supplierName: 'Acme Pharma',
  tenderLineId: 'line-3',
  lineNumber: 3,
  itemCode: 'AMOX500',
  itemName: 'Amoxicillin 500mg',
  supplierReference: 'AC-778',
  offeredNumberOfPacks: 1200,
  offeredPackSize: 12,
  pricePerPack: 2.5,
  currencyId: 'usd',
  currencyCode: 'USD',
  shelfLife: '24 months',
  manufacturer: 'Acme',
  manufacturerName: 'Acme Laboratories',
  deliveryTime: '12 weeks',
  deliveryMethod: 'SEA',
  supplierComment: null,
  evaluationOutcome: 'ACCEPTABLE',
  changeReason: null,
  documentCount: 1,
  isFromHsh: false,
  ...extra,
});

const draft = (extra: Partial<QuoteDraft> = {}): QuoteDraft => ({
  ...quoteDraft(quote()),
  ...extra,
});

type UpdateResponse = UpdateTenderQuoteResult['updateTenderQuote'];
const rejected = (error: object): UpdateResponse =>
  ({ __typename: 'UpdateTenderQuoteError', error }) as UpdateResponse;

describe("OMS-REG-PRCM-SRC-08.1 changing a quote's offered pack size to 0 is rejected", () => {
  it('shows the pack size of 0 as an error at its field', () => {
    expect(quoteFieldErrors(draft({ offeredPackSize: 0 }))).toEqual({
      offeredPackSize: 'tender.quote.more-than-zero',
    });
    expect(en['tender.quote.more-than-zero']).toBe('Must be more than 0');
  });

  it('keeps Save off with a pack size of 0, even with a reason', () => {
    expect(
      canSaveQuote(quote(), draft({ offeredPackSize: 0 }), 'Typo', false)
    ).toBe(false);
  });

  it("shows the server's rejection at the pack size, keeping what was typed", () => {
    expect(
      saveOutcome(
        rejected({
          __typename: 'TenderQuoteDetailNotMoreThanZero',
          description: 'Offered pack size must be more than 0',
          field: 'OFFERED_PACK_SIZE',
        })
      )
    ).toEqual({
      kind: 'field',
      field: 'offeredPackSize',
      message: 'tender.quote.more-than-zero',
    });
  });

  it('checks the packs and price the same way', () => {
    expect(
      quoteFieldErrors(draft({ offeredNumberOfPacks: 0, pricePerPack: 0 }))
    ).toEqual({
      offeredNumberOfPacks: 'tender.quote.more-than-zero',
      pricePerPack: 'tender.quote.more-than-zero',
    });
  });

  it('needs the shelf life, delivery time, manufacturer and delivery method, as the server does', () => {
    expect(
      quoteFieldErrors(
        draft({
          shelfLife: '',
          deliveryTime: '  ',
          manufacturer: '  ',
          deliveryMethod: '',
        })
      )
    ).toEqual({
      shelfLife: 'error.field-required',
      deliveryTime: 'error.field-required',
      manufacturer: 'error.field-required',
      deliveryMethod: 'error.field-required',
    });
  });

  it('takes any delivery time as text', () => {
    expect(quoteFieldErrors(draft({ deliveryTime: 'Within a month' }))).toEqual(
      {}
    );
  });

  it('puts every rejected detail back at its own field', () => {
    for (const [field, at] of [
      ['OFFERED_NUMBER_OF_PACKS', 'offeredNumberOfPacks'],
      ['PRICE_PER_PACK', 'pricePerPack'],
      ['SHELF_LIFE', 'shelfLife'],
      ['DELIVERY_TIME', 'deliveryTime'],
      ['MANUFACTURER', 'manufacturer'],
      ['DELIVERY_METHOD', 'deliveryMethod'],
    ] as const)
      expect(
        saveOutcome(
          rejected({
            __typename: 'TenderQuoteDetailRequired',
            description: '',
            field,
          })
        )
      ).toMatchObject({ kind: 'field', field: at });
    expect(
      saveOutcome(
        rejected({
          __typename: 'TenderQuoteCurrencyNotFound',
          description: 'No such currency',
        })
      )
    ).toEqual({
      kind: 'field',
      field: 'currencyId',
      message: 'No such currency',
    });
  });
});

describe("OMS-REG-PRCM-SRC-08.2 changing a quote's details leaves its evaluation outcome as it was", () => {
  it('sends only the changed details, never the outcome', () => {
    const input = quoteChange(
      quote(),
      draft({ pricePerPack: 2.25 }),
      'Corrected price'
    );
    expect(input).toEqual({
      id: 'q-1',
      reason: 'Corrected price',
      pricePerPack: 2.25,
    });
    expect(input).not.toHaveProperty('evaluationOutcome');
  });

  it('shows the quote as the server kept it, its outcome untouched', () => {
    const kept = quote({ pricePerPack: 2.25 });
    const outcome = saveOutcome({ __typename: 'TenderQuoteNode', ...kept });
    expect(outcome).toMatchObject({ kind: 'saved', quote: kept });
    expect(outcome.kind === 'saved' && outcome.quote.evaluationOutcome).toBe(
      'ACCEPTABLE'
    );
  });
});

describe('OMS-REG-PRCM-SRC-08.20 Change quote window (sourcing ui-surface SR5): the price per pack takes up to 6 decimal places, so a price quoted to more than 2 opens unrounded and can be changed at that precision', () => {
  // The price field's limits as the window sets them (ui-surface SR5).
  const price: NumberFieldConstraints = {
    min: 0,
    max: Number.MAX_SAFE_INTEGER,
    decimalLimit: PRICE_DECIMAL_PLACES,
  };

  it.each([0.125, 0.0045, 1.234567])('opens %s as it was loaded', loaded => {
    const opened = quoteDraft(quote({ pricePerPack: loaded })).pricePerPack;
    expect(displayString(opened, price, 'en')).toBe(String(loaded));
    expect(editString(opened, price, 'en')).toBe(String(loaded));
  });

  it('holds a price under one cent as more than 0, so it is valid', () => {
    const loaded = quoteDraft(quote({ pricePerPack: 0.0045 }));
    expect(quoteFieldErrors(loaded).pricePerPack).toBeUndefined();
    expect(displayString(loaded.pricePerPack, price, 'en')).not.toBe('0');
  });

  it('takes a third and a fourth decimal place as typed', () => {
    const typed = processInput('0.0046', price, 'en', '0.004');
    expect(typed).toEqual({
      accepted: true,
      text: '0.0046',
      commit: { value: 0.0046 },
    });
  });

  it('saves the corrected price as typed', () => {
    const loaded = quote({ pricePerPack: 0.0045 });
    const corrected = { ...quoteDraft(loaded), pricePerPack: 0.0046 };
    expect(quoteChange(loaded, corrected, 'Typo')).toEqual({
      id: 'q-1',
      reason: 'Typo',
      pricePerPack: 0.0046,
    });
    expect(canSaveQuote(loaded, corrected, 'Typo', false)).toBe(true);
  });
});

describe('OMS-REG-PRCM-SRC-08.17 Save is disabled until a field has changed and a reason is given', () => {
  it('is off with nothing changed, even with a reason', () => {
    expect(canSaveQuote(quote(), draft(), 'A reason', false)).toBe(false);
    expect(quoteChange(quote(), draft(), 'A reason')).toBeUndefined();
  });

  it('is off with a change and no reason, or only spaces', () => {
    const changed = draft({ offeredPackSize: 10 });
    expect(canSaveQuote(quote(), changed, '', false)).toBe(false);
    expect(canSaveQuote(quote(), changed, '   ', false)).toBe(false);
  });

  it('is on with a change and a reason, and off while saving', () => {
    const changed = draft({ offeredPackSize: 10 });
    expect(canSaveQuote(quote(), changed, 'By email', false)).toBe(true);
    expect(canSaveQuote(quote(), changed, 'By email', true)).toBe(false);
  });

  it('counts text typed back to what it was as no change', () => {
    expect(
      canSaveQuote(quote(), draft({ manufacturer: ' Acme ' }), 'x', false)
    ).toBe(false);
  });

  it("counts a stored method that is the user's word for Sea, left as shown, as no change", () => {
    // `t` answers with the key, so the key stands in for the user's word.
    const was = quote({ deliveryMethod: 'tender.quote.delivery-method-sea' });
    expect(quoteChange(was, quoteDraft(was), 'x')).toBeUndefined();
    expect(canSaveQuote(was, quoteDraft(was), 'x', false)).toBe(false);
    expect(
      quoteChange(was, { ...quoteDraft(was), offeredPackSize: 10 }, 'x')
    ).toEqual({ id: 'q-1', reason: 'x', offeredPackSize: 10 });
  });

  it("asks for the reason with the spec's placeholder", () => {
    expect(en['tender.sourcing.reason-for-change']).toBe(
      'Reason for the change'
    );
    expect(en['tender.sourcing.reason-for-change-placeholder']).toBe(
      'For example: Supplier corrected the pack size by email on 24 September'
    );
    expect(en['tender.sourcing.change-quote-notice']).toBe(
      'Every change is kept with your name, the time and your reason.'
    );
  });
});

describe("OMS-REG-PRCM-06.8 changing a supplier's quote without a reason is rejected", () => {
  it('never offers Save without a reason', () => {
    expect(
      canSaveQuote(quote(), draft({ offeredPackSize: 10 }), '', false)
    ).toBe(false);
  });

  it("shows the server's rejection at the reason", () => {
    expect(
      saveOutcome(
        rejected({
          __typename: 'TenderQuoteChangeReasonRequired',
          description: 'A reason is required',
        })
      )
    ).toEqual({ kind: 'reason', message: 'error.field-required' });
  });
});

describe("OMS-REG-PRCM-05.14 changing a supplier's quote with a reason succeeds", () => {
  it('sends the change with its reason, trimmed', () => {
    expect(
      quoteChange(
        quote(),
        draft({ offeredPackSize: 10, deliveryMethod: 'Air' }),
        '  Corrected by email  '
      )
    ).toEqual({
      id: 'q-1',
      reason: 'Corrected by email',
      offeredPackSize: 10,
      deliveryMethod: 'AIR',
    });
  });

  it('sends optional text as a nullable update, blank clearing it', () => {
    expect(
      quoteChange(
        quote(),
        draft({
          supplierReference: '',
          supplierComment: 'Stock on hand',
        }),
        'x'
      )
    ).toEqual({
      id: 'q-1',
      reason: 'x',
      supplierReference: { value: null },
      supplierComment: { value: 'Stock on hand' },
    });
  });

  it('sends a new currency by its id', () => {
    expect(quoteChange(quote(), draft({ currencyId: 'aud' }), 'x')).toEqual({
      id: 'q-1',
      reason: 'x',
      currencyId: 'aud',
    });
  });
});

describe("OMS-REG-PRCM-SRC-08.22 a quote's delivery method can be changed to one other than Sea, Air or Road", () => {
  it('opens the method as it reads: Sea, Air or Road in words, any other as given', () => {
    expect(draft().deliveryMethod).toBe('tender.quote.delivery-method-sea');
    expect(
      quoteDraft(quote({ deliveryMethod: 'Courier' })).deliveryMethod
    ).toBe('Courier');
  });

  it('sends a typed method other than Sea, Air or Road as typed, trimmed', () => {
    const changed = draft({ deliveryMethod: ' Courier ' });
    expect(quoteChange(quote(), changed, 'By email')).toEqual({
      id: 'q-1',
      reason: 'By email',
      deliveryMethod: 'Courier',
    });
    expect(canSaveQuote(quote(), changed, 'By email', false)).toBe(true);
  });

  it('sends "sea" in any capitals as SEA', () => {
    const was = quote({ deliveryMethod: 'Courier' });
    expect(
      quoteChange(was, { ...quoteDraft(was), deliveryMethod: ' sea ' }, 'x')
    ).toEqual({ id: 'q-1', reason: 'x', deliveryMethod: 'SEA' });
  });

  it('counts a listed method typed in other capitals as no change', () => {
    expect(quoteChange(quote(), draft({ deliveryMethod: 'SEA' }), 'x')).toBe(
      undefined
    );
  });

  it('leaves a quote opened with another method unchanged until it is changed', () => {
    const was = quote({ deliveryMethod: 'Courier' });
    expect(quoteChange(was, quoteDraft(was), 'x')).toBeUndefined();
  });

  it('sends a changed delivery time as typed, trimmed', () => {
    expect(
      quoteChange(quote(), draft({ deliveryTime: ' 8 weeks ' }), 'x')
    ).toEqual({ id: 'q-1', reason: 'x', deliveryTime: '8 weeks' });
  });

  it('opens the manufacturer as the supplier wrote it, not the linked name', () => {
    expect(draft().manufacturer).toBe('Acme');
  });
});

describe('OMS-REG-PRCM-SRC-08.14 changing a quote on a finalised tender is rejected', () => {
  it("shows the server's rejection above the fields", () => {
    expect(
      saveOutcome(
        rejected({
          __typename: 'TenderIsFinalised',
          description: 'The tender is finalised',
        })
      )
    ).toEqual({ kind: 'rejected', message: 'The tender is finalised' });
  });

  it("shows the server's rejection of a delete in its question", () => {
    expect(
      deleteOutcome({
        __typename: 'DeleteTenderQuoteError',
        error: {
          __typename: 'TenderIsFinalised',
          description: 'The tender is finalised',
        },
      })
    ).toEqual({ kind: 'rejected', message: 'The tender is finalised' });
  });
});

describe('OMS-REG-PRCM-SRC-08.3 deleting a quote without a reason is rejected', () => {
  it('keeps Delete off until a reason is given', () => {
    expect(canDeleteQuote('', false)).toBe(false);
    expect(canDeleteQuote('   ', false)).toBe(false);
    expect(canDeleteQuote('Withdrawn by the supplier', false)).toBe(true);
    expect(canDeleteQuote('Withdrawn by the supplier', true)).toBe(false);
  });

  it("asks with the spec's words", () => {
    expect(en['tender.sourcing.delete-quote-title']).toBe('Delete this quote?');
    expect(en['tender.sourcing.reason-for-deleting']).toBe(
      'Reason for deleting'
    );
  });
});

describe('OMS-REG-PRCM-SRC-08.4 deleting a quote without "change suppliers\' quotes" is rejected', () => {
  it('offers no Delete quote without the ability', () => {
    expect(quoteActionsShown('EVALUATION', false)).toBe(false);
  });
});

describe('OMS-REG-PRCM-SRC-08.5 deleting a quote with the ability and a reason removes it', () => {
  it('sends the quote and the reason', () => {
    expect(deleteQuoteVariables('store-a', 'q-1', ' Withdrawn ')).toEqual({
      storeId: 'store-a',
      input: { id: 'q-1', reason: 'Withdrawn' },
    });
  });

  it('reads the answer as deleted', () => {
    expect(deleteOutcome({ __typename: 'DeleteResponse', id: 'q-1' })).toEqual({
      kind: 'deleted',
    });
  });
});

describe('OMS-REG-PRCM-SRC-08.6 deleting a quote removes its documents', () => {
  it('says the quote is deleted with its documents', () => {
    expect(en['tender.sourcing.delete-quote-message']).toBe(
      'The quote from {{supplier}} for line {{line}} is deleted with its documents. The log keeps what it offered.'
    );
  });
});

describe('OMS-REG-PRCM-SRC-08.7 deleting a quote adds a "quote deleted" entry holding the reason and every detail', () => {
  // The entry as the server writes it (tender_quote/log.rs): the quote's
  // details as the old values, its supplier, line and the reason as the new.
  const from = JSON.stringify({
    supplier: 'Acme Pharma',
    'line-number': 3,
    'offered-pack-size': 12,
    'price-per-pack': 2.5,
    currency: 'USD',
    manufacturer: 'Acme',
    'evaluation-outcome': 'ACCEPTABLE',
    'document-count': 1,
  });
  const to = JSON.stringify({
    supplier: 'Acme Pharma',
    'line-number': 3,
    'item-code': 'AMOX500',
    'item-name': 'Amoxicillin 500mg',
    reason: 'Withdrawn by the supplier',
  });

  it('shows the reason and every detail the quote had on the Log tab', () => {
    const lines = describeChange(from, to) ?? [];
    expect(lines).toContainEqual({
      key: 'reason',
      kind: 'value',
      value: 'Withdrawn by the supplier',
    });
    expect(
      lines.filter(line => line.kind === 'removed').map(line => line.key)
    ).toEqual([
      'offered-pack-size',
      'price-per-pack',
      'currency',
      'manufacturer',
      'evaluation-outcome',
      'document-count',
    ]);
  });

  it('names the event, as high risk', () => {
    expect(en['log.tender-quote-deleted']).toBeTruthy();
  });
});
