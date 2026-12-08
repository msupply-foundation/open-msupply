import { describe, expect, it } from 'vitest';
import commonEn from '@/intl/locales/en/common.json';
import type { GraphqlResult } from '@/api/graphql';
import {
  downloadHint,
  downloadLocked,
  downloadNotice,
  downloadOutcome,
  lostDownloadLanded,
  notLoadedLines,
  notLoadedText,
  showsDownloadAction,
} from './hsh';
import type { TenderStatus } from './invitedSuppliers';
import { canLoadQuotes, loadRefusal, quotesFromHsh } from './loadQuotes';
import { showsDeleteQuote } from './quoteDetails';
import { hshSupplierLine } from './supplierDetails';
import type { DownloadTenderQuotesFromHshResult } from './tenderHsh.generated';

/** A notice as it reads: its headline, then what follows. */
const noticeText = (notice: { headline: string; detail?: string }) =>
  [notice.headline, notice.detail].filter(Boolean).join(' ');
import { documentRows } from '../procurement/documents/tenderDocuments';
import type { PageNotice } from '../procurement/frame/TenderPageContext';

// Downloading bids from Health Supply Hub (spec/procurement/hsh rules
// § downloading quotes, § what HSH locks; ui-surface H2), as the tenders
// prototype has it: one click, a notice saying what came and what didn't,
// and Evaluate once bids have arrived. In these tests `t()` answers with the
// key, so a text is checked by the key it reads.

const catalogue: Record<string, string> = commonEn;

type Node = Extract<
  DownloadTenderQuotesFromHshResult['downloadTenderQuotesFromHsh'],
  { __typename: 'TenderHshDownloadNode' }
>;

const node = (extra: Partial<Node> = {}): Node => ({
  __typename: 'TenderHshDownloadNode',
  submittedSupplierCount: 2,
  supplierCount: 2,
  quoteCount: 8,
  documentCount: 0,
  addedSuppliers: [],
  notLoaded: [],
  tender: { id: 'tender', status: 'RESPONSES_RECEIVED' },
  ...extra,
});

const success = (
  response: DownloadTenderQuotesFromHshResult['downloadTenderQuotesFromHsh']
): GraphqlResult<DownloadTenderQuotesFromHshResult> =>
  ({
    kind: 'success',
    data: { downloadTenderQuotesFromHsh: response },
  }) as GraphqlResult<DownloadTenderQuotesFromHshResult>;

const refusal = (
  error: Record<string, unknown>
): GraphqlResult<DownloadTenderQuotesFromHshResult> =>
  success({
    __typename: 'DownloadTenderQuotesFromHshError',
    error,
  } as unknown as DownloadTenderQuotesFromHshResult['downloadTenderQuotesFromHsh']);

const notLoaded = (
  extra: Partial<Node['notLoaded'][number]>
): Node['notLoaded'][number] => ({
  reason: 'UNLINKED_ORGANISATION',
  hshName: null,
  hshCode: null,
  supplier: null,
  suppliers: [],
  currency: null,
  quoteCount: null,
  fileName: null,
  ...extra,
});

describe('Download bids is offered once the tender is published on HSH, until finalised', () => {
  const abilities = { mutate: true, viewQuotes: true };
  it.each<[TenderStatus, boolean]>([
    ['PLANNING', false],
    ['CONFIRMED', false],
    ['ADVERTISED', true],
    ['RESPONSES_RECEIVED', true],
    ['EVALUATION', true],
    ['NEGOTIATION_AND_AWARD', true],
    ['FINALISED', false],
  ])('at %s: %s', (status, shown) => {
    expect(showsDownloadAction(status, 'HSH', true, abilities)).toBe(shown);
  });

  it('needs the HSH route, an upload, and both abilities', () => {
    expect(showsDownloadAction('ADVERTISED', 'OTHER', true, abilities)).toBe(
      false
    );
    expect(showsDownloadAction('ADVERTISED', 'HSH', false, abilities)).toBe(
      false
    );
    expect(
      showsDownloadAction('ADVERTISED', 'HSH', true, {
        mutate: true,
        viewQuotes: false,
      })
    ).toBe(false);
    expect(
      showsDownloadAction('ADVERTISED', 'HSH', true, {
        mutate: false,
        viewQuotes: true,
      })
    ).toBe(false);
  });
});

