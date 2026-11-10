import { describe, expect, it } from 'vitest';
import { setDictionaries, setLocale } from '@/intl/intl';
import commonEn from '@/intl/locales/en/common.json';
import {
  describeChange,
  movedLineText,
  type ChangeLine,
} from './changeDetails';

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
