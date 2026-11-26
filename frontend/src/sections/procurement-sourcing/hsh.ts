import {
  isForbidden,
  missingPermissions,
  reportPermissionDenied,
  type GraphqlResult,
} from '@/api/graphql';
import { localisedDateTime, t, tPlural } from '@/intl';
import { methodChoiceLabel } from '../procurement/basics/tenderBasics';
import {
  calendarDaysUntil,
  termText,
} from '../procurement/frame/tenderDetails';
import type { Incoterm } from '../procurement-plan/planDetails';
import type { TenderFrameFragment } from '../procurement/tender.generated';
import type { PageNotice } from '../procurement/frame/TenderPageContext';
import {
  deadlinePassed,
  type AdvertisingRoute,
  type TenderStatus,
} from './invitedSuppliers';
import type {
  CheckTenderOnHshResult,
  DownloadTenderQuotesFromHshResult,
  UploadTenderToHshResult,
} from './tenderHsh.generated';

// The Source tab of a tender advertised through Health Supply Hub, as pure
// functions (spec/procurement/hsh ui-surface H2, H3; rules § uploading a
// tender, § publishing on HSH, § checking HSH, § what HSH locks), worded as
// the tenders prototype words them: who is offered Upload, what stops it and
// what its answer means, and the stage page shown while no supplier is
// listed: its heading, its line, its dates and its Download bids hint.

export type HshCheck = Extract<
  CheckTenderOnHshResult['checkTenderOnHsh'],
  { __typename: 'TenderHshCheckNode' }
>;
export type HshState = HshCheck['state'];

/** A tender counts as uploaded once every part of its upload reached HSH. */
export const isUploadedToHsh = (
  tender: Pick<TenderFrameFragment, 'hshUploadedDatetime'> | undefined
): boolean => !!tender?.hshUploadedDatetime;

// ── Upload to Health Supply Hub ─────────────────────────────────────────────

/**
 * Upload to Health Supply Hub, under the stage page's dates: only at
 * Confirmed, on the HSH route, and with the create and edit ability (rules
 * § abilities). An uploaded tender still Confirmed, because publishing it
 * stopped, is offered it again: uploading again publishes it.
 */
export const showsUploadAction = (
  status: TenderStatus | undefined,
  route: AdvertisingRoute | undefined,
  canMutate: boolean
): boolean => status === 'CONFIRMED' && route === 'HSH' && canMutate;

/** What stops an upload; the server checks each again. */
export type UploadBlocker =
  { kind: 'route' } | { kind: 'not-connected' } | { kind: 'deadline' };

/**
 * What stops the upload, in the window's order: the route isn't HSH, the
 * server isn't connected to HSH, and the response deadline has passed. The
 * deadline doesn't stop an upload that only has publishing left: the tender
 * is on HSH already, and can't go back to Planning.
 */
export const uploadBlockers = (input: {
  route: AdvertisingRoute | undefined;
  hshConnected: boolean;
  responseDeadline: string | null | undefined;
  uploaded: boolean;
  now: Date;
}): UploadBlocker[] => [
  ...(input.route !== 'HSH' ? [{ kind: 'route' } as const] : []),
  ...(!input.hshConnected ? [{ kind: 'not-connected' } as const] : []),
  ...(!input.uploaded && deadlinePassed(input.responseDeadline, input.now)
    ? [{ kind: 'deadline' } as const]
    : []),
];

export const blockerText = (blocker: UploadBlocker): string => {
  switch (blocker.kind) {
    case 'route':
      return t('tender.sourcing.upload-blocked-route');
    case 'not-connected':
      return t('tender.sourcing.upload-blocked-not-connected');
    case 'deadline':
      return t('tender.sourcing.upload-blocked-deadline');
  }
};

/** Upload is pressed only with nothing stopping it, and not while uploading. */
export const canPressUpload = (
  blockers: readonly UploadBlocker[],
  uploading: boolean
): boolean => blockers.length === 0 && !uploading;