describe('OMS-REG-PRCM-HSH-06.13 downloading before HSH has closed the tender is refused, saying when quotes close', () => {
  it('greys out Download bids on an advertised tender until the deadline, saying when', () => {
    expect(downloadLocked('ADVERTISED', 'waiting')).toBe(true);
    expect(downloadHint(true, '2026-12-20T03:00:00Z')).toBe(
      'tender.sourcing.download-after-deadline'
    );
    expect(downloadLocked('ADVERTISED', 'ready')).toBe(false);
    expect(downloadHint(false, '2026-12-20T03:00:00Z')).toBeUndefined();
  });

  it('is open from Responses Received: downloading again loads what is new', () => {
    expect(downloadLocked('RESPONSES_RECEIVED', 'waiting')).toBe(false);
  });

  it('shows the server refusal with when HSH closes quotes', () => {
    expect(
      downloadOutcome(
        refusal({
          __typename: 'HshQuotesNotClosed',
          description: 'not closed',
          state: 'OPEN',
          closingDatetime: '2026-12-20T03:00:00Z',
        })
      )
    ).toEqual({
      kind: 'refused',
      message: 'tender.sourcing.download-after-deadline',
    });
  });
});

describe('OMS-REG-PRCM-HSH-06.16 a Governance tender whose quotes are not released is refused, saying so', () => {
  it('says a governance user must release them', () => {
    expect(
      downloadOutcome(
        refusal({ __typename: 'HshQuotesNotReleased', description: 'x' })
      )
    ).toEqual({
      kind: 'refused',
      message: 'tender.sourcing.hsh-download-not-released',
    });
    expect(catalogue['tender.sourcing.hsh-download-not-released_bid']).toBe(
      'A governance user must release the bids on Health Supply Hub before they can be downloaded.'
    );
  });

  // OMS-REG-PRCM-HSH-06.23
  it("says in the user's language that a tender in Planning can't download", () => {
    expect(
      downloadOutcome(
        refusal({
          __typename: 'DownloadTenderInPlanning',
          description: 'in planning',
        })
      )
    ).toEqual({
      kind: 'refused',
      message: 'tender.sourcing.hsh-download-in-planning',
    });
    expect(catalogue['tender.sourcing.hsh-download-in-planning_bid']).toBe(
      "The tender is in Planning, so its bids can't be downloaded from Health Supply Hub."
    );
  });
});

describe("hsh ui-surface H4: a refused download is said in the user's language, with the words behind it as detail", () => {
  it("says HSH can't be reached in the user's language, with HSH's own words as the detail", () => {
    expect(
      downloadOutcome(
        refusal({
          __typename: 'HshDownloadFailed',
          kind: 'CANNOT_REACH',
          description: "Health Supply Hub can't be reached",
          hshDescription: 'connection refused',
        })
      )
    ).toEqual({
      kind: 'refused',
      message: 'error.hsh-unreachable',
      detail: 'connection refused',
    });
  });

  it("says HSH refused the download in the user's language, with HSH's own words as the detail", () => {
    expect(
      downloadOutcome(
        refusal({
          __typename: 'HshDownloadFailed',
          kind: 'REJECTED',
          description: 'Health Supply Hub refused the download',
          hshDescription: 'Bad user input: NotAuthorised',
        })
      )
    ).toEqual({
      kind: 'refused',
      message: 'error.hsh-rejected',
      detail: 'Bad user input: NotAuthorised',
    });
  });

  it.each([
    ['HshTenderNotFound', 'tender.sourcing.hsh-tender-not-found'],
    ['HshNotConnected', 'tender.sourcing.upload-blocked-not-connected'],
    ['TenderNotUploadedToHsh', 'tender.sourcing.hsh-not-uploaded'],
    ['TenderIsFinalised', 'messages.tender-finalised-notice'],
    ['RecordNotFound', 'messages.record-not-found'],
    ['RecordBelongsToAnotherStore', 'tender.items.refusal-another-store'],
  ])("says %s in the user's language, with no detail", (typename, key) => {
    expect(
      downloadOutcome(refusal({ __typename: typename, description: 'English' }))
    ).toEqual({ kind: 'refused', message: key });
    expect(catalogue[key]).toBeTruthy();
  });

  it("says a server error went wrong, with the server's words as the detail", () => {
    expect(
      downloadOutcome({
        kind: 'graphqlError',
        message: 'internal',
        errors: [
          { message: "The server's folder for attachments couldn't be used" },
        ],
      } as GraphqlResult<DownloadTenderQuotesFromHshResult>)
    ).toEqual({
      kind: 'refused',
      message: 'error.something-wrong',
      detail: "The server's folder for attachments couldn't be used",
    });
  });
});

