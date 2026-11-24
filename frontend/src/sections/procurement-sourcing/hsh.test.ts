import { describe, expect, it } from 'vitest';
import commonEn from '@/intl/locales/en/common.json';
import {
  blockerText,
  canPressUpload,
  checkMovedTender,
  hshChipLabel,
  hshLineText,
  hshRow,
  isUploadedToHsh,
  linkedToHsh,
  showsUploadAction,
  supplierHshBadges,
  unlinkedHshSuppliers,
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

// The Source tab of a tender advertised through Health Supply Hub
// (spec/procurement/hsh ui-surface H2, H3; rules § uploading a tender,
// § checking HSH, § what HSH locks). In these tests `t()` answers with the
// key, so a text is checked by the key it reads.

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
  suppliers: [supplier('Pacific Pharma', 'org-1')],
  now: NOW,
};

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
  unlinkedSuppliers: [],
  ...extra,
});

const tenderAt = (
  status: TenderStatus,
  extra: { advertisedDatetime?: string | null } = {}
) => ({
  status,
  advertisedDatetime: extra.advertisedDatetime ?? null,
  responseDeadlineDatetime: TOMORROW,
});

describe('OMS-REG-PRCM-HSH-03.1 uploading a confirmed tender on the HSH route puts it on HSH', () => {
  it('offers Upload to Health Supply Hub on a confirmed tender on the HSH route', () => {
    expect(showsUploadAction('CONFIRMED', 'HSH', false, true)).toBe(true);
    expect(routeRow('CONFIRMED', 'HSH', true, true, false)).toEqual({
      kind: 'hsh-confirmed',
    });
  });

  it('needs the create and edit ability', () => {
    expect(showsUploadAction('CONFIRMED', 'HSH', false, false)).toBe(false);
  });

  it('is not offered on the Other route', () => {
    expect(showsUploadAction('CONFIRMED', 'OTHER', false, true)).toBe(false);
  });

  it('nothing stops a ready tender', () => {
    expect(uploadBlockers(ready)).toEqual([]);
    expect(canPressUpload([], false)).toBe(true);
  });

  it('once uploaded, the route row shows the tender on HSH', () => {
    expect(routeRow('CONFIRMED', 'HSH', true, true, true)).toEqual({
      kind: 'hsh-uploaded',
    });
    expect(isUploadedToHsh({ hshUploadedDatetime: NOW.toISOString() })).toBe(
      true
    );
    expect(isUploadedToHsh({ hshUploadedDatetime: null })).toBe(false);
  });
});

describe("OMS-REG-PRCM-HSH-03.2 uploading a tender that isn't Confirmed is rejected", () => {
  it('offers Upload only at Confirmed', () => {
    for (const status of STATUSES.filter(s => s !== 'CONFIRMED'))
      expect(showsUploadAction(status, 'HSH', false, true)).toBe(false);
  });
});

describe('OMS-REG-PRCM-HSH-03.3 uploading a tender whose response deadline has passed is rejected', () => {
  it('stops the upload once the deadline has passed', () => {
    const blockers = uploadBlockers({ ...ready, responseDeadline: YESTERDAY });
    expect(blockers).toEqual([{ kind: 'deadline' }]);
    expect(canPressUpload(blockers, false)).toBe(false);
    expect(blockerText(blockers[0]!)).toBe(
      'tender.sourcing.upload-blocked-deadline'
    );
  });

  it("shows the server's rejection the same way", () => {
    expect(
      uploadOutcome({
        __typename: 'UploadTenderToHshError',
        error: {
          __typename: 'TenderResponseDeadlinePassed',
          description: 'The response deadline has passed',
        },
      })
    ).toEqual({ kind: 'blocked', blockers: [{ kind: 'deadline' }] });
  });
});

