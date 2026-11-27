import { describe, expect, it, vi } from 'vitest';
import { localisedDateTime } from '@/intl';
import commonEn from '@/intl/locales/en/common.json';
import { describeChange } from '@/domain/activityLog/changeDetails';
import { quotedAmount } from '../procurement-evaluation/quotedAmount';
import {
  quoteActionsShown,
  quoteChangeLogsFrom,
  quoteChanges,
  quoteSections,
  quoteSubtitle,
  type QuoteChangeLog,
  type QuoteDetail,
} from './quoteDetails';
import type { TenderStatus } from './invitedSuppliers';

// The quote window (spec/procurement/sourcing ui-surface SR4): the quote in
// full, its changes from the log, and when Change quote and Delete quote are
// offered. `t` answers with the key and the values it was given; the English
// words are checked in the catalogue.

vi.mock('@/intl', async original => ({
  ...(await original<typeof import('@/intl')>()),
  t: (key: string, values?: Record<string, unknown>) =>
    values ? `${key}(${Object.values(values).join('|')})` : key,
  tPlural: (key: string, count: number) => `${key}(${count})`,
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
  offeredPackSize: 10,
  pricePerPack: 2.5,
  currencyId: 'usd',
  currencyCode: 'USD',
  shelfLife: '24 months',
  manufacturer: 'Acme',
  manufacturerName: 'Acme',
  deliveryTime: '12 weeks',
  deliveryMethod: 'SEA',
  supplierComment: 'Stock on hand',
  evaluationOutcome: 'NOT_EVALUATED',
  changeReason: null,
  documentCount: 1,
  isFromHsh: false,
  ...extra,
});

const STATUSES: TenderStatus[] = [
  'PLANNING',
  'CONFIRMED',
  'ADVERTISED',
  'RESPONSES_RECEIVED',
  'EVALUATION',
  'NEGOTIATION_AND_AWARD',
  'FINALISED',
];

// A quote change's entry as the server writes it against the quote: the
// changed details' old values, and their new values with the names of the
// supplier and line and the change's reason (server tender_quote/log.rs).
const changeLog = (
  id: string,
  datetime: string,
  from: Record<string, unknown>,
  to: Record<string, unknown>,
  reason: string,
  previousReason: string | null = null
): QuoteChangeLog => ({
  id,
  datetime,
  from: JSON.stringify({ ...from, 'change-reason': previousReason }),
  to: JSON.stringify({
    supplier: 'Acme Pharma',
    'line-number': 3,
    'item-code': 'AMOX500',
    'item-name': 'Amoxicillin 500mg',
    ...to,
    'change-reason': reason,
  }),
  user: { username: 'approver' },
});

describe('the quote window shows the quote in full', () => {
  it('heads it with the item, then its line, code and supplier', () => {
    expect(quoteSubtitle(quote())).toBe(
      'tender.sourcing.quote-subtitle(3|AMOX500|Acme Pharma)'
    );
    expect(en['tender.sourcing.quote-subtitle']).toBe(
      'Line {{line}} · {{code}} · from {{supplier}}'
    );
  });

  it('shows every detail under Offer, Product and Logistics, then the comment', () => {
    const sections = quoteSections(quote(), 'NZD');
    expect(sections.offer.map(value => [value.field, value.value])).toEqual([
      ['offeredNumberOfPacks', expect.stringMatching(/1.?200/)],
      ['offeredPackSize', '10'],
      ['pricePerPack', `${quotedAmount(2.5, 'USD', 6)} USD`],
      ['supplierReference', 'AC-778'],
    ]);
    expect(sections.product.map(value => [value.field, value.value])).toEqual([
      ['manufacturer', 'Acme'],
      ['shelfLife', '24 months'],
    ]);
    expect(sections.logistics.map(value => [value.field, value.value])).toEqual(
      [
        ['deliveryTime', '12 weeks'],
        ['deliveryMethod', 'tender.quote.delivery-method-sea'],
      ]
    );
    expect(sections.supplierComment.value).toBe('Stock on hand');
    expect(en['tender.quote.delivery-time']).toBe('Delivery time');
    expect(en['tender.quote.delivery-method']).toBe('Method of delivery');
  });

  it("shows the linked manufacturer's name in open mSupply, or as the supplier wrote it", () => {
    const product = (extra: Partial<QuoteDetail>) =>
      quoteSections(quote(extra)).product[0]?.value;
    expect(
      product({ manufacturer: 'acme  labs', manufacturerName: 'Acme Labs' })
    ).toBe('Acme Labs');
    expect(
      product({ manufacturer: 'Zeta Pharma', manufacturerName: 'Zeta Pharma' })
    ).toBe('Zeta Pharma');
  });

  it('OMS-REG-PRCM-SRC-07.40 shows a delivery method other than Sea, Air or Road as the supplier gave it', () => {
    expect(
      quoteSections(quote({ deliveryMethod: 'Courier' })).logistics[1]?.value
    ).toBe('Courier');
  });

  it('labels each value as the Change quote window labels its field', () => {
    const labels = Object.values(quoteSections(quote()))
      .flat()
      .map(value => value.label);
    expect(labels).toEqual([
      'tender.quote.offered-packs',
      'tender.quote.offered-pack-size',
      'label.price-per-pack',
      'label.supplier-reference',
      'label.manufacturer',
      'tender.quote.shelf-life-or-expiry',
      'tender.quote.delivery-time',
      'tender.quote.delivery-method',
      'label.supplier-comment',
    ]);
  });

  it('reads an optional detail the supplier left out as nothing', () => {
    const sections = quoteSections(
      quote({ supplierReference: null, supplierComment: null })
    );
    expect(sections.offer[3]?.value).toBe('');
    expect(sections.supplierComment.value).toBe('');
  });

  it("puts the currency code beside a price only when it isn't the store's", () => {
    const price = (home: string) =>
      quoteSections(quote({ pricePerPack: 3, currencyCode: 'AUD' }), home)
        .offer[2]?.value;
    expect(price('NZD')).toBe(`${quotedAmount(3, 'AUD', 6)} AUD`);
    expect(price('AUD')).toBe(quotedAmount(3, 'AUD', 6));
  });
});

describe('OMS-REG-PRCM-SRC-08.16 Change quote and Delete quote are shown only with "change suppliers\' quotes"', () => {
  it('shows them with the ability while quotes can be changed', () => {
    expect(STATUSES.filter(status => quoteActionsShown(status, true))).toEqual([
      'RESPONSES_RECEIVED',
      'EVALUATION',
      'NEGOTIATION_AND_AWARD',
    ]);
  });

  it('never shows them without the ability', () => {
    expect(STATUSES.some(status => quoteActionsShown(status, false))).toBe(
      false
    );
  });

  it('labels them as the spec does', () => {
    expect(en['tender.sourcing.change-quote']).toBe('Change quote');
    expect(en['tender.sourcing.delete-quote']).toBe('Delete quote');
  });
});

describe('OMS-REG-PRCM-SRC-08.14 changing or deleting a quote on a finalised tender is not offered', () => {
  it('shows neither action once the tender is finalised, whatever the abilities', () => {
    expect(quoteActionsShown('FINALISED', true)).toBe(false);
  });
});

describe("OMS-REG-PRCM-05.14 a user who may change suppliers' quotes can change one with a reason", () => {
  it('offers Change quote to that user on an open tender', () => {
    expect(quoteActionsShown('EVALUATION', true)).toBe(true);
  });
});

describe('OMS-REG-PRCM-SRC-08.15 the quote window lists each change with who made it, when, what changed and the reason', () => {
  const logs = [
    changeLog(
      'log-1',
      '2027-03-01T09:00:00Z',
      { 'offered-pack-size': 12 },
      { 'offered-pack-size': 10 },
      'Supplier corrected the pack size'
    ),
    changeLog(
      'log-2',
      '2027-03-04T09:00:00Z',
      { 'price-per-pack': 2.75, 'delivery-method': 'AIR' },
      { 'price-per-pack': 2.5, 'delivery-method': 'SEA' },
      'Revised offer by email',
      'Supplier corrected the pack size'
    ),
  ];

  it('lists the changes newest first', () => {
    expect(quoteChanges(logs).map(change => change.id)).toEqual([
      'log-2',
      'log-1',
    ]);
  });

  it('says who, when, which detail, its old and new value and the reason', () => {
    const [, first] = quoteChanges(logs);
    expect(first?.lines).toEqual([
      `tender.sourcing.change-entry(approver|${localisedDateTime(
        '2027-03-01T09:00:00Z'
      )}|tender.quote.offered-pack-size|12|10|Supplier corrected the pack size)`,
    ]);
    expect(en['tender.sourcing.change-entry']).toBe(
      'Changed by {{user}}, {{datetime}}: {{field}} {{from}} → {{to}}. Reason: {{reason}}'
    );
  });

  it('gives each changed detail its own line, all with the reason', () => {
    const [latest] = quoteChanges(logs);
    expect(latest?.lines).toHaveLength(2);
    expect(latest?.lines[0]).toContain('label.price-per-pack');
    expect(latest?.lines[1]).toContain(
      'tender.quote.delivery-method-air|tender.quote.delivery-method-sea'
    );
    for (const line of latest?.lines ?? [])
      expect(line).toMatch(/\|Revised offer by email\)$/);
  });

  it('reads the change entries the read returns, and none otherwise', () => {
    expect(
      quoteChangeLogsFrom({ __typename: 'ActivityLogConnector', nodes: logs })
    ).toEqual(logs);
    expect(
      quoteChangeLogsFrom({
        __typename: 'NodeError',
      } as unknown as Parameters<typeof quoteChangeLogsFrom>[0])
    ).toEqual([]);
  });

  it('shows no Changes while there are none', () => {
    expect(quoteChanges([])).toEqual([]);
  });
});