describe('OMS-REG-PRCM-HSH-04.4 a download that loads bids says how many, and opens Evaluate', () => {
  it('counts the bids and suppliers, as the prototype words it, at the status the tender moved to', () => {
    const outcome = downloadOutcome(success(node()));
    expect(outcome.kind).toBe('downloaded');
    if (outcome.kind !== 'downloaded') return;
    expect(outcome.openEvaluate).toBe(true);
    expect(noticeText(outcome.notice)).toBe('tender.sourcing.hsh-downloaded');
    expect(outcome.notice.atStatus).toBe('RESPONSES_RECEIVED');
    expect(outcome.notice.severity).toBe('success');
    expect(catalogue['tender.sourcing.hsh-downloaded_bid_other']).toBe(
      'Downloaded {{count}} bids from {{suppliers}}.'
    );
  });
});

describe('OMS-REG-PRCM-HSH-06.9 a supplier that bid without an invitation is added, and the notice names it', () => {
  it('names who was added to Source, without saying they bid uninvited', () => {
    const notice = downloadNotice(
      node({ addedSuppliers: ['Pacific Pharma Supplies'] })
    );
    expect(noticeText(notice)).toBe(
      'tender.sourcing.hsh-downloaded tender.sourcing.hsh-added-to-source'
    );
    // Suppliers are invited on Health Supply Hub, so "without an invitation"
    // read as if something had gone wrong (#3010).
    expect(catalogue['tender.sourcing.hsh-added-to-source_one']).toBe(
      '{{names}} was added to Source.'
    );
    expect(catalogue['tender.sourcing.hsh-added-to-source_other']).toBe(
      '{{names}} were added to Source.'
    );
  });
});

describe('OMS-REG-PRCM-HSH-04.5 a download that finds no submitted bids leaves the tender Advertised, and says so', () => {
  it('says no one submitted, and that the tender can be finalised, staying on Source', () => {
    const outcome = downloadOutcome(
      success(
        node({
          submittedSupplierCount: 0,
          supplierCount: 0,
          quoteCount: 0,
          tender: { id: 'tender', status: 'ADVERTISED' },
        })
      )
    );
    expect(outcome.kind === 'downloaded' && outcome.openEvaluate).toBe(false);
    expect(outcome.kind === 'downloaded' && noticeText(outcome.notice)).toBe(
      'tender.sourcing.hsh-none-submitted'
    );
    expect(outcome.kind === 'downloaded' && outcome.notice.atStatus).toBe(
      'ADVERTISED'
    );
  });
});

