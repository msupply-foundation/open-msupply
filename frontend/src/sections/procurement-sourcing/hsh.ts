import {
  isForbidden,
  missingPermissions,
  reportPermissionDenied,
  type GraphqlResult,
} from '@/api/graphql';
import { localisedDateTime, t, tPlural, type LocaleKey } from '@/intl';
import { methodChoiceLabel } from '../procurement/basics/tenderBasics';
import { termText } from '../procurement/frame/tenderDetails';
import type { Incoterm } from '../procurement-plan/planDetails';
import type { TenderFrameFragment } from '../procurement/tender.generated';
import type { PageNotice } from '../procurement/frame/TenderPageContext';
import type { HshPublication, HshStage, HshUpload } from './routeChoice';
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
// Uploading leaves the tender a draft on HSH: the user invites suppliers and
// publishes it there, and the next check makes it Advertised.

export type HshCheck = Extract<
  CheckTenderOnHshResult['checkTenderOnHsh'],
  { __typename: 'TenderHshCheckNode' }
>;
export type HshState = HshCheck['state'];

/** A tender counts as uploaded once every part of its upload reached HSH. */
export const isUploadedToHsh = (
  tender: Pick<TenderFrameFragment, 'hshUploadedDatetime'> | undefined
): boolean => !!tender?.hshUploadedDatetime;

/**
 * How far the upload has got: not started, started (part of it may be on
 * HSH, so the tender is held as it is), or uploaded (hsh rules § what HSH
 * locks).
 */
export const hshUploadProgress = (
  tender:
    | Pick<
        TenderFrameFragment,
        'hshUploadedDatetime' | 'hshUploadStartedDatetime'
      >
    | undefined
): HshUpload =>
  tender?.hshUploadedDatetime
    ? 'uploaded'
    : tender?.hshUploadStartedDatetime
      ? 'started'
      : 'none';

// ── What Health Supply Hub's refusals say ───────────────────────────────────

type UploadError = Extract<
  UploadTenderToHshResult['uploadTenderToHsh'],
  { __typename: 'UploadTenderToHshError' }
>['error'];
type CheckError = Extract<
  CheckTenderOnHshResult['checkTenderOnHsh'],
  { __typename: 'CheckTenderOnHshError' }
>['error'];
type DownloadError = Extract<
  DownloadTenderQuotesFromHshResult['downloadTenderQuotesFromHsh'],
  { __typename: 'DownloadTenderQuotesFromHshError' }
>['error'];

/** Why a request to Health Supply Hub failed, as the server names it. */
export type HshFailureKind = Extract<
  UploadError,
  { __typename: 'HshUploadFailed' }
>['kind'];

const HSH_FAILURE_KEYS: Record<HshFailureKind, LocaleKey> = {
  CANNOT_REACH: 'error.hsh-unreachable',
  INVALID_CREDENTIALS: 'error.hsh-invalid-credentials',
  NO_ORGANISATION: 'error.hsh-no-organisation',
  NOT_INTEGRATION_USER: 'error.hsh-not-integration-user',
  REJECTED: 'error.hsh-rejected',
  UNEXPECTED_RESPONSE: 'error.hsh-unexpected-answer',
};

/**
 * Each refusal the upload, the check and the download can return, but a
 * failure HSH answered (which has its kind), a missing document (which names
 * its file) and the download's refusals that say when bids can come (which
 * name the closing time, or the release). A later HSH action adds its own
 * refusals here.
 */
type HshRefusalType = Exclude<
  | UploadError['__typename']
  | CheckError['__typename']
  | DownloadError['__typename'],
  | 'HshUploadFailed'
  | 'HshDownloadFailed'
  | 'TenderDocumentFileMissing'
  | 'HshQuotesNotClosed'
  | 'HshQuotesNotReleased'
>;

const HSH_REFUSAL_KEYS: Record<HshRefusalType, LocaleKey> = {
  TenderNotAdvertisedThroughHsh: 'tender.sourcing.upload-blocked-route',
  HshNotConnected: 'tender.sourcing.upload-blocked-not-connected',
  TenderResponseDeadlinePassed: 'tender.sourcing.upload-blocked-deadline',
  UploadTenderNotConfirmed: 'tender.sourcing.upload-not-confirmed',
  TenderAlreadyUploadedToHsh: 'tender.sourcing.upload-already',
  TenderNotUploadedToHsh: 'tender.sourcing.hsh-not-uploaded',
  HshTenderNotFound: 'tender.sourcing.hsh-tender-not-found',
  DownloadTenderInPlanning: 'tender.sourcing.hsh-download-in-planning',
  TenderIsFinalised: 'messages.tender-finalised-notice',
  RecordNotFound: 'messages.record-not-found',
  RecordBelongsToAnotherStore: 'tender.items.refusal-another-store',
};

