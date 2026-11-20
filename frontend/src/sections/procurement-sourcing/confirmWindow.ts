import { t, tPlural, type LocaleKey } from '@/intl';
import type { StepFlag } from '../procurement/frame/TenderPageContext';
import type { StepKey } from '../procurement/frame/tenderSteps';
import { methodChoiceLabel } from '../procurement/basics/tenderBasics';
import {
  GAP_LABEL,
  incotermLabel,
  planGaps,
  planStepFlag,
  type ConfirmGap,
} from '../procurement-plan/planDetails';
import {
  gapLines,
  itemsGaps,
  itemsStepFlag,
  type TenderLine,
} from '../procurement-items/itemsList';
import type {
  TenderConfirmSummaryFragment,
  TenderConfirmWindowResult,
} from './tenderStatusMoves.generated';

// The Confirm window's rules as pure functions (spec/procurement/sourcing
// ui-surface SR7, rules § confirming): why the user can't confirm, each page's
// gaps as links, the summary the approver reads when nothing is missing, the
// step flags opening the window sets, and where each gap's link goes.

export type ConfirmPermission =
  TenderConfirmWindowResult['tenderConfirmPermission'];
export type ConfirmTender = TenderConfirmSummaryFragment;
export type ConfirmSupplier =
  TenderConfirmWindowResult['tenderSuppliers']['nodes'][number];

/** The pages a gap can be on, each a step of the tender page. */
export type GapStep = Extract<StepKey, 'plan' | 'items' | 'source'>;

// ── Who can confirm ─────────────────────────────────────────────────────────

const CANNOT_CONFIRM: Record<
  NonNullable<ConfirmPermission['reason']>,
  LocaleKey
> = {
  NO_CONFIRM_ABILITY: 'tender.sourcing.cannot-confirm-ability',
  OWN_TENDER: 'tender.sourcing.cannot-confirm-own',
};

/**
 * Why the user can't confirm, explained before they try: without the
 * "confirm tenders" ability, or as the tender's creator where the store's
 * "confirm own tender" preference is off. Undefined when they can.
 */
export const cannotConfirmMessage = (
  permission: ConfirmPermission | undefined
): string | undefined => {
  if (!permission || permission.canConfirm || !permission.reason)
    return undefined;
  return t(CANNOT_CONFIRM[permission.reason]);
};

// ── Gaps ────────────────────────────────────────────────────────────────────

/** One gap line: its page, and its words as a locale key and its values. */
export type GapLine = {
  step: GapStep;
  key: LocaleKey;
  vars?: Record<string, string>;
};

/**
 * Every page's gaps, one per line, each starting with its page: the plan's
 * (the missing details by their field labels in field order, then the
 * deadline order), then the Items tab's in its own wording, then Source's.
 * The Items wording is worked out from the lines, as the Items tab does.
 */
export const confirmGapLines = (
  gaps: readonly ConfirmGap[],
  lines: readonly TenderLine[]
): GapLine[] => {
  const result: GapLine[] = [];
  const plan = planGaps(gaps);
  const missing = plan.filter(
    (gap): gap is keyof typeof GAP_LABEL => gap in GAP_LABEL
  );
  if (missing.length > 0)
    result.push({
      step: 'plan',
      key: 'tender.sourcing.gap-plan-missing',
      vars: { fields: missing.map(gap => t(GAP_LABEL[gap])).join(', ') },
    });
  if (plan.includes('RESPONSE_DEADLINE_BEFORE_ADVERTISEMENT'))
    result.push({ step: 'plan', key: 'tender.sourcing.gap-plan-deadline' });
  if (gaps.includes('NO_LINES') || gaps.includes('INCOMPLETE_LINES'))
    for (const gap of gapLines(itemsGaps(lines)))
      result.push({
        step: 'items',
        key: 'tender.sourcing.gap-items',
        vars: { gap },
      });
  if (gaps.includes('NO_ADVERTISING_ROUTE'))
    result.push({ step: 'source', key: 'tender.sourcing.gap-source-route' });
  if (gaps.includes('NO_INVITED_SUPPLIER'))
    result.push({ step: 'source', key: 'tender.sourcing.gap-source' });
  return result;
};

export const gapText = (line: GapLine): string => t(line.key, line.vars);

/**
 * Where a gap's link goes: its page's tab, arriving with its gaps listed, so
 * the page shows its note (the Plan tab puts the cursor in the first missing
 * field; the Items tab shows the incomplete lines).
 */
export const gapLinkSearch = (
  step: GapStep
): { tab: GapStep; gaps: string } => ({ tab: step, gaps: '1' });

// ── Step flags ──────────────────────────────────────────────────────────────

/**
 * The Source step's flag, once its gap has been listed: one thing to fix
 * while the tender is planned with no invited supplier. None before, and none
 * once a supplier is invited.
 */
export const sourceStepFlag = (
  listed: boolean,
  hasGap: boolean
): StepFlag | undefined =>
  listed && hasGap
    ? { count: 1, note: t('tender.plan.step-to-fix', { count: 1 }) }
    : undefined;

/**
 * Opening the window lists every page's gaps on its step, as Next does on the
 * Plan and Items tabs: each step's flag as its own tab sets it. The Source
 * step's flag is the Source tab's alone (the window opens over it): the
 * window only tells the tab its gap is listed (`listsSourceGap`), so the two
 * never write the flag against each other.
 */
export const openingStepFlags = (
  gaps: readonly ConfirmGap[],
  lines: readonly TenderLine[]
): Record<Exclude<GapStep, 'source'>, StepFlag | undefined> => ({
  plan: planStepFlag(true, gaps),
  items: itemsStepFlag(true, itemsGaps(lines)),
});