describe('OMS-REG-PRCM-HSH-06.14 downloading again loads only what is new, and says when nothing is', () => {
  it('says no bids were loaded, not "nothing new", when bids were submitted but none could load', () => {
    // The only bidder is unlinked: bids came in, none loaded
    const unlinked = downloadNotice(
      node({
        submittedSupplierCount: 1,
        supplierCount: 0,
        quoteCount: 0,
        notLoaded: [notLoaded({ hshName: 'Reef Health', hshCode: 'REEF' })],
      })
    );
    expect(noticeText(unlinked)).toBe('tender.sourcing.hsh-none-loaded');
    expect(unlinked.severity).toBe('warning');
    expect(unlinked.lines).toEqual(['tender.sourcing.hsh-not-linked']);

    // A supplier was added, but its bids are all in a missing currency
    const added = downloadNotice(
      node({
        submittedSupplierCount: 1,
        supplierCount: 0,
        quoteCount: 0,
        addedSuppliers: ['Island'],
        notLoaded: [
          notLoaded({
            reason: 'CURRENCY_MISSING',
            currency: 'AUD',
            supplier: 'Island',
            quoteCount: 4,
          }),
        ],
      })
    );
    expect(noticeText(added)).toBe(
      'tender.sourcing.hsh-none-loaded tender.sourcing.hsh-added-to-source'
    );
  });

  it('says nothing was new', () => {
    const notice = downloadNotice(node({ supplierCount: 0, quoteCount: 0 }));
    expect(noticeText(notice)).toBe('tender.sourcing.hsh-nothing-new');
  });

  it('leads with who was added, not "nothing new", when only a supplier came', () => {
    const notice = downloadNotice(
      node({ supplierCount: 0, quoteCount: 0, addedSuppliers: ['Island'] })
    );
    expect(noticeText(notice)).toBe('tender.sourcing.hsh-added-to-source');
  });
});

describe('OMS-REG-PRCM-HSH-06.27 a download that gets no answer reads the tender again, and opens Evaluate if it finished', () => {
  it('has no answer to show when the reply is lost, so the tab reads the tender again', () => {
    expect(downloadOutcome({ kind: 'unexpectedError' }).kind).toBe('none');
    expect(downloadOutcome({ kind: 'aborted' }).kind).toBe('none');
  });

  it('opens Evaluate when the tender read again has moved from Advertised to Responses Received', () => {
    expect(lostDownloadLanded('ADVERTISED', 'RESPONSES_RECEIVED')).toBe(true);
  });

  it('stays on Source when the tender read again has not moved', () => {
    expect(lostDownloadLanded('ADVERTISED', 'ADVERTISED')).toBe(false);
    // Downloading during Evaluation keeps the status, so a move can't tell
    expect(lostDownloadLanded('EVALUATION', 'EVALUATION')).toBe(false);
  });

  it('stays on Source when the tender moved some other way', () => {
    expect(lostDownloadLanded('ADVERTISED', 'FINALISED')).toBe(false);
    expect(lostDownloadLanded(undefined, 'RESPONSES_RECEIVED')).toBe(false);
  });
});