/** A refusal of an HSH action, as its error's fields come from the server. */
export type HshRefusal = {
  __typename: string;
  description: string;
  kind?: HshFailureKind;
  hshDescription?: string;
};

/**
 * A refusal of an HSH action, said in the user's language, with the words
 * behind it as `detail`, for an expandable "More information" under the
 * message, as Settings › Health Supply Hub shows Test connection's failures.
 *
 * - A failure HSH answered (it has a `kind`): what went wrong, such as HSH
 *   can't be reached, with HSH's own words as the detail.
 * - A refusal this server made: its own message, and no detail.
 * - Anything else, such as a refusal added after this was written: "Something
 *   went wrong", with the server's description as the detail.
 *
 * Shared by every HSH action (upload, check, download), so each says the
 * same thing the same way.
 */
export const hshRefusalText = (
  error: HshRefusal
): { message: string; detail?: string } => {
  if (error.kind)
    return {
      message: t(HSH_FAILURE_KEYS[error.kind]),
      detail: error.hshDescription || undefined,
    };
  const key: LocaleKey | undefined =
    error.__typename in HSH_REFUSAL_KEYS
      ? HSH_REFUSAL_KEYS[error.__typename as HshRefusalType]
      : undefined;
  return key
    ? { message: t(key) }
    : { message: t('error.something-wrong'), detail: error.description };
};

// ── Upload to Health Supply Hub ─────────────────────────────────────────────

/**
 * Upload to Health Supply Hub, under the stage page's dates: only at
 * Confirmed, on the HSH route, with the create and edit ability (rules
 * § abilities), and until every part is on HSH. An uploaded tender still
 * Confirmed is a draft on HSH, which the user publishes there, so it isn't
 * offered Upload again.
 */
export const showsUploadAction = (
  status: TenderStatus | undefined,
  route: AdvertisingRoute | undefined,
  canMutate: boolean,
  upload: HshUpload
): boolean =>
  status === 'CONFIRMED' &&
  route === 'HSH' &&
  canMutate &&
  upload !== 'uploaded';

/**
 * Whether the stage page says the deadline has passed before the upload: at
 * Confirmed with nothing sent yet, the server refuses the upload, so Upload
 * is greyed out and the line under the dates says how to go on (return the
 * tender to Planning and move the deadline). An upload that has started isn't
 * stopped by the deadline (§ uploading).
 */
export const uploadStoppedByDeadline = (
  stage: HshStage,
  deadlinePassed: boolean
): boolean => stage === 'confirmed' && deadlinePassed;

/**
 * Whether the stage page shows the passed-deadline warning: to a user with
 * the create and edit ability, who can return the tender to Planning and
 * change the deadline. A user without it has neither button, and the dates
 * card already says the deadline has passed.
 */
export const showsDeadlineWarning = (
  uploadStopped: boolean,
  canMutate: boolean
): boolean => uploadStopped && canMutate;

/** What stops an upload; the server checks each again. */
export type UploadBlocker =
  { kind: 'route' } | { kind: 'not-connected' } | { kind: 'deadline' };

/**
 * What stops the upload, in the window's order: the route isn't HSH, the
 * server isn't connected to HSH, and the response deadline has passed. The
 * deadline doesn't stop an upload that has started and stopped part way:
 * part of the tender may be on HSH, and it can't go back to Planning, so
 * carrying on is the only way on.
 */
