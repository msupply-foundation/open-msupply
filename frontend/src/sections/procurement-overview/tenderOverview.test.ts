import { describe, expect, it } from 'vitest';
import { setDictionaries, setLocale } from '@/intl/intl';
import commonEn from '@/intl/locales/en/common.json';
import {
  TENDER_ATTENTIONS,
  browserTimezoneOffsetHours,
  canDeleteSelection,
  isTenderDeletable,
  summariseBatch,
  tenderExportHeaders,
  tenderExportRows,
  tenderExportVariables,
  tenderListVariables,
  type TenderListState,
} from './tenderOverview';
import {
  TENDER_STATUSES,
  tenderStatusLabel,
} from '../procurement/frame/tenderStatus';
import {
  methodText as tenderMethodLabel,
  sourcingTypeText as tenderSourcingLabel,
  termText as tenderTermLabel,
} from '../procurement/frame/tenderDetails';
import type { TenderRowFragment } from './list/tenders.generated';

setDictionaries({ en: commonEn });
setLocale('en');

const row = (over: Partial<TenderRowFragment> = {}): TenderRowFragment => ({
  id: 't-1',
  number: 7,
  status: 'PLANNING',
  description: 'Dental products',
  method: 'RFQ',
  sourcingType: 'COMPETITIVE',
  reference: 'REF-1',
  createdDatetime: '2026-09-01T09:00:00.000Z',
  advertisedDatetime: null,
  responseDeadlineDatetime: null,
  term: 'ONE_OFF',
  contractPeriodYears: null,
  contractPeriodMonths: null,
  contractPeriodDays: null,
  contractEndDate: null,
  everConfirmed: false,
  ...over,
});

const state = (over: Partial<TenderListState> = {}): TenderListState => ({
  filter: {},
  sort: [{ key: 'number', desc: true }],
  offset: 0,
  first: 20,
  ...over,
});

describe('OMS-REG-PRCM-OVW-01.4/.5/.6/.7/.10/.19 — filters reach the query', () => {
  it('sends text, any-of statuses, and both date ranges as the generated filter shape', () => {
    const filter = {
      descriptionOrReference: { like: 'dental' },
      status: { equalAny: ['PLANNING', 'FINALISED'] as const },
      createdDatetime: {
        afterOrEqualTo: '2026-09-01T00:00:00.000Z',
        beforeOrEqualTo: '2026-09-30T23:59:59.999Z',
      },
      advertisedDatetime: { afterOrEqualTo: '2026-08-01T00:00:00.000Z' },
    };
    const vars = tenderListVariables(
      's1',
      state({
        filter: {
          ...filter,
          status: { equalAny: [...filter.status.equalAny] },
        },
      }),
      12
    );
    expect(vars.filter).toEqual({
      ...filter,
      status: { equalAny: ['PLANNING', 'FINALISED'] },
    });
    expect(vars.page).toEqual({ first: 20, offset: 0 });
    expect(vars.storeId).toBe('s1');
  });

  it('drops filters held present-but-empty so only live ones are sent', () => {
    const vars = tenderListVariables(
      's1',
      state({ filter: { descriptionOrReference: null, attention: null } }),
      0
    );
    expect(vars.filter).toEqual({});
  });

  it('passes the browser timezone offset in hours', () => {
    expect(tenderListVariables('s1', state(), 13).timezoneOffset).toBe(13);
    expect(browserTimezoneOffsetHours(new Date())).toBe(
      Math.round(-new Date().getTimezoneOffset() / 60) || 0
    );
  });
});

describe('OMS-REG-PRCM-OVW-01.8/.9 — attention filter', () => {
  it('offers the two values and sends the chosen one', () => {
    expect(TENDER_ATTENTIONS).toEqual([
      'APPROACHING_EXPIRY',
      'DUE_FOR_FINALISING',
    ]);
    for (const attention of TENDER_ATTENTIONS) {
      expect(
        tenderListVariables('s1', state({ filter: { attention } }), 0).filter
      ).toEqual({ attention });
    }
  });
});

describe('OMS-REG-PRCM-OVW-01.11–.15 — order', () => {
  it('opens newest number first', () => {
    expect(state().sort).toEqual([{ key: 'number', desc: true }]);
  });

  it.each([
    'number',
    'status',
    'description',
    'createdDatetime',
    'responseDeadlineDatetime',
  ] as const)('sorts by %s as the server sort key', key => {
    const vars = tenderListVariables(
      's1',
      state({ sort: [{ key, desc: false }] }),
      0
    );
    expect(vars.sort).toEqual([{ key, desc: false }]);
  });

  it('OMS-REG-PRCM-OVW-01.12 — offers the statuses in lifecycle order', () => {
    expect(TENDER_STATUSES).toEqual([
      'PLANNING',
      'CONFIRMED',
      'ADVERTISED',
      'RESPONSES_RECEIVED',
      'EVALUATION',
      'NEGOTIATION_AND_AWARD',
      'FINALISED',
    ]);
    expect(TENDER_STATUSES.map(tenderStatusLabel)).toEqual([
      'Planning',
      'Confirmed',
      'Advertised',
      'Responses received',
      'Evaluation',
      'Negotiation & award',
      'Finalised',
    ]);
  });
});

