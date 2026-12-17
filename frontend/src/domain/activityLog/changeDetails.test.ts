import { describe, expect, it } from 'vitest';
import { setDictionaries, setLocale } from '@/intl/intl';
import commonEn from '@/intl/locales/en/common.json';
import {
  customFieldLabel,
  customFieldLookup,
  customFieldText,
  describeChange,
  movedLineText,
  valueLines,
  valueText,
  type ChangeLine,
  type LogType,
} from './changeDetails';
import type { CustomFieldDef } from '../customFields/parse';
import { localisedDate, localisedDateTime } from '@/intl/formatDateTime';

setDictionaries({ en: commonEn });
setLocale('en');

// The entry type the tender's words apply under; any TENDER_ type reads alike.
const TENDER: LogType = 'TENDER_DETAILS_CHANGED';

describe('describeChange', () => {
  it('falls back to the scalar form when neither side is a JSON object', () => {
    expect(describeChange('10', '8')).toBeNull();
    expect(describeChange(null, null)).toBeNull();
    expect(describeChange('[1]', '[2]')).toBeNull();
  });

  it('falls back when every value is empty', () => {
    expect(describeChange('{"status":null}', null)).toBeNull();
    expect(describeChange(null, '{"status":null}')).toBeNull();
  });

  it('lists every value of a creation', () => {
    expect(
      describeChange(
        null,
        '{"pack-size":3,"item-code":"PARA500","requested-units":10.0}'
      )
    ).toEqual([
      { key: 'pack-size', kind: 'value', value: 3 },
      { key: 'item-code', kind: 'value', value: 'PARA500' },
      { key: 'requested-units', kind: 'value', value: 10 },
    ]);
  });

  it('names the line, then each changed field with its old and new value', () => {
    expect(
      describeChange(
        '{"adjusted-units":10.0,"expected-delivery-date":"2026-09-30"}',
        '{"pack-size":3,"item-code":"PARA500","item-name":"Paracetamol","adjusted-units":8.0,"expected-delivery-date":"2026-10-14"}'
      )
    ).toEqual([
      { key: 'pack-size', kind: 'value', value: 3 },
      { key: 'item-code', kind: 'value', value: 'PARA500' },
      { key: 'item-name', kind: 'value', value: 'Paracetamol' },
      {
        key: 'adjusted-units',
        kind: 'changed',
        before: 10,
        after: 8,
      },
      {
        key: 'expected-delivery-date',
        kind: 'changed',
        before: '2026-09-30',
        after: '2026-10-14',
      },
    ]);
  });

  it('reads a cleared field as removed', () => {
    expect(
      describeChange(
        '{"expected-delivery-date":"2026-09-30"}',
        '{"pack-size":3}'
      )
    ).toEqual([
      { key: 'pack-size', kind: 'value', value: 3 },
      {
        key: 'expected-delivery-date',
        kind: 'removed',
        before: '2026-09-30',
      },
    ]);
  });

  it('lists a deletion snapshot as plain values', () => {
    expect(
      describeChange('{"pack-size":3,"item-code":"PARA500"}', null)
    ).toEqual([
      { key: 'pack-size', kind: 'value', value: 3 },
      { key: 'item-code', kind: 'value', value: 'PARA500' },
    ]);
  });
});