/**
 * The answer to an upload:
 *
 * - `uploaded`: every part reached HSH and HSH published it.
 * - `blocked`: the server found what the window checks for (another user
 *   changed something since the window read it).
 * - `failed`: HSH couldn't be reached or refused part of it. What was sent
 *   stays on HSH, and uploading again carries on.
 * - `not-published`: every part reached HSH, but publishing failed. Uploading
 *   again, or reopening the Source tab, publishes it.
 * - `already`: someone else uploaded and published it in the meantime.
 * - `refused`: anything else, with the server's reason.
 * - `none`: no answer to show (the request didn't reach the server, or the
 *   user lacks the ability, which the app reports itself).
 */
export type UploadOutcome =
  | { kind: 'uploaded' }
  | { kind: 'blocked'; blockers: UploadBlocker[] }
  | { kind: 'failed'; reason: string; hshWords: string }
  | { kind: 'not-published'; reason: string; hshWords: string }
  | { kind: 'already' }
  | { kind: 'refused'; message: string }
  | { kind: 'none' };

export const uploadOutcome = (
  response: UploadTenderToHshResult['uploadTenderToHsh']
): UploadOutcome => {
  if (response.__typename === 'TenderNode') return { kind: 'uploaded' };
  const { error } = response;
  switch (error.__typename) {
    case 'TenderNotAdvertisedThroughHsh':
      return { kind: 'blocked', blockers: [{ kind: 'route' }] };
    case 'HshNotConnected':
      return { kind: 'blocked', blockers: [{ kind: 'not-connected' }] };
    case 'TenderResponseDeadlinePassed':
      return { kind: 'blocked', blockers: [{ kind: 'deadline' }] };
    case 'HshUploadFailed':
      return {
        kind: 'failed',
        reason: error.description,
        hshWords: error.hshDescription,
      };
    case 'HshPublishFailed':
      return {
        kind: 'not-published',
        reason: error.description,
        hshWords: error.hshDescription,
      };
    case 'TenderAlreadyUploadedToHsh':
      return { kind: 'already' };
    case 'TenderDocumentFileMissing':
      return {
        kind: 'refused',
        message: t('tender.sourcing.upload-document-missing', {
          file: error.fileName,
        }),
      };
    case 'RecordNotFound':
    case 'RecordBelongsToAnotherStore':
    case 'UploadTenderNotConfirmed':
      return { kind: 'refused', message: error.description };
  }
};

/** One row of a list of facts: a label beside its value. */
/**
 * A labelled fact in the Upload window or the stage page's dates card. `note`
 * follows the value in the muted text colour, as the tenders prototype draws
 * the days left: "20/12/2026, 15:00 (in 25 days)".
 */
export type UploadFact = {
  label: string;
  value: string;
  note?: string;
  testId: string;
};

/**
 * "Quotes close", or "Quotes closed" once closed; "Bids …" on an RFT, by the
 * tender page's wording context.
 */
export const closesLabel = (closed: boolean): string =>
  closed
    ? t('tender.sourcing.quotes-closed')
    : t('tender.sourcing.quotes-close');

/**
 * The Upload window's two lists, as the tenders prototype lays them out: what
 * is sent (the tender, its items and documents for suppliers, then the values
 * worth checking: method, Incoterm and term) and what suppliers see (when it
 * is advertised, and when bids or quotes close). Uploading publishes it at
 * once, as HSH has no scheduled publishing, so suppliers see it as soon as it
 * is uploaded. A count still loading is blank.
 */