describe('OMS-REG-PRCM-OVW-01 — row text', () => {
  it('Method reads RFQ, RFT or Direct contracting', () => {
    expect(tenderMethodLabel(row({ method: 'RFQ' }))).toBe('RFQ');
    expect(tenderMethodLabel(row({ method: 'RFT' }))).toBe('RFT');
    expect(
      tenderMethodLabel(
        row({ sourcingType: 'DIRECT_CONTRACTING', method: null })
      )
    ).toBe('Direct contracting');
    expect(tenderMethodLabel(row({ method: null }))).toBe('');
  });

  it('Sourcing reads Competitive or Direct', () => {
    expect(tenderSourcingLabel({ sourcingType: 'COMPETITIVE' })).toBe(
      'Competitive'
    );
    expect(tenderSourcingLabel({ sourcingType: 'DIRECT_CONTRACTING' })).toBe(
      'Direct'
    );
  });

  it('Term reads one-off, the period as years and months, or Until the end date', () => {
    expect(tenderTermLabel(row({ term: 'ONE_OFF' }))).toBe('One-off purchase');
    expect(
      tenderTermLabel(
        row({ term: 'CONTRACT_PERIOD', contractPeriodMonths: 24 })
      )
    ).toBe('2 years');
    expect(
      tenderTermLabel(
        row({ term: 'CONTRACT_PERIOD', contractPeriodMonths: 18 })
      )
    ).toBe('1 year 6 months');
    expect(
      tenderTermLabel(row({ term: 'CONTRACT_PERIOD', contractPeriodMonths: 8 }))
    ).toBe('8 months');
    // A period saved before it was entered in months only: years count as 12
    // months each, and days are left out.
    expect(
      tenderTermLabel(
        row({
          term: 'CONTRACT_PERIOD',
          contractPeriodYears: 1,
          contractPeriodMonths: 36,
          contractPeriodDays: 10,
        })
      )
    ).toBe('4 years');
    expect(
      tenderTermLabel(
        row({ term: 'CONTRACT_END_DATE', contractEndDate: '2027-03-31' })
      )
    ).toMatch(/^Until .*2027/);
    expect(tenderTermLabel(row({ term: null }))).toBe('');
    expect(tenderTermLabel(row({ term: 'CONTRACT_END_DATE' }))).toBe('');
  });
});

describe('OMS-REG-PRCM-OVW-01.16/.17/.18 — export', () => {
  it('.17 holds every column in the default order, whatever the list shows', () => {
    expect(tenderExportHeaders()).toEqual([
      'Number',
      'Status',
      'Description',
      'Method',
      'Sourcing',
      'Our reference',
      'Created',
      'Advertisement date',
      'Response deadline',
      'Term',
    ]);
    const [cells] = tenderExportRows([row()]);
    expect(cells).toHaveLength(10);
    expect(cells.slice(0, 6)).toEqual([
      7,
      'Planning',
      'Dental products',
      'RFQ',
      'Competitive',
      'REF-1',
    ]);
    expect(cells[9]).toBe('One-off purchase');
  });

  it('.16 fetches with the list filter and order but no page, so every page is exported', () => {
    const vars = tenderExportVariables(
      's1',
      state({
        filter: {
          status: { equalAny: ['EVALUATION'] },
          advertisedDatetime: null,
        },
      }),
      2
    );
    expect(vars).not.toHaveProperty('page');
    expect(vars.filter).toEqual({ status: { equalAny: ['EVALUATION'] } });
    expect(vars.sort).toEqual([{ key: 'number', desc: true }]);
  });
});

describe('OMS-REG-PRCM-OVW-04.13 — delete availability', () => {
  it('only a Planning tender never confirmed is deletable', () => {
    for (const status of TENDER_STATUSES) {
      expect(isTenderDeletable({ status, everConfirmed: false })).toBe(
        status === 'PLANNING'
      );
    }
  });

  it('a tender returned to Planning has been confirmed, so is not deletable', () => {
    expect(isTenderDeletable({ status: 'PLANNING', everConfirmed: true })).toBe(
      false
    );
  });

  it('is closed while any selected tender is not deletable, and with no selection', () => {
    expect(canDeleteSelection([])).toBe(false);
    expect(canDeleteSelection([{ deletable: true }, { deletable: true }])).toBe(
      true
    );
    expect(
      canDeleteSelection([{ deletable: true }, { deletable: false }])
    ).toBe(false);
  });
});

describe('OMS-REG-PRCM-OVW-03.18 / -04.12 — batch results', () => {
  it('counts each tender on its own and names the refused ones', () => {
    const summary = summariseBatch(
      [
        { id: 'a', response: { __typename: 'DeleteResponse' } },
        {
          id: 'b',
          response: {
            __typename: 'DeleteTenderError',
            error: { description: 'has been confirmed' },
          },
        },
      ],
      'DeleteTenderError'
    );
    expect(summary).toEqual({
      doneCount: 1,
      refused: [{ id: 'b', description: 'has been confirmed' }],
    });
  });
});
