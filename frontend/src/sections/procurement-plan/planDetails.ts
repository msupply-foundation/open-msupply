import { t, type LocaleKey } from '@/intl';
import type { SelectOption } from '@/ui/elements/selectors/Select';
import type { RadioOption } from '@/ui/elements/inputs/RadioGroup';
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
export type TenderWorkflow = TenderPlan['workflow'];
export type ConfirmGap = TenderPlan['confirmGaps'][number];

/** The detail fields the tab edits, in the order the card lays them out. */
export const PLAN_FIELDS = [
  'reference',
  'description',
  'sourcingType',
  'method',
  'type',
  'incoterm',
  'workflow',
  'category',
  'advertiseDate',
  'quoteDeadline',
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
 * Finalised, and the type, which never is. Without the create-and-edit
 * ability every field is read only.
 */
export const fieldState = (
  field: PlanField,
  status: TenderStatus,
  canMutate: boolean
): FieldState => {
  if (!canMutate || field === 'type') return 'readOnly';
  if (field === 'notes')
    return status === 'FINALISED' ? 'readOnly' : 'editable';
  return status === 'PLANNING' ? 'editable' : 'readOnly';
};

/** What shows in the Method slot. */
export type MethodControl = 'select' | 'readOnly' | 'directContracting';

/**
 * A direct-contracting tender has no method: it reads Direct contracting
 * whatever the status. A competitive tender's method is a single-select while
 * the field is editable.
 */
export const methodControl = (
  sourcingType: SourcingType,
  status: TenderStatus,
  canMutate: boolean
): MethodControl => {
  if (sourcingType === 'DIRECT_CONTRACTING') return 'directContracting';
  return fieldState('method', status, canMutate) === 'editable'
    ? 'select'
    : 'readOnly';
};

/** The type is a disabled single-select while planning, then a plain value. */
export const typeShowsDisabledSelect = (
  status: TenderStatus,
  canMutate: boolean
): boolean => status === 'PLANNING' && canMutate;

// ── Required marks ──────────────────────────────────────────────────────────

const REQUIRED_TO_CONFIRM: readonly PlanField[] = [
  'description',
  'method',
  'type',
  'incoterm',
  'advertiseDate',
  'quoteDeadline',
  'term',
];

/** A field needed to confirm. A direct-contracting tender needs no method. */
export const isRequiredToConfirm = (
  field: PlanField,
  sourcingType: SourcingType
): boolean =>
  REQUIRED_TO_CONFIRM.includes(field) &&
  !(field === 'method' && sourcingType === 'DIRECT_CONTRACTING');

/**
 * The required mark shows on a field's input while the tender is planned by a
 * user who can edit it: a locked or read-only value has no input to mark.
 */
export const showsRequiredMark = (
  field: PlanField,
  tender: Pick<TenderPlan, 'status' | 'sourcingType'>,
  canMutate: boolean
): boolean =>
  canMutate &&
  tender.status === 'PLANNING' &&
  isRequiredToConfirm(field, tender.sourcingType);

/** The line under the card title saying what the mark means: Planning only. */
export const showsRequiredLine = (status: TenderStatus): boolean =>
  status === 'PLANNING';

/**
 * The required line either side of its "*", so the mark can take the fields'
 * red. The mark is found in the translated sentence rather than passed in as a
 * placeholder, so every catalog keeps its own wording; a sentence without one
 * gives undefined and reads as plain text.
 */
export const splitAtMark = (
  text: string
): { before: string; after: string } | undefined => {
  const at = text.indexOf('*');
  return at < 0
    ? undefined
    : { before: text.slice(0, at), after: text.slice(at + 1) };
};

// ── Term ────────────────────────────────────────────────────────────────────

export const showsContractPeriod = (term: TenderTerm | null): boolean =>
  term === 'CONTRACT_PERIOD';

export const showsContractEndDate = (term: TenderTerm | null): boolean =>
  term === 'CONTRACT_END_DATE';

export type PeriodDraft = {
  years: number | undefined;
  months: number | undefined;
  days: number | undefined;
};

/** The contract period's three parts as the node holds them. */
export const periodOf = (
  tender: Pick<
    TenderPlan,
    'contractPeriodYears' | 'contractPeriodMonths' | 'contractPeriodDays'
  >
): PeriodDraft => ({
  years: tender.contractPeriodYears ?? undefined,
  months: tender.contractPeriodMonths ?? undefined,
  days: tender.contractPeriodDays ?? undefined,
});

/** A part left empty counts as 0. */
export const periodPartValue = (part: number | undefined): number => part ?? 0;

// ── What holds up confirming (rules § confirming) ───────────────────────────

/** The plan's own gaps; the Items and Source tabs' gaps are theirs to show. */
type PlanGap = Exclude<
  ConfirmGap,
  'NO_LINES' | 'INCOMPLETE_LINES' | 'NO_INVITED_SUPPLIER'
>;

const GAP_ORDER: readonly ConfirmGap[] = [
  'DESCRIPTION',
  'METHOD',
  'INCOTERM',
  'ADVERTISEMENT_DATE',
  'RESPONSE_DEADLINE',
  'TERM',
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
  TERM: 'label.term',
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

/** The notice lines: what is not filled in, then the deadline order. */
export const gapNotes = (gaps: readonly ConfirmGap[]): string[] => {
  const ordered = orderedGaps(gaps);
  const missing = ordered.filter(
    (gap): gap is keyof typeof GAP_LABEL => gap in GAP_LABEL
  );
  const notes: string[] = [];
  if (missing.length > 0)
    notes.push(
      t('tender.plan.gaps-note', {
        missing: missing.map(gap => t(GAP_LABEL[gap])).join(', '),
      })
    );
  if (ordered.includes('RESPONSE_DEADLINE_BEFORE_ADVERTISEMENT'))
    notes.push(t('tender.plan.deadline-before-advertise'));
  return notes;
};

/** The field the cursor goes to for a gap. */
const GAP_FIELD: Record<PlanGap, PlanField> = {
  DESCRIPTION: 'description',
  METHOD: 'method',
  INCOTERM: 'incoterm',
  ADVERTISEMENT_DATE: 'advertiseDate',
  RESPONSE_DEADLINE: 'quoteDeadline',
  TERM: 'term',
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

/**
 * What the notice shows: nothing until the gaps have been listed, then the
 * gaps' lines for as long as the tender is planned and has any.
 */
export const visibleGapNotes = (
  listed: boolean,
  status: TenderStatus,
  gaps: readonly ConfirmGap[]
): string[] => (listed && status === 'PLANNING' ? gapNotes(gaps) : []);

/**
 * The Plan step's flag: once the gaps have been listed, how many are left and
 * the notice's words. None before, and none once nothing is left.
 */
export const planStepFlag = (
  listed: boolean,
  gaps: readonly ConfirmGap[]
): StepFlag | undefined => {
  const count = planGaps(gaps).length;
  return listed && count > 0
    ? { count, note: t('tender.plan.step-to-fix', { count }) }
    : undefined;
};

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

const CONFIRMED_STATUSES: readonly TenderStatus[] = [
  'CONFIRMED',
  'ADVERTISED',
  'RESPONSES_RECEIVED',
  'EVALUATION',
  'NEGOTIATION_AND_AWARD',
];

/** The confirmed notice runs from Confirmed to Negotiation & Award. */
export const showsConfirmedNotice = (status: TenderStatus): boolean =>
  CONFIRMED_STATUSES.includes(status);

export const confirmedNotice = (user: string, datetime: string): string =>
  t('tender.plan.confirmed-notice', { user, datetime });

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
 */
export const suppliersDocumentsLocked = (
  tender: Pick<TenderPlan, 'status' | 'confirmedDatetime'>
): boolean => tender.status !== 'PLANNING' && tender.confirmedDatetime != null;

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

const METHOD_LABEL: Record<TenderMethod, LocaleKey> = {
  RFQ: 'tender.plan.method-rfq',
  RFT: 'tender.plan.method-rft',
};

export const methodLabel = (method: TenderMethod): string =>
  t(METHOD_LABEL[method]);

export const methodOptions = (): SelectOption[] =>
  (['RFQ', 'RFT'] as const).map(value => ({
    value,
    label: methodLabel(value),
  }));

const WORKFLOW_LABEL: Record<TenderWorkflow, LocaleKey> = {
  STANDARD: 'label.standard',
  GOVERNANCE: 'tender.plan.workflow-governance',
};

export const workflowLabel = (workflow: TenderWorkflow): string =>
  t(WORKFLOW_LABEL[workflow]);

export const workflowOptions = (): SelectOption[] =>
  (['STANDARD', 'GOVERNANCE'] as const).map(value => ({
    value,
    label: workflowLabel(value),
  }));

const TERM_LABEL: Record<TenderTerm, LocaleKey> = {
  ONE_OFF: 'label.one-off-purchase',
  CONTRACT_PERIOD: 'tender.plan.term-contract-period',
  CONTRACT_END_DATE: 'tender.plan.term-contract-end-date',
};

export const termLabel = (term: TenderTerm): string => t(TERM_LABEL[term]);

/** The three mutually exclusive terms. */
export const termOptions = (): RadioOption[] =>
  (['ONE_OFF', 'CONTRACT_PERIOD', 'CONTRACT_END_DATE'] as const).map(value => ({
    value,
    label: termLabel(value),
  }));

/** Quote deadline offers no time before the advertisement date. */
export const quoteDeadlineMin = (
  plannedAdvertisementDatetime: string | null
): string | undefined => plannedAdvertisementDatetime ?? undefined;

// ── A change becomes the updateTender input ─────────────────────────────────

export type PlanChange =
  | { field: 'reference' | 'description' | 'notes'; value: string }
  | { field: 'sourcingType'; value: SourcingType }
  | { field: 'method'; value: TenderMethod | null }
  | { field: 'incoterm'; value: Incoterm | null }
  | { field: 'workflow'; value: TenderWorkflow }
  | { field: 'category'; key: string; value: string | null }
  | { field: 'advertiseDate' | 'quoteDeadline'; value: string | null }
  | { field: 'term'; value: TenderTerm }
  | { field: 'contractPeriod'; value: PeriodDraft }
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
    case 'sourcingType':
      return { id, sourcingType: change.value };
    case 'method':
      return { id, method: { value: change.value } };
    case 'incoterm':
      return { id, incoterm: { value: change.value } };
    case 'workflow':
      return { id, workflow: change.value };
    case 'category':
      return { id, customFields: { [change.key]: change.value } };
    case 'advertiseDate':
      return { id, plannedAdvertisementDatetime: { value: change.value } };
    case 'quoteDeadline':
      return { id, responseDeadlineDatetime: { value: change.value } };
    case 'term':
      return { id, term: { value: change.value } };
    case 'contractPeriod':
      return {
        id,
        contractPeriodYears: { value: periodPartValue(change.value.years) },
        contractPeriodMonths: { value: periodPartValue(change.value.months) },
        contractPeriodDays: { value: periodPartValue(change.value.days) },
      };
    case 'contractEndDate':
      return { id, contractEndDate: { value: change.value } };
  }
};

// ── A rejected change shows at its field ────────────────────────────────────

export type UpdateRejection = {
  __typename: string;
  description: string;
  field?: string;
};

const READ_ONLY_FIELD: Record<string, PlanField> = {
  SOURCING_TYPE: 'sourcingType',
  REFERENCE: 'reference',
  DESCRIPTION: 'description',
  METHOD: 'method',
  INCOTERM: 'incoterm',
  WORKFLOW: 'workflow',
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
