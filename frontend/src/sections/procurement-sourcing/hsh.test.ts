import { describe, expect, it } from 'vitest';
import commonEn from '@/intl/locales/en/common.json';
import {
  blockerText,
  canPressUpload,
  checkMovedTender,
  downloadHint,
  downloadLabel,
  hshChip,
  hshChipLabel,
  hshClosesOn,
  hshStage,
  hshStageDates,
  hshStageHeading,
  hshStageLead,
  isUploadedToHsh,
  showsUploadAction,
  uploadBlockers,
  uploadedNotice,
  uploadSummary,
  uploadOutcome,
  type HshCheck,
} from './hsh';
import {
  addSuppliersAction,
  canChangeSuppliers,
  routeRow,
  type InvitedSupplier,
  type TenderStatus,
} from './invitedSuppliers';
import { confirmedNotice, showsReturnToPlanning } from './statusMoves';
import {
  canSave,
  detailsReadOnly,
  draftFrom,
  responseDates,
} from './supplierDetails';
import { visibleNotice } from '../procurement/frame/TenderPageContext';
import { responseWording } from '../procurement/frame/tenderDetails';

// The Source tab of a tender advertised through Health Supply Hub
// (spec/procurement/hsh ui-surface H2, H3; rules § uploading a tender,
// § publishing on HSH, § checking HSH, § what HSH locks). In these tests
// `t()` answers with the key, so a text is checked by the key it reads.

const catalogue: Record<string, string> = commonEn;

const STATUSES: TenderStatus[] = [
  'PLANNING',
  'CONFIRMED',
  'ADVERTISED',
  'RESPONSES_RECEIVED',
  'EVALUATION',
  'NEGOTIATION_AND_AWARD',
  'FINALISED',
];

const supplier = (
  name: string,
  hshId: string | null,
  extra: Partial<InvitedSupplier> = {}
): InvitedSupplier => ({
  id: `ts-${name}`,
  addedBy: 'USER',
  dateSent: null,
  dateResponded: null,
  supplierReference: null,
  validUntilDate: null,
  supplierComment: null,
  notes: null,
  quotesFileName: null,
  quotesLoadedDatetime: null,
  canBeRemoved: true,
  supplier: {
    id: `name-${name}`,
    code: name.slice(0, 3).toUpperCase(),
    name,
    email: null,
    phone: null,
    hshId,
    hshCode: null,
    hshName: null,
    currency: null,
  },
  counts: {
    linesBid: 0,
    quotes: 0,
    preferred: 0,
    acceptable: 0,
    disqualified: 0,
  },
  ...extra,
});

const NOW = new Date('2026-11-24T10:00:00Z');
const TOMORROW = '2026-11-25T10:00:00Z';
const YESTERDAY = '2026-11-23T10:00:00Z';

const ready = {
  route: 'HSH' as const,
  hshConnected: true,
  responseDeadline: TOMORROW,
  uploaded: false,
  now: NOW,
};

const RFT = { sourcingType: 'COMPETITIVE' as const, method: 'RFT' as const };

const check = (
  state: HshCheck['state'],
  extra: Partial<HshCheck> = {}
): HshCheck => ({
  __typename: 'TenderHshCheckNode',
  state,
  failureDescription: null,
  publishedDatetime: null,
  closingDatetime: null,
  tender: { id: 't1', status: 'CONFIRMED' },
  ...extra,
});

const tenderAt = (
  status: TenderStatus,
  extra: {
    advertisedDatetime?: string | null;
    responseDeadlineDatetime?: string | null;
  } = {}
) => ({
  ...RFT,
  status,
  advertisedDatetime: extra.advertisedDatetime ?? null,
  responseDeadlineDatetime:
    extra.responseDeadlineDatetime === undefined
      ? TOMORROW
      : extra.responseDeadlineDatetime,
});