describe('a "Tender lines moved" entry (spec/procurement/items/rules.md, log table)', () => {
  const from =
    '{"lines":[{"item-code":"PARA500","line-number":2},{"item-code":"AMOX250","line-number":6}]}';
  const to =
    '{"lines":[{"item-code":"PARA500","line-number":1},{"item-code":"AMOX250","line-number":2}]}';

  it('lists each moved line by item code with its old and new number', () => {
    expect(describeChange(from, to)).toEqual([
      { key: 'lines', kind: 'moved', itemCode: 'PARA500', before: 2, after: 1 },
      { key: 'lines', kind: 'moved', itemCode: 'AMOX250', before: 6, after: 2 },
    ]);
  });

  it('reads each moved line as text, not JSON', () => {
    const lines = (describeChange(from, to) ?? []).filter(
      (line): line is Extract<ChangeLine, { kind: 'moved' }> =>
        line.kind === 'moved'
    );
    expect(lines.map(movedLineText)).toEqual([
      { label: 'PARA500', text: 'Line 2 to 1' },
      { label: 'AMOX250', text: 'Line 6 to 2' },
    ]);
  });

  it('takes the moved line text from one string, so a language can reorder it', () => {
    setDictionaries({
      en: { ...commonEn, 'log.line-moved': 'now {{to}}, was {{from}}' },
    });
    try {
      expect(
        movedLineText({
          key: 'lines',
          kind: 'moved',
          itemCode: 'PARA500',
          before: 2,
          after: 1,
        })
      ).toEqual({ label: 'PARA500', text: 'now 1, was 2' });
    } finally {
      setDictionaries({ en: commonEn });
    }
  });

  it('reads a lines value of any other shape as before', () => {
    expect(describeChange('{"lines":[1]}', '{"lines":[2]}')).toEqual([
      { key: 'lines', kind: 'changed', before: [1], after: [2] },
    ]);
    expect(
      describeChange(
        '{"lines":[{"item-code":"PARA500","line-number":2}]}',
        '{"lines":[{"item-code":"AMOX250","line-number":1}]}'
      )
    ).toEqual([
      {
        key: 'lines',
        kind: 'changed',
        before: [{ 'item-code': 'PARA500', 'line-number': 2 }],
        after: [{ 'item-code': 'AMOX250', 'line-number': 1 }],
      },
    ]);
  });
});

