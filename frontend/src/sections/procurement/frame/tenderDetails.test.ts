import { describe, expect, it } from 'vitest';
import { contractPeriodParts, methodText, termText } from './tenderDetails';

// The details row shows what the tenders list's default columns show. The
// wording comes from the catalogue (a test without one reads the key), so these
// pin which branch each case takes.

describe('S1 details row: method', () => {
  it('shows Direct contracting for a direct-contracting tender', () => {
    expect(
      methodText({ sourcingType: 'DIRECT_CONTRACTING', method: null })
    ).toBe('label.direct-contracting');
  });

  it('shows RFQ or RFT for a competitive tender, and nothing before one is chosen', () => {
    expect(methodText({ sourcingType: 'COMPETITIVE', method: 'RFQ' })).toBe(
      'RFQ'
    );
    expect(methodText({ sourcingType: 'COMPETITIVE', method: 'RFT' })).toBe(
      'RFT'
    );
    expect(methodText({ sourcingType: 'COMPETITIVE', method: null })).toBe('');
  });
});

describe('S1 details row: term, as the tenders list shows it', () => {
  const none = {
    contractPeriodYears: null,
    contractPeriodMonths: null,
    contractPeriodDays: null,
    contractEndDate: null,
  };

  it('reads "One-off purchase" for a one-off term', () => {
    expect(termText({ ...none, term: 'ONE_OFF' })).toBe(
      'label.one-off-purchase'
    );
  });

  it('reads the period for a contract period, with the parts it has', () => {
    expect(
      contractPeriodParts({
        contractPeriodYears: 2,
        contractPeriodMonths: 0,
        contractPeriodDays: 3,
      })
    ).toEqual([
      { unit: 'years', count: 2 },
      { unit: 'days', count: 3 },
    ]);
    expect(
      termText({ ...none, term: 'CONTRACT_PERIOD', contractPeriodYears: 2 })
    ).toBe('label.contract-years');
  });

  it('reads "Until" and the end date for an end date', () => {
    expect(
      termText({
        ...none,
        term: 'CONTRACT_END_DATE',
        contractEndDate: '2028-06-30',
      })
    ).toBe('label.until-date');
  });

  it('is empty with no term, or an end-date term with no date', () => {
    expect(termText({ ...none, term: null })).toBe('');
    expect(termText({ ...none, term: 'CONTRACT_END_DATE' })).toBe('');
  });
});
