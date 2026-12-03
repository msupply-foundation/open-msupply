import {
  formatList,
  formatNumber,
  localisedDate,
  t,
  type LocaleKey,
} from '@/intl';
import { parseCustomFields } from '@/domain/customFields/parse';
import type { RadioOption } from '@/ui/elements/inputs/RadioGroup';
import type { SelectOption } from '@/ui/elements/selectors/Select';
import {
  methodChoice,
  sourcingAndMethod,
  type TenderBasics,
} from '../procurement/basics/tenderBasics';
import { periodText } from '../procurement/frame/tenderDetails';
import type {
  ToConfirmContent,
  ToConfirmGap,
} from '../procurement/frame/toConfirm';
import type {
  NextAction,
  StepFlag,
} from '../procurement/frame/TenderPageContext';
import type {
  TenderPlanFieldsFragment,
  UpdateTenderDetailsVariables,
} from './tenderPlan.generated';

// The Plan tab's rules as pure functions (spec/procurement/plan rules and
// ui-surface P1): which control each field gets at each status, what is
// required, what holds up confirming, and how a change becomes the
// `updateTender` input.

export type TenderPlan = TenderPlanFieldsFragment;
export type TenderStatus = TenderPlan['status'];
export type SourcingType = TenderPlan['sourcingType'];
export type Incoterm = NonNullable<TenderPlan['incoterm']>;
export type TenderMethod = NonNullable<TenderPlan['method']>;
export type TenderTerm = NonNullable<TenderPlan['term']>;
export type ConfirmGap = TenderPlan['confirmGaps'][number];

/**
 * The tender's details, in the order the card shows them. The description and
 * method are changed in the Edit tender window; the rest are fields on the
 * card.
 */
export const PLAN_FIELDS = [
  'description',
  'method',
  'reference',
  'advertiseDate',
  'quoteDeadline',
  'incoterm',
  'category',
  'term',
  'contractPeriod',
  'contractEndDate',
  'notes',
] as const;
export type PlanField = (typeof PLAN_FIELDS)[number];

// ── Field states by status (rules § editing by status) ──────────────────────

export type FieldState = 'editable' | 'readOnly';

/**
 * Whether a detail's input is shown or its read-only value. Every detail is
 * editable in Planning only, except the notes, which stay editable until
 * Finalised. Without the create-and-edit ability every field is read only.
 */
export const fieldState = (
  field: PlanField,
  status: TenderStatus,
  canMutate: boolean
): FieldState => {
  if (!canMutate) return 'readOnly';
  if (field === 'notes')
    return status === 'FINALISED' ? 'readOnly' : 'editable';
  return status === 'PLANNING' ? 'editable' : 'readOnly';
};

// ── Required marks ──────────────────────────────────────────────────────────

const REQUIRED_TO_CONFIRM: readonly PlanField[] = [
  'description',
  'method',
  'advertiseDate',
  'quoteDeadline',
  'incoterm',
];

/**
 * A detail needed to confirm. Method is one of them for a direct-contracting
 * tender too: Direct contracting is its choice. A term is optional.
 */
export const isRequiredToConfirm = (field: PlanField): boolean =>
  REQUIRED_TO_CONFIRM.includes(field);

/**
 * The required mark shows on a field's input while the tender is planned by a
 * user who can edit it: a locked or read-only value has no input to mark.
 */
export const showsRequiredMark = (
  field: PlanField,
  tender: Pick<TenderPlan, 'status'>,
  canMutate: boolean
): boolean =>
  canMutate && tender.status === 'PLANNING' && isRequiredToConfirm(field);

// ── Term ────────────────────────────────────────────────────────────────────

export const showsContractPeriod = (term: TenderTerm | null): boolean =>
  term === 'CONTRACT_PERIOD';

export const showsContractEndDate = (term: TenderTerm | null): boolean =>
  term === 'CONTRACT_END_DATE';

/** The example the contract period's help gives: 24 months, "2 years". */
const EXAMPLE_MONTHS = 24;

/**
 * The help under the contract period box: how to enter it while it is under a
 * year or empty, then the months as years and months ("2 years 6 months").
 * The example's numbers are passed in, so every language shows its own digits.
 */