// A tender's Log tab shows each value an entry holds as words: the status a
// tender reached, the reason it was finalised for and a document's purpose
// read as the tender screens name them, never as the code the server stores.
describe('covers OMS-REG-PRCM-06.2: a tender log entry shows its coded values as words', () => {
  it('reads a status change as the two statuses', () => {
    const lines = describeChange(
      '{"status":"CONFIRMED"}',
      '{"status":"ADVERTISED"}'
    );
    expect(lines).toEqual([
      {
        key: 'status',
        kind: 'changed',
        before: 'CONFIRMED',
        after: 'ADVERTISED',
      },
    ]);
    expect(valueText('status', 'CONFIRMED', TENDER)).toBe('Confirmed');
    expect(valueText('status', 'ADVERTISED', TENDER)).toBe('Advertised');
  });

  it.each([
    ['PLANNING', 'Planning'],
    ['RESPONSES_RECEIVED', 'Responses received'],
    ['EVALUATION', 'Evaluation'],
    ['NEGOTIATION_AND_AWARD', 'Negotiation & award'],
    ['FINALISED', 'Finalised'],
  ])('reads the status %s as %s', (status, word) => {
    expect(valueText('status', status, TENDER)).toBe(word);
  });

  it.each([
    ['OTHER', 'Other'],
    ['WITHDRAWN', 'Withdrawn'],
    ['DID_NOT_PROGRESS', commonEn['label.finalise-reason-did-not-progress']],
    [
      'NO_QUOTES_RECEIVED',
      commonEn['label.finalise-reason-no-quotes-received'],
    ],
    [
      'NO_ACCEPTABLE_QUOTES_RECEIVED',
      commonEn['label.finalise-reason-no-acceptable-quotes-received'],
    ],
    [
      'NO_FURTHER_ORDERS_TO_BE_MADE',
      commonEn['label.finalise-reason-no-further-orders-to-be-made'],
    ],
    ['SUPPLY_TERM_ENDED', commonEn['label.finalise-reason-supply-term-ended']],
  ])('reads the finalise reason %s as its word', (reason, word) => {
    expect(word).toBeTruthy();
    expect(valueText('finalise-reason', reason, TENDER)).toBe(word);
  });

  it.each([
    ['INTERNAL', 'Internal documents'],
    ['FOR_SUPPLIERS', 'Documents for suppliers'],
    ['RETURNED_QUOTE_TEMPLATE', 'Returned quote templates'],
    ['ITEM_SPECIFIC', 'Photos and attachments'],
    ['FROM_SUPPLIER', 'Supplier documents'],
    ['APPROVAL', 'Approval documents'],
    ['NEGOTIATION', 'Negotiation documents'],
    ['SIGNED_AGREEMENT', 'Signed agreements'],
    ['CONTRACT_REVIEW', 'Contract review documents'],
  ])('reads the document purpose %s as %s', (purpose, word) => {
    expect(valueText('purpose', purpose, TENDER)).toBe(word);
  });

  it.each([
    ['method', 'RFQ', 'RFQ: request for quotes'],
    ['method', 'RFT', 'RFT: request for tenders'],
    ['sourcing-type', 'COMPETITIVE', 'Competitive'],
    ['sourcing-type', 'DIRECT_CONTRACTING', 'Direct contracting'],
    ['workflow', 'STANDARD', 'Standard'],
    ['workflow', 'GOVERNANCE', 'Governance'],
    ['term', 'ONE_OFF', 'One-off purchase'],
    ['term', 'CONTRACT_PERIOD', 'Contract period'],
    ['term', 'CONTRACT_END_DATE', 'Contract end date'],
    ['incoterm', 'EXW', 'EXW (Ex Works)'],
    ['incoterm', 'CIF', 'CIF (Cost, Insurance and Freight)'],
    ['evaluation-outcome', 'NOT_EVALUATED', 'Not evaluated'],
    ['evaluation-outcome', 'ACCEPTABLE', 'Acceptable'],
    ['evaluation-outcome', 'DISQUALIFIED', 'Disqualified'],
    ['delivery-method', 'SEA', 'Sea'],
    ['delivery-method', 'AIR', 'Air'],
    ['delivery-method', 'ROAD', 'Road'],
  ])('reads %s %s as %s', (key, value, word) => {
    expect(valueText(key, value, TENDER)).toBe(word);
  });

  it('reads every Incoterm the server writes as its word', () => {
    for (const code of [
      'CFR',
      'CIF',
      'CIP',
      'CPT',
      'DAP',
      'DDP',
      'DPU',
      'EXW',
      'FAS',
      'FCA',
      'FOB',
    ])
      expect(valueText('incoterm', code, TENDER)).toMatch(
        new RegExp(`^${code} \\(`)
      );
  });

  it('reads a true or false as Yes or No, whichever key holds it', () => {
    expect(valueText('preferred', true, TENDER)).toBe('Yes');
    expect(valueText('preferred', false, TENDER)).toBe('No');
    expect(valueText('is-ranked-by-hand', true, TENDER)).toBe('Yes');
    expect(valueText('is-preferred', false, TENDER)).toBe('No');
  });

  it('reads a quote evaluation as words', () => {
    const lines = describeChange(
      '{"evaluation-outcome":"NOT_EVALUATED","preferred":false}',
      '{"evaluation-outcome":"ACCEPTABLE","preferred":true}'
    ) as Extract<ChangeLine, { kind: 'changed' }>[];
    expect(
      lines.map(line => [
        line.key,
        valueText(line.key, line.before, TENDER),
        valueText(line.key, line.after, TENDER),
      ])
    ).toEqual([
      ['evaluation-outcome', 'Not evaluated', 'Acceptable'],
      ['preferred', 'No', 'Yes'],
    ]);
  });

  it('shows a value it has no word for as given', () => {
    expect(valueText('status', 'ON_HOLD', TENDER)).toBe('ON_HOLD');
    expect(valueText('finalise-reason', 'LOST_IN_POST', TENDER)).toBe(
      'LOST_IN_POST'
    );
    expect(valueText('purpose', 'FUTURE_PURPOSE', TENDER)).toBe(
      'FUTURE_PURPOSE'
    );
    expect(valueText('delivery-method', 'RAIL', TENDER)).toBe('RAIL');
    expect(valueText('purpose', 'constructor', TENDER)).toBe('constructor');
  });

  it('reads a coded value as a word only under its own key', () => {
    expect(valueText('item-name', 'CONFIRMED', TENDER)).toBe('CONFIRMED');
    expect(valueText('reason', 'OTHER', TENDER)).toBe('OTHER');
    expect(valueText('file-name', 'INTERNAL', TENDER)).toBe('INTERNAL');
  });
});

