import { describe, expect, it } from 'vitest';
import { setDictionaries, setLocale } from '@/intl/intl';
import commonEn from '@/intl/locales/en/common.json';
import {
  basicsChanged,
  basicsErrors,
  basicsOf,
  EMPTY_BASICS,
  methodChoiceLabel,
  methodOptions,
  sourcingAndMethod,
} from './tenderBasics';

const failing = (form: Parameters<typeof basicsErrors>[0]) =>
  basicsErrors(form)
    .filter(error => error.failed)
    .map(error => error.id);

describe('OMS-REG-PRCM-OVW-02.15 — the window starts with no method chosen', () => {
  it('opens New tender empty, with no method', () => {
    expect(EMPTY_BASICS).toEqual({ description: '', method: '' });
  });
});

describe('OMS-REG-PRCM-OVW-02.9, .16 — Create with the description or method empty', () => {
  it('fails the description and the method while both are empty', () => {
    expect(failing(EMPTY_BASICS)).toEqual(['description', 'method']);
  });
  it('fails a description of only spaces (.9)', () => {
    expect(failing({ description: '   ', method: 'RFQ' })).toEqual([
      'description',
    ]);
  });
  it('fails the method until one is chosen (.16)', () => {
    expect(failing({ description: 'Dental', method: '' })).toEqual(['method']);
    expect(failing({ description: 'Dental', method: 'RFT' })).toEqual([]);
  });
  it('shows the plain required message, held back until Create is pressed', () => {
    // No message of its own: the form validation shows the required message
    // once armed by Create or Save.
    for (const error of basicsErrors(EMPTY_BASICS))
      expect(error.message).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-OVW-02.17 — Method offers RFQ, RFT and Direct contracting', () => {
  it('lists RFQ, RFT, then Direct contracting saying it seeks quotes from one supplier', () => {
    const options = methodOptions(0);
    expect(options.map(o => o.value)).toEqual([
      'RFQ',
      'RFT',
      'DIRECT_CONTRACTING',
    ]);
    expect(options[2]).toMatchObject({
      label: 'label.direct-contracting',
      description: 'tender.plan.direct-contracting-helper',
      disabled: false,
    });
  });
  it('sets the sourcing type and method together', () => {
    expect(sourcingAndMethod('RFQ')).toEqual({
      sourcingType: 'COMPETITIVE',
      method: 'RFQ',
    });
    expect(sourcingAndMethod('DIRECT_CONTRACTING')).toEqual({
      sourcingType: 'DIRECT_CONTRACTING',
      method: null,
    });
    expect(methodChoiceLabel('RFT')).toBe('tender.plan.method-rft');
  });
});

describe('OMS-REG-PRCM-PLN-01.28 — Direct contracting while more than one supplier is invited', () => {
  it('stays offered with one supplier invited, or none', () => {
    expect(methodOptions(1)[2].disabled).toBe(false);
  });
  it("can't be chosen with two or more, and says how many are invited", () => {
    setDictionaries({ en: commonEn });
    setLocale('en');
    try {
      const direct = methodOptions(3)[2];
      expect(direct.disabled).toBe(true);
      expect(direct.description).toBe(
        '3 suppliers are invited. Remove all but one to choose this.'
      );
    } finally {
      setDictionaries({});
    }
  });
});

describe('OMS-REG-PRCM-PLN-01.27 — Edit tender starts with the tender’s description and method', () => {
  it('reads Direct contracting from the sourcing type, else the method', () => {
    expect(
      basicsOf({
        description: 'Gloves',
        sourcingType: 'DIRECT_CONTRACTING',
        method: null,
      })
    ).toEqual({ description: 'Gloves', method: 'DIRECT_CONTRACTING' });
    expect(
      basicsOf({ description: null, sourcingType: 'COMPETITIVE', method: null })
    ).toEqual({ description: '', method: '' });
  });
  it('saves nothing when nothing changed', () => {
    const start = { description: 'Gloves', method: 'RFT' } as const;
    expect(basicsChanged(start, { ...start, description: 'Gloves ' })).toBe(
      false
    );
    expect(basicsChanged(start, { ...start, method: 'RFQ' })).toBe(true);
  });
});
