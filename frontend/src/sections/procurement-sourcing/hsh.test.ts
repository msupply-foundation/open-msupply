import { describe, expect, it } from 'vitest';
import commonEn from '@/intl/locales/en/common.json';
import {
  afterUpload,
  blockerText,
  canPressUpload,
  checkChangedTender,
  downloadHint,
  downloadLabel,
  hshChip,
  hshChipLabel,
  hshClosesOn,
  hshRefusalText,
  hshUploadProgress,
  isUploadedToHsh,
  showsUploadAction,
  uploadBlockers,
  uploadedNotice,
  uploadSummary,
  uploadOutcome,
  uploadResult,
  type HshFailureKind,
  type HshCheck,
  type HshUploadStep,
} from './hsh';
import {
  addSuppliersAction,
  removeBlocked,
  routeRow,
  type InvitedSupplier,
  type TenderStatus,
} from './invitedSuppliers';
import {
  datesCard,
  HSH_STAGE_TEXT,
  hshStage,
  routeChange,
  stageUploads,
} from './routeChoice';
import { confirmedNotice, showsReturnToPlanning } from './statusMoves';
import { closingDateOnHshNote } from '../procurement/frame/tenderDetails';
import {
  canSave,
  detailsFromHsh,
  detailsReadOnly,
  draftFrom,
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
    hshId: null,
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
  upload: 'none' as const,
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
  tender: { id: 't1', status: 'CONFIRMED', responseDeadlineDatetime: TOMORROW },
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
      kind: 'CANNOT_REACH',
      failedStep: null,
      failedDocument: null,
      description: "Health Supply Hub can't be reached",
      hshDescription: 'connection refused',
    },
  });

  it("shows the reason in the user's language, with HSH's own words", () => {
    expect(failed).toEqual({
      kind: 'failed',
      reason: 'error.hsh-unreachable',
      hshWords: 'connection refused',
    });
  });

  it('leaves Upload available, to carry on', () => {
    expect(showsUploadAction('CONFIRMED', 'HSH', true)).toBe(true);
    expect(catalogue['tender.sourcing.upload-again']).toBe(
      'Upload again to carry on.'
    );
  });
});

describe('OMS-REG-PRCM-HSH-03.26 an upload that stopped after part of it reached HSH holds the tender as it is', () => {
  const started = {
    hshUploadStartedDatetime: NOW.toISOString(),
    hshUploadedDatetime: null,
  };

  it('counts the upload as started, not uploaded', () => {
    expect(hshUploadProgress(started)).toBe('started');
    expect(isUploadedToHsh(started)).toBe(false);
  });

  it('offers no Return to Planning and no route change, and says to upload again', () => {
    expect(showsReturnToPlanning('CONFIRMED', true, true)).toBe(false);
    expect(routeChange('HSH', 'CONFIRMED', true, true, true)).toBe('none');
    expect(hshStage('CONFIRMED', false, 'started')).toBe('resume');
    expect(stageUploads('resume')).toBe(true);
    expect(catalogue[HSH_STAGE_TEXT.resume.line]).toBe(
      'Part of the tender reached Health Supply Hub before the upload stopped. Upload again to send the rest: nothing is sent twice.'
    );
  });
});

describe("OMS-REG-PRCM-HSH-03.29 uploading again after an upload stopped part way isn't refused once the deadline has passed", () => {
  it('lets a started upload carry on after the deadline', () => {
    const blockers = uploadBlockers({
      ...ready,
      upload: 'started',
      responseDeadline: YESTERDAY,
    });
    expect(blockers).toEqual([]);
    expect(canPressUpload(blockers, false)).toBe(true);
  });

  it('still stops an upload that has not started', () => {
    expect(
      uploadBlockers({ ...ready, upload: 'none', responseDeadline: YESTERDAY })
    ).toEqual([{ kind: 'deadline' }]);
  });
});

describe('OMS-REG-PRCM-HSH-03.27 an upload that reached nothing leaves the tender free to change', () => {
  it('keeps Return to Planning and Change', () => {
    const untouched = {
      hshUploadStartedDatetime: null,
      hshUploadedDatetime: null,
    };
    expect(hshUploadProgress(untouched)).toBe('none');
    expect(showsReturnToPlanning('CONFIRMED', true, false)).toBe(true);
    expect(routeChange('HSH', 'CONFIRMED', true, true, false)).toBe('change');
  });
});

