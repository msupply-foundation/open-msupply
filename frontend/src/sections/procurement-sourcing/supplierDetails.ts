import { t, type LocaleKey } from '@/intl';
import {
  calendarDateToDate,
  dateToCalendarDate,
  type CalendarDate,
} from '@/intl/calendarDate';
import type {
  AdvertisingRoute,
  InvitedSupplier,
  TenderStatus,
} from './invitedSuppliers';
import type {
  UpdateTenderSupplierResult,
  UpdateTenderSupplierVariables,
} from './tenderSuppliers.generated';

// The supplier window's rules as pure functions (spec/procurement/sourcing
// ui-surface SR3, rules § supplier response details, § editing by status,
// § abilities): which tab it opens on and which it shows, the header's line,
// the Details tab's date limits and errors, what Save sends and what the
// server's answer means.

// ── Tabs ────────────────────────────────────────────────────────────────────

export type SupplierWindowTab = 'details' | 'quotes' | 'documents';

/**
 * The window opens on Quotes once the supplier has quotes and the user can
 * view suppliers' quotes, and on Details otherwise.
 */
export const openingTab = (
  quoteCount: number,
  canViewQuotes: boolean
): SupplierWindowTab =>
  canViewQuotes && quoteCount > 0 ? 'quotes' : 'details';

/**
 * The tabs, in order: Dates and notes always; Quotes, with its count, and
 * Documents, with the number of the supplier's documents once read, only with
 * the "view suppliers' quotes" ability. `testId` is the shared `tab-<value>`
 * id.
 */
export const windowTabs = (
  quoteCount: number,
  canViewQuotes: boolean,
  documentCount?: number
): { value: SupplierWindowTab; label: string; testId: string }[] => [
  {
    value: 'details',
    label: t('tender.sourcing.dates-and-notes'),
    testId: 'tab-details',
  },
  ...(canViewQuotes
    ? [
        {
          value: 'quotes' as const,
          label: t('tender.quote.quotes-count', { count: quoteCount }),
          testId: 'tab-quotes',
        },
        {
          value: 'documents' as const,
          label:
            documentCount === undefined
              ? t('label.documents')
              : t('tender.evaluation.documents-count', {
                  count: documentCount,
                }),
          testId: 'tab-documents',
        },
      ]
    : []),
];

// ── Header ──────────────────────────────────────────────────────────────────

/**
 * The line under the supplier's name: its code, its contact's name, email,
 * phone and the currency it quotes in, such as "SUP01 · Hannah Cole ·
 * orders@example.com · +679 330 0000 · quotes in USD". Once the supplier has
 * quotes, the currency is the ones they're in, in the order first quoted
 * ("quotes in AUD, USD"): a supplier can quote in another currency than its
 * record's, as on Health Supply Hub, where it picks the currency. Before that,
 * the record's usual currency. A detail the record doesn't have is left out.
 */
export const supplierLine = (
  supplier: InvitedSupplier['supplier'],
  contactName?: string,
  quoteCurrencyCodes: readonly string[] = []
): string => {
  const quoted = [...new Set(quoteCurrencyCodes.filter(code => !!code))];
  const currency =
    quoted.length > 0 ? quoted.join(', ') : supplier.currency?.code;
  return [
    supplier.code,
    contactName,
    supplier.email,
    supplier.phone,
    currency ? t('tender.sourcing.quotes-in', { currency }) : undefined,
  ]
    .filter((part): part is string => !!part?.trim())
    .join(' · ');
};

/**
 * The supplier's Health Supply Hub organisation, under its contact line, for a
 * supplier linked to one in legacy mSupply: "Health Supply Hub: Pacific Pharma
 * Supplies · PPS". Undefined for a supplier not linked.
 */
export const hshSupplierLine = (
  supplier: Pick<InvitedSupplier['supplier'], 'hshId' | 'hshName' | 'hshCode'>
): string | undefined => {
  if (!supplier.hshId) return undefined;
  const organisation = [supplier.hshName, supplier.hshCode]
    .filter((part): part is string => !!part?.trim())
    .join(' · ');
  return t('tender.sourcing.hsh-supplier-line', {
    organisation: organisation || supplier.hshId,
  });
};

/**
 * The supplier's contact, as the header names it: the first of its contacts
 * with a name, "first last". Undefined when it has none.
 */