export const contractPeriodHelp = (months: number | undefined): string =>
  months !== undefined && months >= 12
    ? periodText(months)
    : t('tender.plan.contract-period-help', {
        months: formatNumber(EXAMPLE_MONTHS),
        period: periodText(EXAMPLE_MONTHS),
      });

// ── What holds up confirming (rules § confirming) ───────────────────────────

/** The plan's own gaps; the Items and Source tabs' gaps are theirs to show. */
type PlanGap = Exclude<
  ConfirmGap,
  | 'NO_LINES'
  | 'INCOMPLETE_LINES'
  | 'NO_INVITED_SUPPLIER'
  | 'NO_ADVERTISING_ROUTE'
>;

/** The description and method first, then the card's fields in order. */
const GAP_ORDER: readonly ConfirmGap[] = [
  'DESCRIPTION',
  'METHOD',
  'ADVERTISEMENT_DATE',
  'RESPONSE_DEADLINE',
  'INCOTERM',
  'CONTRACT_PERIOD_LENGTH',
  'CONTRACT_END_DATE',
  'RESPONSE_DEADLINE_BEFORE_ADVERTISEMENT',
];

export const GAP_LABEL: Record<
  Exclude<PlanGap, 'RESPONSE_DEADLINE_BEFORE_ADVERTISEMENT'>,
  LocaleKey
> = {
  DESCRIPTION: 'label.description',
  METHOD: 'label.method',
  INCOTERM: 'tender.plan.incoterm',
  ADVERTISEMENT_DATE: 'tender.plan.advertise-date',
  RESPONSE_DEADLINE: 'tender.plan.quote-deadline',
  CONTRACT_PERIOD_LENGTH: 'tender.plan.term-contract-period',
  CONTRACT_END_DATE: 'tender.plan.term-contract-end-date',
};

/**
 * The plan's own gaps, in field order: the node's `confirmGaps` holds every
 * page's, and the Items and Source gaps are those tabs' to count.
 */
export const planGaps = (gaps: readonly ConfirmGap[]): ConfirmGap[] =>
  orderedGaps(gaps).filter(gap => GAP_ORDER.includes(gap));

/** The gaps in the order the fields appear on the tab. */
export const orderedGaps = (gaps: readonly ConfirmGap[]): ConfirmGap[] =>
  [...gaps].sort((a, b) => GAP_ORDER.indexOf(a) - GAP_ORDER.indexOf(b));

/** The field the cursor goes to for a gap. */
const GAP_FIELD: Record<PlanGap, PlanField> = {
  DESCRIPTION: 'description',
  METHOD: 'method',
  INCOTERM: 'incoterm',
  ADVERTISEMENT_DATE: 'advertiseDate',
  RESPONSE_DEADLINE: 'quoteDeadline',
  CONTRACT_PERIOD_LENGTH: 'contractPeriod',
  CONTRACT_END_DATE: 'contractEndDate',
  RESPONSE_DEADLINE_BEFORE_ADVERTISEMENT: 'quoteDeadline',
};

export const firstGapField = (
  gaps: readonly ConfirmGap[]
): PlanField | undefined => {
  const first = orderedGaps(gaps).find(
    (gap): gap is PlanGap => gap in GAP_FIELD
  );
  return first ? GAP_FIELD[first] : undefined;
};

/** A missing detail in the notice: its label, and the field it links to. */
export type NoticeField = { field: PlanField; label: string };

/**
 * The notice under the steps: the missing details, by their labels in field
 * order, each with the field its link goes to ("To confirm, fill in:
 * Incoterm."), then whether the deadline is before the advertisement date
 * (its own sentence, linked to the deadline). A description or method link
 * opens the Edit tender window; the others put the cursor in their field.
 */
export type PlanNotice = { missing: NoticeField[]; deadlineOrder: boolean };

export const planNotice = (gaps: readonly ConfirmGap[]): PlanNotice => {
  const ordered = orderedGaps(gaps);
  return {
    missing: ordered
      .filter((gap): gap is keyof typeof GAP_LABEL => gap in GAP_LABEL)
      .map(gap => ({ field: GAP_FIELD[gap], label: t(GAP_LABEL[gap]) })),
    deadlineOrder: ordered.includes('RESPONSE_DEADLINE_BEFORE_ADVERTISEMENT'),
  };
};