describe('OMS-REG-PRCM-HSH-03.4 uploading with an invited supplier not linked to HSH is rejected, naming the supplier', () => {
  it('stops the upload, naming each supplier with no HSH organisation id', () => {
    const blockers = uploadBlockers({
      ...ready,
      suppliers: [
        supplier('Pacific Pharma', 'org-1'),
        supplier('Island Medical', null),
        supplier('Reef Supplies', '  '),
      ],
    });
    expect(blockers).toEqual([
      { kind: 'supplier', name: 'Island Medical' },
      { kind: 'supplier', name: 'Reef Supplies' },
    ]);
    expect(canPressUpload(blockers, false)).toBe(false);
    expect(catalogue['tender.sourcing.upload-blocked-supplier']).toContain(
      '{{supplier}}'
    );
  });

  it('reads a blank HSH organisation id as not linked', () => {
    expect(linkedToHsh(supplier('A', 'org-1').supplier)).toBe(true);
    expect(linkedToHsh(supplier('A', null).supplier)).toBe(false);
    expect(linkedToHsh(supplier('A', '').supplier)).toBe(false);
  });

  it("names the suppliers in the server's rejection", () => {
    expect(
      uploadOutcome({
        __typename: 'UploadTenderToHshError',
        error: {
          __typename: 'SuppliersNotLinkedToHsh',
          description: "Some invited suppliers aren't linked",
          suppliers: ['Island Medical'],
        },
      })
    ).toEqual({
      kind: 'blocked',
      blockers: [{ kind: 'supplier', name: 'Island Medical' }],
    });
  });

  it('marks a supplier not linked to HSH in the list until the tender is uploaded', () => {
    const unlinked = supplier('Island Medical', null);
    expect(
      supplierHshBadges(unlinked, 'HSH', false, 'CONFIRMED').notOnHsh
    ).toBe(true);
    expect(supplierHshBadges(unlinked, 'HSH', true, 'CONFIRMED').notOnHsh).toBe(
      false
    );
    // Only on the HSH route, where it stops the upload.
    expect(
      supplierHshBadges(unlinked, 'OTHER', false, 'CONFIRMED').notOnHsh
    ).toBe(false);
    expect(
      supplierHshBadges(supplier('A', 'org-1'), 'HSH', false, 'PLANNING')
        .notOnHsh
    ).toBe(false);
  });
});

describe('hsh ui-surface H2: a supplier added by HSH is marked From Health Supply Hub', () => {
  it('marks only a supplier HSH added', () => {
    const fromHsh = supplier('A', 'org-1', { addedBy: 'HSH' });
    expect(supplierHshBadges(fromHsh, 'HSH', true, 'ADVERTISED').fromHsh).toBe(
      true
    );
    expect(
      supplierHshBadges(supplier('B', 'org-2'), 'HSH', true, 'ADVERTISED')
        .fromHsh
    ).toBe(false);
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
        route: 'OTHER',
        hshConnected: false,
        responseDeadline: YESTERDAY,
        suppliers: [supplier('Island Medical', null)],
        now: NOW,
      }).map(blockerText)
    ).toEqual([
      'tender.sourcing.upload-blocked-route',
      'tender.sourcing.upload-blocked-not-connected',
      'tender.sourcing.upload-blocked-deadline',
      'tender.sourcing.upload-blocked-supplier',
    ]);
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
          description: 'A document for suppliers has no file on the server',
          fileName: 'spec.pdf',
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
      hshDescription: 'Connection refused (os error 61)',
    },
  });

  it("shows the reason with HSH's own words", () => {
    expect(failed).toEqual({
      kind: 'failed',
      reason: "Health Supply Hub can't be reached",
      hshWords: 'Connection refused (os error 61)',
    });
  });

  it('leaves Upload available, to carry on', () => {
    // A failure adds no blocker, so Upload can be pressed again.
    expect(canPressUpload(uploadBlockers(ready), false)).toBe(true);
    expect(catalogue['tender.sourcing.upload-again']).toBe(
      'Upload again to carry on.'
    );
  });

  it('keeps the tender not uploaded: Upload, inviting and Return to Planning stay', () => {
    expect(showsUploadAction('CONFIRMED', 'HSH', false, true)).toBe(true);
    expect(showsReturnToPlanning('CONFIRMED', true, false)).toBe(true);
    expect(canChangeSuppliers('CONFIRMED', true, false)).toBe(true);
  });
});

describe('OMS-REG-PRCM-HSH-03.12 uploading a tender already uploaded is rejected', () => {
  it('offers no Upload once uploaded', () => {
    expect(showsUploadAction('CONFIRMED', 'HSH', true, true)).toBe(false);
  });

  it('closes the window and re-reads the tender when someone else uploaded it first', () => {
    expect(
      uploadOutcome({
        __typename: 'UploadTenderToHshError',
        error: {
          __typename: 'TenderAlreadyUploadedToHsh',
          description: 'The tender is already on Health Supply Hub',
        },
      })
    ).toEqual({ kind: 'already' });
  });
});