export const uploadSummary = (
  tender: Pick<
    TenderFrameFragment,
    | 'description'
    | 'sourcingType'
    | 'method'
    | 'term'
    | 'contractPeriodYears'
    | 'contractPeriodMonths'
    | 'contractEndDate'
    | 'responseDeadlineDatetime'
  >,
  counts: { lines: number | undefined; documents: number | undefined },
  incoterm: Incoterm | null | undefined
): { sent: UploadFact[]; seen: UploadFact[] } => {
  const method =
    tender.sourcingType === 'DIRECT_CONTRACTING'
      ? methodChoiceLabel('DIRECT_CONTRACTING')
      : tender.method
        ? methodChoiceLabel(tender.method)
        : t('label.not-set');
  return {
    sent: [
      {
        label: t('label.tender'),
        value: tender.description ?? '',
        testId: 'tender-upload-description',
      },
      {
        label: t('label.items'),
        value:
          counts.lines === undefined
            ? ''
            : tPlural('tender.sourcing.summary-items', counts.lines),
        testId: 'tender-upload-items',
      },
      {
        label: t('label.documents-for-suppliers'),
        value:
          counts.documents === undefined
            ? ''
            : counts.documents === 0
              ? t('label.none')
              : tPlural('tender.sourcing.summary-documents', counts.documents),
        testId: 'tender-upload-documents',
      },
      {
        label: t('label.method'),
        value: method,
        testId: 'tender-upload-method',
      },
      {
        label: t('label.incoterm'),
        value: incoterm ?? t('label.not-set'),
        testId: 'tender-upload-incoterm',
      },
      {
        label: t('label.term'),
        value: termText(tender) || t('tender.plan.term-none'),
        testId: 'tender-upload-term',
      },
    ],
    seen: [
      {
        label: t('tender.sourcing.upload-advertised-from'),
        value: t('tender.sourcing.hsh-when-uploaded'),
        testId: 'tender-upload-advertised-from',
      },
      {
        label: closesLabel(false),
        value: tender.responseDeadlineDatetime
          ? localisedDateTime(tender.responseDeadlineDatetime)
          : t('label.not-set'),
        testId: 'tender-upload-closes',
      },
    ],
  };
};

/** The answer to the request as a whole, for `uploadOutcome`. */
export const uploadResult = (
  result: GraphqlResult<UploadTenderToHshResult>
): UploadOutcome => {
  if (result.kind === 'graphqlError') {
    if (isForbidden(result.errors)) {
      reportPermissionDenied(missingPermissions(result.errors));
      return { kind: 'none' };
    }
    return { kind: 'refused', message: result.errors[0]?.message ?? '' };
  }
  if (result.kind !== 'success') return { kind: 'none' };
  return uploadOutcome(result.data.uploadTenderToHsh);
};

/**
 * After uploading: says only what changed, "Uploaded to Health Supply Hub.",
 * as the tenders prototype's notices do. The page under it says to invite
 * suppliers there. Shown at the top of the page while the tender is
 * Advertised, which uploading makes it.
 */
export const uploadedNotice = (): PageNotice => ({
  text: t('tender.sourcing.uploaded-to-hsh'),
  testId: 'tender-source-uploaded-success',
  atStatus: 'ADVERTISED',
});

// ── The stage page ──────────────────────────────────────────────────────────

/**
 * Where a tender on the HSH route has got to, for the page the Source tab
 * shows while no supplier is listed (the tenders prototype's stages):
 *
 * - `planning`: still planned; suppliers are invited on HSH once uploaded.
 * - `upload`: Confirmed, to upload.
 * - `publish`: uploaded, but publishing it stopped: to upload again.
 * - `waiting`: published, before the deadline.
 * - `closed`: the deadline has passed, or HSH closed it.
 */
export type HshStage = 'planning' | 'upload' | 'publish' | 'waiting' | 'closed';

export const hshStage = (
  tender: Pick<TenderFrameFragment, 'status' | 'responseDeadlineDatetime'>,
  uploaded: boolean,
  check: Pick<HshCheck, 'state'> | undefined,
  now: Date
): HshStage => {
  if (tender.status === 'PLANNING') return 'planning';
  if (tender.status === 'CONFIRMED') return uploaded ? 'publish' : 'upload';
  return check?.state === 'CLOSED' ||
    deadlinePassed(tender.responseDeadlineDatetime, now)
    ? 'closed'
    : 'waiting';
};

/** The stage page's heading: the step to do now, or what is awaited. */
export const hshStageHeading = (stage: HshStage): string => {
  switch (stage) {
    case 'planning':
      return t('tender.sourcing.hsh-stage-planning');
    case 'upload':
    case 'publish':
      return t('tender.sourcing.hsh-stage-upload');
    case 'waiting':
      return t('tender.sourcing.hsh-stage-waiting-quotes');
    case 'closed':
      return t('tender.sourcing.hsh-stage-closed-quotes');
  }
};

/**
 * The line under the heading: what happens next. Once uploaded it says to
 * invite suppliers on HSH, as open mSupply invites no one there.
 */
export const hshStageLead = (stage: HshStage): string => {
  switch (stage) {
    case 'planning':
      return t('tender.sourcing.hsh-lead-planning');
    case 'upload':
      return t('tender.sourcing.hsh-lead-upload');
    case 'publish':
      return t('tender.sourcing.hsh-lead-publish');
    case 'waiting':
      return t('tender.sourcing.hsh-lead-waiting-quotes');
    case 'closed':
      return t('tender.sourcing.hsh-lead-closed-quotes');
  }
};