/**
 * Neither the description nor the method is a field on the tab: a gap in
 * either is fixed in the Edit tender window, which then opens over the tab
 * for a user who may change the tender. A user who may only confirm it gets
 * the tab's gaps note, as for any other gap.
 */
export const gapOpensBasicsWindow = (
  gaps: readonly ConfirmGap[],
  canMutate: boolean
): boolean => {
  const field = firstGapField(gaps);
  return canMutate && field !== undefined && changesInBasicsWindow(field);
};

/** The details changed in the Edit tender window rather than on the tab. */
export const changesInBasicsWindow = (field: PlanField): boolean =>
  field === 'description' || field === 'method';

/**
 * What the notice shows: nothing until the gaps have been listed, then the
 * notice for as long as the tender is planned and has any of the plan's.
 */
export const visiblePlanNotice = (
  listed: boolean,
  status: TenderStatus,
  gaps: readonly ConfirmGap[]
): PlanNotice | undefined => {
  if (!listed || status !== 'PLANNING') return undefined;
  const notice = planNotice(gaps);
  return notice.missing.length > 0 || notice.deadlineOrder ? notice : undefined;
};

/** The field the deadline-order sentence links to. */
export const DEADLINE_FIELD: PlanField =
  GAP_FIELD.RESPONSE_DEADLINE_BEFORE_ADVERTISEMENT;

/**
 * The Plan tab's "To confirm" notice (plan ui-surface › moving on): "To
 * confirm, fill in: Incoterm, Bid deadline.", then the deadline-order
 * sentence; with only the deadline order, "To confirm: Bid deadline is before
 * the advertisement date." For a user who may change the tender each is a
 * link to its field (`onFix`); for one who may not, every detail is a
 * read-only value, so there is nothing to go to and they are plain text.
 */
export const planToConfirm = (
  notice: PlanNotice,
  linked: boolean,
  onFix: (field: PlanField) => void
): ToConfirmContent => {
  const gap = (field: PlanField, testId: string, text: string): ToConfirmGap =>
    linked ? { text, testId, onFix: () => onFix(field) } : { text };
  const order = notice.deadlineOrder
    ? gap(
        DEADLINE_FIELD,
        'tender-plan-gap-link-deadline-order',
        t('tender.plan.deadline-before-advertise')
      )
    : undefined;
  if (notice.missing.length === 0)
    return {
      sentence: 'tender.plan.to-confirm-deadline',
      gaps: order ? [order] : [],
    };
  return {
    sentence: 'tender.plan.to-confirm-fill-in',
    gaps: notice.missing.map(missing =>
      gap(missing.field, `tender-plan-gap-link-${missing.field}`, missing.label)
    ),
    after: order,
  };
};

/**
 * The Plan step's flag: once the gaps have been listed, how many are left and
 * the notice's words. None before, and none once nothing is left.
 */
export const planStepFlag = (
  listed: boolean,
  gaps: readonly ConfirmGap[]
): StepFlag | undefined => {
  const count = planGaps(gaps).length;
  return listed && count > 0 ? { count, note: planStepNote(gaps) } : undefined;
};

/**
 * The Plan step's note: the fields not filled in, by their labels in field
 * order, then the deadline order ("Incoterm not filled in").
 */
export const planStepNote = (gaps: readonly ConfirmGap[]): string => {
  const ordered = planGaps(gaps);
  const missing = ordered.filter(
    (gap): gap is keyof typeof GAP_LABEL => gap in GAP_LABEL
  );
  const notes: string[] = [];
  if (missing.length > 0)
    notes.push(
      t('tender.steps.missing-fields', {
        fields: formatList(missing.map(gap => t(GAP_LABEL[gap]))),
      })
    );
  if (ordered.includes('RESPONSE_DEADLINE_BEFORE_ADVERTISEMENT'))
    notes.push(t('tender.steps.deadline-order'));
  return notes.join('; ');
};