describe('OMS-REG-PRCM-HSH-03.13 a completed upload records when and by whom', () => {
  it('says who uploaded it and when while it is a draft on HSH', () => {
    const row = hshRow(tenderAt('CONFIRMED'), check('DRAFT'), NOW);
    expect(row.line).toEqual({ kind: 'uploaded' });
    expect(
      hshLineText(
        row.line,
        { username: 'admin', datetime: '24/11/2026 10:00' },
        { date: iso => iso, datetime: iso => iso }
      )
    ).toBe('tender.sourcing.hsh-uploaded-line');
    expect(catalogue['tender.sourcing.hsh-uploaded-line']).toBe(
      'Uploaded by {{user}} on {{datetime}}. Publish it on Health Supply Hub so suppliers can see it.'
    );
  });
});

describe('OMS-REG-PRCM-HSH-03.14 a tender with no invited suppliers can be uploaded', () => {
  it('nothing stops a tender with no suppliers', () => {
    expect(uploadBlockers({ ...ready, suppliers: [] })).toEqual([]);
  });
});

describe('OMS-REG-PRCM-HSH-04.1 an uploaded tender still a draft on HSH stays Confirmed', () => {
  it('shows Draft on Health Supply Hub, and the tender is not re-read', () => {
    const draft = check('DRAFT');
    expect(hshRow(tenderAt('CONFIRMED'), draft, NOW).chip).toBe('draft');
    expect(hshChipLabel('draft')).toBe('tender.sourcing.hsh-draft');
    expect(checkMovedTender(draft, 'CONFIRMED')).toBe(false);
  });
});

describe('OMS-REG-PRCM-HSH-04.2 a check that finds the tender published moves it to Advertised', () => {
  it('re-reads the tender once the check has moved it', () => {
    const open = check('OPEN', {
      tender: { id: 't1', status: 'ADVERTISED' },
    });
    expect(checkMovedTender(open, 'CONFIRMED')).toBe(true);
    expect(checkMovedTender(open, 'ADVERTISED')).toBe(false);
    expect(checkMovedTender(undefined, 'CONFIRMED')).toBe(false);
  });

  it("shows Accepting quotes on Health Supply Hub with HSH's published date and closing date", () => {
    const row = hshRow(
      tenderAt('ADVERTISED', { advertisedDatetime: '2026-11-20T09:00:00Z' }),
      check('OPEN', {
        publishedDatetime: '2026-11-20T09:30:00Z',
        closingDatetime: TOMORROW,
      }),
      NOW
    );
    expect(row).toEqual({
      chip: 'open',
      line: {
        kind: 'due',
        published: '2026-11-20T09:30:00Z',
        closing: TOMORROW,
      },
    });
    expect(
      hshLineText(
        row.line,
        { username: '', datetime: '' },
        { date: iso => iso, datetime: iso => iso }
      )
    ).toBe('tender.sourcing.hsh-published-quotes-due');
  });

  it('reads "Quotes closed" once HSH has closed it', () => {
    const row = hshRow(
      tenderAt('ADVERTISED', { advertisedDatetime: '2026-11-20T09:00:00Z' }),
      check('CLOSED', { closingDatetime: TOMORROW }),
      NOW
    );
    expect(row).toEqual({
      chip: 'closed',
      line: { kind: 'closed', closing: TOMORROW },
    });
  });

  it("says when HSH's closing date differs from the tender's response deadline", () => {
    const changed = '2026-11-30T10:00:00Z';
    const row = hshRow(
      tenderAt('ADVERTISED', { advertisedDatetime: '2026-11-20T09:00:00Z' }),
      check('OPEN', {
        publishedDatetime: '2026-11-20T09:00:00Z',
        closingDatetime: changed,
      }),
      NOW
    );
    expect(row.closesOn).toBe(changed);
    // The same instant written another way is not a change.
    expect(
      hshRow(
        tenderAt('CONFIRMED'),
        check('DRAFT', { closingDatetime: '2026-11-25T10:00:00.000+00:00' }),
        NOW
      ).closesOn
    ).toBeUndefined();
  });
});

