import { localisedDateTime, t, tPlural, type LocaleKey } from '@/intl';
import { EMPTY_FIELD_VALUE } from '@/domain/customFields/display';
import type { StepFlag } from '../procurement/frame/TenderPageContext';
import type { StepKey } from '../procurement/frame/tenderSteps';
import { methodChoiceLabel } from '../procurement/basics/tenderBasics';
import { termText } from '../procurement/frame/tenderDetails';
import {
  GAP_LABEL,
  planGaps,
  planStepFlag,
  type ConfirmGap,
} from '../procurement-plan/planDetails';
import {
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

/**
 * Why the user can't confirm, explained before they try: without the
 * "confirm tenders" ability, naming the signed-in user (`name`) as the
 * procurement officer the spec's roles give that set of abilities, or as the
 * tender's creator where the store's "confirm own tender" preference is off.
 * Undefined when they can.
 */
export const cannotConfirmMessage = (
  permission: ConfirmPermission | undefined,
  name: string
): string | undefined => {
  if (!permission || permission.canConfirm || !permission.reason)
    return undefined;
  return permission.reason === 'NO_CONFIRM_ABILITY'
    ? t('tender.sourcing.cannot-confirm-officer', { name })
    : t('tender.sourcing.cannot-confirm-own');
};

// ── Gaps ────────────────────────────────────────────────────────────────────

/** One gap line: its page, and its words as a locale key and its values. */
export type GapLine = {
  step: GapStep;
  key: LocaleKey;
  vars?: Record<string, string>;
};

/**
 * Every page's gaps, one per line, each starting with its page: the plan's,
 * one per missing detail by its field label in field order, then the
 * deadline order; then the Items tab's, worked out from the lines as the
 * Items tab does; then Source's.
 */
export const confirmGapLines = (
  gaps: readonly ConfirmGap[],
  lines: readonly TenderLine[]
): GapLine[] => {
  const result: GapLine[] = [];
  for (const gap of planGaps(gaps))
    result.push(
      isMissingField(gap)
        ? {
            step: 'plan',
            key: 'tender.sourcing.gap-plan-missing',
            vars: { fields: t(GAP_LABEL[gap]) },
          }
        : { step: 'plan', key: 'tender.sourcing.gap-plan-deadline' }
    );
  if (gaps.includes('NO_LINES') || gaps.includes('INCOMPLETE_LINES'))
    for (const gap of itemsGaps(lines))
      result.push(
        gap.kind === 'noLines'
          ? { step: 'items', key: 'tender.sourcing.gap-items-none' }
          : {
              step: 'items',
              key: 'tender.sourcing.gap-items',
              vars: {
                gap: tPlural('tender.items.gap-missing-quantity', gap.count),
              },
            }
      );
  if (gaps.includes('NO_INVITED_SUPPLIER'))
    result.push({ step: 'source', key: 'tender.sourcing.gap-source' });
  return result;
};

/**
 * The heading over the gaps, counting the lines under it: "Fix this before
 * confirming:" for one, "Fix these 3 things before confirming:" for more.
 */
export const gapsHeading = (count: number): string =>
  tPlural('tender.sourcing.fix-before-confirming', count);

/**
 * How many things each step holds to fix: its lines in the gap list, so the
 * steps add up to the heading's count. "Items: 3 items are missing a total
 * quantity" is one thing to fix; the line itself says how many items.
 */
export const stepFixCounts = (
  gapLines: readonly GapLine[]
): Record<GapStep, number> => {
  const counts: Record<GapStep, number> = { plan: 0, items: 0, source: 0 };
  for (const line of gapLines) counts[line.step] += 1;
  return counts;
};

/** "· 3 to fix" after a step's name, or nothing when it holds no gap. */
export const stepFixText = (count: number): string | undefined =>
  count > 0 ? tPlural('tender.sourcing.step-to-fix', count) : undefined;

const isMissingField = (gap: ConfirmGap): gap is keyof typeof GAP_LABEL =>
  gap in GAP_LABEL;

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
    ? { count: 1, note: t('tender.steps.no-suppliers') }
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
 * Whether the window's gaps list the Source gap (no invited supplier). A
 * tender with no route has no Confirm tender to open the window from (the
 * server still refuses confirming it), so that gap is never listed.
 */
export const listsSourceGap = (gaps: readonly ConfirmGap[]): boolean =>
  gaps.includes('NO_INVITED_SUPPLIER');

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
 * Whether the Source tab holds up confirming: while planning, when the user
 * sends it, until a supplier is invited. On HSH suppliers are invited there,
 * and with no route chosen there is no Confirm tender yet.
 */
export const hasSourceGap = (
  status: ConfirmTender['status'],
  route: 'HSH' | 'OTHER' | null,
  invitedCount: number
): boolean => status === 'PLANNING' && route === 'OTHER' && invitedCount === 0;

/**
 * The Source tab's step note shows while the gap is listed (its flag is set,
 * or the tab was opened from the window's link) and the tab still has it.
 */
export const showsSourceStepNote = (
  listed: boolean,
  status: ConfirmTender['status'],
  route: 'HSH' | 'OTHER' | null,
  invitedCount: number
): boolean => listed && hasSourceGap(status, route, invitedCount);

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

/** A labelled fact in the summary; "—" when it isn't filled in. */
export type SummaryFact = { label: string; value: string; testId: string };

/** An invited supplier, by code and name. */
export type SummarySupplier = { code: string; name: string };

/**
 * What the approver confirms, one part per step, as the tenders prototype
 * lays it out. It shows beside the gaps too, so what isn't filled in yet is
 * left out or shown as "—":
 *
 * - Plan: the description (left out while it has none), "Competitive ·
 *   _method_" ("Competitive" while it has no method, or "Direct
 *   contracting"), then Our reference, Category (only where the deployment
 *   shows the field), Incoterm, Advertised from, Bids or Quotes close and
 *   Term, then the documents for suppliers by file name (their latest
 *   version's).
 * - Items: how many, then with product specifications, with supply
 *   conditions, and asking for a total quantity in any pack size, each
 *   "_n_ of _total_".
 * - Source: the route, and when sending it yourself the invited suppliers.
 */
export type ConfirmSummary = {
  plan: {
    /** Undefined while the tender has no description. */
    description: string | undefined;
    /**
     * "Competitive · _method_", "Competitive" while it has no method, or
     * "Direct contracting".
     */
    sourcing: string;
    facts: SummaryFact[];
    /** The documents for suppliers by file name; empty shows "None". */
    documents: string[];
  };
  items: { total: number; counts: SummaryFact[] };
  /** How it reaches suppliers: through HSH, or sent by the user. */
  route: 'HSH' | 'OTHER';
  suppliers: SummarySupplier[];
};

const filled = (value: string | null | undefined): boolean =>
  !!value && value.trim() !== '';

const orDash = (value: string | null | undefined): string =>
  filled(value) ? value! : EMPTY_FIELD_VALUE;

/**
 * The summary. `category` is the category's name, '' when none is chosen, or
 * undefined where the deployment doesn't show the field (so it isn't listed).
 */
export const confirmSummary = (
  tender: ConfirmTender,
  lines: readonly TenderLine[],
  suppliers: readonly ConfirmSupplier[],
  category?: string
): ConfirmSummary => {
  const total = lines.length;
  const of = (count: number) => ofTotal(count, total);
  const date = (iso: string | null) =>
    iso ? localisedDateTime(iso) : EMPTY_FIELD_VALUE;
  return {
    plan: {
      description: tender.description?.trim() ? tender.description : undefined,
      sourcing:
        tender.sourcingType === 'DIRECT_CONTRACTING'
          ? t('label.direct-contracting')
          : tender.method
            ? t('tender.sourcing.summary-competitive', {
                method: methodChoiceLabel(tender.method),
              })
            : t('label.competitive'),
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
          // By its code ("CIP"), as the prototype shows it; Plan names it.
          value: orDash(tender.incoterm),
          testId: 'tender-confirm-incoterm',
        },
        {
          label: t('tender.sourcing.dates-advertised-from'),
          value: date(tender.plannedAdvertisementDatetime),
          testId: 'tender-confirm-advertised-from',
        },
        {
          label: t('tender.sourcing.dates-quotes-close'),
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
    route: tender.advertisingRoute === 'HSH' ? 'HSH' : 'OTHER',
    suppliers: suppliers.map(row => ({
      code: row.supplier.code,
      name: row.supplier.name,
    })),
  };
};

/**
 * The Source part's heading names the route: "Health Supply Hub", or, sent
 * by the user, how many suppliers it is sent to. On HSH the line under it
 * (`tender.sourcing.summary-hsh-publish`) says what happens after confirming.
 */
export const routeSummary = (
  summary: Pick<ConfirmSummary, 'route' | 'suppliers'>
): string =>
  summary.route === 'HSH'
    ? t('heading.health-supply-hub')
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

/**
 * Where a step's Review link goes: the step's tab. Source's arrives with its
 * gaps listed (`gaps=1`), as its link always has; Plan's and Items' open the
 * page to read, as the tenders prototype's do.
 */
export const reviewLinkSearch = (
  step: GapStep
): { tab: GapStep; gaps?: string } =>
  step === 'source' ? gapLinkSearch(step) : { tab: step };

/** A count of the summary's items, as "_n_ of _total_". */
export const ofTotal = (count: number, total: number): string =>
  t('tender.n-of-total', { count, total });
