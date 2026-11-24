import {
  isForbidden,
  missingPermissions,
  reportPermissionDenied,
  type GraphqlResult,
} from '@/api/graphql';
import { t } from '@/intl';
import type { TenderFrameFragment } from '../procurement/tender.generated';
import type { PageNotice } from '../procurement/frame/TenderPageContext';
import {
  deadlinePassed,
  type AdvertisingRoute,
  type InvitedSupplier,
  type TenderStatus,
} from './invitedSuppliers';
import type {
  CheckTenderOnHshResult,
  UploadTenderToHshResult,
} from './tenderHsh.generated';

// The Source tab of a tender advertised through Health Supply Hub, as pure
// functions (spec/procurement/hsh ui-surface H2, H3; rules § uploading a
// tender, § checking HSH, § what HSH locks): who is offered Upload, what the
// route row says once the tender is uploaded, what the invited suppliers list
// marks, what stops an upload, and what the server's answer to an upload
// means.

export type HshCheck = Extract<
  CheckTenderOnHshResult['checkTenderOnHsh'],
  { __typename: 'TenderHshCheckNode' }
>;
export type HshState = HshCheck['state'];

/** A tender counts as uploaded once its upload to HSH has completed. */
export const isUploadedToHsh = (
  tender: Pick<TenderFrameFragment, 'hshUploadedDatetime'> | undefined
): boolean => !!tender?.hshUploadedDatetime;

// ── Upload to Health Supply Hub ─────────────────────────────────────────────

/**
 * Upload to Health Supply Hub, at the confirmed line's end: only at
 * Confirmed, on the HSH route, before the tender is uploaded, and with the
 * create and edit ability (rules § abilities).
 */
export const showsUploadAction = (
  status: TenderStatus | undefined,
  route: AdvertisingRoute | undefined,
  uploaded: boolean,
  canMutate: boolean
): boolean =>
  status === 'CONFIRMED' && route === 'HSH' && !uploaded && canMutate;

/** What stops an upload; the server checks each again. */
export type UploadBlocker =
  | { kind: 'route' }
  | { kind: 'not-connected' }
  | { kind: 'deadline' }
  | { kind: 'supplier'; name: string };

/** A supplier is linked to HSH by its HSH organisation id; blank is not. */
export const linkedToHsh = (supplier: InvitedSupplier['supplier']): boolean =>
  !!supplier.hshId?.trim();

/**
 * What stops the upload, in the window's order: the route isn't HSH, the
 * server isn't connected to HSH, the response deadline has passed, and each
 * invited supplier not linked to HSH, by name. A tender with no invited
 * suppliers can be uploaded.
 */
export const uploadBlockers = (input: {
  route: AdvertisingRoute;
  hshConnected: boolean;
  responseDeadline: string | null | undefined;
  suppliers: readonly InvitedSupplier[];
  now: Date;
}): UploadBlocker[] => [
  ...(input.route !== 'HSH' ? [{ kind: 'route' } as const] : []),
  ...(!input.hshConnected ? [{ kind: 'not-connected' } as const] : []),
  ...(deadlinePassed(input.responseDeadline, input.now)
    ? [{ kind: 'deadline' } as const]
    : []),
  ...input.suppliers
    .filter(row => !linkedToHsh(row.supplier))
    .map(row => ({ kind: 'supplier', name: row.supplier.name }) as const),
];