// Stands in for the date in the countdown strings, so the countdown can be
// split off it and drawn muted after the date.
const DATE_MARK = '\u0001';

/**
 * A deadline and how many calendar days are left, as the header counts them:
 * "(today)", "(tomorrow)", "(in 3 days)", split so the count follows the date
 * in a muted note. No note once it has passed.
 */
const withDaysLeft = (
  iso: string,
  now: Date
): Pick<UploadFact, 'value' | 'note'> => {
  const value = localisedDateTime(iso);
  const due = new Date(iso);
  if (due.getTime() <= now.getTime()) return { value };
  const days = calendarDaysUntil(due, now);
  const full =
    days === 0
      ? t('tender.details.due-today', { datetime: DATE_MARK })
      : days === 1
        ? t('tender.details.due-tomorrow', { datetime: DATE_MARK })
        : tPlural('tender.details.due-in-days', days, { datetime: DATE_MARK });
  return { value, note: full.replace(DATE_MARK, '').trim() };
};

/**
 * The stage page's dates card, from confirming on (none while planning):
 * when suppliers can see it (as soon as it is uploaded, then the date HSH
 * published it), until the deadline passes, and when bids or quotes close,
 * with the days left. The closing date is HSH's once a check has read it.
 */
export const hshStageDates = (
  stage: HshStage,
  tender: Pick<
    TenderFrameFragment,
    | 'sourcingType'
    | 'method'
    | 'advertisedDatetime'
    | 'responseDeadlineDatetime'
  >,
  check: Pick<HshCheck, 'closingDatetime'> | undefined,
  now: Date
): UploadFact[] => {
  if (stage === 'planning') return [];
  const closing = check?.closingDatetime ?? tender.responseDeadlineDatetime;
  const advertised: UploadFact[] =
    stage === 'closed'
      ? []
      : [
          {
            label: t('tender.sourcing.upload-advertised-from'),
            value:
              stage === 'waiting' && tender.advertisedDatetime
                ? localisedDateTime(tender.advertisedDatetime)
                : t('tender.sourcing.hsh-when-uploaded'),
            testId: 'tender-source-hsh-advertised-from',
          },
        ];
  return [
    ...advertised,
    {
      label: closesLabel(stage === 'closed'),
      ...(closing ? withDaysLeft(closing, now) : { value: t('label.not-set') }),
      testId: 'tender-source-hsh-closes',
    },
  ];
};

// ── Download bids ───────────────────────────────────────────────────────────

const DOWNLOADABLE: readonly TenderStatus[] = [
  'ADVERTISED',
  'RESPONSES_RECEIVED',
  'EVALUATION',
  'NEGOTIATION_AND_AWARD',
];

/**
 * Download bids, once the tender is uploaded and published, until it is
 * finalised (hsh rules § what HSH locks), to a user who can create and edit
 * tenders and view suppliers' quotes (rules § abilities).
 */
export const showsDownloadAction = (
  status: TenderStatus | undefined,
  route: AdvertisingRoute | null | undefined,
  uploaded: boolean,
  abilities: { mutate: boolean; viewQuotes: boolean }
): boolean =>
  route === 'HSH' &&
  uploaded &&
  !!status &&
  DOWNLOADABLE.includes(status) &&
  abilities.mutate &&
  abilities.viewQuotes;

/**
 * Download bids is greyed out on an advertised tender until the deadline has
 * passed or HSH has closed it, as the tenders prototype has it. From
 * Responses Received it is always open: downloading again loads what is new.
 */
export const downloadLocked = (
  status: TenderStatus | undefined,
  stage: HshStage | undefined
): boolean => status === 'ADVERTISED' && stage !== 'closed';

/**
 * Why Download bids is greyed out: "Available after the deadline, …". None
 * once it can be pressed.
 */
export const downloadHint = (
  locked: boolean,
  closing: string | null | undefined
): string | undefined =>
  locked && closing
    ? t('tender.sourcing.download-after-deadline', {
        datetime: localisedDateTime(closing),
      })
    : undefined;

