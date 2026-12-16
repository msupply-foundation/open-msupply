import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { localisedDate, localisedDateTime } from '@/intl';
import { setDictionaries, setLocale } from '@/intl/intl';
import commonEn from '@/intl/locales/en/common.json';
import { navDestinations } from '@/nav/navConfig';
import {
  calendarDaysUntil,
  contractPeriodMonths,
  periodParts,
  type FactsTender,
  kindTags,
  methodText,
  sourcingTypeText,
  stageFact,
  tenderCrumbLabel,
  tenderOfStore,
  termLine,
  termTagText,
  termText,
  responseWording,
} from './tenderDetails';

// The header's details read as the tenders list's columns do. The wording
// comes from the catalogue (a test without one reads the key), so these pin
// which branch each case takes.

describe('S1 header details: method', () => {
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

describe('S1 header details: term, as the tenders list shows it', () => {
  const none = {
    contractPeriodYears: null,
    contractPeriodMonths: null,
    contractEndDate: null,
  };

  it('reads "One-off purchase" for a one-off term', () => {
    expect(termText({ ...none, term: 'ONE_OFF' })).toBe(
      'label.one-off-purchase'
    );
  });

  it('reads the period in months as years and months, leaving out a zero part', () => {
    expect(periodParts(24)).toEqual([{ unit: 'years', count: 2 }]);
    expect(periodParts(18)).toEqual([
      { unit: 'years', count: 1 },
      { unit: 'months', count: 6 },
    ]);
    expect(periodParts(8)).toEqual([{ unit: 'months', count: 8 }]);
  });

  it('counts years as 12 months each, leaving out days', () => {
    const period = (years: number | null, months: number | null) =>
      contractPeriodMonths({
        contractPeriodYears: years,
        contractPeriodMonths: months,
      });
    expect(period(null, 30)).toBe(30);
    expect(period(1, 36)).toBe(48);
    expect(period(2, 0)).toBe(24);
    expect(period(null, null)).toBeUndefined();
    expect(period(0, 0)).toBeUndefined();
  });

  it('reads the period for a contract period', () => {
    expect(
      termText({ ...none, term: 'CONTRACT_PERIOD', contractPeriodMonths: 24 })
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

  it('reads "No term" for No term', () => {
    expect(termText({ ...none, term: 'NO_TERM' })).toBe(
      'tender.plan.term-none'
    );
  });

  it('is empty with no term chosen, or an end-date term with no date', () => {
    expect(termText({ ...none, term: null })).toBe('');
    expect(termText({ ...none, term: 'CONTRACT_END_DATE' })).toBe('');
  });
});

describe('S1 header details: days to the deadline', () => {
  it('counts calendar days, so a deadline late on the 31st is 3 days from the 28th', () => {
    const now = new Date(2026, 9, 28, 16, 0);
    expect(calendarDaysUntil(new Date(2026, 9, 31, 9, 0), now)).toBe(3);
    expect(calendarDaysUntil(new Date(2026, 9, 28, 23, 0), now)).toBe(0);
    expect(calendarDaysUntil(new Date(2026, 9, 29, 1, 0), now)).toBe(1);
  });
});

describe('S1 header details: the stage detail beside the status', () => {
  // Read in English, so the countdown and each phrase show.
  beforeAll(() => {
    setDictionaries({ en: commonEn });
    setLocale('en');
  });
  afterAll(() => setDictionaries({}));

  const now = new Date(2026, 9, 28, 12, 0);
  const at = (days: number) =>
    new Date(2026, 9, 28 + days, 14, 0).toISOString();
  const tender = (over: Partial<FactsTender> = {}): FactsTender => ({
    status: 'PLANNING',
    sourcingType: 'COMPETITIVE',
    method: null,
    reference: null,
    plannedAdvertisementDatetime: null,
    advertisedDatetime: null,
    responseDeadlineDatetime: null,
    term: null,
    contractPeriodYears: null,
    contractPeriodMonths: null,
    contractEndDate: null,
    ...over,
  });
  const text = (t: FactsTender) => stageFact(t, now);

  it('reads "Advertising from" and the planned day while Confirmed, even once that day has passed', () => {
    expect(
      text(
        tender({ status: 'CONFIRMED', plannedAdvertisementDatetime: at(-2) })
      )
    ).toBe(`Advertising from ${localisedDate(at(-2))}`);
  });

  it('counts down to a deadline only once the tender is advertised, and from 14 days out', () => {
    const due = (days: number) => localisedDateTime(at(days));
    expect(
      text(tender({ status: 'ADVERTISED', responseDeadlineDatetime: at(3) }))
    ).toBe(`Quotes due ${due(3)} (in 3 days)`);
    expect(
      text(
        tender({
          status: 'RESPONSES_RECEIVED',
          responseDeadlineDatetime: at(1),
        })
      )
    ).toBe(`Quotes due ${due(1)} (tomorrow)`);
    expect(
      text(tender({ status: 'ADVERTISED', responseDeadlineDatetime: at(0) }))
    ).toBe(`Quotes due ${due(0)} (today)`);
    expect(
      text(tender({ status: 'ADVERTISED', responseDeadlineDatetime: at(15) }))
    ).toBe(`Quotes due ${due(15)}`);
  });

  it('reads "Quotes closed" once the deadline has passed', () => {
    expect(
      text(tender({ status: 'EVALUATION', responseDeadlineDatetime: at(-1) }))
    ).toBe(`Quotes closed ${localisedDate(at(-1))}`);
  });

  it('shows beside the status nothing while planning, the advertisement date once confirmed, then the deadline', () => {
    const filled: Partial<FactsTender> = {
      method: 'RFT',
      plannedAdvertisementDatetime: at(2),
      responseDeadlineDatetime: at(20),
    };
    expect(text(tender({ ...filled }))).toBeUndefined();
    expect(text(tender({ ...filled, status: 'CONFIRMED' }))).toBe(
      `Advertising from ${localisedDate(at(2))}`
    );
    expect(text(tender({ ...filled, status: 'ADVERTISED' }))).toBe(
      `Quotes due ${localisedDateTime(at(20))}`
    );
    expect(text(tender({ ...filled, status: 'EVALUATION' }))).toBe(
      `Quotes due ${localisedDateTime(at(20))}`
    );
    expect(
      text(tender({ status: 'CONFIRMED', method: 'RFT' }))
    ).toBeUndefined();
  });

  it('treats a tender finalised before it was advertised as never asking for quotes', () => {
    const neverSent = tender({
      status: 'FINALISED',
      plannedAdvertisementDatetime: at(-20),
      responseDeadlineDatetime: at(-5),
    });
    expect(text(neverSent)).toBeUndefined();

    const sent = tender({
      status: 'FINALISED',
      plannedAdvertisementDatetime: at(-20),
      advertisedDatetime: at(-20),
      responseDeadlineDatetime: at(-5),
    });
    expect(text(sent)).toBe(`Quotes closed ${localisedDate(at(-5))}`);
  });
});

describe('S1 header tags: what kind of tender it is', () => {
  it('tags the method alone for a competitive tender, as RFQ and RFT already mean competitive', () => {
    expect(kindTags({ sourcingType: 'COMPETITIVE', method: 'RFT' })).toEqual([
      { kind: 'method', label: 'RFT' },
    ]);
    expect(kindTags({ sourcingType: 'COMPETITIVE', method: null })).toEqual([]);
  });

  it('tags "Direct contracting" alone for a direct-contracting tender', () => {
    expect(
      kindTags({ sourcingType: 'DIRECT_CONTRACTING', method: 'RFQ' })
    ).toEqual([{ kind: 'method', label: 'label.direct-contracting' }]);
  });
});

describe('S1 header: the term line under the title', () => {
  const tender = (over: Partial<FactsTender> = {}): FactsTender => ({
    status: 'CONFIRMED',
    sourcingType: 'COMPETITIVE',
    method: 'RFT',
    reference: null,
    plannedAdvertisementDatetime: null,
    advertisedDatetime: null,
    responseDeadlineDatetime: null,
    term: null,
    contractPeriodYears: null,
    contractPeriodMonths: null,
    contractEndDate: null,
    ...over,
  });

  it('words the term to stand without a label', () => {
    expect(termTagText(tender({ term: 'ONE_OFF' }))).toBe(
      'label.one-off-purchase'
    );
    expect(
      termTagText(tender({ term: 'CONTRACT_PERIOD', contractPeriodMonths: 36 }))
    ).toBe('tender.details.n-year-contract');
    expect(
      termTagText(tender({ term: 'CONTRACT_PERIOD', contractPeriodMonths: 18 }))
    ).toBe('tender.details.n-month-contract');
    expect(
      termTagText(
        tender({ term: 'CONTRACT_END_DATE', contractEndDate: '2027-12-31' })
      )
    ).toBe('tender.details.contract-until');
    expect(termTagText(tender({ term: 'CONTRACT_PERIOD' }))).toBe('');
    expect(termTagText(tender({ term: 'CONTRACT_END_DATE' }))).toBe('');
    expect(termTagText(tender({ term: 'NO_TERM' }))).toBe('');
  });

  it('shows the term and our reference from Confirmed on, each only when it has a value', () => {
    expect(
      termLine(tender({ term: 'ONE_OFF', reference: 'MOH/DEN/2026-05' }))
    ).toEqual({
      term: 'label.one-off-purchase',
      advertised: '',
      reference: 'MOH/DEN/2026-05',
    });
    expect(termLine(tender({ status: 'FINALISED', reference: 'R1' }))).toEqual({
      term: '',
      advertised: '',
      reference: 'R1',
    });
    expect(termLine(tender())).toBeUndefined();
  });

  describe('the advertised date, read in English', () => {
    beforeAll(() => {
      setDictionaries({ en: commonEn });
      setLocale('en');
    });
    afterAll(() => setDictionaries({}));

    it('OMS-REG-PRCM-10.25 shows the day the tender was advertised once it is out, between the term and our reference', () => {
      const advertisedDatetime = '2026-11-17T09:00:00Z';
      for (const status of [
        'ADVERTISED',
        'RESPONSES_RECEIVED',
        'EVALUATION',
        'NEGOTIATION_AND_AWARD',
        'FINALISED',
      ] as const)
        expect(
          termLine(
            tender({
              status,
              term: 'ONE_OFF',
              reference: 'R1',
              plannedAdvertisementDatetime: '2026-11-10T09:00:00Z',
              advertisedDatetime,
            })
          ),
          status
        ).toEqual({
          term: 'One-off purchase',
          advertised: `Advertised ${localisedDate(advertisedDatetime)}`,
          reference: 'R1',
        });
      // The date alone makes the line.
      expect(
        termLine(tender({ status: 'ADVERTISED', advertisedDatetime }))
      ).toEqual({
        term: '',
        advertised: `Advertised ${localisedDate(advertisedDatetime)}`,
        reference: '',
      });
    });

    it('OMS-REG-PRCM-10.25 shows no advertised date before the tender goes out', () => {
      // While Confirmed the planned date is the stage detail beside the status.
      expect(
        termLine(
          tender({
            status: 'CONFIRMED',
            plannedAdvertisementDatetime: '2026-11-17T09:00:00Z',
          })
        )
      ).toBeUndefined();
      // Finalised without ever being advertised.
      expect(
        termLine(
          tender({
            status: 'FINALISED',
            plannedAdvertisementDatetime: '2026-11-17T09:00:00Z',
          })
        )
      ).toBeUndefined();
    });
  });

  it('shows no term line while planning', () => {
    expect(
      termLine(tender({ status: 'PLANNING', term: 'ONE_OFF', reference: 'R1' }))
    ).toBeUndefined();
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

describe('OMS-REG-PRCM-10.28 the page title reads the number, a middle dot, then the description', () => {
  beforeAll(() => {
    setDictionaries({ en: commonEn });
    setLocale('en');
  });
  afterAll(() => setDictionaries({}));

  it('titles the page with the number the server gave it, a middle dot, then its description', () => {
    expect(tenderCrumbLabel({ number: 12, description: 'Antibiotics' })).toBe(
      '12 · Antibiotics'
    );
  });

  it('titles a tender with no description by its number and "Untitled tender"', () => {
    expect(tenderCrumbLabel({ number: 13, description: null })).toBe(
      '13 · Untitled tender'
    );
    expect(tenderCrumbLabel({ number: 13, description: '' })).toBe(
      '13 · Untitled tender'
    );
  });
});

describe('OMS-REG-PRCM-04.1 a tender created as direct contracting has the direct-contracting sourcing type', () => {
  it('shows Direct as its sourcing type in the tenders list', () => {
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

  it('tags the header "Direct contracting" alone', () => {
    expect(
      kindTags({ sourcingType: 'DIRECT_CONTRACTING', method: 'RFQ' })
    ).toEqual([{ kind: 'method', label: 'label.direct-contracting' }]);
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

describe("the word for a supplier's response", () => {
  it('is a bid on a competitive RFT, and a quote otherwise', () => {
    expect(
      responseWording({ sourcingType: 'COMPETITIVE', method: 'RFT' })
    ).toBe('bid');
    expect(
      responseWording({ sourcingType: 'COMPETITIVE', method: 'RFQ' })
    ).toBeUndefined();
    expect(
      responseWording({ sourcingType: 'DIRECT_CONTRACTING', method: null })
    ).toBeUndefined();
  });
});