describe("covers OMS-REG-PRCM-06.2: a log entry shows dates and times in the reader's format", () => {
  it('reads a date as a localised date', () => {
    expect(valueText('rate-date', '2026-11-20', TENDER)).toBe(
      localisedDate('2026-11-20')
    );
    expect(valueText('rate-date', '2026-11-20', TENDER)).toBe('20/11/2026');
  });

  it('reads a date and time with no zone as UTC, localised', () => {
    const shown = valueText('response-deadline', '2026-11-20T00:00:00', TENDER);
    expect(shown).toBe(localisedDateTime('2026-11-20T00:00:00Z'));
    expect(shown).not.toContain('T00');
  });

  it('reads a date and time with a zone at that instant', () => {
    expect(valueText('closed', '2026-11-20T09:30:00+13:00', TENDER)).toBe(
      localisedDateTime('2026-11-20T09:30:00+13:00')
    );
  });

  it('leaves text that only starts like a date as given', () => {
    expect(valueText('file-name', '2026-11-20 tender.pdf', TENDER)).toBe(
      '2026-11-20 tender.pdf'
    );
  });
});

describe('covers OMS-REG-PRCM-06.2: a log entry shows a nested value as its labelled values, not JSON', () => {
  it("reads an exchange rate's old and new rate and date", () => {
    const lines = describeChange(
      '{"USD":{"rate":1.25,"rate-date":"2026-11-01"}}',
      '{"USD":{"rate":1.3,"rate-date":"2026-11-14"}}'
    );
    expect(lines).toEqual([
      {
        key: 'USD',
        kind: 'changed',
        before: { rate: 1.25, 'rate-date': '2026-11-01' },
        after: { rate: 1.3, 'rate-date': '2026-11-14' },
      },
    ]);
    const [line] = lines as Extract<ChangeLine, { kind: 'changed' }>[];
    expect(valueText(line.key, line.before, TENDER)).toBe(
      'Rate: 1.25, Rate date: 01/11/2026'
    );
    expect(valueText(line.key, line.after, TENDER)).toBe(
      'Rate: 1.3, Rate date: 14/11/2026'
    );
  });

  it('reads each replaced quote on a line of its own, each value by its label', () => {
    const quotes = [
      {
        'line-number': 1,
        'item-code': 'PARA500',
        'price-per-pack': 2.5,
        'brand-name': null,
        'evaluation-outcome': 'ACCEPTABLE',
      },
      { 'line-number': 2, 'item-code': 'AMOX250', 'price-per-pack': 4 },
    ];
    const lines = valueLines('quotes', quotes, TENDER);
    expect(lines).toEqual([
      `${commonEn['label.line-number']}: 1, ${commonEn['label.item-code']}: PARA500, ${commonEn['label.price-per-pack']}: 2.5, ${commonEn['label.evaluation-outcome']}: ${commonEn['tender.quote.acceptable']}`,
      `${commonEn['label.line-number']}: 2, ${commonEn['label.item-code']}: AMOX250, ${commonEn['label.price-per-pack']}: 4`,
    ]);
    for (const line of lines) expect(line).not.toMatch(/[{}"]/);
  });

  it("reads a replaced quote's own keys by their labels and leaves its id out", () => {
    const [line] = valueLines(
      'quotes',
      [
        {
          id: '01a1d4e4-1dda-4b0e-9f6c-000000000000',
          'item-code': 'PARA500',
          'currency-code': 'USD',
          'is-preferred': false,
          'delivery-method': 'SEA',
        },
      ],
      TENDER
    );
    expect(line).toBe(
      'Item code: PARA500, Currency: USD, Preferred: No, Delivery method: Sea'
    );
  });

  it('reads an empty record or list as a dash, never as blank or JSON', () => {
    expect(valueText('custom-fields', {}, TENDER)).toBe('–');
    expect(valueText('custom-fields', { a: null }, TENDER)).toBe('–');
    expect(valueText('quotes', [], TENDER)).toBe('–');
  });

  it('reads any other value on one line', () => {
    expect(valueLines('quote-count', 3, TENDER)).toEqual(['3']);
    expect(valueLines('lines', [1, 2], TENDER)).toEqual(['1; 2']);
    expect(valueLines('preferred', true, TENDER)).toEqual(['Yes']);
  });
});

describe('covers OMS-REG-PRCM-06.2: a tender document entry reads as words, without its document id', () => {
  const entry = JSON.stringify({
    'document-id': '01a1d6bc-650a-73b3-a36e-4266bb5a2b31',
    purpose: 'INTERNAL',
    'file-name': 'budget-approval.pdf',
    version: 2,
  });

  it('shows the purpose, file name and version of an uploaded version', () => {
    expect(describeChange(null, entry)?.map(line => line.key)).toEqual([
      'purpose',
      'file-name',
      'version',
    ]);
  });

  it('shows the same of a removed version, from the entry it was removed from', () => {
    expect(describeChange(entry, null)?.map(line => line.key)).toEqual([
      'purpose',
      'file-name',
      'version',
    ]);
  });
});

// The Log tab is shared by every record screen: another record's entries may
// hold the tender's keys with values of their own, so only a tender entry's
// values read as the tender's words.
describe("covers OMS-REG-PRCM-06.2: only a tender entry's coded values read as the tender's words", () => {
  it("shows a non-tender entry's status as written", () => {
    const lines = describeChange(null, '{"status":"CONFIRMED"}') ?? [];
    expect(lines).toEqual([
      { key: 'status', kind: 'value', value: 'CONFIRMED' },
    ]);
    const [line] = lines as Extract<ChangeLine, { kind: 'value' }>[];
    expect(valueText(line.key, line.value, 'PURCHASE_ORDER_CONFIRMED')).toBe(
      'CONFIRMED'
    );
    expect(valueLines(line.key, line.value, 'INVOICE_CREATED')).toEqual([
      'CONFIRMED',
    ]);
    expect(valueText(line.key, line.value, undefined)).toBe('CONFIRMED');
  });

  it('shows a coded value nested in a non-tender entry as written', () => {
    expect(
      valueText('quote', { method: 'RFQ', status: 'CONFIRMED' }, 'REPACK')
    ).toBe('Method: RFQ, Status: CONFIRMED');
  });

  it("reads the same tender entry's status as its word", () => {
    expect(valueText('status', 'CONFIRMED', 'TENDER_CONFIRMED')).toBe(
      'Confirmed'
    );
    expect(valueLines('status', 'CONFIRMED', 'TENDER_CONFIRMED')).toEqual([
      'Confirmed',
    ]);
  });
});

// A prescription request's built-in Weight and Category, as the definitions
// query returns them.
const WEIGHT: CustomFieldDef = {
  id: 'prescription_request_weight',
  key: 'prescription_request_weight',
  name: 'Weight',
  valueType: 'REAL',
  kind: 'BUILTIN',
  displayMode: 'PROMINENT',
  options: [],
};
const CATEGORY: CustomFieldDef = {
  id: 'prescription_request_category',
  key: 'prescription_request_category',
  name: 'Category',
  valueType: 'MULTI_OPTION',
  kind: 'BUILTIN',
  displayMode: 'PROMINENT',
  options: [
    {
      id: 'prescription_request_category__pregnant',
      key: 'pregnant',
      name: 'Pregnant',
      parentOptionId: null,
      deletedDatetime: null,
    },
    {
      id: 'prescription_request_category__destitute',
      key: 'destitute',
      name: 'Destitute',
      parentOptionId: null,
      deletedDatetime: null,
    },
  ],
};
const FIELDS = customFieldLookup([WEIGHT, CATEGORY]);

describe('covers OMS-REG-DIS-10.19: a changed custom field is a line of its own, under its name', () => {
  it('splits a first value into a line per field', () => {
    expect(
      describeChange(
        '{"custom_fields":null}',
        '{"custom_fields":{"prescription_request_weight":45.4}}',
        { splitCustomFields: true }
      )
    ).toEqual([
      {
        key: 'prescription_request_weight',
        kind: 'value',
        value: 45.4,
        customField: true,
      },
    ]);
  });

  it('lists only the fields that differ, as changed, set or removed', () => {
    // The server logs the whole object on each side: Category is on both
    // unchanged, so it says nothing.
    expect(
      describeChange(
        '{"custom_fields":{"prescription_request_weight":40,"prescription_request_patient_unit":"Ward 2","prescription_request_category":["prescription_request_category__pregnant"]}}',
        '{"custom_fields":{"prescription_request_weight":45.4,"prescription_request_occupation":"Farmer","prescription_request_category":["prescription_request_category__pregnant"]}}',
        { splitCustomFields: true }
      )
    ).toEqual([
      {
        key: 'prescription_request_weight',
        kind: 'changed',
        before: 40,
        after: 45.4,
        customField: true,
      },
      {
        key: 'prescription_request_occupation',
        kind: 'value',
        value: 'Farmer',
        customField: true,
      },
      {
        key: 'prescription_request_patient_unit',
        kind: 'removed',
        before: 'Ward 2',
        customField: true,
      },
    ]);
  });

  it('splits the kebab-case key too', () => {
    expect(
      describeChange(
        null,
        '{"custom-fields":{"prescription_request_weight":3}}',
        {
          splitCustomFields: true,
        }
      )
    ).toEqual([
      {
        key: 'prescription_request_weight',
        kind: 'value',
        value: 3,
        customField: true,
      },
    ]);
  });

  it('leaves the custom fields as one value without the option', () => {
    expect(
      describeChange(
        null,
        '{"custom_fields":{"prescription_request_weight":3}}'
      )
    ).toEqual([
      {
        key: 'custom_fields',
        kind: 'value',
        // eslint-disable-next-line camelcase -- the field's stored key
        value: { prescription_request_weight: 3 },
      },
    ]);
  });

  it('names a field as its definition does, never by its stored key', () => {
    expect(customFieldLabel('prescription_request_weight', FIELDS)).toBe(
      'Weight'
    );
    expect(customFieldLabel('prescription_request_category', FIELDS)).toBe(
      'Category'
    );
  });

  it('falls back to the key for a field the log has no definition for', () => {
    expect(customFieldLabel('site_extra', FIELDS)).toBe('site_extra');
    expect(customFieldLabel('site_extra', undefined)).toBe('site_extra');
  });
});

describe("covers OMS-REG-DIS-10.20: a custom field's value reads as the Custom fields tab reads it", () => {
  it('shows a number as a number', () => {
    expect(customFieldText('prescription_request_weight', 45.4, FIELDS)).toBe(
      '45.4'
    );
  });

  it("shows an option field by its options' names, not their ids", () => {
    const text = customFieldText(
      'prescription_request_category',
      [
        'prescription_request_category__pregnant',
        'prescription_request_category__destitute',
      ],
      FIELDS
    );
    expect(text).toContain('Pregnant');
    expect(text).toContain('Destitute');
    expect(text).not.toContain('prescription_request');
  });

  it('reads a field with no definition as any other value', () => {
    expect(customFieldText('site_extra', 'x', FIELDS)).toBe('x');
  });
});
