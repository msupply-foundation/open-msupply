import { localisedDateTime, t, tPlural, type LocaleKey } from '@/intl';
import { EMPTY_FIELD_VALUE } from '@/domain/customFields/display';
import type { StepFlag } from '../procurement/frame/TenderPageContext';
import type { StepKey } from '../procurement/frame/tenderSteps';
import type { AdvertisingRoute } from './invitedSuppliers';
import { closesLabel } from './hsh';
import { methodChoiceLabel } from '../procurement/basics/tenderBasics';
import { termText } from '../procurement/frame/tenderDetails';
import {
  GAP_LABEL,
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
// gaps as links, what the approver reads by step, the step flags opening the
// window sets, and where each gap's link goes.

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

/** A gap's words after its page's name start with a capital, as the tenders
 * prototype writes them: "Items: 1 item is missing a total quantity". */
const capitalised = (text: string): string =>
  text.charAt(0).toLocaleUpperCase() + text.slice(1);

/**
 * Every page's gaps, one per line, each starting with its page: the plan's
 * (one line per missing detail, by its field label in field order, so the
 * count matches the step's; then the deadline order), then the Items tab's in
 * its own wording, then Source's. The Items wording is worked out from the
 * lines, as the Items tab does.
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
  for (const gap of missing)
    result.push({
      step: 'plan',
      key: 'tender.sourcing.gap-plan-missing',
      vars: { fields: t(GAP_LABEL[gap]) },
    });
  if (plan.includes('RESPONSE_DEADLINE_BEFORE_ADVERTISEMENT'))
    result.push({ step: 'plan', key: 'tender.sourcing.gap-plan-deadline' });
  if (gaps.includes('NO_LINES') || gaps.includes('INCOMPLETE_LINES')) {
    for (const gap of itemsGaps(lines))
      result.push(
        gap.kind === 'noLines'
          ? { step: 'items', key: 'tender.sourcing.gap-items-none' }
          : {
              step: 'items',
              key: 'tender.sourcing.gap-items',
              vars: { gap: capitalised(gapLines([gap])[0] ?? '') },
            }
      );
  }
  if (gaps.includes('NO_ADVERTISING_ROUTE'))
    result.push({ step: 'source', key: 'tender.sourcing.gap-source-route' });
  if (gaps.includes('NO_INVITED_SUPPLIER'))
    result.push({ step: 'source', key: 'tender.sourcing.gap-source' });
  return result;
};

/** How many gaps a step has, for its "· 2 to fix". */
export const gapCount = (lines: readonly GapLine[], step: GapStep): number =>
  lines.filter(line => line.step === step).length;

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
 * while the tender is planned with no route chosen, or, sending it yourself,
 * no invited supplier, its note saying which. None before, and none once the
 * gap is filled.
 */
export const sourceStepFlag = (
  listed: boolean,
  gap: SourceGap | undefined
): StepFlag | undefined =>
  listed && gap
    ? {
        count: 1,
        note: t(
          gap === 'route'
            ? 'tender.steps.no-route'
            : 'tender.steps.no-suppliers'
        ),
      }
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
 * Whether the window's gaps list a Source gap: no route chosen, or no invited
 * supplier when sending it yourself.
 */
export const listsSourceGap = (gaps: readonly ConfirmGap[]): boolean =>
  gaps.includes('NO_ADVERTISING_ROUTE') || gaps.includes('NO_INVITED_SUPPLIER');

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
 * What the Source tab holds that confirming refuses, while planning: no
 * route chosen, or, sending it yourself, no invited supplier. On HSH
 * suppliers are invited there, so none is needed.
 */
export type SourceGap = 'route' | 'supplier';

export const sourceGap = (
  status: ConfirmTender['status'],
  route: AdvertisingRoute | undefined,
  invitedCount: number
): SourceGap | undefined => {
  if (status !== 'PLANNING') return undefined;
  if (!route) return 'route';
  return route === 'OTHER' && invitedCount === 0 ? 'supplier' : undefined;
};

/**
 * The Source tab's step note shows while the gap is listed (its flag is set,
 * or the tab was opened from the window's link) and the tab still holds it.
 * Its words say which.
 */
export const sourceStepNote = (
  listed: boolean,
  gap: SourceGap | undefined
): string | undefined =>
  listed && gap
    ? t(
        gap === 'route'
          ? 'tender.sourcing.step-note-route'
          : 'tender.sourcing.step-note'
      )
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

// ── What is being confirmed ─────────────────────────────────────────────────

/** A labelled fact in a step of the window; "—" when it isn't set. */
export type ReviewFact = { label: string; value: string; testId: string };

/** The suppliers invited by hand, by code and name. */
export type ReviewSupplier = { code: string; name: string };

/**
 * What the approver reads, by step, as the tenders prototype lays it out
 * (shown whether or not anything is missing):
 *
 * - Plan: the description, "Competitive · _method_" (or "Direct
 *   contracting"), then Our reference, Category (only where the deployment
 *   shows the field), Incoterm, Advertised from, Bids or Quotes close and
 *   Term, then the documents for suppliers by file name.
 * - Items: how many, then with product specifications, with supply
 *   conditions, and asking for a total quantity only, each "_n_ of _total_".
 * - Source: the route, and when sending it yourself the invited suppliers.
 */
export type ConfirmReview = {
  plan: {
    description: string;
    sourcing: string;
    facts: ReviewFact[];
    documents: string[];
  };
  items: { total: number; counts: ReviewFact[] };
  source: { route: AdvertisingRoute | null; suppliers: ReviewSupplier[] };
};

const filled = (value: string | null | undefined): boolean =>
  !!value && value.trim() !== '';

const orDash = (value: string | null | undefined): string =>
  filled(value) ? value! : EMPTY_FIELD_VALUE;

/**
 * The window's review. `category` is the category's name, '' when none is
 * chosen, or undefined where the deployment doesn't show the field.
 */
export const confirmReview = (
  tender: ConfirmTender,
  lines: readonly TenderLine[],
  suppliers: readonly ConfirmSupplier[],
  category: string | undefined
): ConfirmReview => {
  const total = lines.length;
  const of = (count: number) => ofTotal(count, total);
  const date = (iso: string | null) =>
    iso ? localisedDateTime(iso) : EMPTY_FIELD_VALUE;
  return {
    plan: {
      description: tender.description ?? '',
      sourcing:
        tender.sourcingType === 'DIRECT_CONTRACTING'
          ? t('label.direct-contracting')
          : t('tender.sourcing.summary-competitive', {
              method: tender.method ? methodChoiceLabel(tender.method) : '',
            }),
      facts: [
        {
          label: t('label.our-reference'),
          value: orDash(tender.reference),
          testId: 'tender-confirm-reference',
        },
        ...(category === undefined
          ? []
          : [
              {
                label: t('label.category'),
                value: orDash(category),
                testId: 'tender-confirm-category',
              },
            ]),
        {
          label: t('tender.plan.incoterm'),
          value: orDash(tender.incoterm),
          testId: 'tender-confirm-incoterm',
        },
        {
          label: t('tender.sourcing.upload-advertised-from'),
          value: date(tender.plannedAdvertisementDatetime),
          testId: 'tender-confirm-advertised-from',
        },
        {
          label: closesLabel(tender, false),
          value: date(tender.responseDeadlineDatetime),
          testId: 'tender-confirm-closes',
        },
        {
          label: t('label.term'),
          value: termText(tender) || t('tender.plan.term-none'),
          testId: 'tender-confirm-term',
        },
      ],
      documents: tender.documents.flatMap(document => {
        const latest = document.versions[document.versions.length - 1];
        return latest ? [latest.fileName] : [];
      }),
    },
    items: {
      total,
      counts: [
        {
          label: t('tender.sourcing.summary-with-specifications'),
          value: of(
            lines.filter(line => filled(line.productSpecifications)).length
          ),
          testId: 'tender-confirm-with-specifications',
        },
        {
          label: t('tender.sourcing.summary-with-supply-conditions'),
          value: of(lines.filter(line => filled(line.supplyConditions)).length),
          testId: 'tender-confirm-with-supply-conditions',
        },
        {
          label: t('tender.sourcing.summary-total-only'),
          value: of(
            lines.filter(
              line => line.totalQuantity != null && line.packSize == null
            ).length
          ),
          testId: 'tender-confirm-total-only',
        },
      ],
    },
    source: {
      route: tender.advertisingRoute ?? null,
      suppliers: suppliers.map(row => ({
        code: row.supplier.code,
        name: row.supplier.name,
      })),
    },
  };
};

/** The Source step's heading: the route, or how many it is sent to. */
export const sourceReviewTitle = (source: ConfirmReview['source']): string =>
  source.route === 'HSH'
    ? t('heading.health-supply-hub')
    : source.route === 'OTHER'
      ? tPlural('tender.sourcing.review-sent-yourself', source.suppliers.length)
      : t('tender.sourcing.suppliers');

/**
 * The Source step's link back to its page: "Review suppliers" when sending
 * it yourself to someone, none on Health Supply Hub for a user who can't take
 * the tender off it (nothing there they can change), "Review Source"
 * otherwise.
 */
export const sourceReviewLink = (
  source: ConfirmReview['source'],
  canChangeRoute: boolean
): LocaleKey | undefined => {
  if (source.route === 'OTHER' && source.suppliers.length > 0)
    return 'tender.sourcing.review-suppliers';
  if (source.route === 'HSH' && !canChangeRoute) return undefined;
  return 'tender.sourcing.review-source';
};

/** A count of the review's items, as "_n_ of _total_". */
export const ofTotal = (count: number, total: number): string =>
  t('tender.n-of-total', { count, total });