/**
 * Whether the window's gaps list a Source gap: no route chosen, or no
 * invited supplier.
 */
export const listsSourceGap = (gaps: readonly ConfirmGap[]): boolean =>
  gaps.includes('NO_INVITED_SUPPLIER') || gaps.includes('NO_ADVERTISING_ROUTE');

/**
 * Whether the Source gap stays listed after the tab reads its suppliers
 * (`count`, the read before it `previous`): until a supplier is invited, that
 * is, until a read finds one where the last had none, or the first read finds
 * one. A stale read that still holds a supplier the window knows is gone
 * keeps it listed, so the re-read that drops the supplier shows the note.
 */
export const sourceGapStillListed = (
  listed: boolean,
  previous: number | undefined,
  count: number
): boolean => listed && !(count > 0 && (previous ?? 0) === 0);

/**
 * Whether the Source tab holds up confirming: while planning, until the route
 * is chosen, and, when the user sends it, until a supplier is invited.
 */
export const hasSourceGap = (
  status: ConfirmTender['status'],
  route: 'HSH' | 'OTHER' | null,
  invitedCount: number
): boolean =>
  status === 'PLANNING' &&
  (route === null || (route === 'OTHER' && invitedCount === 0));

/**
 * The Source tab's step note shows while the gap is listed (its flag is set,
 * or the tab was opened from the window's link) and the tab still has it:
 * choose the route, or invite a supplier.
 */
export const sourceStepNote = (
  listed: boolean,
  status: ConfirmTender['status'],
  route: 'HSH' | 'OTHER' | null,
  invitedCount: number
): LocaleKey | undefined =>
  listed && hasSourceGap(status, route, invitedCount)
    ? route === null
      ? 'tender.sourcing.step-note-route'
      : 'tender.sourcing.step-note'
    : undefined;

// ── Confirm ─────────────────────────────────────────────────────────────────

/**
 * Confirm is enabled only with nothing missing, a user who can confirm, and
 * no confirm already under way.
 */
export const canPressConfirm = (
  gaps: readonly ConfirmGap[],
  permission: ConfirmPermission | undefined,
  working: boolean
): boolean => !working && gaps.length === 0 && !!permission?.canConfirm;

// ── Summary ─────────────────────────────────────────────────────────────────

export type ConfirmSummary = {
  description: string;
  /** "Competitive · _method_", or "Direct contracting". */
  sourcing: string;
  incoterm: string;
  /** The response deadline, unformatted; the screen formats it. */
  closes: string | null;
  items: {
    total: number;
    withSpecifications: number;
    withSupplyConditions: number;
    totalOnly: number;
  };
  /** How it reaches suppliers: through HSH, or sent by the user. */
  route: 'HSH' | 'OTHER';
  suppliers: string[];
  /** The documents for suppliers by file name; empty shows "None". */
  documents: string[];
};

const filled = (value: string | null | undefined): boolean =>
  !!value && value.trim() !== '';

/**
 * What the approver reads when nothing is missing: the description, the
 * sourcing type with a competitive tender's method, the Incoterm and
 * deadline, the item counts (with product specifications, with supply
 * conditions, and asking for a total in any pack size), the invited suppliers
 * by name and the documents for suppliers by file name (their latest
 * version's).
 */
export const confirmSummary = (
  tender: ConfirmTender,
  lines: readonly TenderLine[],
  suppliers: readonly ConfirmSupplier[]
): ConfirmSummary => ({
  description: tender.description ?? '',
  sourcing:
    tender.sourcingType === 'DIRECT_CONTRACTING'
      ? t('label.direct-contracting')
      : t('tender.sourcing.summary-competitive', {
          method: tender.method ? methodChoiceLabel(tender.method) : '',
        }),
  incoterm: tender.incoterm ? incotermLabel(tender.incoterm) : '',
  closes: tender.responseDeadlineDatetime,
  items: {
    total: lines.length,
    withSpecifications: lines.filter(line => filled(line.productSpecifications))
      .length,
    withSupplyConditions: lines.filter(line => filled(line.supplyConditions))
      .length,
    totalOnly: lines.filter(
      line => line.totalQuantity != null && line.packSize == null
    ).length,
  },
  route: tender.advertisingRoute === 'HSH' ? 'HSH' : 'OTHER',
  suppliers: suppliers.map(row => row.supplier.name),
  documents: tender.documents.flatMap(document => {
    const latest = document.versions[document.versions.length - 1];
    return latest ? [latest.fileName] : [];
  }),
});

/**
 * The summary's Source section names the route: on HSH, what happens after
 * confirming; sent by the user, how many suppliers it is sent to.
 */
export const routeSummary = (
  summary: Pick<ConfirmSummary, 'route' | 'suppliers'>
): string =>
  summary.route === 'HSH'
    ? t('tender.sourcing.summary-hsh')
    : tPlural(
        'tender.sourcing.summary-sent-yourself',
        summary.suppliers.length
      );

/**
 * The link back to Source: Review suppliers when the user sends it; on HSH,
 * Review Source only for a user who can confirm tenders, as only they can
 * change the route back.
 */
export const reviewSourceLink = (
  route: ConfirmSummary['route'],
  canConfirm: boolean
): LocaleKey | undefined =>
  route === 'OTHER'
    ? 'tender.sourcing.review-suppliers'
    : canConfirm
      ? 'tender.sourcing.review-source'
      : undefined;

/** A count of the summary's items, as "_n_ of _total_". */
export const ofTotal = (count: number, total: number): string =>
  t('tender.n-of-total', { count, total });