describe("OMS-REG-PRCM-HSH-04.7 a check that can't reach HSH changes nothing, and says so", () => {
  it("shows Health Supply Hub not reachable with the tender's own dates", () => {
    expect(hshRow(tenderAt('CONFIRMED'), check('UNREACHABLE'), NOW)).toEqual({
      chip: 'not-reachable',
      line: { kind: 'uploaded' },
    });
    expect(
      hshRow(
        tenderAt('ADVERTISED', { advertisedDatetime: '2026-11-20T09:00:00Z' }),
        check('UNREACHABLE'),
        NOW
      )
    ).toEqual({
      chip: 'not-reachable',
      line: {
        kind: 'due',
        published: '2026-11-20T09:00:00Z',
        closing: TOMORROW,
      },
    });
    expect(hshChipLabel('not-reachable')).toBe(
      'tender.sourcing.hsh-not-reachable'
    );
  });

  it('does not re-read the tender: its status is unchanged', () => {
    expect(checkMovedTender(check('UNREACHABLE'), 'CONFIRMED')).toBe(false);
  });

  it('reads a server no longer connected to HSH, or a tender HSH no longer has, the same way', () => {
    for (const state of ['NOT_CONNECTED', 'NOT_FOUND'] as const)
      expect(hshRow(tenderAt('CONFIRMED'), check(state), NOW).chip).toBe(
        'not-reachable'
      );
  });

  it("shows the tender's own dates and no chip while the check is pending", () => {
    expect(hshRow(tenderAt('CONFIRMED'), undefined, NOW)).toEqual({
      line: { kind: 'uploaded' },
    });
  });
});

describe('OMS-REG-PRCM-HSH-04.8 a tender withdrawn on HSH keeps its status, and shows HSH status', () => {
  it("shows Withdrawn (or Cancelled) on Health Supply Hub, and leaves the tender's status", () => {
    const withdrawn = check('WITHDRAWN', {
      tender: { id: 't1', status: 'ADVERTISED' },
      publishedDatetime: '2026-11-20T09:00:00Z',
      closingDatetime: TOMORROW,
    });
    const tender = tenderAt('ADVERTISED', {
      advertisedDatetime: '2026-11-20T09:00:00Z',
    });
    expect(hshRow(tender, withdrawn, NOW).chip).toBe('withdrawn');
    expect(checkMovedTender(withdrawn, 'ADVERTISED')).toBe(false);
    expect(hshRow(tender, { ...withdrawn, state: 'CANCELLED' }, NOW).chip).toBe(
      'cancelled'
    );
  });
});