/** The Plan step's work is done: nothing on it is left to fill in. */
export const planDone = (gaps: readonly ConfirmGap[]): boolean =>
  planGaps(gaps).length === 0;

/** The gaps stay listed until the plan's have all been fixed. */
export const gapsStillListed = (
  listed: boolean,
  gaps: readonly ConfirmGap[]
): boolean => listed && planGaps(gaps).length > 0;

export type NextItemsPress = { open: boolean; listed: boolean };

/**
 * The first press of Next: Items on a tab with gaps lists them and stays; the
 * next press, or a press with nothing to fix, opens the Items tab.
 */
export const pressNextItems = (
  listed: boolean,
  gaps: readonly ConfirmGap[]
): NextItemsPress =>
  planGaps(gaps).length > 0 && !listed
    ? { open: false, listed: true }
    : { open: true, listed: gapsStillListed(listed, gaps) };

/** Next: Items ends the tab while the tender is planned. */
export const showsNextItems = (status: TenderStatus): boolean =>
  status === 'PLANNING';

/**
 * Next: Items as the tender page footer's main action while the Plan tab is
 * open: shown in Planning only.
 */
export const nextItemsAction = (
  status: TenderStatus | undefined,
  onPress: () => void
): NextAction | undefined =>
  status !== undefined && showsNextItems(status)
    ? {
        label: t('tender.plan.next-items'),
        testId: 'tender-plan-next-items',
        onPress,
      }
    : undefined;

// ── Notices and document panels ─────────────────────────────────────────────

/**
 * Who confirmed the tender and when, on the description's row in Edit's
 * place, from Confirmed on: "Confirmed by _user_, _date_", or "Confirmed
 * _date_" when the user who confirmed it isn't known on this site (the server
 * reads no user). `undefined` while planning, including after the tender is
 * returned to Planning, and for a tender with no confirmation recorded.
 */
export const confirmedByText = (
  plan: Pick<TenderPlan, 'status' | 'confirmedBy' | 'confirmedDatetime'>
): string | undefined => {
  if (plan.status === 'PLANNING' || !plan.confirmedDatetime) return undefined;
  const date = localisedDate(plan.confirmedDatetime);
  const user = plan.confirmedBy?.username;
  return user
    ? t('tender.plan.confirmed-by', { user, date })
    : t('tender.plan.confirmed-on', { date });
};

export type DocumentPanelState = { canUpload: boolean; canRemove: boolean };

/** Internal documents change until the tender is finalised. */
export const internalDocumentsPanel = (
  status: TenderStatus,
  canMutate: boolean
): DocumentPanelState => {
  const allowed = canMutate && status !== 'FINALISED';
  return { canUpload: allowed, canRemove: allowed };
};

/** Documents for suppliers change in Planning only. */
export const suppliersDocumentsPanel = (
  status: TenderStatus,
  canMutate: boolean
): DocumentPanelState => {
  const allowed = canMutate && status === 'PLANNING';
  return { canUpload: allowed, canRemove: allowed };
};

/**
 * The locked line replaces the suppliers' upload area once the tender has been
 * confirmed (a tender finalised from Planning was never sent to suppliers).
 * At Finalised the page's finalised notice already says the tender is locked,
 * so the panel doesn't say it again (spec/procurement/plan ui-surface P1).
 */
export const suppliersDocumentsLocked = (
  tender: Pick<TenderPlan, 'status' | 'confirmedDatetime'>
): boolean =>
  tender.status !== 'PLANNING' &&
  tender.status !== 'FINALISED' &&
  tender.confirmedDatetime != null;

export const suppliersLockedText = (
  advertisingRoute: TenderPlan['advertisingRoute']
): string =>
  advertisingRoute === 'HSH'
    ? t('tender.plan.suppliers-locked-hsh')
    : t('tender.plan.suppliers-locked');

// ── Options ─────────────────────────────────────────────────────────────────

/** The Incoterms 2020 codes, in the order the list offers them. */
export const INCOTERMS: readonly Incoterm[] = [
  'EXW',
  'FCA',
  'CPT',
  'CIP',
  'DAP',
  'DPU',
  'DDP',
  'FAS',
  'FOB',
  'CFR',
  'CIF',
];