export const contactName = (
  contacts: readonly { firstName: string; lastName: string }[]
): string | undefined =>
  contacts
    .map(contact => `${contact.firstName.trim()} ${contact.lastName.trim()}`)
    .map(name => name.trim())
    .find(name => name !== '');

/** Open supplier's target: the supplier's page under Replenishment. */
export const supplierPageHref = (storeId: string, nameId: string): string =>
  `/${storeId}/replenishment/suppliers/${nameId}`;

// ── Details ─────────────────────────────────────────────────────────────────

/**
 * On a tender sent through HSH, a supplier that responded there has its dates,
 * reference, valid-until date and comment filled in by HSH, so they are read
 * only. Notes stay the team's own.
 */
export const detailsFromHsh = (
  route: AdvertisingRoute | null | undefined,
  addedBy: InvitedSupplier['addedBy']
): boolean => route === 'HSH' && addedBy === 'HSH';

/**
 * The details are read-only values, with Close as the footer, at Finalised
 * or without the "create and edit tenders" ability.
 */
export const detailsReadOnly = (
  status: TenderStatus,
  canMutate: boolean
): boolean => status === 'FINALISED' || !canMutate;

/** The Details tab's values, as edited. Text is kept as typed. */
export type SupplierDraft = {
  dateSent: CalendarDate | null;
  dateResponded: CalendarDate | null;
  supplierReference: string | null;
  validUntilDate: CalendarDate | null;
  supplierComment: string | null;
  notes: string | null;
};

export type DraftField = keyof SupplierDraft;
export type DateField = 'dateSent' | 'dateResponded' | 'validUntilDate';

const DRAFT_FIELDS: readonly DraftField[] = [
  'dateSent',
  'dateResponded',
  'supplierReference',
  'validUntilDate',
  'supplierComment',
  'notes',
];

/** The saved details, as the draft starts. */
export const draftFrom = (row: InvitedSupplier): SupplierDraft => ({
  dateSent: row.dateSent ?? null,
  dateResponded: row.dateResponded ?? null,
  supplierReference: blankToNull(row.supplierReference),
  validUntilDate: row.validUntilDate ?? null,
  supplierComment: blankToNull(row.supplierComment),
  notes: blankToNull(row.notes),
});

export const blankToNull = (value: string | null | undefined): string | null =>
  value?.trim() ? value : null;

/**
 * The fields whose value differs from the saved one. The draft holds text as
 * typed; a blank one counts as empty.
 */
export const changedFields = (
  draft: SupplierDraft,
  saved: SupplierDraft
): DraftField[] =>
  DRAFT_FIELDS.filter(
    field => blankToNull(draft[field]) !== blankToNull(saved[field])
  );

/**
 * What a re-read of the supplier changes in an open draft: each field the
 * user hasn't changed takes its newly saved value, and every field the user
 * has changed keeps what they typed. Loading quotes gives a supplier with no
 * date responded today's date, and the draft follows it, so Save neither
 * offers to clear it nor counts it as the user's change.
 */
export const followSaved = (
  draft: SupplierDraft,
  previous: SupplierDraft,
  next: SupplierDraft
): Partial<SupplierDraft> => {
  const edited = new Set(changedFields(draft, previous));
  const values: Partial<SupplierDraft> = {};
  for (const field of changedFields(next, previous))
    if (!edited.has(field)) Object.assign(values, { [field]: next[field] });
  return values;
};

const addDays = (
  date: CalendarDate,
  days: number
): CalendarDate | undefined => {
  const d = calendarDateToDate(date);
  if (!d) return undefined;
  d.setDate(d.getDate() + days);
  return dateToCalendarDate(d);
};

/**
 * What each date picker offers: no date sent after today; no date responded
 * before the date sent or after today; only a valid-until date after the date
 * responded, or after the date sent when there is none.
 */
export const dateLimits = (
  draft: SupplierDraft,
  today: CalendarDate
): Record<DateField, { min?: CalendarDate; max?: CalendarDate }> => {
  const response = draft.dateResponded ?? draft.dateSent;
  return {
    dateSent: { max: today },
    dateResponded: { min: draft.dateSent ?? undefined, max: today },
    validUntilDate: { min: response ? addDays(response, 1) : undefined },
  };
};

export type DateErrors = Partial<Record<DateField, string>>;

