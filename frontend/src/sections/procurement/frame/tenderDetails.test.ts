import { describe, expect, it } from 'vitest';
import { navDestinations } from '@/nav/navConfig';
import {
  contractPeriodParts,
  dateText,
  detailText,
  methodText,
  sourcingTypeText,
  tenderCrumbLabel,
  tenderOfStore,
  termText,
} from './tenderDetails';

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

describe('OMS-REG-PRCM-01.1 a new tender belongs to the store it was created in', () => {
  const tender = { id: 't1', storeId: 'store-a', number: 4 };

  it("shows the tender on its own store's page", () => {
    expect(tenderOfStore(tender, 'store-a')).toBe(tender);
  });

  it("reads another store's tender as not found", () => {
    expect(tenderOfStore(tender, 'store-b')).toBeUndefined();
  });

  it('reads nothing as not found', () => {
    expect(tenderOfStore(undefined, 'store-a')).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-01.2 a new tender gets the next number in its store', () => {
  it('titles the page with the number the server gave it, then its description', () => {
    expect(tenderCrumbLabel({ number: 12, description: 'Antibiotics' })).toBe(
      '12 Antibiotics'
    );
  });

  it('titles a tender with no description by its number alone', () => {
    expect(tenderCrumbLabel({ number: 13, description: null })).toBe('13');
    expect(tenderCrumbLabel({ number: 13, description: '' })).toBe('13');
  });
});

describe('OMS-REG-PRCM-04.1 a tender created as direct contracting has the direct-contracting sourcing type', () => {
  it('shows Direct as its sourcing type in the details row', () => {
    expect(sourcingTypeText({ sourcingType: 'DIRECT_CONTRACTING' })).toBe(
      'label.direct'
    );
    expect(sourcingTypeText({ sourcingType: 'COMPETITIVE' })).toBe(
      'label.competitive'
    );
  });

  it('shows Direct contracting as its method, whatever method is held', () => {
    expect(
      methodText({ sourcingType: 'DIRECT_CONTRACTING', method: 'RFQ' })
    ).toBe('label.direct-contracting');
  });
});

describe('OMS-REG-PRCM-05.2 a user with the "view tenders" ability can see its tenders', () => {
  it('opens the tenders on the central server to a user with the ability', () => {
    const entry = navDestinations.find(
      item => item.path === 'replenishment/procurement'
    );
    expect(entry?.permission).toBe('TENDER_QUERY');
    expect(entry?.gate).toBe('central');
  });
});

// The details row is a set of read-only labelled values, so an empty one shows
// a dash (spec/ui-standards/detail-views), unlike the tenders list's cells.
describe('S1 details row: an empty value shows a dash', () => {
  const blank = {
    reference: null,
    plannedAdvertisementDatetime: null,
    responseDeadlineDatetime: null,
    term: null,
    contractPeriodYears: null,
    contractPeriodMonths: null,
    contractPeriodDays: null,
    contractEndDate: null,
  } as const;

  it('reads a missing reference, dates and term as a dash', () => {
    expect(detailText(blank.reference)).toBe('—');
    expect(detailText(dateText(blank.plannedAdvertisementDatetime))).toBe('—');
    expect(detailText(dateText(blank.responseDeadlineDatetime))).toBe('—');
    expect(detailText(termText(blank))).toBe('—');
  });

  it('reads a value as given', () => {
    expect(detailText('REF-12')).toBe('REF-12');
  });
});