describe('OMS-REG-PRCM-HSH-03.20 an upload whose publishing fails leaves the tender uploaded and Confirmed, and says so', () => {
  const notPublished = uploadOutcome({
    __typename: 'UploadTenderToHshError',
    error: {
      __typename: 'HshPublishFailed',
      kind: 'REJECTED',
      description: "Uploaded, but Health Supply Hub didn't publish it",
      hshDescription: 'NotAuthorised',
    },
  });

  it("says it wasn't published, with HSH's own words", () => {
    expect(notPublished).toEqual({
      kind: 'not-published',
      reason: 'tender.sourcing.upload-not-published',
      hshWords: 'NotAuthorised',
    });
    expect(
      uploadOutcome({
        __typename: 'UploadTenderToHshError',
        error: {
          __typename: 'HshPublishFailed',
          kind: 'CANNOT_REACH',
          description: "Uploaded, but Health Supply Hub couldn't be reached",
          hshDescription: 'connection refused',
        },
      })
    ).toEqual({
      kind: 'not-published',
      reason: 'tender.sourcing.upload-not-published-unreachable',
      hshWords: 'connection refused',
    });
    expect(catalogue['tender.sourcing.upload-publish-again']).toBe(
      'Upload again to publish it. Nothing is sent twice.'
    );
  });

  it('keeps Upload available, and the deadline no longer stops it', () => {
    expect(showsUploadAction('CONFIRMED', 'HSH', true)).toBe(true);
    expect(
      uploadBlockers({
        ...ready,
        upload: 'uploaded',
        responseDeadline: YESTERDAY,
      })
    ).toEqual([]);
  });

  it('shows the stage to upload again, with Return to Planning gone', () => {
    expect(hshStage('CONFIRMED', false, 'uploaded')).toBe('publish');
    expect(stageUploads('publish')).toBe(true);
    expect(HSH_STAGE_TEXT.publish).toEqual({
      heading: 'tender.sourcing.hsh-confirmed-heading',
      line: 'tender.sourcing.hsh-lead-publish',
    });
    expect(showsReturnToPlanning('CONFIRMED', true, true)).toBe(false);
  });
});

describe('OMS-REG-PRCM-HSH-03.22 uploading a tender already uploaded and published is rejected', () => {
  it('offers no Upload once it is Advertised', () => {
    expect(showsUploadAction('ADVERTISED', 'HSH', true)).toBe(false);
  });

  it('after a lost reply, Upload again answers already: the window closes with the uploaded message', () => {
    const already = uploadOutcome({
      __typename: 'UploadTenderToHshError',
      error: {
        __typename: 'TenderAlreadyUploadedToHsh',
        description: 'already',
      },
    });
    expect(afterUpload(already)).toEqual({
      close: true,
      notice: true,
      reread: true,
    });
  });

  it('with no answer, the window stays open with Upload, and the tender is read again', () => {
    expect(afterUpload({ kind: 'none' })).toEqual({
      close: false,
      notice: false,
      reread: true,
    });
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
    const confirmed = {
      status: 'CONFIRMED' as const,
      responseDeadlineDatetime: TOMORROW,
    };
    expect(
      checkChangedTender(
        check('OPEN', {
          tender: {
            id: 't1',
            status: 'ADVERTISED',
            responseDeadlineDatetime: TOMORROW,
          },
        }),
        confirmed
      )
    ).toBe(true);
    expect(checkChangedTender(check('OPEN'), confirmed)).toBe(false);
    expect(checkChangedTender(undefined, confirmed)).toBe(false);
  });

  it('shows the page waiting for bids, dated when HSH published it', () => {
    const tender = tenderAt('ADVERTISED', {
      advertisedDatetime: '2026-11-24T03:00:00Z',
    });
    expect(hshStage(tender.status, false, 'uploaded', false)).toBe('waiting');
    expect(datesCard(tender, NOW)).toEqual({
      kind: 'open',
      advertisedFrom: '2026-11-24T03:00:00Z',
      closes: TOMORROW,
      days: 1,
    });
  });
});