const errorText = (key: LocaleKey): string => t(key);

/**
 * The dates out of order, at their fields. Only a date the user changed is
 * checked against today and the other dates, so a saved date never blocks
 * Save on its own:
 *
 * - a changed date sent or date responded after today: "Cannot be in the
 *   future";
 * - a date responded before the date sent, either changed: "Before the date
 *   sent", at the date responded;
 * - a valid-until date no later than the date responded (or the date sent
 *   when there is none), either changed: "Must be after the date responded"
 *   or "Must be after the date sent", at the valid-until date.
 */
export const dateErrors = (
  draft: SupplierDraft,
  saved: SupplierDraft,
  today: CalendarDate
): DateErrors => {
  const changed = new Set(changedFields(draft, saved));
  const errors: DateErrors = {};
  const { dateSent: sent, dateResponded: responded, validUntilDate } = draft;

  if (changed.has('dateSent') && sent && sent > today)
    errors.dateSent = errorText('tender.date-in-future');

  if (changed.has('dateResponded') && responded && responded > today)
    errors.dateResponded = errorText('tender.date-in-future');
  else if (
    (changed.has('dateSent') || changed.has('dateResponded')) &&
    sent &&
    responded &&
    responded < sent
  )
    errors.dateResponded = errorText('tender.sourcing.before-date-sent');

  const response = responded ?? sent;
  if (
    (changed.has('validUntilDate') ||
      changed.has('dateSent') ||
      changed.has('dateResponded')) &&
    validUntilDate &&
    response &&
    validUntilDate <= response
  )
    errors.validUntilDate = errorText(
      responded
        ? 'tender.sourcing.after-date-responded'
        : 'tender.sourcing.after-date-sent'
    );

  return errors;
};

/**
 * Save is enabled once a detail has changed, while no date is out of order,
 * and never in the read-only window or while saving.
 */
export const canSave = (
  draft: SupplierDraft,
  saved: SupplierDraft,
  today: CalendarDate,
  readOnly: boolean,
  saving: boolean
): boolean =>
  !readOnly &&
  !saving &&
  changedFields(draft, saved).length > 0 &&
  Object.keys(dateErrors(draft, saved, today)).length === 0;

/**
 * The save request: only the changed details, each as a nullable update (a
 * `null` value clears it), and the browser's offset in hours, so "today" is
 * the user's day.
 */
export const updateVariables = (
  storeId: string,
  id: string,
  draft: SupplierDraft,
  saved: SupplierDraft,
  timezoneOffset: number
): UpdateTenderSupplierVariables => {
  const input: UpdateTenderSupplierVariables['input'] = { id };
  for (const field of changedFields(draft, saved))
    input[field] = { value: blankToNull(draft[field]) };
  return { storeId, input, timezoneOffset };
};

// ── The server's answer ─────────────────────────────────────────────────────

export type SaveOutcome =
  | { kind: 'saved' }
  | { kind: 'field'; field: DateField; message: string }
  | { kind: 'rejected'; message: string };

/**
 * A save's answer: kept, or a rejection. A date rejection is shown at its
 * field in the window's own words; anything else (a finalised tender, a
 * supplier no longer invited) is shown in the window as the server says it.
 */
export const saveOutcome = (
  response: UpdateTenderSupplierResult['updateTenderSupplier'],
  draft: SupplierDraft
): SaveOutcome => {
  if (response.__typename === 'TenderSupplierNode') return { kind: 'saved' };
  const { error } = response;
  switch (error.__typename) {
    case 'DateSentInFuture':
      return {
        kind: 'field',
        field: 'dateSent',
        message: t('tender.date-in-future'),
      };
    case 'DateRespondedInFuture':
      return {
        kind: 'field',
        field: 'dateResponded',
        message: t('tender.date-in-future'),
      };
    case 'DateRespondedBeforeDateSent':
      return {
        kind: 'field',
        field: 'dateResponded',
        message: t('tender.sourcing.before-date-sent'),
      };
    case 'ValidUntilDateNotAfterResponse':
      return {
        kind: 'field',
        field: 'validUntilDate',
        message: t(
          draft.dateResponded
            ? 'tender.sourcing.after-date-responded'
            : 'tender.sourcing.after-date-sent'
        ),
      };
    default:
      return { kind: 'rejected', message: error.description };
  }
};
