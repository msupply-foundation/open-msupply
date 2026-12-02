import { describe, expect, it } from 'vitest';
import { localisedDate } from '@/intl';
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
  tenderFacts,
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

describe('S1 header details: the popover and the stage detail', () => {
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
  const kinds = (t: FactsTender) => tenderFacts(t, now).map(fact => fact.kind);
  const deadline = (t: FactsTender) =>
    tenderFacts(t, now).find(fact => fact.kind === 'deadline');

  it('lists only the details that have a value, in order', () => {
    expect(kinds(tender())).toEqual([]);
    expect(
      kinds(
        tender({
          method: 'RFT',
          reference: 'MOH/2027',
          plannedAdvertisementDatetime: at(-5),
          responseDeadlineDatetime: at(3),
          term: 'ONE_OFF',
        })
      )
    ).toEqual(['method', 'reference', 'advertisement', 'deadline', 'term']);
    expect(kinds(tender({ sourcingType: 'DIRECT_CONTRACTING' }))).toEqual([
      'method',
    ]);
  });

  const advertisement = (t: FactsTender) =>
    tenderFacts(t, now).find(fact => fact.kind === 'advertisement');

  it('reads "Advertised" with the day the tender went out, not the day planned', () => {
    expect(
      advertisement(
        tender({
          status: 'ADVERTISED',
          plannedAdvertisementDatetime: at(-6),
          advertisedDatetime: at(-4),
        })
      )
    ).toEqual({
      kind: 'advertisement',
      label: 'tender.details.advertised',
      value: localisedDate(at(-4)),
    });
  });

  it('reads "Advertising from" and the planned day until the tender goes out, even once that day has passed', () => {
    const confirmed = tender({
      status: 'CONFIRMED',
      plannedAdvertisementDatetime: at(-2),
    });
    const expected = {
      kind: 'advertisement',
      label: 'tender.details.advertising-from',
      value: localisedDate(at(-2)),
    };
    expect(advertisement(confirmed)).toEqual(expected);
    // Beside the status, label and value are one phrase from one key.
    expect(stageFact(confirmed, now)).toEqual({
      kind: 'advertisement',
      text: 'tender.details.advertising-from-date',
    });
  });

  it('counts down to a deadline only once the tender is advertised, and from 14 days out', () => {
    expect(
      deadline(
        tender({ status: 'ADVERTISED', responseDeadlineDatetime: at(3) })
      )
    ).toMatchObject({
      label: 'tender.details.quotes-due',
      value: 'tender.details.due-in-days',
    });
    expect(
      deadline(
        tender({
          status: 'RESPONSES_RECEIVED',
          responseDeadlineDatetime: at(1),
        })
      )?.value
    ).toBe('tender.details.due-tomorrow');
    expect(
      deadline(
        tender({ status: 'ADVERTISED', responseDeadlineDatetime: at(0) })
      )?.value
    ).toBe('tender.details.due-today');
    expect(
      deadline(
        tender({ status: 'ADVERTISED', responseDeadlineDatetime: at(15) })
      )?.value
    ).not.toMatch(/^tender\.details/);
    expect(
      deadline(tender({ status: 'CONFIRMED', responseDeadlineDatetime: at(3) }))
        ?.value
    ).not.toMatch(/^tender\.details/);
  });

  it('reads "Quotes closed" once the deadline has passed', () => {
    expect(
      deadline(
        tender({ status: 'ADVERTISED', responseDeadlineDatetime: at(-1) })
      )?.label
    ).toBe('tender.details.quotes-closed');
  });

  it('shows beside the status nothing while planning, the advertisement date once confirmed, then the deadline', () => {
    const filled: Partial<FactsTender> = {
      method: 'RFT',
      plannedAdvertisementDatetime: at(2),
      responseDeadlineDatetime: at(20),
    };
    expect(stageFact(tender({ ...filled }), now)).toBeUndefined();
    expect(
      stageFact(tender({ ...filled, status: 'CONFIRMED' }), now)?.kind
    ).toBe('advertisement');
    expect(
      stageFact(tender({ ...filled, status: 'ADVERTISED' }), now)?.kind
    ).toBe('deadline');
    expect(
      stageFact(tender({ ...filled, status: 'EVALUATION' }), now)?.kind
    ).toBe('deadline');
    expect(
      stageFact(tender({ status: 'CONFIRMED', method: 'RFT' }), now)
    ).toBeUndefined();
  });

  it('says the deadline beside the status as one phrase, due or closed', () => {
    expect(
      stageFact(
        tender({ status: 'ADVERTISED', responseDeadlineDatetime: at(20) }),
        now
      )
    ).toEqual({ kind: 'deadline', text: 'tender.details.quotes-due-datetime' });
    expect(
      stageFact(
        tender({ status: 'EVALUATION', responseDeadlineDatetime: at(-1) }),
        now
      )
    ).toEqual({ kind: 'deadline', text: 'tender.details.quotes-closed-date' });
  });

  it('treats a tender finalised before it was advertised as never asking for quotes', () => {
    const neverSent = tender({
      status: 'FINALISED',
      plannedAdvertisementDatetime: at(-20),
      responseDeadlineDatetime: at(-5),
    });
    expect(stageFact(neverSent, now)).toBeUndefined();
    expect(deadline(neverSent)?.label).toBe('tender.plan.quote-deadline');
    expect(tenderFacts(neverSent, now)[0]?.label).toBe(
      'tender.details.advertising-from'
    );

    const sent = tender({
      status: 'FINALISED',
      plannedAdvertisementDatetime: at(-20),
      advertisedDatetime: at(-20),
      responseDeadlineDatetime: at(-5),
    });
    expect(stageFact(sent, now)).toEqual({
      kind: 'deadline',
      text: 'tender.details.quotes-closed-date',
    });
    expect(tenderFacts(sent, now)[0]?.label).toBe('tender.details.advertised');
  });
});

describe('S1 header tags: what kind of tender it is', () => {
  it('tags the method and "Competitive" for a competitive tender', () => {
    expect(kindTags({ sourcingType: 'COMPETITIVE', method: 'RFT' })).toEqual([
      { kind: 'method', label: 'RFT' },
      { kind: 'sourcing', label: 'label.competitive' },
    ]);
    expect(kindTags({ sourcingType: 'COMPETITIVE', method: null })).toEqual([
      { kind: 'sourcing', label: 'label.competitive' },
    ]);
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
    ).toBe('tender.details.contract-for');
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
      reference: 'MOH/DEN/2026-05',
    });
    expect(termLine(tender({ status: 'FINALISED', reference: 'R1' }))).toEqual({
      term: '',
      reference: 'R1',
    });
    expect(termLine(tender())).toBeUndefined();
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