describe("OMS-REG-PRCM-HSH-06.7, .8, .10, .18 the notice lists what wasn't loaded, as a warning", () => {
  it('lists each thing under the counts', () => {
    const notice = downloadNotice(
      node({
        notLoaded: [
          notLoaded({ hshName: 'Reef Health', hshCode: 'REEF' }),
          notLoaded({ reason: 'SUPPLIER_NOT_VISIBLE', supplier: 'Hidden' }),
          notLoaded({
            reason: 'CURRENCY_MISSING',
            supplier: 'Island',
            currency: 'AUD',
            quoteCount: 4,
          }),
          notLoaded({
            reason: 'MANUFACTURER_NOT_LISTED',
            supplier: 'Island',
            quoteCount: 1,
          }),
          notLoaded({
            reason: 'SEVERAL_SUPPLIERS_LINKED',
            hshName: 'Twice',
            suppliers: ['A', 'B'],
          }),
        ],
      })
    );
    expect(notice.severity).toBe('warning');
    expect(notice.lines).toEqual([
      'tender.sourcing.hsh-not-linked',
      'tender.sourcing.hsh-not-visible',
      'tender.sourcing.hsh-currency-missing',
      'tender.sourcing.hsh-manufacturer-not-listed',
      'tender.sourcing.hsh-linked-twice',
    ]);
  });

  // OMS-REG-PRCM-HSH-06.20, .21, .22: what the download held back, or an
  // attachment HSH didn't give, each with its supplier.
  it('lists an attachment it couldn’t load, and lines it couldn’t use or place', () => {
    const notice = downloadNotice(
      node({
        notLoaded: [
          notLoaded({
            reason: 'TENDER_LINE_NOT_FOUND',
            supplier: 'Pacific',
            quoteCount: 1,
          }),
          notLoaded({
            reason: 'FIGURES_NOT_USABLE',
            supplier: 'Pacific',
            quoteCount: 2,
          }),
          notLoaded({
            reason: 'ATTACHMENT_NOT_LOADED',
            supplier: 'Pacific',
            fileName: 'certificate.pdf',
          }),
        ],
      })
    );
    expect(notice.severity).toBe('warning');
    expect(notice.lines).toEqual([
      'tender.sourcing.hsh-tender-line-not-found',
      'tender.sourcing.hsh-figures-not-usable',
      'tender.sourcing.hsh-attachment-not-loaded',
    ]);
    // The attachment is named with its supplier, and the user is told a
    // later download tries it again
    const attachment = catalogue['tender.sourcing.hsh-attachment-not-loaded'];
    expect(attachment).toContain('{{file}}');
    expect(attachment).toContain('{{supplier}}');
    expect(attachment).toContain('Download again');
    for (const key of [
      'tender.sourcing.hsh-figures-not-usable_one',
      'tender.sourcing.hsh-figures-not-usable_other',
      'tender.sourcing.hsh-figures-not-usable_bid_one',
      'tender.sourcing.hsh-figures-not-usable_bid_other',
      'tender.sourcing.hsh-tender-line-not-found_one',
      'tender.sourcing.hsh-tender-line-not-found_other',
      'tender.sourcing.hsh-tender-line-not-found_bid_one',
      'tender.sourcing.hsh-tender-line-not-found_bid_other',
    ]) {
      expect(catalogue[key]).toContain('{{supplier}}');
    }
  });

  it('names an unlinked organisation by its HSH name and code', () => {
    expect(catalogue['tender.sourcing.hsh-not-linked']).toContain(
      '{{organisation}}'
    );
    expect(
      notLoadedText(notLoaded({ hshName: 'Reef Health', hshCode: 'REEF' }))
    ).toBe('tender.sourcing.hsh-not-linked');
  });

  // OMS-REG-PRCM-HSH-06.19: 4D lets a second supplier be linked to an
  // organisation already linked, so the second link may be a mistake rather
  // than a duplicate: the fix offered is to unlink the wrong one or merge.
  it('tells the user to unlink the wrong supplier or merge them, for an organisation linked twice', () => {
    for (const key of [
      'tender.sourcing.hsh-linked-twice',
      'tender.sourcing.hsh-linked-twice_bid',
    ]) {
      expect(catalogue[key]).toContain('unlink');
      expect(catalogue[key]).toContain('merge');
      expect(catalogue[key]).toContain('{{suppliers}}');
    }
  });
});

describe('OMS-REG-PRCM-HSH-05.8 a quote downloaded from HSH has no Delete', () => {
  it('shows Delete only for a quote not from HSH', () => {
    expect(showsDeleteQuote({ isFromHsh: true })).toBe(false);
    expect(showsDeleteQuote({ isFromHsh: false })).toBe(true);
  });
});

describe('OMS-REG-PRCM-HSH-05.9 quotes downloaded from HSH are never replaced by a template', () => {
  it('offers no upload area over them', () => {
    const abilities = { mutate: true, changeQuotes: true };
    expect(quotesFromHsh([{ isFromHsh: false }, { isFromHsh: true }])).toBe(
      true
    );
    expect(quotesFromHsh(undefined)).toBe(false);
    expect(canLoadQuotes('RESPONSES_RECEIVED', 4, abilities, true)).toBe(false);
    expect(canLoadQuotes('RESPONSES_RECEIVED', 4, abilities, false)).toBe(true);
  });
});

describe('OMS-REG-PRCM-HSH-05.16 a tender on HSH loads no quote template', () => {
  it('offers no upload area, and shows the refusal if one is sent', () => {
    const abilities = { mutate: true, changeQuotes: true };
    // The Quotes tab passes a tender on HSH as from HSH
    expect(canLoadQuotes('RESPONSES_RECEIVED', 0, abilities, true)).toBe(false);
    expect(
      loadRefusal(
        {
          kind: 'refused',
          code: 'TENDER_ADVERTISED_THROUGH_HSH',
          refusedRows: [],
        },
        'quotes.xlsx',
        'Pacific'
      )
    ).toEqual({
      severity: 'error',
      message: 'tender.sourcing.load-refused-hsh',
      refusedRows: [],
    });
    expect(catalogue['tender.sourcing.load-refused-hsh_bid']).toContain(
      'Health Supply Hub'
    );
  });
});