export const uploadBlockers = (input: {
  route: AdvertisingRoute | undefined;
  hshConnected: boolean;
  responseDeadline: string | null | undefined;
  upload: HshUpload;
  now: Date;
}): UploadBlocker[] => [
  ...(input.route !== 'HSH' ? [{ kind: 'route' } as const] : []),
  ...(!input.hshConnected ? [{ kind: 'not-connected' } as const] : []),
  ...(input.upload === 'none' &&
  deadlinePassed(input.responseDeadline, input.now)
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

/** The step of sending the tender HSH refused, or couldn't be reached for. */
export type HshUploadStep = NonNullable<
  Extract<UploadError, { __typename: 'HshUploadFailed' }>['failedStep']
>;

/**
 * What is on HSH and what isn't, once an upload has stopped part way (hsh
 * rules § uploading a tender). The steps run in order, each once the one
 * before is on HSH, so the step HSH refused says what got through, and a
 * document HSH refused is named when the server knows which. One that
 * stopped at the tender request, or before sending began, has nothing known
 * to be on HSH, and says only why it failed, as before.
 */
export const partWayText = (
  step: HshUploadStep | null | undefined,
  document?: string | null
): string | undefined => {
  switch (step) {
    case 'LINES':
      return t('tender.sourcing.hsh-part-way-items');
    case 'DOCUMENTS_FOR_SUPPLIERS':
      return document
        ? t('tender.sourcing.hsh-part-way-document-named', { file: document })
        : t('tender.sourcing.hsh-part-way-documents');
    default:
      return undefined;
  }
};

/**
 * The answer to an upload:
 *
 * - `uploaded`: every part reached HSH, where the tender is a draft for the
 *   user to publish.
 * - `blocked`: the server found what the window checks for (another user
 *   changed something since the window read it).
 * - `failed`: HSH couldn't be reached or refused part of it. What was sent
 *   stays on HSH, and uploading again carries on. One that stopped after the
 *   tender request reached HSH also says what is on HSH and what isn't
 *   (`partWay`, from `partWayText`), under the reason.
 * - `already`: someone else uploaded it in the meantime.
 * - `refused`: anything else, with the reason.
 *
 * Every reason is in the user's language; HSH's own words, or the server's,
 * go with it as the detail (`hshRefusalText`).
 * - `none`: no answer to show (the request didn't reach the server, or the
 *   user lacks the ability, which the app reports itself).
 */
export type UploadOutcome =
  | { kind: 'uploaded' }
  | { kind: 'blocked'; blockers: UploadBlocker[] }
  | { kind: 'failed'; reason: string; partWay?: string; hshWords: string }
  | { kind: 'already' }
  | { kind: 'refused'; message: string; detail?: string }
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
    case 'HshUploadFailed': {
      const partWay = partWayText(error.failedStep, error.failedDocument);
      return {
        kind: 'failed',
        reason: hshRefusalText(error).message,
        ...(partWay ? { partWay } : {}),
        hshWords: error.hshDescription,
      };
    }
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
      return { kind: 'refused', ...hshRefusalText(error) };
  }
};

/** A labelled value in the Upload window's lists. */
export type UploadFact = {
  label: string;
  value: string;
  testId: string;
};

/**
 * The Upload window's two lists, as the tenders prototype lays them out: what
 * is sent (the tender, its items and documents for suppliers, then the values
 * worth checking: method, Incoterm and term) and what suppliers see (when it
 * is advertised, and when bids or quotes close). Suppliers see it once the
 * user publishes it on HSH, whatever its advertisement date, as HSH has no
 * scheduled publishing. A count still loading is blank.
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
        value: termText(tender) || t('label.not-set'),
        testId: 'tender-upload-term',
      },
    ],
    seen: [
      {
        label: t('tender.sourcing.dates-advertised-from'),
        value: t('tender.sourcing.dates-when-published'),
        testId: 'tender-upload-advertised-from',
      },
      {
        label: t('tender.sourcing.dates-quotes-close'),
        value: tender.responseDeadlineDatetime
          ? localisedDateTime(tender.responseDeadlineDatetime)
          : t('label.not-set'),
        testId: 'tender-upload-closes',
      },
    ],
  };
};

/**
 * What the Upload window does with an answer:
 *
 * - `uploaded`, and `already`: the window closes, the page shows "Uploaded
 *   to Health Supply Hub." and the tender is read again. `already` is what
 *   pressing Upload again gets after a reply was lost on the way back: the
 *   first press uploaded it, so it says so too.
 * - `failed`: the window stays, saying why, and the tender is read again, as
 *   part of it may now be on HSH.
 * - `none`: no answer reached the window, so it may have uploaded or not.
 *   The window stays, with Upload, and the tender is read again, so the page
 *   shows it uploaded if it was; pressing Upload again finds out, as `already`.
 * - Anything else: the window stays, saying why.
 */
