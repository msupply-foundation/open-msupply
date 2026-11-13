import { describe, expect, it } from 'vitest';
import { setDictionaries, setLocale } from '@/intl/intl';
import commonEn from '@/intl/locales/en/common.json';
import {
  describeChange,
  movedLineText,
  valueLines,
  valueText,
  type ChangeLine,
} from './changeDetails';
import { localisedDate, localisedDateTime } from '@/intl/formatDateTime';

setDictionaries({ en: commonEn });
setLocale('en');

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
    expect(valueText('status', 'CONFIRMED')).toBe('Confirmed');
    expect(valueText('status', 'ADVERTISED')).toBe('Advertised');
  });

  it.each([
    ['PLANNING', 'Planning'],
    ['RESPONSES_RECEIVED', 'Responses received'],
    ['EVALUATION', 'Evaluation'],
    ['NEGOTIATION_AND_AWARD', 'Negotiation & award'],
    ['FINALISED', 'Finalised'],
  ])('reads the status %s as %s', (status, word) => {
    expect(valueText('status', status)).toBe(word);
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
    expect(valueText('finalise-reason', reason)).toBe(word);
  });

  it.each([
    ['INTERNAL', 'Internal documents'],
    ['FOR_SUPPLIERS', 'Documents for suppliers'],
    ['RETURNED_QUOTE_TEMPLATE', 'Returned quote templates'],
    ['ITEM_SPECIFIC', 'Photos and attachments'],
  ])('reads the document purpose %s as %s', (purpose, word) => {
    expect(valueText('purpose', purpose)).toBe(word);
  });

  it('shows a value it has no word for as given', () => {
    expect(valueText('status', 'ON_HOLD')).toBe('ON_HOLD');
    expect(valueText('finalise-reason', 'LOST_IN_POST')).toBe('LOST_IN_POST');
    expect(valueText('purpose', 'FROM_SUPPLIER')).toBe('FROM_SUPPLIER');
    expect(valueText('purpose', 'constructor')).toBe('constructor');
  });

  it('reads a coded value as a word only under its own key', () => {
    expect(valueText('item-name', 'CONFIRMED')).toBe('CONFIRMED');
    expect(valueText('reason', 'OTHER')).toBe('OTHER');
    expect(valueText('file-name', 'INTERNAL')).toBe('INTERNAL');
  });
});

describe("covers OMS-REG-PRCM-06.2: a log entry shows dates and times in the reader's format", () => {
  it('reads a date as a localised date', () => {
    expect(valueText('rate-date', '2026-11-20')).toBe(
      localisedDate('2026-11-20')
    );
    expect(valueText('rate-date', '2026-11-20')).toBe('20/11/2026');
  });

  it('reads a date and time with no zone as UTC, localised', () => {
    const shown = valueText(
      'response-deadline-datetime',
      '2026-11-20T00:00:00'
    );
    expect(shown).toBe(localisedDateTime('2026-11-20T00:00:00Z'));
    expect(shown).not.toContain('T00');
  });

  it('reads a date and time with a zone at that instant', () => {
    expect(valueText('closed', '2026-11-20T09:30:00+13:00')).toBe(
      localisedDateTime('2026-11-20T09:30:00+13:00')
    );
  });

  it('leaves text that only starts like a date as given', () => {
    expect(valueText('file-name', '2026-11-20 tender.pdf')).toBe(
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
    expect(valueText(line.key, line.before)).toBe(
      'rate: 1.25, rate-date: 01/11/2026'
    );
    expect(valueText(line.key, line.after)).toBe(
      'rate: 1.3, rate-date: 14/11/2026'
    );
  });

  it('reads each replaced quote on a line of its own, each value by its label', () => {
    const quotes = [
      {
        'line-number': 1,
        'item-code': 'PARA500',
        'price-per-pack': 2.5,
        'brand-name': null,
        'evaluation-outcome': 'ACCEPTED',
      },
      { 'line-number': 2, 'item-code': 'AMOX250', 'price-per-pack': 4 },
    ];
    const lines = valueLines('quotes', quotes);
    expect(lines).toEqual([
      `${commonEn['label.line-number']}: 1, ${commonEn['label.item-code']}: PARA500, ${commonEn['label.price-per-pack']}: 2.5, ${commonEn['label.evaluation-outcome']}: ACCEPTED`,
      `${commonEn['label.line-number']}: 2, ${commonEn['label.item-code']}: AMOX250, ${commonEn['label.price-per-pack']}: 4`,
    ]);
    for (const line of lines) expect(line).not.toMatch(/[{}"]/);
  });

  it('reads any other value on one line', () => {
    expect(valueLines('quote-count', 3)).toEqual(['3']);
    expect(valueLines('lines', [1, 2])).toEqual(['1; 2']);
    expect(valueLines('preferred', true)).toEqual(['true']);
  });
});
