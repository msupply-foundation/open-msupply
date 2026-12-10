import {
  graphqlFetch,
  isForbidden,
  missingPermissions,
  reportPermissionDenied,
  type GraphqlResult,
} from '@/api/graphql';
import { t } from '@/intl';
import { browserTimezoneOffsetHours } from '../procurement-overview/tenderOverview';
import type {
  NextAction,
  PageNotice,
} from '../procurement/frame/TenderPageContext';
import type { AdvertisingRoute, TenderStatus } from './invitedSuppliers';
import {
  ConfirmTender,
  MarkTenderAsSent,
  ReturnTenderToPlanning,
} from './tenderStatusMoves.generated';

// The tender's status moves from the Source tab and the mark-as-sent reminder
// (spec/procurement/sourcing ui-surface SR1, SR7, SR8; core ui-surface S5):
// who is offered each, the requests they send, what the server answers, and
// the success message each leaves at the top of the page.

/** The moves' abilities: "create and edit tenders" and "confirm tenders". */
export type MoveAbilities = { mutate: boolean; confirm: boolean };

// ── Confirm tender ──────────────────────────────────────────────────────────

/**
 * Review and confirm as the page footer's main action while the Source tab is
 * open: only in Planning, only to a user who can create and edit or confirm
 * tenders, and not while invited-supplier rows are selected (the bulk-action
 * bar takes the footer's place). It opens the Confirm window.
 */
export const confirmTenderAction = (
  status: TenderStatus | undefined,
  abilities: MoveAbilities,
  selecting: boolean,
  open: () => void
): NextAction | undefined =>
  status === 'PLANNING' && (abilities.mutate || abilities.confirm) && !selecting
    ? {
        label: t('tender.sourcing.review-and-confirm'),
        testId: 'tender-source-confirm',
        onPress: open,
      }
    : undefined;

// ── Return to Planning ──────────────────────────────────────────────────────

/**
 * Return to Planning, at the confirmed line's end: only at Confirmed (once
 * the tender is Advertised it can't go back), only with the create and edit
 * ability, and not once an upload to HSH has started, because what HSH holds
 * can't be corrected there (hsh rules § what HSH locks).
 */
export const showsReturnToPlanning = (
  status: TenderStatus | undefined,
  canMutate: boolean,
  hshUploadStarted = false
): boolean => status === 'CONFIRMED' && canMutate && !hshUploadStarted;

// ── Mark as sent ────────────────────────────────────────────────────────────

/**
 * The reminder to mark the tender as sent: on every tab at Confirmed, for a
 * tender not advertised through HSH (an HSH tender is uploaded instead).
 */
export const showsMarkAsSentReminder = (
  status: TenderStatus | undefined,
  route: AdvertisingRoute | undefined
): boolean => status === 'CONFIRMED' && route !== 'HSH';

/** The reminder's Mark as sent needs the create and edit ability. */
export const showsMarkAsSentAction = (canMutate: boolean): boolean => canMutate;

/**
 * The mark-as-sent request, with the browser's offset in hours, so each
 * invited supplier with no date sent gets the user's today.
 */
export const markAsSentVariables = (
  storeId: string,
  tenderId: string,
  timezoneOffset: number
) => ({ storeId, input: { id: tenderId }, timezoneOffset });

// ── What the server answers ─────────────────────────────────────────────────

export type MoveOutcome =
  | { kind: 'moved'; status: TenderStatus }
  | { kind: 'rejected'; message: string }
  | { kind: 'failed' };

type MoveResponse =
  | { __typename: 'TenderNode'; status: TenderStatus }
  | { __typename: string; error: { description: string } };

/**
 * A status move's answer: the tender at its new status, or the server's
 * rejection (no invited supplier, a gap, the user's own tender where the
 * store needs someone else, a status the move doesn't start from), shown in
 * the window that asked.
 */
export const moveOutcome = (response: MoveResponse): MoveOutcome =>
  'error' in response
    ? { kind: 'rejected', message: response.error.description }
    : { kind: 'moved', status: response.status };

const send = async <T>(
  result: GraphqlResult<T>,
  pick: (data: T) => MoveResponse
): Promise<MoveOutcome> => {
  if (result.kind === 'graphqlError') {
    if (isForbidden(result.errors)) {
      reportPermissionDenied(missingPermissions(result.errors));
      return { kind: 'failed' };
    }
    return { kind: 'rejected', message: result.errors[0]?.message ?? '' };
  }
  if (result.kind !== 'success') return { kind: 'failed' };
  return moveOutcome(pick(result.data));
};

export const confirmTender = async (
  storeId: string,
  tenderId: string
): Promise<MoveOutcome> =>
  send(
    await graphqlFetch(
      ConfirmTender,
      { storeId, input: { id: tenderId } },
      { returnGraphqlErrors: true }
    ),
    data => data.confirmTender
  );

export const returnTenderToPlanning = async (
  storeId: string,
  tenderId: string
): Promise<MoveOutcome> =>
  send(
    await graphqlFetch(
      ReturnTenderToPlanning,
      { storeId, input: { id: tenderId } },
      { returnGraphqlErrors: true }
    ),
    data => data.returnTenderToPlanning
  );

export const markTenderAsSent = async (
  storeId: string,
  tenderId: string
): Promise<MoveOutcome> =>
  send(
    await graphqlFetch(
      MarkTenderAsSent,
      markAsSentVariables(storeId, tenderId, browserTimezoneOffsetHours()),
      { returnGraphqlErrors: true }
    ),
    data => data.markTenderAsSent
  );

// ── The success messages ────────────────────────────────────────────────────

/**
 * After confirming. Sending it yourself: what changed (Plan and Items are
 * locked) and what comes next, naming the reminder banner's Mark as sent from
 * its own label, with Dismiss, as the steps are worth keeping. On HSH: that it
 * is ready to upload, with no Dismiss on the stage page, whose Upload is the
 * next step. Once the response deadline has passed it can't be uploaded, so
 * the message says only that it is confirmed, with Dismiss, and the stage
 * page's warning says how to go on. Shown while the tender is Confirmed.
 */
export const confirmedNotice = (
  route: AdvertisingRoute,
  deadlinePassed: boolean
): PageNotice =>
  route === 'HSH'
    ? deadlinePassed
      ? {
          headline: t('tender.sourcing.confirmed-headline'),
          testId: 'tender-source-confirmed-success',
          atStatus: 'CONFIRMED',
        }
      : {
          headline: t('tender.sourcing.confirmed-headline'),
          detail: t('tender.sourcing.confirmed-ready-hsh'),
          testId: 'tender-source-confirmed-success',
          atStatus: 'CONFIRMED',
          keptOnStagePage: true,
        }
    : {
        headline: t('tender.sourcing.confirmed-headline'),
        detail: t('tender.sourcing.confirmed-locked-yourself', {
          markAsSent: t('tender.sourcing.mark-as-sent'),
        }),
        testId: 'tender-source-confirmed-success',
        atStatus: 'CONFIRMED',
      };

/**
 * After marking as sent, only what changed. Shown at the top of the page
 * while the tender is Advertised.
 */
export const sentNotice = (): PageNotice => ({
  headline: t('tender.sourcing.marked-sent-notice'),
  testId: 'tender-source-sent-success',
  atStatus: 'ADVERTISED',
});