export const afterUpload = (
  outcome: UploadOutcome
): { close: boolean; notice: boolean; reread: boolean } => {
  switch (outcome.kind) {
    case 'uploaded':
    case 'already':
      return { close: true, notice: true, reread: true };
    case 'failed':
    case 'none':
      return { close: false, notice: false, reread: true };
    default:
      return { close: false, notice: false, reread: false };
  }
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
    return {
      kind: 'refused',
      message: t('error.something-wrong'),
      detail: result.errors[0]?.message || undefined,
    };
  }
  if (result.kind !== 'success') return { kind: 'none' };
  return uploadOutcome(result.data.uploadTenderToHsh);
};

/**
 * After uploading: says only what changed, "Uploaded to Health Supply Hub as
 * a draft.", as the tenders prototype's notices do. The page under it says
 * to open it on HSH to invite suppliers and publish it. Shown at the top of
 * the page while the tender is Confirmed, as uploading leaves it; once it is
 * published on HSH and a check makes it Advertised, the notice has gone.
 */
export const uploadedNotice = (): PageNotice => ({
  headline: t('tender.sourcing.uploaded-to-hsh-draft'),
  testId: 'tender-source-uploaded-success',
  atStatus: 'CONFIRMED',
});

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
): boolean => status === 'ADVERTISED' && stage !== 'ready';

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
    case 'FIGURES_NOT_USABLE':
      return tPlural(
        'tender.sourcing.hsh-figures-not-usable',
        item.quoteCount ?? 0,
        { supplier: item.supplier ?? '' }
      );
    case 'TENDER_LINE_NOT_FOUND':
      return tPlural(
        'tender.sourcing.hsh-tender-line-not-found',
        item.quoteCount ?? 0,
        { supplier: item.supplier ?? '' }
      );
    case 'ATTACHMENT_NOT_LOADED':
      return t('tender.sourcing.hsh-attachment-not-loaded', {
        file: item.fileName ?? '',
        supplier: item.supplier ?? '',
      });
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
      tPlural(
        'tender.sourcing.hsh-added-to-source',
        download.addedSuppliers.length,
        {
          names: download.addedSuppliers.join(', '),
        }
      )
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
  // The first sentence is the headline, each its own string, so no
  // translation is cut apart to find it.
  const [headline = '', ...rest] = sentences;
  return {
    headline,
    detail: rest.length > 0 ? rest.join(' ') : undefined,
    testId: 'tender-source-downloaded',
    kind: 'hshDownload',
    atStatus: download.tender.status,
    severity: details.length > 0 ? 'warning' : 'success',
    lines: details,
  };
};

/**
 * The answer to a download:
 *
 * - `downloaded`: its notice, and whether to open Evaluate, as the tenders
 *   prototype does once bids have arrived.
 * - `refused`: why, in the user's language, with Health Supply Hub's own
 *   words, or the server's, as the detail (`hshRefusalText`).
 * - `none`: no answer to show (the request didn't reach the server, its
 *   reply was lost, or the user lacks an ability, which the app reports
 *   itself). The download may have finished all the same, so the Source tab
 *   reads the tender and its suppliers again (`lostDownloadLanded`).
 */
export type DownloadOutcome =
  | { kind: 'downloaded'; notice: PageNotice; openEvaluate: boolean }
  | { kind: 'refused'; message: string; detail?: string }
  | { kind: 'none' };

export const downloadOutcome = (
  result: GraphqlResult<DownloadTenderQuotesFromHshResult>
): DownloadOutcome => {
  if (result.kind === 'graphqlError') {
    if (isForbidden(result.errors)) {
      reportPermissionDenied(missingPermissions(result.errors));
      return { kind: 'none' };
    }
    return {
      kind: 'refused',
      message: t('error.something-wrong'),
      detail: result.errors[0]?.message || undefined,
    };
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
    case 'HshNotConnected':
    case 'HshTenderNotFound':
    case 'TenderNotUploadedToHsh':
    case 'TenderIsFinalised':
    case 'DownloadTenderInPlanning':
    case 'RecordNotFound':
    case 'RecordBelongsToAnotherStore':
      return { kind: 'refused', ...hshRefusalText(error) };
  }
};

/**
 * Whether a download that got no answer finished, by the tender's status
 * before it was pressed and once the tender has been read again. A finished
 * download that loads bids moves an Advertised tender to Responses Received,
 * so that move means it did, and the page opens Evaluate as a download that
 * answered does. Otherwise the tab stays on Source, showing the tender and
 * suppliers as they now are; pressing Download bids again loads only what is
 * new.
 */