describe('OMS-REG-PRCM-HSH-03.18 uploading creates the tender on HSH and publishes it there, in one action', () => {
  it('offers Upload to Health Supply Hub on a confirmed tender on the HSH route', () => {
    expect(showsUploadAction('CONFIRMED', 'HSH', true)).toBe(true);
    expect(catalogue['tender.sourcing.upload-to-hsh']).toBe(
      'Upload to Health Supply Hub'
    );
  });

  it('needs the create and edit ability', () => {
    expect(showsUploadAction('CONFIRMED', 'HSH', false)).toBe(false);
  });

  it('is not offered on the Other route, or before a route is chosen', () => {
    expect(showsUploadAction('CONFIRMED', 'OTHER', true)).toBe(false);
    expect(showsUploadAction('CONFIRMED', null, true)).toBe(false);
  });

  it('nothing stops a ready tender', () => {
    expect(uploadBlockers(ready)).toEqual([]);
    expect(canPressUpload(uploadBlockers(ready), false)).toBe(true);
  });

  it('a completed upload answers with the tender, Advertised', () => {
    expect(
      uploadOutcome({
        __typename: 'TenderNode',
        id: 't1',
        status: 'ADVERTISED',
        hshUploadedDatetime: NOW.toISOString(),
        advertisedDatetime: NOW.toISOString(),
      })
    ).toEqual({ kind: 'uploaded' });
  });
});

describe("OMS-REG-PRCM-HSH-03.2 uploading a tender that isn't Confirmed is rejected", () => {
  it('offers Upload only at Confirmed', () => {
    for (const status of STATUSES.filter(s => s !== 'CONFIRMED'))
      expect(showsUploadAction(status, 'HSH', true)).toBe(false);
  });
});

describe('OMS-REG-PRCM-HSH-03.3 uploading a tender whose response deadline has passed is rejected', () => {
  it('stops the upload once the deadline has passed', () => {
    const blockers = uploadBlockers({ ...ready, responseDeadline: YESTERDAY });
    expect(blockers).toEqual([{ kind: 'deadline' }]);
    expect(blockerText(blockers[0]!)).toBe(
      'tender.sourcing.upload-blocked-deadline'
    );
    expect(canPressUpload(blockers, false)).toBe(false);
  });

  it("shows the server's rejection the same way", () => {
    expect(
      uploadOutcome({
        __typename: 'UploadTenderToHshError',
        error: {
          __typename: 'TenderResponseDeadlinePassed',
          description: 'deadline',
        },
      })
    ).toEqual({ kind: 'blocked', blockers: [{ kind: 'deadline' }] });
  });
});

describe('hsh ui-surface H3: what stops the upload on the route and connection', () => {
  it('stops a tender not on the HSH route, and a server not connected to HSH', () => {
    expect(uploadBlockers({ ...ready, route: 'OTHER' })).toEqual([
      { kind: 'route' },
    ]);
    expect(uploadBlockers({ ...ready, hshConnected: false })).toEqual([
      { kind: 'not-connected' },
    ]);
  });

  it('lists every blocker, in order', () => {
    expect(
      uploadBlockers({
        ...ready,
        route: null,
        hshConnected: false,
        responseDeadline: YESTERDAY,
      }).map(blocker => blocker.kind)
    ).toEqual(['route', 'not-connected', 'deadline']);
  });

  it("can't be pressed again while uploading", () => {
    expect(canPressUpload([], true)).toBe(false);
  });

  it("shows a missing document's file name", () => {
    expect(
      uploadOutcome({
        __typename: 'UploadTenderToHshError',
        error: {
          __typename: 'TenderDocumentFileMissing',
          description: 'missing',
          fileName: 'terms.pdf',
        },
      })
    ).toEqual({
      kind: 'refused',
      message: 'tender.sourcing.upload-document-missing',
    });
  });
});

describe('OMS-REG-PRCM-HSH-03.10 an upload that stopped part way leaves the tender not uploaded', () => {
  const failed = uploadOutcome({
    __typename: 'UploadTenderToHshError',
    error: {
      __typename: 'HshUploadFailed',
      description: "Health Supply Hub can't be reached",
      hshDescription: 'connection refused',
    },
  });

  it("shows the reason with HSH's own words", () => {
    expect(failed).toEqual({
      kind: 'failed',
      reason: "Health Supply Hub can't be reached",
      hshWords: 'connection refused',
    });
  });

  it('leaves Upload and Return to Planning available, to carry on', () => {
    expect(showsUploadAction('CONFIRMED', 'HSH', true)).toBe(true);
    expect(showsReturnToPlanning('CONFIRMED', true, false)).toBe(true);
    expect(catalogue['tender.sourcing.upload-again']).toBe(
      'Upload again to carry on.'
    );
  });
});

