import {
  graphqlFetch,
  isForbidden,
  missingPermissions,
  reportPermissionDenied,
} from '@/api/graphql';
import { t, type LocaleKey } from '@/intl';
import type { SelectOption } from '@/ui/elements/selectors/Select';
import { FinaliseTender, type TenderFrameFragment } from '../tender.generated';
import type { TenderStatus } from '../frame/tenderSteps';

// Finalising a tender (spec/procurement rules § finalising a tender, ui-surface
// S2). The reasons offered come from the node (`finaliseReasons`, which holds
// the ones that fit its status), so the screen never restates the status table.

export type FinaliseReason = TenderFrameFragment['finaliseReasons'][number];

const REASON_KEY: Record<FinaliseReason, LocaleKey> = {
  DID_NOT_PROGRESS: 'label.finalise-reason-did-not-progress',
  WITHDRAWN: 'label.finalise-reason-withdrawn',
  NO_QUOTES_RECEIVED: 'label.finalise-reason-no-quotes-received',
  NO_ACCEPTABLE_QUOTES_RECEIVED:
    'label.finalise-reason-no-acceptable-quotes-received',
  NO_FURTHER_ORDERS_TO_BE_MADE:
    'label.finalise-reason-no-further-orders-to-be-made',
  SUPPLY_TERM_ENDED: 'label.finalise-reason-supply-term-ended',
  OTHER: 'label.other',
};

export const finaliseReasonLabel = (reason: FinaliseReason): string =>
  t(REASON_KEY[reason]);

/** The Select's options: exactly the reasons the node offers, in its order. */
export const reasonOptions = (
  offered: readonly FinaliseReason[]
): SelectOption[] =>
  offered.map(reason => ({
    value: reason,
    label: finaliseReasonLabel(reason),
  }));

/** The explanation is shown, and required, when the reason is Other. */
export const needsExplanation = (reason: FinaliseReason | undefined): boolean =>
  reason === 'OTHER';

/**
 * The Finalise action is shown to a user who can create and edit tenders,
 * until the tender is finalised.
 */
export const canFinalise = (
  status: TenderStatus,
  canMutate: boolean
): boolean => canMutate && status !== 'FINALISED';

export type FinalisedSummary = {
  /** The reason it was finalised with, in words. */
  reason: string;
  /** The explanation given with Other; absent for any other reason. */
  explanation?: string;
  /** When it was finalised, as the wire gives it. */
  finalisedDatetime?: string;
};

/**
 * What the Summary tab shows in place of the Finalise action once the tender
 * is finalised: the reason, any explanation, and when. Nothing before then.
 */
export const finalisedSummary = (
  tender: Pick<
    TenderFrameFragment,
    'status' | 'finaliseReason' | 'finaliseComment' | 'finalisedDatetime'
  >
): FinalisedSummary | undefined => {
  if (tender.status !== 'FINALISED') return undefined;
  return {
    reason: tender.finaliseReason
      ? finaliseReasonLabel(tender.finaliseReason)
      : '',
    ...(tender.finaliseReason === 'OTHER' && tender.finaliseComment
      ? { explanation: tender.finaliseComment }
      : {}),
    ...(tender.finalisedDatetime
      ? { finalisedDatetime: tender.finalisedDatetime }
      : {}),
  };
};

export type FinaliseDraft = {
  reason: FinaliseReason | undefined;
  explanation: string;
};

/**
 * Finalise is enabled once a reason is chosen from those offered, and an
 * explanation given for Other.
 */
export const canSubmitFinalise = (
  draft: FinaliseDraft,
  offered: readonly FinaliseReason[]
): boolean => {
  if (draft.reason === undefined || !offered.includes(draft.reason))
    return false;
  return !needsExplanation(draft.reason) || draft.explanation.trim() !== '';
};

/** The mutation input; the explanation is sent only with Other. */
export const finaliseInput = (
  id: string,
  draft: FinaliseDraft & { reason: FinaliseReason }
) => ({
  id,
  reason: draft.reason,
  comment: needsExplanation(draft.reason) ? draft.explanation.trim() : null,
});

// There is no purchase order link on the tender in the data model yet (award
// owns it), so no purchase order is ever known to have been raised and the
// warning is always shown.
// TO-DO: show the warning only while no purchase order is linked, once the
// award stage links them.
export const showsNoPurchaseOrderWarning = (): boolean => true;

export type FinaliseResult =
  | { kind: 'finalised' }
  | { kind: 'rejected'; message: string }
  | { kind: 'failed' };

export const finaliseTender = async (
  storeId: string,
  input: ReturnType<typeof finaliseInput>
): Promise<FinaliseResult> => {
  const result = await graphqlFetch(
    FinaliseTender,
    { storeId, input },
    { returnGraphqlErrors: true }
  );
  if (result.kind === 'graphqlError') {
    if (isForbidden(result.errors)) {
      reportPermissionDenied(missingPermissions(result.errors));
      return { kind: 'failed' };
    }
    return { kind: 'rejected', message: result.errors[0]?.message ?? '' };
  }
  if (result.kind !== 'success') return { kind: 'failed' };
  const response = result.data.finaliseTender;
  return response.__typename === 'FinaliseTenderError'
    ? { kind: 'rejected', message: response.error.description }
    : { kind: 'finalised' };
};