export const lostDownloadLanded = (
  before: TenderStatus | undefined,
  now: TenderStatus | undefined
): boolean => before === 'ADVERTISED' && now === 'RESPONSES_RECEIVED';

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
 * it on (to Advertised, once it was published on HSH; a draft on HSH moves
 * nothing), or saved HSH's closing date as its response deadline (hsh rules
 * § checking HSH), which Evaluate and the header follow.
 */
export const checkChangedTender = (
  check: Pick<HshCheck, 'tender'> | undefined,
  tender:
    Pick<TenderFrameFragment, 'status' | 'responseDeadlineDatetime'> | undefined
): boolean => {
  if (!check || !tender) return false;
  if (check.tender.status !== tender.status) return true;
  const saved = check.tender.responseDeadlineDatetime;
  const shown = tender.responseDeadlineDatetime;
  if (!saved || !shown) return saved !== shown;
  return new Date(saved).getTime() !== new Date(shown).getTime();
};

/**
 * What a check read of the tender on HSH, for the stage page: Closed counts
 * as published only once HSH has published it, as HSH closes only a tender
 * it has published (hsh rules § statuses).
 */
export const hshPublication = (
  check: Pick<HshCheck, 'state' | 'publishedDatetime'> | undefined
): HshPublication => {
  switch (check?.state) {
    case 'DRAFT':
      return 'draft';
    case 'OPEN':
      return 'published';
    case 'CLOSED':
      return check.publishedDatetime ? 'published' : 'unknown';
    case 'WITHDRAWN':
    case 'CANCELLED':
      return 'stopped';
    default:
      return 'unknown';
  }
};

/** The least time between two checks a return to the tab sends, as each
 * check is several requests to HSH through the central server. */
export const RETURN_CHECK_GAP_MS = 30_000;

/**
 * Whether coming back to the tab checks HSH again: while the tender is a
 * draft there, as the user publishes it on HSH in another browser tab, so the
 * page moves on without being reopened. Not while a check is under way, and
 * not within `RETURN_CHECK_GAP_MS` of the last one.
 */
export const checksAgainOnReturn = (
  stage: HshStage,
  visibility: DocumentVisibilityState,
  checking: boolean,
  sinceLastCheckMs: number = Infinity
): boolean =>
  (stage === 'publish' || stage === 'expired') &&
  visibility === 'visible' &&
  !checking &&
  sinceLastCheckMs >= RETURN_CHECK_GAP_MS;

/**
 * What the tab last knew of the tender on HSH, after a check: a check that
 * couldn't read it (HSH unreachable, or a state that says nothing) leaves
 * what an earlier check read.
 */
export const knownPublication = (
  now: HshPublication,
  before: HshPublication | undefined
): HshPublication | undefined => (now === 'unknown' ? before : now);

/**
 * Whether a check found the tender published after an earlier check, while
 * the tab was open, found it a draft: the page then says so and moves focus
 * to the stage heading, as the step the user was on has gone. `before` is
 * what the tab last knew (`knownPublication`), so a check in between that
 * couldn't reach HSH doesn't hide the change.
 */
export const publishedWhileOpen = (
  now: HshPublication,
  before: HshPublication | undefined
): boolean => before === 'draft' && now === 'published';

/**
 * After a check finds the tender published while the tab was open: says what
 * changed, "Published on Health Supply Hub.", at the status the check left
 * the tender at (Advertised, or still Confirmed for a user who can't change
 * it).
 */
export const publishedNotice = (status: TenderStatus): PageNotice => ({
  headline: t('tender.sourcing.published-on-hsh-notice'),
  testId: 'tender-source-published-on-hsh',
  atStatus: status,
});

// ── What the latest download couldn't load ──────────────────────────────────

/**
 * What the tender's latest download couldn't load, one line each, listed on
 * the Source tab until a later download loads it (hsh rules § downloading
 * quotes, ui-surface H4): on the HSH route, until the tender is finalised.
 * None while the download's own notice is on the tab, as it lists the same.
 */
export const notLoadedLines = (
  tender:
    | Pick<
        TenderFrameFragment,
        'status' | 'advertisingRoute' | 'hshDownloadNotLoaded'
      >
    | undefined,
  notice: Pick<PageNotice, 'kind'> | undefined
): string[] =>
  tender?.advertisingRoute === 'HSH' &&
  tender.status !== 'FINALISED' &&
  notice?.kind !== 'hshDownload'
    ? tender.hshDownloadNotLoaded.map(notLoadedText)
    : [];