describe('OMS-REG-PRCM-HSH-03.20 an upload whose publishing fails leaves the tender uploaded and Confirmed, and says so', () => {
  const notPublished = uploadOutcome({
    __typename: 'UploadTenderToHshError',
    error: {
      __typename: 'HshPublishFailed',
      description: "Uploaded, but Health Supply Hub didn't publish it",
      hshDescription: 'NotAuthorised',
    },
  });

  it("says it wasn't published, with HSH's own words", () => {
    expect(notPublished).toEqual({
      kind: 'not-published',
      reason: "Uploaded, but Health Supply Hub didn't publish it",
      hshWords: 'NotAuthorised',
    });
    expect(catalogue['tender.sourcing.upload-publish-again']).toBe(
      'Upload again to publish it. Nothing is sent twice.'
    );
  });

  it('keeps Upload available, and the deadline no longer stops it', () => {
    expect(showsUploadAction('CONFIRMED', 'HSH', true)).toBe(true);
    expect(
      uploadBlockers({ ...ready, uploaded: true, responseDeadline: YESTERDAY })
    ).toEqual([]);
  });

  it('shows the stage to upload again, with Return to Planning gone', () => {
    const tender = tenderAt('CONFIRMED');
    expect(hshStage(tender, true, undefined, NOW)).toBe('publish');
    expect(hshStageHeading('publish')).toBe('tender.sourcing.hsh-stage-upload');
    expect(hshStageLead('publish')).toBe('tender.sourcing.hsh-lead-publish');
    expect(showsReturnToPlanning('CONFIRMED', true, true)).toBe(false);
  });
});

describe('OMS-REG-PRCM-HSH-03.22 uploading a tender already uploaded and published is rejected', () => {
  it('offers no Upload once it is Advertised', () => {
    expect(showsUploadAction('ADVERTISED', 'HSH', true)).toBe(false);
  });

  it('closes the window and re-reads the tender when someone else uploaded it first', () => {
    expect(
      uploadOutcome({
        __typename: 'UploadTenderToHshError',
        error: {
          __typename: 'TenderAlreadyUploadedToHsh',
          description: 'already',
        },
      })
    ).toEqual({ kind: 'already' });
  });
});

describe('OMS-REG-PRCM-HSH-03.14 a tender with no invited suppliers can be uploaded', () => {
  it('nothing about suppliers stops the upload', () => {
    expect(uploadBlockers(ready)).toEqual([]);
  });
});

describe('OMS-REG-PRCM-HSH-04.10 a completed upload makes the tender Advertised', () => {
  it('re-reads the tender once a check has moved it', () => {
    expect(
      checkMovedTender(
        check('OPEN', { tender: { id: 't1', status: 'ADVERTISED' } }),
        'CONFIRMED'
      )
    ).toBe(true);
    expect(checkMovedTender(check('OPEN'), 'CONFIRMED')).toBe(false);
    expect(checkMovedTender(undefined, 'CONFIRMED')).toBe(false);
  });

  it('shows the page waiting for bids, dated when HSH published it', () => {
    const tender = tenderAt('ADVERTISED', {
      advertisedDatetime: '2026-11-24T03:00:00Z',
    });
    expect(hshStage(tender, true, check('OPEN'), NOW)).toBe('waiting');
    const dates = hshStageDates('waiting', tender, check('OPEN'), NOW);
    expect(dates.map(row => row.label)).toEqual([
      'tender.sourcing.upload-advertised-from',
      'tender.sourcing.quotes-close',
    ]);
    expect(dates[0]!.value).not.toBe('tender.sourcing.hsh-when-uploaded');
    expect(dates[1]!.note).toBe('tender.details.due-tomorrow');
  });
});