describe('OMS-REG-PRCM-HSH-03.24 a completed upload shows one success message, and the page says to invite suppliers on Health Supply Hub', () => {
  it('says only that it was uploaded, while the tender is Advertised', () => {
    const notice = uploadedNotice();
    expect(notice).toEqual({
      headline: 'tender.sourcing.uploaded-to-hsh',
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
    expect(HSH_STAGE_TEXT.waiting.line).toBe(
      'tender.sourcing.hsh-waiting-line'
    );
    expect(catalogue['tender.sourcing.hsh-waiting-line_bid']).toBe(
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
    expect(
      hshStage(
        tender.status,
        false,
        'uploaded',
        check('UNREACHABLE').state === 'CLOSED'
      )
    ).toBe('waiting');
    expect(
      checkChangedTender(check('UNREACHABLE'), {
        status: 'CONFIRMED',
        responseDeadlineDatetime: TOMORROW,
      })
    ).toBe(false);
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

describe("OMS-REG-PRCM-HSH-07.1 a check saves HSH's closing date as the tender's deadline", () => {
  const advertised = {
    status: 'ADVERTISED' as const,
    responseDeadlineDatetime: TOMORROW,
  };
  const checked = (deadline: string) =>
    check('OPEN', {
      closingDatetime: deadline,
      tender: {
        id: 't1',
        status: 'ADVERTISED',
        responseDeadlineDatetime: deadline,
      },
    });

  it('re-reads the tender when the check saved a later closing date', () => {
    expect(
      checkChangedTender(checked('2026-12-01T10:00:00Z'), advertised)
    ).toBe(true);
  });

  // OMS-REG-PRCM-HSH-07.5: one brought forward too, so Evaluate and the
  // header follow it
  it('re-reads the tender when the check brought the closing date forward', () => {
    expect(checkChangedTender(checked(YESTERDAY), advertised)).toBe(true);
  });

  it('reads the same instant written another way as unchanged', () => {
    expect(
      checkChangedTender(checked('2026-11-25T10:00:00.000Z'), advertised)
    ).toBe(false);
  });

  it("shows no separate HSH closing note once the tender has HSH's date", () => {
    expect(hshClosesOn(checked(YESTERDAY), YESTERDAY)).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-HSH-07.7 where an uploaded tender shows its closing date, a note says to change it on HSH', () => {
  const uploaded = {
    advertisingRoute: 'HSH' as const,
    hshUploadedDatetime: '2026-11-20T00:00:00Z',
  };

  it('notes it once HSH has published the tender, until finalised', () => {
    for (const status of [
      'ADVERTISED',
      'RESPONSES_RECEIVED',
      'EVALUATION',
      'NEGOTIATION_AND_AWARD',
    ] as const)
      expect(closingDateOnHshNote({ ...uploaded, status })).toBe(
        'tender.details.closing-date-on-hsh'
      );
    expect(
      closingDateOnHshNote({ ...uploaded, status: 'FINALISED' })
    ).toBeUndefined();
  });

  // Uploaded but still a draft on HSH, which changes no draft's details there,
  // and whose Extend Closing Date is for published tenders only.
  it('says nothing at Confirmed, while the tender is a draft on HSH', () => {
    expect(
      closingDateOnHshNote({ ...uploaded, status: 'CONFIRMED' })
    ).toBeUndefined();
  });

  it('says nothing before the upload, or off the HSH route', () => {
    expect(
      closingDateOnHshNote({
        ...uploaded,
        hshUploadedDatetime: null,
        status: 'CONFIRMED',
      })
    ).toBeUndefined();
    expect(
      closingDateOnHshNote({
        ...uploaded,
        advertisingRoute: 'OTHER',
        status: 'ADVERTISED',
      })
    ).toBeUndefined();
  });

  it("names HSH's Extend Closing Date", () => {
    expect(catalogue['tender.details.closing-date-on-hsh']).toBe(
      'Change the closing date on Health Supply Hub, with Extend Closing Date.'
    );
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

describe('OMS-REG-PRCM-HSH-05.13 once an upload has started, returning the tender to Planning is rejected', () => {
  it('offers no Return to Planning once the upload has started', () => {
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

  it('shows Add suppliers when sending it yourself', () => {
    expect(
      addSuppliersAction('PLANNING', 'COMPETITIVE', 0, true, 'OTHER').shown
    ).toBe(true);
  });
});

describe('OMS-REG-PRCM-HSH-05.14 once an upload has started, removing an invited supplier is rejected', () => {
  it('a supplier HSH added has Remove disabled, with the reason', () => {
    const fromHsh = supplier('Pacific Pharma', {
      addedBy: 'HSH',
      canBeRemoved: false,
    });
    expect(removeBlocked([fromHsh], [fromHsh.id])).toBe(true);
  });
});

describe("OMS-REG-PRCM-HSH-05.6 once uploaded, each invited supplier's date sent and date responded are read only", () => {
  it('a supplier that responded through HSH has its dates from HSH', () => {
    expect(detailsFromHsh('HSH', 'HSH')).toBe(true);
  });

  it('leaves them editable on the Other route', () => {
    expect(detailsFromHsh('OTHER', 'USER')).toBe(false);
  });
});

describe("OMS-REG-PRCM-HSH-05.7 once uploaded, the supplier's reference, valid-until date, comment and notes can still be changed", () => {
  it('keeps the rest of the details editable, and saves a changed reference', () => {
    expect(detailsReadOnly('ADVERTISED', true)).toBe(false);
    const saved = draftFrom(supplier('Pacific Pharma'));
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
  it('names the stage: to confirm, to upload, to carry on, to publish, waiting, ready', () => {
    expect(hshStage('PLANNING', false)).toBe('planning');
    expect(hshStage('CONFIRMED', false)).toBe('confirmed');
    expect(hshStage('CONFIRMED', false, 'started')).toBe('resume');
    expect(hshStage('CONFIRMED', false, 'uploaded')).toBe('publish');
    expect(hshStage('ADVERTISED', false, 'uploaded')).toBe('waiting');
    expect(hshStage('ADVERTISED', true, 'uploaded')).toBe('ready');
    // HSH closed it before the deadline.
    expect(hshStage('ADVERTISED', false, 'uploaded', true)).toBe('ready');
  });

  it('offers Upload from confirming until it is published', () => {
    expect(
      (['confirmed', 'resume', 'publish'] as const).every(stageUploads)
    ).toBe(true);
    expect((['planning', 'waiting', 'ready'] as const).some(stageUploads)).toBe(
      false
    );
  });

  it("heads each stage in the prototype's words", () => {
    expect(catalogue[HSH_STAGE_TEXT.planning.heading]).toBe(
      'Suppliers are invited on Health Supply Hub'
    );
    expect(catalogue[HSH_STAGE_TEXT.confirmed.heading]).toBe(
      'Upload the tender to Health Supply Hub'
    );
    expect(HSH_STAGE_TEXT.resume.heading).toBe(
      HSH_STAGE_TEXT.confirmed.heading
    );
    expect(catalogue[`${HSH_STAGE_TEXT.waiting.heading}_bid`]).toBe(
      'Waiting for bids'
    );
    expect(catalogue[`${HSH_STAGE_TEXT.ready.heading}_bid`]).toBe(
      'Bids are ready to download'
    );
  });

  it('once confirmed, suppliers see it as soon as it is uploaded, whatever the advertisement date', () => {
    expect(datesCard(tenderAt('CONFIRMED'), NOW)).toEqual({
      kind: 'open',
      advertisedFrom: undefined,
      closes: TOMORROW,
      days: 1,
    });
  });

  it("uses HSH's closing date once a check has read it", () => {
    const card = datesCard(tenderAt('ADVERTISED'), NOW, '2026-11-26T10:00:00Z');
    expect(card.kind === 'open' && card.closes).toBe('2026-11-26T10:00:00Z');
  });

  it('once closed, gives only when bids closed', () => {
    expect(
      datesCard(
        tenderAt('ADVERTISED', { responseDeadlineDatetime: YESTERDAY }),
        NOW
      )
    ).toEqual({ kind: 'closed', closed: YESTERDAY });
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
    expect(catalogue['tender.sourcing.hsh-waiting-heading']).toBe(
      'Waiting for quotes'
    );
    expect(catalogue['tender.sourcing.download-quotes']).toBe(
      'Download quotes'
    );
    expect(catalogue['tender.sourcing.download-quotes_bid']).toBe(
      'Download bids'
    );
    expect(catalogue['tender.sourcing.dates-quotes-close']).toBe(
      'Quotes close'
    );
    expect(catalogue['tender.sourcing.dates-quotes-close_bid']).toBe(
      'Bids close'
    );
    expect(catalogue['tender.sourcing.hsh-closes-on_bid']).toBe(
      'Health Supply Hub closes bids on {{datetime}}.'
    );
  });

  it('has a bid version of every HSH string that says quotes', () => {
    const quoteKeys = Object.keys(catalogue).filter(
      key =>
        /^tender\.sourcing\.(hsh-|route-|download-|dates-quotes)/.test(key) &&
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
    expect(routeRow('ADVERTISED', 'HSH', true)).toEqual({ kind: 'hsh' });
    expect(routeRow('CONFIRMED', 'HSH', true)).toEqual({ kind: 'hsh' });
    expect(routeRow('CONFIRMED', 'HSH', false)).toEqual({ kind: 'confirmed' });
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
  it('says the tender is confirmed and the plan and items are locked, not to send the quote template', () => {
    expect(confirmedNotice('HSH')).toMatchObject({
      headline: 'tender.sourcing.confirmed-headline',
      detail: 'tender.sourcing.confirmed-locked',
    });
    expect(catalogue['tender.sourcing.confirmed-locked']).not.toMatch(
      /template/i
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
      'tender.sourcing.dates-advertised-from',
      'tender.sourcing.dates-quotes-close',
    ]);
    expect(seen[0]!.value).toBe('tender.sourcing.dates-when-uploaded');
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

describe("hsh ui-surface H3: a refusal is said in the user's language, with the words behind it as detail", () => {
  const FAILURES = [
    ['CANNOT_REACH', 'error.hsh-unreachable'],
    ['INVALID_CREDENTIALS', 'error.hsh-invalid-credentials'],
    ['NO_ORGANISATION', 'error.hsh-no-organisation'],
    ['NOT_INTEGRATION_USER', 'error.hsh-not-integration-user'],
    ['REJECTED', 'error.hsh-rejected'],
    ['UNEXPECTED_RESPONSE', 'error.hsh-unexpected-answer'],
  ] as const satisfies readonly (readonly [HshFailureKind, string])[];

  it.each(FAILURES)(
    "says a %s failure in the user's language, with HSH's words as the detail",
    (kind, key) => {
      expect(
        hshRefusalText({
          __typename: 'HshUploadFailed',
          kind,
          description: 'English',
          hshDescription: 'HSH said',
        })
      ).toEqual({ message: key, detail: 'HSH said' });
      expect(catalogue[key]).toBeTruthy();
    }
  );

  it.each([
    ['TenderNotAdvertisedThroughHsh', 'tender.sourcing.upload-blocked-route'],
    ['HshNotConnected', 'tender.sourcing.upload-blocked-not-connected'],
    ['TenderResponseDeadlinePassed', 'tender.sourcing.upload-blocked-deadline'],
    ['UploadTenderNotConfirmed', 'tender.sourcing.upload-not-confirmed'],
    ['TenderAlreadyUploadedToHsh', 'tender.sourcing.upload-already'],
    ['TenderNotUploadedToHsh', 'tender.sourcing.hsh-not-uploaded'],
    ['RecordNotFound', 'messages.record-not-found'],
    ['RecordBelongsToAnotherStore', 'tender.items.refusal-another-store'],
  ])("says %s in the user's language, with no detail", (typename, key) => {
    expect(
      hshRefusalText({ __typename: typename, description: 'English' })
    ).toEqual({ message: key });
    expect(catalogue[key]).toBeTruthy();
  });

  it("keeps the server's words as the detail of a refusal it doesn't know", () => {
    expect(
      hshRefusalText({
        __typename: 'HshSomethingNew',
        description: 'Something new went wrong',
      })
    ).toEqual({
      message: 'error.something-wrong',
      detail: 'Something new went wrong',
    });
  });

  it("shows the upload's own refusals in the user's language", () => {
    expect(
      uploadOutcome({
        __typename: 'UploadTenderToHshError',
        error: {
          __typename: 'UploadTenderNotConfirmed',
          description: 'Only a confirmed tender can be uploaded',
        },
      })
    ).toEqual({
      kind: 'refused',
      message: 'tender.sourcing.upload-not-confirmed',
    });
  });

  it("shows a GraphQL error as something went wrong, with the server's words as the detail", () => {
    expect(
      uploadResult({
        kind: 'graphqlError',
        message: 'Internal error',
        errors: [{ message: 'Internal error' }],
      })
    ).toEqual({
      kind: 'refused',
      message: 'error.something-wrong',
      detail: 'Internal error',
    });
  });
});

describe("OMS-REG-PRCM-HSH-03.35 an upload that stopped part way says why, then what reached HSH and what didn't", () => {
  const HSH_WORDS =
    'Health Supply Hub refused the request: No Content-Disposition `form-data` header (HTTP status 400 Bad Request)';
  const stoppedAt = (
    failedStep: HshUploadStep | null,
    kind: HshFailureKind = 'REJECTED',
    failedDocument: string | null = null
  ) =>
    uploadOutcome({
      __typename: 'UploadTenderToHshError',
      error: {
        __typename: 'HshUploadFailed',
        kind,
        failedStep,
        failedDocument,
        description: 'Health Supply Hub refused the upload',
        hshDescription: HSH_WORDS,
      },
    });

  it("says why in the user's language, then that the tender and its items are on HSH when a document wasn't sent, with HSH's words under it", () => {
    expect(stoppedAt('DOCUMENTS_FOR_SUPPLIERS')).toEqual({
      kind: 'failed',
      reason: 'error.hsh-rejected',
      partWay: 'tender.sourcing.hsh-part-way-documents',
      hshWords: HSH_WORDS,
    });
    expect(catalogue['tender.sourcing.hsh-part-way-documents']).toBe(
      "The tender and its items are on Health Supply Hub, but a document for suppliers couldn't be sent."
    );
  });

  it('names the document HSH refused, when the server says which', () => {
    expect(
      stoppedAt('DOCUMENTS_FOR_SUPPLIERS', 'REJECTED', 'Terms of supply.pdf')
    ).toMatchObject({
      kind: 'failed',
      reason: 'error.hsh-rejected',
      partWay: 'tender.sourcing.hsh-part-way-document-named',
    });
    expect(catalogue['tender.sourcing.hsh-part-way-document-named']).toBe(
      "The tender and its items are on Health Supply Hub, but the document for suppliers {{file}} couldn't be sent."
    );
  });

  it("tells a stop where HSH can't be reached from one where HSH refused", () => {
    for (const step of ['LINES', 'DOCUMENTS_FOR_SUPPLIERS'] as const) {
      const unreachable = stoppedAt(step, 'CANNOT_REACH');
      const refused = stoppedAt(step, 'REJECTED');
      expect(unreachable).toMatchObject({
        kind: 'failed',
        reason: 'error.hsh-unreachable',
      });
      expect(refused).toMatchObject({
        kind: 'failed',
        reason: 'error.hsh-rejected',
      });
      expect(unreachable).not.toEqual(refused);
    }
    expect(catalogue['error.hsh-unreachable']).not.toBe(
      catalogue['error.hsh-rejected']
    );
  });

  it("says the tender is on HSH when not every item was sent, whether HSH refused or couldn't be reached", () => {
    for (const kind of ['REJECTED', 'CANNOT_REACH'] as const)
      expect(stoppedAt('LINES', kind)).toMatchObject({
        kind: 'failed',
        partWay: 'tender.sourcing.hsh-part-way-items',
      });
    expect(catalogue['tender.sourcing.hsh-part-way-items']).toBe(
      'The tender is on Health Supply Hub, but not all of its items could be sent.'
    );
  });

  it('says uploading again sends the rest, and nothing twice', () => {
    expect(catalogue['tender.sourcing.hsh-part-way-send-rest']).toBe(
      'Upload again to send the rest: nothing is sent twice.'
    );
  });

  it('keeps the window open and reads the tender again, as part of it is on HSH', () => {
    expect(afterUpload(stoppedAt('LINES'))).toEqual({
      close: false,
      notice: false,
      reread: true,
    });
  });

  it('says only why, as before, when nothing is known to have reached HSH', () => {
    for (const step of ['TENDER_REQUEST', null] as const)
      expect(stoppedAt(step)).toEqual({
        kind: 'failed',
        reason: 'error.hsh-rejected',
        hshWords: HSH_WORDS,
      });
  });
});