const INCOTERM_LABEL: Record<Incoterm, LocaleKey> = {
  EXW: 'tender.plan.incoterm-exw',
  FCA: 'tender.plan.incoterm-fca',
  CPT: 'tender.plan.incoterm-cpt',
  CIP: 'tender.plan.incoterm-cip',
  DAP: 'tender.plan.incoterm-dap',
  DPU: 'tender.plan.incoterm-dpu',
  DDP: 'tender.plan.incoterm-ddp',
  FAS: 'tender.plan.incoterm-fas',
  FOB: 'tender.plan.incoterm-fob',
  CFR: 'tender.plan.incoterm-cfr',
  CIF: 'tender.plan.incoterm-cif',
};

export const incotermLabel = (incoterm: Incoterm): string =>
  t(INCOTERM_LABEL[incoterm]);

export const incotermOptions = (): SelectOption[] =>
  INCOTERMS.map(value => ({ value, label: incotermLabel(value) }));

const TERM_LABEL: Record<TenderTerm, LocaleKey> = {
  ONE_OFF: 'label.one-off-purchase',
  CONTRACT_PERIOD: 'tender.plan.term-contract-period',
  CONTRACT_END_DATE: 'tender.plan.term-contract-end-date',
};

export const termLabel = (term: TenderTerm): string => t(TERM_LABEL[term]);

/** The Term choice standing for no term: a radio group can't be cleared. */
export const NO_TERM = 'NONE';

/** The Term choice a tender's term shows as. */
export const termChoice = (term: TenderTerm | null): string => term ?? NO_TERM;

/** The term a Term choice sets: none, or one of the three terms. */
export const termOfChoice = (choice: string): TenderTerm | null =>
  choice === NO_TERM ? null : (choice as TenderTerm);

const termOption = (value: string, label: () => string): RadioOption => ({
  value,
  get label() {
    return label();
  },
  testId: `tender-plan-term-${value.toLowerCase().replaceAll('_', '-')}`,
});

/**
 * No term, then the three terms. Built once: RadioGroup keys its rows by
 * option object, so options rebuilt on every read would remount the control
 * just used. The labels are getters, so they follow the language.
 */
export const TERM_CHOICES: RadioOption[] = [
  termOption(NO_TERM, () => t('tender.plan.term-none')),
  termOption('ONE_OFF', () => termLabel('ONE_OFF')),
  termOption('CONTRACT_PERIOD', () => termLabel('CONTRACT_PERIOD')),
  termOption('CONTRACT_END_DATE', () => termLabel('CONTRACT_END_DATE')),
];

/** Quote deadline offers no time before the advertisement date. */
export const quoteDeadlineMin = (
  plannedAdvertisementDatetime: string | null
): string | undefined => plannedAdvertisementDatetime ?? undefined;

// ── A change becomes the updateTender input ─────────────────────────────────

export type PlanChange =
  | { field: 'reference' | 'description' | 'notes'; value: string }
  | { field: 'incoterm'; value: Incoterm | null }
  | { field: 'category'; key: string; value: string | null }
  | { field: 'advertiseDate' | 'quoteDeadline'; value: string | null }
  | { field: 'term'; value: TenderTerm | null }
  | { field: 'contractPeriod'; value: number | undefined }
  | { field: 'contractEndDate'; value: string | null };

export type UpdateTenderInput = UpdateTenderDetailsVariables['input'];

/** Free text with nothing in it is cleared, not stored as an empty string. */
const textValue = (text: string): string | null =>
  text.trim() === '' ? null : text;

/** The `updateTender` input for one change; the server merges the rest. */
export const updateInput = (
  id: string,
  change: PlanChange
): UpdateTenderInput => {
  switch (change.field) {
    case 'reference':
      return { id, reference: { value: textValue(change.value) } };
    case 'description':
      return { id, description: { value: textValue(change.value) } };
    case 'notes':
      return { id, notes: { value: textValue(change.value) } };
    case 'incoterm':
      return { id, incoterm: { value: change.value } };
    case 'category':
      return { id, customFields: { [change.key]: change.value } };
    case 'advertiseDate':
      return { id, plannedAdvertisementDatetime: { value: change.value } };
    case 'quoteDeadline':
      return { id, responseDeadlineDatetime: { value: change.value } };
    case 'term':
      return { id, term: { value: change.value } };
    case 'contractPeriod':
      // Months alone hold the period; the server clears any years and days.
      return { id, contractPeriodMonths: { value: change.value ?? null } };
    case 'contractEndDate':
      return { id, contractEndDate: { value: change.value } };
  }
};