describe('OMS-REG-PRCM-HSH-03.24 a completed upload shows one success message, and the page says to invite suppliers on Health Supply Hub', () => {
  it('says only that it was uploaded, while the tender is Advertised', () => {
    const notice = uploadedNotice();
    expect(notice).toEqual({
      text: 'tender.sourcing.uploaded-to-hsh',
      testId: 'tender-source-uploaded-success',
      atStatus: 'ADVERTISED',
    });
    expect(visibleNotice(notice, 'ADVERTISED')).toBe(notice);
    expect(catalogue['tender.sourcing.uploaded-to-hsh']).toBe(
      'Uploaded to Health Supply Hub.'
    );
  });

  it('the Upload window, not the message, says to invite suppliers there; the page then waits for bids', () => {
    expect(catalogue['tender.sourcing.upload-next']).toBe(
      'Next, invite suppliers on Health Supply Hub.'
    );
    expect(hshStageLead('waiting')).toBe(
      'tender.sourcing.hsh-lead-waiting-quotes'
    );
    expect(catalogue['tender.sourcing.hsh-lead-waiting-quotes_bid']).toBe(
      'Suppliers who bid are added here when you download their bids after the deadline.'
    );
  });
});

describe("OMS-REG-PRCM-HSH-04.7 a check that can't reach HSH changes nothing, and says so", () => {
  it('shows Health Supply Hub not reachable', () => {
    for (const state of ['UNREACHABLE', 'NOT_CONNECTED', 'NOT_FOUND'] as const)
      expect(hshChip(check(state))).toBe('not-reachable');
    expect(hshChipLabel('not-reachable')).toBe(
      'tender.sourcing.hsh-not-reachable'
    );
  });

  it("keeps the tender's own stage and dates", () => {
    const tender = tenderAt('ADVERTISED', {
      advertisedDatetime: '2026-11-24T03:00:00Z',
    });
    expect(hshStage(tender, true, check('UNREACHABLE'), NOW)).toBe('waiting');
    expect(checkMovedTender(check('UNREACHABLE'), 'CONFIRMED')).toBe(false);
  });

  it('shows no chip while the check is pending, or for Open and Closed, which the heading says', () => {
    expect(hshChip(undefined)).toBeUndefined();
    expect(hshChip(check('OPEN'))).toBeUndefined();
    expect(hshChip(check('CLOSED'))).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-HSH-04.8 a tender withdrawn on HSH keeps its status, and shows HSH status', () => {
  it('shows Withdrawn (or Cancelled) on Health Supply Hub', () => {
    expect(hshChip(check('WITHDRAWN'))).toBe('withdrawn');
    expect(hshChipLabel('withdrawn')).toBe('tender.sourcing.hsh-withdrawn');
    expect(hshChip(check('CANCELLED'))).toBe('cancelled');
    expect(hshChipLabel('cancelled')).toBe('tender.sourcing.hsh-cancelled');
  });
});

describe("hsh ui-surface H2: HSH's closing date where it differs", () => {
  it("says when HSH's closing date differs from the tender's response deadline", () => {
    expect(
      hshClosesOn(check('OPEN', { closingDatetime: TOMORROW }), TOMORROW)
    ).toBeUndefined();
    expect(
      hshClosesOn(
        check('OPEN', { closingDatetime: '2026-11-26T10:00:00Z' }),
        TOMORROW
      )
    ).toBe('2026-11-26T10:00:00Z');
    expect(hshClosesOn(undefined, TOMORROW)).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-HSH-05.1 before upload, a confirmed tender on the HSH route can be returned to Planning', () => {
  it('offers Return to Planning beside Upload', () => {
    expect(showsReturnToPlanning('CONFIRMED', true, false)).toBe(true);
  });
});

describe('OMS-REG-PRCM-HSH-05.2 once uploaded, returning the tender to Planning is rejected', () => {
  it('offers no Return to Planning once uploaded', () => {
    expect(showsReturnToPlanning('CONFIRMED', true, true)).toBe(false);
  });
});

describe('OMS-REG-PRCM-HSH-05.12 on the HSH route, inviting a supplier by hand is rejected', () => {
  it('shows no Add suppliers on the HSH route, at any status', () => {
    for (const status of STATUSES.slice(0, -1))
      expect(
        addSuppliersAction(status, 'COMPETITIVE', 0, true, 'HSH').shown
      ).toBe(false);
  });

  it('shows Add suppliers when sending it yourself, and not before a route is chosen', () => {
    expect(
      addSuppliersAction('PLANNING', 'COMPETITIVE', 0, true, 'OTHER').shown
    ).toBe(true);
    expect(
      addSuppliersAction('PLANNING', 'COMPETITIVE', 0, true, null).shown
    ).toBe(false);
  });
});

describe('OMS-REG-PRCM-HSH-05.5 once uploaded, removing an invited supplier is rejected', () => {
  it('offers no selection, and so no Remove, once uploaded', () => {
    for (const status of ['CONFIRMED', 'ADVERTISED'] as const)
      expect(canChangeSuppliers(status, true, true)).toBe(false);
  });
});

describe("OMS-REG-PRCM-HSH-05.6 once uploaded, each invited supplier's date sent and date responded are read only", () => {
  it('shows the dates read only once uploaded, at every status', () => {
    for (const status of STATUSES.slice(1))
      expect(responseDates(status, 'HSH', true, false)).toBe('readOnly');
  });

  it("doesn't show them before upload: HSH fills them in", () => {
    for (const status of ['PLANNING', 'CONFIRMED'] as const)
      expect(responseDates(status, 'HSH', false, false)).toBe('hidden');
    expect(responseDates('FINALISED', 'HSH', false, true)).toBe('readOnly');
  });

  it('leaves them editable on the Other route', () => {
    expect(responseDates('ADVERTISED', 'OTHER', false, false)).toBe('editable');
    expect(responseDates('FINALISED', 'OTHER', false, true)).toBe('readOnly');
  });
});

describe("OMS-REG-PRCM-HSH-05.7 once uploaded, the supplier's reference, valid-until date, comment and notes can still be changed", () => {
  it('keeps the rest of the details editable, and saves a changed reference', () => {
    expect(detailsReadOnly('ADVERTISED', true)).toBe(false);
    const saved = draftFrom(supplier('Pacific Pharma', 'org-1'));
    for (const field of [
      'supplierReference',
      'supplierComment',
      'notes',
    ] as const)
      expect(
        canSave(
          { ...saved, [field]: 'Q-77' },
          saved,
          '2026-11-24',
          false,
          false
        )
      ).toBe(true);
    expect(
      canSave(
        { ...saved, validUntilDate: '2026-12-31' },
        saved,
        '2026-11-24',
        false,
        false
      )
    ).toBe(true);
  });
});

describe('hsh ui-surface H2: the Source page on the HSH route, by stage', () => {
  it('names the stage: to invite, to upload, waiting, closed', () => {
    expect(hshStage(tenderAt('PLANNING'), false, undefined, NOW)).toBe(
      'planning'
    );
    expect(hshStage(tenderAt('CONFIRMED'), false, undefined, NOW)).toBe(
      'upload'
    );
    expect(hshStage(tenderAt('ADVERTISED'), true, undefined, NOW)).toBe(
      'waiting'
    );
    expect(
      hshStage(
        tenderAt('ADVERTISED', { responseDeadlineDatetime: YESTERDAY }),
        true,
        undefined,
        NOW
      )
    ).toBe('closed');
    expect(hshStage(tenderAt('ADVERTISED'), true, check('CLOSED'), NOW)).toBe(
      'closed'
    );
  });

  it("heads each stage in the prototype's words", () => {
    expect(hshStageHeading('planning')).toBe(
      'tender.sourcing.hsh-stage-planning'
    );
    expect(hshStageHeading('upload')).toBe('tender.sourcing.hsh-stage-upload');
    expect(hshStageHeading('waiting')).toBe(
      'tender.sourcing.hsh-stage-waiting-quotes'
    );
    expect(hshStageHeading('closed')).toBe(
      'tender.sourcing.hsh-stage-closed-quotes'
    );
    expect(catalogue['tender.sourcing.hsh-stage-planning']).toBe(
      'Suppliers are invited on Health Supply Hub'
    );
    expect(catalogue['tender.sourcing.hsh-stage-upload']).toBe(
      'Upload the tender to Health Supply Hub'
    );
    expect(catalogue['tender.sourcing.hsh-stage-waiting-quotes_bid']).toBe(
      'Waiting for bids'
    );
    expect(catalogue['tender.sourcing.hsh-stage-closed-quotes_bid']).toBe(
      'Bids are ready to download'
    );
  });

  it('has no dates card while planning; once confirmed, suppliers see it as soon as it is uploaded', () => {
    const tender = tenderAt('CONFIRMED');
    expect(hshStageDates('planning', tender, undefined, NOW)).toEqual([]);
    const dates = hshStageDates('upload', tender, undefined, NOW);
    expect(dates.map(row => [row.label, row.value])).toEqual([
      [
        'tender.sourcing.upload-advertised-from',
        'tender.sourcing.hsh-when-uploaded',
      ],
      ['tender.sourcing.quotes-close', dates[1]!.value],
    ]);
    // The days left follow the date in a muted note.
    expect(dates[1]!.value).not.toBe('tender.details.due-tomorrow');
    expect(dates[1]!.note).toBe('tender.details.due-tomorrow');
  });

  it('once closed, gives only when bids closed', () => {
    const tender = tenderAt('ADVERTISED', {
      responseDeadlineDatetime: YESTERDAY,
    });
    const dates = hshStageDates('closed', tender, undefined, NOW);
    expect(dates.map(row => row.label)).toEqual([
      'tender.sourcing.quotes-closed',
    ]);
  });

  it('greys out Download bids until the deadline, saying when it opens', () => {
    expect(downloadLabel()).toBe('tender.sourcing.download-quotes');
    expect(downloadHint(true, TOMORROW)).toBe(
      'tender.sourcing.download-after-deadline'
    );
    expect(catalogue['tender.sourcing.download-after-deadline']).toBe(
      'Available after the deadline, {{datetime}}.'
    );
    // Once it can be pressed, no reason is shown
    expect(downloadHint(false, YESTERDAY)).toBeUndefined();
  });
});

describe('the bid or quote words on the HSH screens, by method', () => {
  // The tender page sets the wording context to bid on an RFT
  // (responseWording), so each HSH string has a _bid version saying bids.
  it('says bids on an RFT, and quotes on an RFQ or a direct tender', () => {
    expect(
      responseWording({ sourcingType: 'COMPETITIVE', method: 'RFT' })
    ).toBe('bid');
    expect(
      responseWording({ sourcingType: 'COMPETITIVE', method: 'RFQ' })
    ).toBeUndefined();
    expect(
      responseWording({ sourcingType: 'DIRECT_CONTRACTING', method: null })
    ).toBeUndefined();
    expect(catalogue['tender.sourcing.hsh-stage-waiting-quotes']).toBe(
      'Waiting for quotes'
    );
    expect(catalogue['tender.sourcing.download-quotes']).toBe(
      'Download quotes'
    );
    expect(catalogue['tender.sourcing.download-quotes_bid']).toBe(
      'Download bids'
    );
    expect(catalogue['tender.sourcing.quotes-close']).toBe('Quotes close');
    expect(catalogue['tender.sourcing.quotes-close_bid']).toBe('Bids close');
    expect(catalogue['tender.sourcing.hsh-closes-on_bid']).toBe(
      'Health Supply Hub closes bids on {{datetime}}.'
    );
  });

  it('has a bid version of every HSH string that says quotes', () => {
    const quoteKeys = Object.keys(catalogue).filter(
      key =>
        /^tender\.sourcing\.(hsh-|route-|download-|quotes-close)/.test(key) &&
        !/_bid(_(one|other))?$/.test(key) &&
        /quote/i.test(catalogue[key]!)
    );
    expect(quoteKeys.length).toBeGreaterThan(0);
    // A plural's bid version goes before its count: `…_bid_one`
    const bidKey = (key: string) =>
      key.replace(/(_(one|other))?$/, suffix => `_bid${suffix}`);
    for (const key of quoteKeys)
      expect(catalogue[bidKey(key)], key).toMatch(/bid/i);
  });
});

describe('hsh ui-surface H2: the band at the top of the tab', () => {
  it('shows Open on Health Supply Hub once uploaded, and nothing of HSH at Finalised', () => {
    expect(routeRow('ADVERTISED', 'HSH', true)).toEqual({
      kind: 'hsh-uploaded',
    });
    expect(routeRow('CONFIRMED', 'HSH', false)).toEqual({
      kind: 'hsh-confirmed',
    });
    expect(routeRow('FINALISED', 'HSH', true)).toEqual({ kind: 'none' });
  });

  it('counts a tender as uploaded once its upload completed', () => {
    expect(isUploadedToHsh({ hshUploadedDatetime: NOW.toISOString() })).toBe(
      true
    );
    expect(isUploadedToHsh({ hshUploadedDatetime: null })).toBe(false);
  });
});

describe('OMS-REG-PRCM-HSH-03.15 on the HSH route, confirming says only what changed', () => {
  it('says the tender is confirmed and Plan and Items are locked, not to send the quote template', () => {
    expect(confirmedNotice('HSH')).toEqual({
      text: 'tender.sourcing.confirmed-success-hsh',
      testId: 'tender-source-confirmed-success',
      atStatus: 'CONFIRMED',
    });
    expect(catalogue['tender.sourcing.confirmed-success-hsh']).toBe(
      'Tender confirmed. Plan and Items are now locked.'
    );
  });

  it('keeps the quote template message on the Other route', () => {
    expect(confirmedNotice('OTHER').text).toBe(
      'tender.sourcing.confirmed-success'
    );
  });
});

describe('hsh ui-surface H3: the Upload window lists what is sent and what suppliers see', () => {
  const tender = {
    description: 'Gloves 2027',
    sourcingType: 'COMPETITIVE' as const,
    method: 'RFT' as const,
    term: 'ONE_OFF' as const,
    contractPeriodYears: null,
    contractPeriodMonths: null,
    contractEndDate: null,
    responseDeadlineDatetime: '2026-12-18T01:00:00Z',
  };

  it('gives the tender, its counts and the values worth checking, with no suppliers', () => {
    const { sent } = uploadSummary(tender, { lines: 7, documents: 1 }, 'DAP');
    expect(sent.map(row => [row.label, row.value])).toEqual([
      ['label.tender', 'Gloves 2027'],
      ['label.items', 'tender.sourcing.summary-items'],
      ['label.documents-for-suppliers', 'tender.sourcing.summary-documents'],
      ['label.method', 'tender.plan.method-rft'],
      // The code, as the tenders prototype's window shows it.
      ['label.incoterm', 'DAP'],
      ['label.term', 'label.one-off-purchase'],
    ]);
  });

  it('says None for no documents, Not set for no Incoterm, and No term', () => {
    const { sent } = uploadSummary(
      { ...tender, term: null },
      { lines: 1, documents: 0 },
      null
    );
    const value = (label: string) =>
      sent.find(row => row.label === label)?.value;
    expect(value('label.documents-for-suppliers')).toBe('label.none');
    expect(value('label.incoterm')).toBe('label.not-set');
    expect(value('label.term')).toBe('tender.plan.term-none');
  });

  it('a direct-contracting tender reads Direct contracting', () => {
    const { sent } = uploadSummary(
      { ...tender, sourcingType: 'DIRECT_CONTRACTING', method: null },
      { lines: 1, documents: 0 },
      null
    );
    expect(sent.find(row => row.label === 'label.method')?.value).toBe(
      'label.direct-contracting'
    );
  });

  it('OMS-REG-PRCM-HSH-03.19 suppliers see it as soon as it is uploaded, whatever the advertisement date, and until bids close', () => {
    const { seen } = uploadSummary(tender, { lines: 1, documents: 0 }, null);
    expect(seen.map(row => row.label)).toEqual([
      'tender.sourcing.upload-advertised-from',
      'tender.sourcing.quotes-close',
    ]);
    expect(seen[0]!.value).toBe('tender.sourcing.hsh-when-uploaded');
    expect(seen[1]!.value).not.toBe('label.not-set');
    expect(
      uploadSummary(
        { ...tender, responseDeadlineDatetime: null },
        { lines: 1, documents: 0 },
        null
      ).seen[1]!.value
    ).toBe('label.not-set');
  });
});