type DownloadNode = Extract<
  DownloadTenderQuotesFromHshResult['downloadTenderQuotesFromHsh'],
  { __typename: 'TenderHshDownloadNode' }
>;
type NotLoaded = DownloadNode['notLoaded'][number];

/**
 * One thing a download couldn't load, or loaded without a detail, and what to
 * do about it. Suppliers are linked to Health Supply Hub, and made visible in
 * a store, in legacy mSupply (hsh rules § linking suppliers to HSH).
 */
export const notLoadedText = (item: NotLoaded): string => {
  const organisation = [item.hshName, item.hshCode]
    .filter((part): part is string => !!part?.trim())
    .join(' · ');
  switch (item.reason) {
    case 'UNLINKED_ORGANISATION':
      return t('tender.sourcing.hsh-not-linked', { organisation });
    case 'SEVERAL_SUPPLIERS_LINKED':
      return t('tender.sourcing.hsh-linked-twice', {
        organisation,
        suppliers: item.suppliers.join(', '),
      });
    case 'SUPPLIER_NOT_VISIBLE':
      return t('tender.sourcing.hsh-not-visible', {
        supplier: item.supplier ?? organisation,
      });
    case 'CURRENCY_MISSING':
      return tPlural(
        'tender.sourcing.hsh-currency-missing',
        item.quoteCount ?? 0,
        {
          supplier: item.supplier ?? '',
          currency: item.currency ?? '',
        }
      );
    case 'MANUFACTURER_NOT_LISTED':
      return tPlural(
        'tender.sourcing.hsh-manufacturer-not-listed',
        item.quoteCount ?? 0,
        { supplier: item.supplier ?? '' }
      );
  }
};

/**
 * The notice a download leaves, as the tenders prototype words it: how many
 * bids came from how many suppliers, and who was added from Health Supply
 * Hub; then, listed under it, what wasn't loaded. With nothing loaded it says
 * whether no one submitted (the tender can be finalised with No Quotes
 * Received, hsh rules § statuses), that bids were submitted but none could
 * load (the reasons listed under it), or that nothing was new.
 */
export const downloadNotice = (download: DownloadNode): PageNotice => {
  const details = download.notLoaded.map(notLoadedText);
  const sentences: string[] = [];
  if (download.quoteCount > 0) {
    sentences.push(
      tPlural('tender.sourcing.hsh-downloaded', download.quoteCount, {
        suppliers: tPlural(
          'tender.sourcing.hsh-downloaded-suppliers',
          download.supplierCount
        ),
      })
    );
  } else if (download.submittedSupplierCount === 0) {
    sentences.push(t('tender.sourcing.hsh-none-submitted'));
  } else if (details.length > 0) {
    // Bids were submitted but none could load: say so, with the reasons
    // listed under it, rather than that nothing was new.
    sentences.push(t('tender.sourcing.hsh-none-loaded'));
  } else if (
    download.addedSuppliers.length === 0 &&
    download.documentCount === 0
  ) {
    // Only when nothing at all came: a supplier or attachment that came is
    // news, said in its own sentence below.
    sentences.push(t('tender.sourcing.hsh-nothing-new'));
  }
  if (download.addedSuppliers.length > 0) {
    sentences.push(
      tPlural('tender.sourcing.hsh-added', download.addedSuppliers.length, {
        names: download.addedSuppliers.join(', '),
      })
    );
  }
  if (download.documentCount > 0) {
    sentences.push(
      tPlural(
        'tender.sourcing.hsh-downloaded-documents',
        download.documentCount
      )
    );
  }
  return {
    text: sentences.join(' '),
    testId: 'tender-source-downloaded',
    atStatus: download.tender.status,
    severity: details.length > 0 ? 'warning' : 'success',
    details,
  };
};

/**
 * The answer to a download:
 *
 * - `downloaded`: its notice, and whether to open Evaluate, as the tenders
 *   prototype does once bids have arrived.
 * - `refused`: why, with Health Supply Hub's own words when it gave any.
 * - `none`: no answer to show (the request didn't reach the server, or the
 *   user lacks an ability, which the app reports itself).
 */
export type DownloadOutcome =
  | { kind: 'downloaded'; notice: PageNotice; openEvaluate: boolean }
  | { kind: 'refused'; message: string; hshWords?: string }
  | { kind: 'none' };

