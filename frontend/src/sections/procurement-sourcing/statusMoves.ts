import {
  graphqlFetch,
  isForbidden,
  missingPermissions,
  reportPermissionDenied,
  type GraphqlResult,
} from '@/api/graphql';
import { t } from '@/intl';
import { CheckIcon } from '@/ui/icons';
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
        // "Review and confirm", as the tenders prototype has it: it opens
        // the review first; the window's own button confirms.
        label: t('tender.sourcing.review-and-confirm'),
        testId: 'tender-source-confirm',
        onPress: open,
        icon: CheckIcon,
      }
    : undefined;

// ── Return to Planning ──────────────────────────────────────────────────────

/**
 * Return to Planning, at the confirmed line's end: only at Confirmed (once
 * the tender is Advertised it can't go back), only with the create and edit
 * ability, and not once the tender is uploaded to HSH, because what was
 * uploaded can't be corrected there (hsh rules § what HSH locks).
 */
export const showsReturnToPlanning = (
  status: TenderStatus | undefined,
  canMutate: boolean,
  uploadedToHsh = false
): boolean => status === 'CONFIRMED' && canMutate && !uploadedToHsh;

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
 * After confirming, shown at the top of the page while the tender is
 * Confirmed. On the Other route: send suppliers the quote template, then mark
 * the tender as sent. On the HSH route only what changed, as the tenders
 * prototype says it: the Source tab's confirmed line already says to upload.
 */
export const confirmedNotice = (
  route: AdvertisingRoute | undefined
): PageNotice => ({
  text: t(
    route === 'HSH'
      ? 'tender.sourcing.confirmed-success-hsh'
      : 'tender.sourcing.confirmed-success'
  ),
  testId: 'tender-source-confirmed-success',
  atStatus: 'CONFIRMED',
});

/**
 * After marking as sent: upload each supplier's quotes as they come back.
 * Shown at the top of the page while the tender is Advertised.
 */
export const sentNotice = (): PageNotice => ({
  text: t('tender.sourcing.marked-sent-success'),
  testId: 'tender-source-sent-success',
  atStatus: 'ADVERTISED',
});