/**
 * The plan as the user last chose it: each choice still saving shown over the
 * server's plan, so a field shows the choice at once and an answer to an
 * older save doesn't take it back (#2926; core ui-surface S1 › saving). The
 * boxes that hold what is typed (Our reference, Notes, the contract period:
 * `createCommitDraft`) show their own text, so their changes leave the plan
 * as it is. With nothing saving, the plan is returned as it came.
 */
export const planAsChosen = (
  plan: TenderPlan,
  choices: readonly PlanChange[]
): TenderPlan =>
  choices.reduce<TenderPlan>((shown, change) => {
    switch (change.field) {
      case 'incoterm':
        return { ...shown, incoterm: change.value };
      case 'category':
        return {
          ...shown,
          customFields: {
            ...parseCustomFields(shown.customFields),
            [change.key]: change.value,
          },
        };
      case 'advertiseDate':
        return { ...shown, plannedAdvertisementDatetime: change.value };
      case 'quoteDeadline':
        return { ...shown, responseDeadlineDatetime: change.value };
      case 'term':
        return { ...shown, term: change.value };
      case 'contractEndDate':
        return { ...shown, contractEndDate: change.value };
      default:
        return shown;
    }
  }, plan);

/**
 * The `updateTender` input for the Edit tender window's save: only what
 * changed. Direct contracting is a sourcing type, and the server clears the
 * method with it; RFQ or RFT makes the tender competitive with that method.
 */
export const basicsUpdateInput = (
  id: string,
  plan: Pick<TenderPlan, 'description' | 'sourcingType' | 'method'>,
  form: TenderBasics
): UpdateTenderInput => {
  const input: UpdateTenderInput = { id };
  const description = form.description.trim();
  if (description !== (plan.description ?? ''))
    input.description = { value: description };
  if (form.method !== '' && form.method !== methodChoice(plan)) {
    const next = sourcingAndMethod(form.method);
    input.sourcingType = next.sourcingType;
    if (next.method) input.method = { value: next.method };
  }
  return input;
};

// ── A rejected change shows at its field ────────────────────────────────────

export type UpdateRejection = {
  __typename: string;
  description: string;
  field?: string;
};

const READ_ONLY_FIELD: Record<string, PlanField> = {
  SOURCING_TYPE: 'method',
  REFERENCE: 'reference',
  DESCRIPTION: 'description',
  METHOD: 'method',
  INCOTERM: 'incoterm',
  CUSTOM_FIELDS: 'category',
  PLANNED_ADVERTISEMENT_DATETIME: 'advertiseDate',
  RESPONSE_DEADLINE_DATETIME: 'quoteDeadline',
  TERM: 'term',
  CONTRACT_PERIOD: 'contractPeriod',
  CONTRACT_END_DATE: 'contractEndDate',
  NOTES: 'notes',
};

/** The field a rejection belongs at: the one it names, else the one changed. */
export const rejectionField = (
  rejection: UpdateRejection,
  changed: PlanField
): PlanField => {
  switch (rejection.__typename) {
    case 'TenderFieldReadOnly':
      return (rejection.field && READ_ONLY_FIELD[rejection.field]) || changed;
    case 'InvalidContractPeriod':
    case 'ContractPeriodNeedsContractPeriodTerm':
      return 'contractPeriod';
    case 'ContractEndDateNeedsContractEndDateTerm':
      return 'contractEndDate';
    case 'MethodNotAllowedForDirectContracting':
      return 'method';
    case 'TenderInvalidCustomFieldValue':
    case 'TenderUnknownCustomFieldKey':
    case 'TenderUnknownCustomFieldOption':
      return 'category';
    default:
      return changed;
  }
};