describe('OMS-REG-PRCM-06.9 the entry for a quote change shows each changed value with its old and new value', () => {
  it('lists each changed detail old → new in the quote window', () => {
    const [change] = quoteChanges([
      changeLog(
        'log-1',
        '2027-03-01T09:00:00Z',
        { manufacturer: 'Acme', 'delivery-time': '12 weeks' },
        { manufacturer: 'Acme Ltd', 'delivery-time': '8 weeks' },
        'Corrected'
      ),
    ]);
    expect(change?.lines[0]).toContain('label.manufacturer|Acme|Acme Ltd|');
    expect(change?.lines[1]).toContain(
      'tender.quote.delivery-time|12 weeks|8 weeks|'
    );
  });

  it('shows a delivery method other than Sea, Air or Road as given', () => {
    const [change] = quoteChanges([
      changeLog(
        'log-1',
        '2027-03-01T09:00:00Z',
        { 'delivery-method': 'SEA' },
        { 'delivery-method': 'Courier' },
        'Corrected'
      ),
    ]);
    expect(change?.lines[0]).toContain(
      'tender.quote.delivery-method|tender.quote.delivery-method-sea|Courier|'
    );
  });

  it('shows each changed value with its old and new value on the Log tab', () => {
    const lines = describeChange(
      JSON.stringify({ 'offered-pack-size': 12 }),
      JSON.stringify({ supplier: 'Acme Pharma', 'offered-pack-size': 10 })
    );
    expect(lines).toContainEqual({
      key: 'offered-pack-size',
      kind: 'changed',
      before: 12,
      after: 10,
    });
  });

  it('shows a cleared detail as a dash', () => {
    const [change] = quoteChanges([
      changeLog(
        'log-1',
        '2027-03-01T09:00:00Z',
        { 'supplier-comment': 'Stock on hand' },
        { 'supplier-comment': null },
        'No comment'
      ),
    ]);
    expect(change?.lines[0]).toContain(
      'label.supplier-comment|Stock on hand|—|'
    );
  });
});