describe("OMS-REG-PRCM-HSH-04.9 a check lists the suppliers on HSH that aren't linked to a supplier in mSupply", () => {
  const found = check('OPEN', {
    unlinkedSuppliers: [
      { id: 'org-9', code: 'X9', name: 'Lagoon Traders' },
      { id: 'org-8', code: 'X8', name: 'Atoll Health' },
    ],
  });

  it('lists them by HSH name from upload until quotes are downloaded', () => {
    expect(unlinkedHshSuppliers(found, 'CONFIRMED')).toEqual([
      'Lagoon Traders',
      'Atoll Health',
    ]);
    expect(unlinkedHshSuppliers(found, 'ADVERTISED')).toHaveLength(2);
    expect(unlinkedHshSuppliers(found, 'RESPONSES_RECEIVED')).toEqual([]);
    expect(unlinkedHshSuppliers(undefined, 'CONFIRMED')).toEqual([]);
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

describe('OMS-REG-PRCM-HSH-05.3 before upload, a supplier can be invited and removed by hand', () => {
  it('shows Add suppliers and lets rows be selected for Remove', () => {
    for (const status of ['PLANNING', 'CONFIRMED'] as const) {
      expect(canChangeSuppliers(status, true, false)).toBe(true);
      expect(
        addSuppliersAction(status, 'COMPETITIVE', 1, true, false).shown
      ).toBe(true);
    }
  });
});

describe('OMS-REG-PRCM-HSH-05.4 once uploaded, inviting a supplier by hand is rejected', () => {
  it('shows no Add suppliers once uploaded', () => {
    for (const status of ['CONFIRMED', 'ADVERTISED'] as const)
      expect(
        addSuppliersAction(status, 'COMPETITIVE', 1, true, true).shown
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

describe('hsh ui-surface H2: the route row in Planning', () => {
  it('shows the HSH text under the switch while it is on', () => {
    expect(routeRow('PLANNING', 'HSH', true, true)).toMatchObject({
      showsHshText: true,
      showsOtherText: false,
    });
    expect(routeRow('PLANNING', 'OTHER', true, true)).toMatchObject({
      showsHshText: false,
      showsOtherText: true,
    });
    expect(catalogue['tender.sourcing.route-hsh']).toBe(
      'Suppliers see this tender on Health Supply Hub once it is uploaded and published there. Invite suppliers linked to Health Supply Hub before you upload.'
    );
  });

  it('shows nothing of HSH at Finalised', () => {
    expect(routeRow('FINALISED', 'HSH', true, true, true)).toEqual({
      kind: 'none',
    });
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

describe('OMS-REG-PRCM-HSH-03.16 a completed upload shows one success message; the route row says to publish it, with Open on Health Supply Hub', () => {
  it('a completed upload shows one success message, saying only that it was uploaded', () => {
    expect(
      uploadOutcome({
        __typename: 'TenderNode',
        id: 't1',
        status: 'CONFIRMED',
        hshUploadedDatetime: NOW.toISOString(),
      })
    ).toEqual({ kind: 'uploaded' });
    const notice = uploadedNotice();
    expect(notice).toEqual({
      text: 'tender.sourcing.uploaded-to-hsh',
      testId: 'tender-source-uploaded-success',
      atStatus: 'CONFIRMED',
    });
    // Shown while the tender is Confirmed; a check that finds it published
    // moves it on and clears it.
    expect(visibleNotice(notice, 'CONFIRMED')).toBe(notice);
    expect(visibleNotice(notice, 'ADVERTISED')).toBeUndefined();
    // Publishing it, and the link to it, are the route row's: not repeated.
    expect(catalogue['tender.sourcing.uploaded-to-hsh']).toBe(
      'Uploaded to Health Supply Hub.'
    );
  });

  it('the route row, not the message, says to publish it there', () => {
    expect(catalogue['tender.sourcing.hsh-uploaded-line']).toBe(
      'Uploaded by {{user}} on {{datetime}}. Publish it on Health Supply Hub so suppliers can see it.'
    );
    expect(catalogue['tender.sourcing.open-on-hsh']).toBe(
      'Open on Health Supply Hub'
    );
  });

  it("the link's words differ from the chip HSH's Open status shows", () => {
    expect(hshChipLabel('open')).toBe('tender.sourcing.hsh-accepting-quotes');
    expect(catalogue['tender.sourcing.hsh-accepting-quotes']).not.toBe(
      catalogue['tender.sourcing.open-on-hsh']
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
    contractPeriodDays: null,
    contractEndDate: null,
    responseDeadlineDatetime: '2026-12-18T01:00:00Z',
  };

  it('gives the tender, its counts and the values worth checking', () => {
    const { sent } = uploadSummary(
      tender,
      { lines: 7, documents: 1, suppliers: 0 },
      'DAP'
    );
    expect(sent.map(row => [row.label, row.value])).toEqual([
      ['label.tender', 'Gloves 2027'],
      ['label.items', 'tender.sourcing.summary-items'],
      ['label.documents-for-suppliers', 'tender.sourcing.summary-documents'],
      ['label.invited-suppliers', 'label.none'],
      ['label.method', 'tender.plan.method-rft'],
      ['label.incoterm', 'tender.plan.incoterm-dap'],
      ['label.term', 'label.one-off-purchase'],
    ]);
  });

  it('says None for no documents, Not set for no Incoterm, and No term', () => {
    const { sent } = uploadSummary(
      { ...tender, term: null },
      { lines: 1, documents: 0, suppliers: 2 },
      null
    );
    const value = (label: string) =>
      sent.find(row => row.label === label)?.value;
    expect(value('label.documents-for-suppliers')).toBe('label.none');
    expect(value('label.invited-suppliers')).toBe('2');
    expect(value('label.incoterm')).toBe('label.not-set');
    expect(value('label.term')).toBe('tender.plan.term-none');
  });

  it('a direct-contracting tender reads Direct contracting', () => {
    const { sent } = uploadSummary(
      { ...tender, sourcingType: 'DIRECT_CONTRACTING', method: null },
      { lines: 1, documents: 0, suppliers: 1 },
      null
    );
    expect(sent.find(row => row.label === 'label.method')?.value).toBe(
      'label.direct-contracting'
    );
  });

  it('suppliers see it once it is published on HSH, and until quotes close', () => {
    const { seen } = uploadSummary(
      tender,
      { lines: 1, documents: 0, suppliers: 0 },
      null
    );
    expect(seen.map(row => row.label)).toEqual([
      'tender.sourcing.upload-advertised-from',
      'tender.sourcing.quotes-close',
    ]);
    expect(seen[0]!.value).toBe('tender.sourcing.upload-when-published');
    expect(seen[1]!.value).not.toBe('label.not-set');
    expect(
      uploadSummary(
        { ...tender, responseDeadlineDatetime: null },
        { lines: 1, documents: 0, suppliers: 0 },
        null
      ).seen[1]!.value
    ).toBe('label.not-set');
  });
});