export const blockerText = (blocker: UploadBlocker): string => {
  switch (blocker.kind) {
    case 'route':
      return t('tender.sourcing.upload-blocked-route');
    case 'not-connected':
      return t('tender.sourcing.upload-blocked-not-connected');
    case 'deadline':
      return t('tender.sourcing.upload-blocked-deadline');
    case 'supplier':
      return t('tender.sourcing.upload-blocked-supplier', {
        supplier: blocker.name,
      });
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
 * - `uploaded`: every part reached HSH; `hshUrl` is the tender's page there.
 * - `blocked`: the server found what the window checks for (another user
 *   changed something since the window read it).
 * - `failed`: HSH couldn't be reached or refused part of it. What was sent
 *   stays on HSH, and uploading again carries on.
 * - `already`: someone else uploaded it in the meantime.
 * - `refused`: anything else, with the server's reason.
 * - `none`: no answer to show (the request didn't reach the server, or the
 *   user lacks the ability, which the app reports itself).
 */
export type UploadOutcome =
  | { kind: 'uploaded'; hshUrl: string | null }
  | { kind: 'blocked'; blockers: UploadBlocker[] }
  | { kind: 'failed'; reason: string; hshWords: string }
  | { kind: 'already' }
  | { kind: 'refused'; message: string }
  | { kind: 'none' };

export const uploadOutcome = (
  response: UploadTenderToHshResult['uploadTenderToHsh']
): UploadOutcome => {
  if (response.__typename === 'TenderNode')
    return { kind: 'uploaded', hshUrl: response.hshUrl };
  const { error } = response;
  switch (error.__typename) {
    case 'SuppliersNotLinkedToHsh':
      return {
        kind: 'blocked',
        blockers: error.suppliers.map(name => ({ kind: 'supplier', name })),
      };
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
      return { kind: 'refused', message: error.description };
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
    return { kind: 'refused', message: result.errors[0]?.message ?? '' };
  }
  if (result.kind !== 'success') return { kind: 'none' };
  return uploadOutcome(result.data.uploadTenderToHsh);
};

/**
 * After uploading: publish the tender on HSH, with Open in Health Supply Hub
 * when the server gives the tender's page there. Shown at the top of the page
 * while the tender is Confirmed, so a check that finds it published clears it.
 */
export const uploadedNotice = (hshUrl: string | null): PageNotice => ({
  text: t('tender.sourcing.uploaded-success'),
  testId: 'tender-source-uploaded-success',
  atStatus: 'CONFIRMED',
  link: hshUrl
    ? {
        label: t('tender.sourcing.open-in-hsh'),
        href: hshUrl,
        testId: 'tender-source-uploaded-success-link',
      }
    : undefined,
});

// ── Where the tender has got to on HSH ──────────────────────────────────────

/** The route row's status chip once the tender is uploaded. */
export type HshChip =
  'draft' | 'open' | 'closed' | 'withdrawn' | 'cancelled' | 'not-reachable';

/**
 * The route row's line once uploaded: who uploaded it and when (formatted by
 * the tab), or the published date with when quotes are due, or when quotes
 * closed. The dates are ISO date-times.
 */
export type HshLine =
  | { kind: 'uploaded' }
  | { kind: 'due'; published: string; closing: string | null }
  | { kind: 'closed'; closing: string | null };

export type HshRow = {
  chip?: HshChip;
  line: HshLine;
  /** HSH's closing date and time, where it differs from the tender's
   * response deadline because it was changed on HSH. */
  closesOn?: string;
};

type TenderDates = Pick<
  TenderFrameFragment,
  'status' | 'advertisedDatetime' | 'responseDeadlineDatetime'
>;

const sameInstant = (a: string, b: string | null | undefined): boolean =>
  !!b && new Date(a).getTime() === new Date(b).getTime();

/**
 * What the route row shows once the tender is uploaded (ui-surface H2):
 *
 * - while the check hasn't answered, or couldn't be made, no chip and the
 *   tender's own dates;
 * - Draft: the Draft chip and who uploaded it;
 * - Open, Withdrawn, Cancelled: HSH's status as the chip, with HSH's published
 *   date and closing date; Closed: "Quotes closed" with HSH's closing date;
 * - HSH not reachable, the server no longer connected to HSH, or HSH holding
 *   no such tender: the "not reachable" chip and the tender's own dates;
 * - a status HSH added later: no chip and the tender's own dates.
 *
 * Where HSH was read and its closing date differs from the tender's response
 * deadline, `closesOn` holds HSH's.
 */
export const hshRow = (
  tender: TenderDates,
  check:
    | Pick<HshCheck, 'state' | 'publishedDatetime' | 'closingDatetime'>
    | undefined,
  now: Date
): HshRow => {
  const deadline = tender.responseDeadlineDatetime ?? null;
  const ownLine = (): HshLine => {
    if (tender.status === 'CONFIRMED' || !tender.advertisedDatetime)
      return { kind: 'uploaded' };
    return deadlinePassed(deadline, now)
      ? { kind: 'closed', closing: deadline }
      : {
          kind: 'due',
          published: tender.advertisedDatetime,
          closing: deadline,
        };
  };
  if (!check) return { line: ownLine() };

  const closesOn =
    check.closingDatetime && !sameInstant(check.closingDatetime, deadline)
      ? check.closingDatetime
      : undefined;
  const closing = check.closingDatetime ?? deadline;
  const published = check.publishedDatetime ?? tender.advertisedDatetime;
  const withClosing = (row: HshRow): HshRow =>
    closesOn ? { ...row, closesOn } : row;

  switch (check.state) {
    case 'NOT_CONNECTED':
    case 'UNREACHABLE':
    case 'NOT_FOUND':
      return { chip: 'not-reachable', line: ownLine() };
    case 'UNKNOWN':
      return withClosing({ line: ownLine() });
    case 'DRAFT':
      return withClosing({ chip: 'draft', line: { kind: 'uploaded' } });
    case 'CLOSED':
      return withClosing({ chip: 'closed', line: { kind: 'closed', closing } });
    case 'OPEN':
    case 'WITHDRAWN':
    case 'CANCELLED': {
      const chip =
        check.state === 'OPEN'
          ? 'open'
          : check.state === 'WITHDRAWN'
            ? 'withdrawn'
            : 'cancelled';
      return withClosing({
        chip,
        line: published
          ? { kind: 'due', published, closing }
          : { kind: 'uploaded' },
      });
    }
  }
};

export const hshChipLabel = (chip: HshChip): string => {
  switch (chip) {
    case 'draft':
      return t('tender.sourcing.hsh-draft');
    case 'open':
      return t('tender.sourcing.hsh-open');
    case 'closed':
      return t('tender.sourcing.hsh-closed');
    case 'withdrawn':
      return t('tender.sourcing.hsh-withdrawn');
    case 'cancelled':
      return t('tender.sourcing.hsh-cancelled');
    case 'not-reachable':
      return t('tender.sourcing.hsh-not-reachable');
  }
};

/** The chip's colour: a status token, the label carrying the meaning. */
export const hshChipColour = (chip: HshChip): string => {
  switch (chip) {
    case 'draft':
      return 'var(--status-new)';
    case 'open':
      return 'var(--status-allocated)';
    case 'closed':
      return 'var(--status-finalised)';
    case 'withdrawn':
    case 'cancelled':
      return 'var(--status-cancelled)';
    case 'not-reachable':
      return 'var(--status-overdue)';
  }
};

/**
 * The line's words. `format` gives a date (`date`) or a date and time
 * (`datetime`) in the user's locale; `uploader` is who uploaded the tender.
 */
export const hshLineText = (
  line: HshLine,
  uploader: { username: string; datetime: string },
  format: { date: (iso: string) => string; datetime: (iso: string) => string }
): string => {
  switch (line.kind) {
    case 'uploaded':
      return t('tender.sourcing.hsh-uploaded-line', {
        user: uploader.username,
        datetime: uploader.datetime,
      });
    case 'due':
      return t('tender.sourcing.hsh-published-quotes-due', {
        date: format.date(line.published),
        datetime: line.closing ? format.datetime(line.closing) : '',
      });
    case 'closed':
      return t('tender.sourcing.hsh-quotes-closed', {
        datetime: line.closing ? format.datetime(line.closing) : '',
      });
  }
};

export const hshConfirmedLine = (username: string, datetime: string): string =>
  t('tender.sourcing.hsh-confirmed-line', { user: username, datetime });

/**
 * Whether the tab refreshes the page's tender after a check: the check moved
 * it on (to Advertised, once HSH published it).
 */
export const checkMovedTender = (
  check: Pick<HshCheck, 'tender'> | undefined,
  status: TenderStatus | undefined
): boolean => !!check && !!status && check.tender.status !== status;

// ── Invited suppliers ───────────────────────────────────────────────────────

/**
 * The badges beside an invited supplier's name on the HSH route: From Health
 * Supply Hub for one HSH added, and the Not on Health Supply Hub warning for
 * one not linked to HSH, until the tender is uploaded, because it stops the
 * upload.
 */
export const supplierHshBadges = (
  row: InvitedSupplier,
  route: AdvertisingRoute | undefined,
  uploaded: boolean,
  status: TenderStatus | undefined
): { fromHsh: boolean; notOnHsh: boolean } => ({
  fromHsh: row.addedBy === 'HSH',
  notOnHsh:
    route === 'HSH' &&
    !uploaded &&
    status !== 'FINALISED' &&
    !linkedToHsh(row.supplier),
});

/**
 * The HSH suppliers the check found linked to no supplier in mSupply, by HSH
 * name, from upload until quotes are downloaded (Responses Received). Empty
 * while there is no check.
 */
export const unlinkedHshSuppliers = (
  check: Pick<HshCheck, 'unlinkedSuppliers'> | undefined,
  status: TenderStatus | undefined
): string[] =>
  check && (status === 'CONFIRMED' || status === 'ADVERTISED')
    ? check.unlinkedSuppliers.map(supplier => supplier.name)
    : [];