describe('OMS-REG-PRCM-06.10 the entry for a quote change shows the reason', () => {
  it('reads the reason in the quote window', () => {
    const [change] = quoteChanges([
      changeLog(
        'log-1',
        '2027-03-01T09:00:00Z',
        { 'offered-pack-size': 12 },
        { 'offered-pack-size': 10 },
        'Supplier corrected the pack size'
      ),
    ]);
    expect(change?.lines[0]).toMatch(/\|Supplier corrected the pack size\)$/);
  });

  it('shows the reason on the Log tab, with the one it replaced', () => {
    const lines = describeChange(
      JSON.stringify({ 'change-reason': 'First correction' }),
      JSON.stringify({ 'change-reason': 'Second correction' })
    );
    expect(lines).toContainEqual({
      key: 'change-reason',
      kind: 'changed',
      before: 'First correction',
      after: 'Second correction',
    });
  });

  it('never lists the reason as a changed detail of its own', () => {
    const [change] = quoteChanges([
      changeLog(
        'log-1',
        '2027-03-01T09:00:00Z',
        { 'offered-pack-size': 12 },
        { 'offered-pack-size': 10 },
        'Second correction',
        'First correction'
      ),
    ]);
    expect(change?.lines).toHaveLength(1);
  });
});

describe("OMS-REG-PRCM-06.11 a quote change also appears in the quote's own history", () => {
  it("reads the quote's changes by the quote's own id", async () => {
    const { TenderQuoteChanges } = await import('./tenderSuppliers.generated');
    expect(TenderQuoteChanges.query).toContain('recordId: {equalTo: $quoteId}');
    expect(TenderQuoteChanges.query).toContain(
      'type: {equalTo: TENDER_QUOTE_CHANGED}'
    );
  });
});

describe("OMS-REG-PRCM-06.13 the entry for a quote change names the supplier and the tender line's number and item", () => {
  it('names them on the Log tab', () => {
    const lines = describeChange(
      JSON.stringify({ 'offered-pack-size': 12 }),
      JSON.stringify({
        supplier: 'Acme Pharma',
        'line-number': 3,
        'item-code': 'AMOX500',
        'item-name': 'Amoxicillin 500mg',
        'offered-pack-size': 10,
        'change-reason': 'Corrected',
      })
    );
    expect(lines?.filter(line => line.kind === 'value')).toEqual([
      { key: 'supplier', kind: 'value', value: 'Acme Pharma' },
      { key: 'line-number', kind: 'value', value: 3 },
      { key: 'item-code', kind: 'value', value: 'AMOX500' },
      { key: 'item-name', kind: 'value', value: 'Amoxicillin 500mg' },
      { key: 'change-reason', kind: 'value', value: 'Corrected' },
    ]);
  });

  it('names them in the quote window, over its changes', () => {
    expect(quoteSubtitle(quote())).toContain('3|AMOX500|Acme Pharma');
  });
});