export const downloadOutcome = (
  result: GraphqlResult<DownloadTenderQuotesFromHshResult>
): DownloadOutcome => {
  if (result.kind === 'graphqlError') {
    if (isForbidden(result.errors)) {
      reportPermissionDenied(missingPermissions(result.errors));
      return { kind: 'none' };
    }
    return { kind: 'refused', message: result.errors[0]?.message ?? '' };
  }
  if (result.kind !== 'success') return { kind: 'none' };
  const response = result.data.downloadTenderQuotesFromHsh;
  if (response.__typename === 'TenderHshDownloadNode') {
    return {
      kind: 'downloaded',
      notice: downloadNotice(response),
      openEvaluate: response.quoteCount > 0,
    };
  }
  const { error } = response;
  switch (error.__typename) {
    case 'HshQuotesNotClosed':
      return {
        kind: 'refused',
        message:
          error.state === 'OPEN'
            ? t('tender.sourcing.download-after-deadline', {
                datetime: localisedDateTime(error.closingDatetime),
              })
            : t('tender.sourcing.hsh-download-not-closed'),
      };
    case 'HshQuotesNotReleased':
      return {
        kind: 'refused',
        message: t('tender.sourcing.hsh-download-not-released'),
      };
    case 'HshDownloadFailed':
      return {
        kind: 'refused',
        message: error.description,
        hshWords: error.hshDescription,
      };
    case 'HshNotConnected':
      return {
        kind: 'refused',
        message: t('tender.sourcing.upload-blocked-not-connected'),
      };
    case 'HshTenderNotFound':
    case 'TenderNotUploadedToHsh':
    case 'TenderIsFinalised':
    case 'RecordNotFound':
    case 'RecordBelongsToAnotherStore':
      return { kind: 'refused', message: error.description };
  }
};

/**
 * "Download quotes", or "Download bids" on an RFT by the tender page's
 * wording context.
 */
export const downloadLabel = (): string => t('tender.sourcing.download-quotes');

// ── Where the tender has got to on HSH ──────────────────────────────────────

/**
 * A status chip beside Open on Health Supply Hub, only for what the stage
 * heading doesn't say: HSH couldn't be read, or HSH holds the tender
 * withdrawn or cancelled. Open and Closed are the headings' "Waiting for
 * bids" and "Bids are ready to download".
 */
export type HshChip = 'withdrawn' | 'cancelled' | 'not-reachable';

export const hshChip = (
  check: Pick<HshCheck, 'state'> | undefined
): HshChip | undefined => {
  switch (check?.state) {
    case 'NOT_CONNECTED':
    case 'UNREACHABLE':
    case 'NOT_FOUND':
      return 'not-reachable';
    case 'WITHDRAWN':
      return 'withdrawn';
    case 'CANCELLED':
      return 'cancelled';
    default:
      return undefined;
  }
};

export const hshChipLabel = (chip: HshChip): string => {
  switch (chip) {
    case 'withdrawn':
      return t('tender.sourcing.hsh-withdrawn');
    case 'cancelled':
      return t('tender.sourcing.hsh-cancelled');
    case 'not-reachable':
      return t('tender.sourcing.hsh-not-reachable');
  }
};

/** The chip's colour: a status token, the label carrying the meaning. */
export const hshChipColour = (chip: HshChip): string =>
  chip === 'not-reachable'
    ? 'var(--status-overdue)'
    : 'var(--status-cancelled)';

/**
 * HSH's closing date and time, where a check read one that differs from the
 * tender's response deadline, because it was changed on HSH.
 */
export const hshClosesOn = (
  check: Pick<HshCheck, 'closingDatetime'> | undefined,
  deadline: string | null | undefined
): string | undefined => {
  const closing = check?.closingDatetime;
  if (!closing) return undefined;
  return deadline &&
    new Date(closing).getTime() === new Date(deadline).getTime()
    ? undefined
    : closing;
};

/**
 * Whether the tab refreshes the page's tender after a check: the check moved
 * it on (to Advertised, once HSH published it).
 */
export const checkMovedTender = (
  check: Pick<HshCheck, 'tender'> | undefined,
  status: TenderStatus | undefined
): boolean => !!check && !!status && check.tender.status !== status;