describe('OMS-REG-PRCM-HSH-05.11 the version downloaded from HSH has no remove action', () => {
  const version = (id: string, createdDatetime: string) => ({
    id,
    fileName: 'certificate.pdf',
    createdDatetime,
    totalBytes: 4,
    user: null,
  });

  it("keeps HSH's file, and lets a later version go", () => {
    const [row] = documentRows(
      [
        {
          id: 'doc',
          isFromHsh: true,
          versions: [
            version('v1', '2026-11-20T00:00:00Z'),
            version('v2', '2026-11-21T00:00:00Z'),
          ],
        },
      ],
      { canRemove: true }
    );
    expect(row!.canDelete).toBe(true);
    expect(row!.previousVersions?.[0]?.canDelete).toBe(false);
  });

  it('removes any version of a document a user uploaded', () => {
    const [row] = documentRows(
      [{ id: 'doc', versions: [version('v1', '2026-11-20T00:00:00Z')] }],
      { canRemove: true }
    );
    expect(row!.canDelete).toBe(true);
  });
});

describe('the supplier window shows the supplier’s Health Supply Hub organisation', () => {
  it('names it by its HSH name and code, for a linked supplier only', () => {
    expect(
      hshSupplierLine({ hshId: 'org', hshName: 'Pacific', hshCode: 'PPS' })
    ).toBe('tender.sourcing.hsh-supplier-line');
    expect(
      hshSupplierLine({ hshId: null, hshName: 'Pacific', hshCode: 'PPS' })
    ).toBeUndefined();
  });
});

describe("OMS-REG-PRCM-HSH-06.31 what the last download couldn't load stays listed on the Source tab", () => {
  const reef = notLoaded({ hshName: 'Reef Health', hshCode: 'REEF' });
  const tender = (
    extra: Partial<Parameters<typeof notLoadedLines>[0] & object> = {}
  ) => ({
    status: 'RESPONSES_RECEIVED' as const,
    advertisingRoute: 'HSH' as const,
    hshDownloadNotLoaded: [reef],
    ...extra,
  });

  it('lists each thing, worded as the download worded it, when the tab opens again', () => {
    expect(notLoadedLines(tender(), undefined)).toEqual([notLoadedText(reef)]);
    expect(notLoadedLines(tender(), undefined)).toEqual([
      'tender.sourcing.hsh-not-linked',
    ]);
  });

  it("isn't listed twice while the download's own notice lists it", () => {
    const notice = downloadNotice(node({ notLoaded: [reef] }));
    expect(notice.kind).toBe('hshDownload');
    expect(notLoadedLines(tender(), notice)).toEqual([]);
    // Known by what it is, not by its test id, which is the e2e suites' hook
    const renamed: PageNotice = { ...notice, testId: 'renamed-for-a-test' };
    expect(notLoadedLines(tender(), renamed)).toEqual([]);
    // Another notice, such as after uploading, leaves the list shown
    expect(notLoadedLines(tender(), { kind: undefined })).toEqual([
      'tender.sourcing.hsh-not-linked',
    ]);
  });

  it('lists nothing off the HSH route, or once the tender is finalised', () => {
    expect(
      notLoadedLines(tender({ advertisingRoute: 'OTHER' }), undefined)
    ).toEqual([]);
    expect(notLoadedLines(tender({ status: 'FINALISED' }), undefined)).toEqual(
      []
    );
  });

  it("is headed as what the last download couldn't load", () => {
    expect(catalogue['tender.sourcing.hsh-not-loaded-heading']).toBe(
      "The last download from Health Supply Hub couldn't load everything."
    );
  });
});

describe('OMS-REG-PRCM-HSH-06.32 once a later download loads it, it is no longer listed', () => {
  it('lists nothing when the latest download left nothing out', () => {
    expect(
      notLoadedLines(
        {
          status: 'RESPONSES_RECEIVED',
          advertisingRoute: 'HSH',
          hshDownloadNotLoaded: [],
        },
        undefined
      )
    ).toEqual([]);
  });
});
