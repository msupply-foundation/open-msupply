import { hasTranslation, t, type LocaleKey } from '@/intl';
import { isCalendarDate } from '@/intl/calendarDate';
import { localisedDate, localisedDateTime } from '@/intl/formatDateTime';
// The pure modules, not the domain's index: this file is logic only, and the
// index brings the custom-field components with it.
import { customFieldFormText } from '../customFields/display';
import {
  parseCustomField,
  type CustomFieldDef,
  type ParsedCustomField,
} from '../customFields/parse';
import type { ActivityLogFragment } from './activityLog.generated';

// An entry's event type: which record's log it belongs to.
export type LogType = ActivityLogFragment['type'];

// The Details column's lines from an entry's `from`/`to`; null when neither
// side is a JSON object. A `moved` line is one line of a "Tender lines moved"
// entry: the line's item code with its number before and after the move. A
// `customField` line is one field of the record's custom fields, keyed by the
// field's key (see `describeChange`'s `splitCustomFields`).
export type ChangeLine =
  | { key: string; kind: 'value'; value: unknown; customField?: true }
  | {
      key: string;
      kind: 'changed';
      before: unknown;
      after: unknown;
      customField?: true;
    }
  | { key: string; kind: 'removed'; before: unknown; customField?: true }
  | {
      key: string;
      kind: 'moved';
      itemCode: string;
      before: number;
      after: number;
    };

type MovedLine = { 'item-code': string; 'line-number': number };

const isMovedLines = (value: unknown): value is MovedLine[] =>
  Array.isArray(value) &&
  value.every(
    entry =>
      typeof entry === 'object' &&
      entry !== null &&
      typeof (entry as Record<string, unknown>)['item-code'] === 'string' &&
      typeof (entry as Record<string, unknown>)['line-number'] === 'number'
  );

// A "Tender lines moved" entry's `lines`: the moved lines in the same order on
// both sides, each with its number before the move in `from` and after it in
// `to` (spec/procurement/items/rules.md, the log table). Null when the two
// sides aren't that shape, so the value reads as any other.
const movedLines = (
  key: string,
  before: unknown,
  after: unknown
): ChangeLine[] | null => {
  if (!isMovedLines(before) || !isMovedLines(after)) return null;
  if (before.length !== after.length) return null;
  const lines: ChangeLine[] = [];
  for (const [index, from] of before.entries()) {
    const to = after[index];
    if (from['item-code'] !== to['item-code']) return null;
    lines.push({
      key,
      kind: 'moved',
      itemCode: from['item-code'],
      before: from['line-number'],
      after: to['line-number'],
    });
  }
  return lines;
};

const tryParseObject = (
  value: string | null
): Record<string, unknown> | null => {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    return typeof parsed === 'object' &&
      parsed !== null &&
      !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
};

// The keys an entry holds for support rather than for a reader: a tender
// document entry's document id, which its file name, purpose and version
// already say in words.
const HIDDEN_KEYS = new Set(['document-id']);

// The key a record's custom fields are logged under: `custom_fields` from a
// row logged as stored, `custom-fields` from one logged in kebab case.
const CUSTOM_FIELDS_KEYS = new Set(['custom_fields', 'custom-fields']);

const isRecordOrEmpty = (
  value: unknown
): value is Record<string, unknown> | null | undefined =>
  value == null || isRecord(value);

// A custom-fields value as one line per field that differs. The server diffs
// a record's top-level keys only, so an entry carries the whole object on each
// side; this is the comparison it didn't make. Null when either side isn't an
// object, so the value reads as any other.
const customFieldLines = (
  before: unknown,
  after: unknown
): ChangeLine[] | null => {
  if (!isRecordOrEmpty(before) || !isRecordOrEmpty(after)) return null;
  const keys = new Set([
    ...Object.keys(after ?? {}),
    ...Object.keys(before ?? {}),
  ]);
  const lines: ChangeLine[] = [];
  for (const key of keys) {
    const was = before?.[key];
    const now = after?.[key];
    if (JSON.stringify(was) === JSON.stringify(now)) continue;
    if (was != null && now != null)
      lines.push({
        key,
        kind: 'changed',
        before: was,
        after: now,
        customField: true,
      });
    else if (was != null)
      lines.push({ key, kind: 'removed', before: was, customField: true });
    else if (now != null)
      lines.push({ key, kind: 'value', value: now, customField: true });
  }
  return lines;
};

/**
 * An entry's `from`/`to` as Details lines (null when neither side is an
 * object). `splitCustomFields` reads the record's custom fields as one line
 * per field — for a log that can name each field from its definition — rather
 * than as one value holding them all.
 */
export const describeChange = (
  from: string | null,
  to: string | null,
  options: { splitCustomFields?: boolean } = {}
): ChangeLine[] | null => {
  const fromObj = tryParseObject(from);
  const toObj = tryParseObject(to);
  // A deletion snapshot reads like a creation: the event label says which
  if (!toObj) return fromObj ? describeChange(null, from, options) : null;

  // `to` leads: the keys that name the record are written there first
  const keys = new Set([...Object.keys(toObj), ...Object.keys(fromObj ?? {})]);
  const lines: ChangeLine[] = [];
  for (const key of keys) {
    if (HIDDEN_KEYS.has(key)) continue;

    const before = fromObj?.[key];
    const after = toObj[key];
    if (JSON.stringify(before) === JSON.stringify(after)) continue;
    if (options.splitCustomFields && CUSTOM_FIELDS_KEYS.has(key)) {
      const fields = customFieldLines(before, after);
      if (fields) {
        lines.push(...fields);
        continue;
      }
    }
    const moved = key === 'lines' ? movedLines(key, before, after) : null;
    if (moved) lines.push(...moved);
    else if (before != null && after != null)
      lines.push({ key, kind: 'changed', before, after });
    else if (before != null) lines.push({ key, kind: 'removed', before });
    else if (after != null) lines.push({ key, kind: 'value', value: after });
  }
  return lines.length ? lines : null;
};

/**
 * A moved line's Details text: the item code as its label, then its number
 * before and after the move ("PARA500: Line 2 to 1").
 */
export const movedLineText = (
  line: Extract<ChangeLine, { kind: 'moved' }>
): { label: string; text: string } => ({
  label: line.itemCode,
  text: t('log.line-moved', { from: line.before, to: line.after }),
});

// The labels of the keys a nested record holds (an exchange rate's, a replaced
// quote's) that the tender screens already label under another key.
const LABEL_KEY: Record<string, LocaleKey> = {
  rate: 'heading.rate',
  'rate-date': 'tender.evaluation.rate-date',
  'is-preferred': 'label.preferred',
  'currency-code': 'label.currency',
};

/**
 * A detail's label: `label.<key>` where the catalogue has it, the label the
 * screens give a nested key, else the key.
 */
export const fieldLabel = (key: string): string => {
  const localeKey = `label.${key}` as LocaleKey;
  if (hasTranslation(localeKey)) return t(localeKey);
  return Object.hasOwn(LABEL_KEY, key) ? t(LABEL_KEY[key]!) : key;
};

// A log's custom-field definitions, by field key.
export type CustomFieldLookup = ReadonlyMap<string, ParsedCustomField>;

export const customFieldLookup = (
  definitions: readonly CustomFieldDef[]
): CustomFieldLookup =>
  new Map(definitions.map(def => [def.key, parseCustomField(def)]));

/**
 * A custom-field line's label: the name its definition gives it, as the
 * record's Custom fields tab shows it, else (a field the log has no
 * definition for) its key.
 */
export const customFieldLabel = (
  key: string,
  fields: CustomFieldLookup | undefined
): string => fields?.get(key)?.def.name ?? key;

/**
 * A custom-field line's value as the Custom fields tab reads it — an option by
 * its name, a yes or no — else, with no definition, as any other value reads.
 * (The tab's reader takes the record's whole custom-fields object and finds
 * the field by its key, so the one value goes in under its key.)
 */
export const customFieldText = (
  key: string,
  value: unknown,
  fields: CustomFieldLookup | undefined
): string => {
  const field = fields?.get(key);
  return field
    ? customFieldFormText(field, { [key]: value })
    : valueText(key, value, undefined);
};

// The words for the coded values a tender's entries hold, by the detail's key:
// the keys the tender screens show the same values with (the status chip, the
// Finalise reason select, the plan's selects, the quote's outcome and delivery
// method, the document panels' titles). Only a tender's entries read through
// it (`valueWord`); a value with no entry here reads as given.
const INCOTERMS = [
  'CFR',
  'CIF',
  'CIP',
  'CPT',
  'DAP',
  'DDP',
  'DPU',
  'EXW',
  'FAS',
  'FCA',
  'FOB',
] as const;

const TENDER_VALUE_KEY: Record<string, Partial<Record<string, LocaleKey>>> = {
  status: {
    PLANNING: 'label.planning',
    CONFIRMED: 'status.confirmed',
    ADVERTISED: 'label.advertised',
    RESPONSES_RECEIVED: 'label.responses-received',
    EVALUATION: 'label.evaluation',
    NEGOTIATION_AND_AWARD: 'label.negotiation-and-award',
    FINALISED: 'label.finalised',
  },
  'finalise-reason': {
    DID_NOT_PROGRESS: 'label.finalise-reason-did-not-progress',
    WITHDRAWN: 'label.finalise-reason-withdrawn',
    NO_QUOTES_RECEIVED: 'label.finalise-reason-no-quotes-received',
    NO_ACCEPTABLE_QUOTES_RECEIVED:
      'label.finalise-reason-no-acceptable-quotes-received',
    NO_FURTHER_ORDERS_TO_BE_MADE:
      'label.finalise-reason-no-further-orders-to-be-made',
    SUPPLY_TERM_ENDED: 'label.finalise-reason-supply-term-ended',
    OTHER: 'label.other',
  },
  purpose: {
    INTERNAL: 'tender.plan.internal-title',
    FOR_SUPPLIERS: 'tender.plan.suppliers-title',
    RETURNED_QUOTE_TEMPLATE: 'tender.sourcing.returned-templates',
    ITEM_SPECIFIC: 'tender.sourcing.photos-and-attachments',
    APPROVAL: 'label.document-purpose-approval',
    CONTRACT_REVIEW: 'label.document-purpose-contract-review',
    FROM_SUPPLIER: 'label.document-purpose-from-supplier',
    NEGOTIATION: 'label.document-purpose-negotiation',
    SIGNED_AGREEMENT: 'label.document-purpose-signed-agreement',
  },
  // Why a download from Health Supply Hub left something out
  reason: {
    'unlinked-organisation': 'log.hsh-not-loaded-unlinked-organisation',
    'several-suppliers-linked': 'log.hsh-not-loaded-several-suppliers-linked',
    'supplier-not-visible': 'log.hsh-not-loaded-supplier-not-visible',
    'currency-missing': 'log.hsh-not-loaded-currency-missing',
    'manufacturer-not-listed': 'log.hsh-not-loaded-manufacturer-not-listed',
    'figures-not-usable': 'log.hsh-not-loaded-figures-not-usable',
    'tender-line-not-found': 'log.hsh-not-loaded-tender-line-not-found',
    'attachment-not-loaded': 'log.hsh-not-loaded-attachment-not-loaded',
  },
  'added-by': {
    HSH: 'heading.health-supply-hub',
    USER: 'label.user',
  },
  method: {
    RFQ: 'tender.plan.method-rfq',
    RFT: 'tender.plan.method-rft',
  },
  'sourcing-type': {
    COMPETITIVE: 'label.competitive',
    DIRECT_CONTRACTING: 'label.direct-contracting',
  },
  workflow: {
    STANDARD: 'label.standard',
    GOVERNANCE: 'tender.plan.workflow-governance',
  },
  term: {
    ONE_OFF: 'label.one-off-purchase',
    CONTRACT_PERIOD: 'tender.plan.term-contract-period',
    CONTRACT_END_DATE: 'tender.plan.term-contract-end-date',
    NO_TERM: 'tender.plan.term-none',
  },
  incoterm: Object.fromEntries(
    INCOTERMS.map(code => [
      code,
      `tender.plan.incoterm-${code.toLowerCase()}` as LocaleKey,
    ])
  ),
  'evaluation-outcome': {
    NOT_EVALUATED: 'tender.quote.not-evaluated',
    ACCEPTABLE: 'tender.quote.acceptable',
    DISQUALIFIED: 'tender.quote.disqualified',
  },
  'delivery-method': {
    SEA: 'tender.quote.delivery-method-sea',
    AIR: 'tender.quote.delivery-method-air',
    ROAD: 'tender.quote.delivery-method-road',
  },
};

// The Log tab is shared by every record screen, and another record's entries
// may hold the same keys (`status`, `method`) with values of their own, so the
// tender's words apply to tender entries only; every other entry's values read
// as written.
const isTenderEntry = (type: LogType | undefined): boolean =>
  type?.startsWith('TENDER_') ?? false;

const valueWord = (
  type: LogType | undefined,
  key: string,
  value: string
): string | undefined => {
  if (!isTenderEntry(type)) return undefined;
  const words = Object.hasOwn(TENDER_VALUE_KEY, key)
    ? TENDER_VALUE_KEY[key]
    : undefined;
  const localeKey =
    words && Object.hasOwn(words, value) ? words[value] : undefined;
  return localeKey ? t(localeKey) : undefined;
};

// A date and time as the server writes it into an entry: ISO 8601, with or
// without a zone. One without a zone is UTC, as the server stores every
// timestamp, so it is read as UTC rather than as the device's own time.
const DATETIME =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;
const HAS_ZONE = /(Z|[+-]\d{2}:?\d{2})$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// What an empty value reads as, so a side of a change is never blank.
const EMPTY = '–';

// The keys a nested record holds that say nothing to a reader: a record's id.
const HIDDEN_NESTED_KEYS = new Set(['id']);

/**
 * A detail's value as words: a tender entry's coded value by its word (`type`
 * is the entry's event type, required so a caller can't drop it; `undefined`
 * or any other entry's type leaves coded values as given), a yes or no, a date
 * or a date and time in the reader's format, a record as each of its labelled
 * values in turn, and anything else as given. Empty values inside a record,
 * and a record's id, are left out, as they are from
 * the entry's own lines; a value with nothing left reads as a dash.
 */
export const valueText = (
  key: string,
  value: unknown,
  type: LogType | undefined
): string => {
  if (typeof value === 'string') {
    const word = valueWord(type, key, value);
    if (word) return word;
    if (isCalendarDate(value)) return localisedDate(value);
    if (DATETIME.test(value))
      return localisedDateTime(HAS_ZONE.test(value) ? value : `${value}Z`);
    return value;
  }
  if (typeof value === 'boolean') return t(value ? 'common.yes' : 'common.no');
  if (Array.isArray(value))
    return value.map(entry => valueText(key, entry, type)).join('; ') || EMPTY;
  if (isRecord(value))
    return (
      Object.entries(value)
        .filter(
          ([nestedKey, nested]) =>
            nested != null && !HIDDEN_NESTED_KEYS.has(nestedKey)
        )
        .map(
          ([nestedKey, nested]) =>
            `${fieldLabel(nestedKey)}: ${valueText(nestedKey, nested, type)}`
        )
        .join(', ') || EMPTY
    );
  return String(value);
};

/**
 * A detail's value as the lines it reads on: one per record when the value is
 * a list of records (the quotes a "Supplier's quotes replaced" entry holds),
 * else one.
 */
export const valueLines = (
  key: string,
  value: unknown,
  type: LogType | undefined
): string[] =>
  Array.isArray(value) && value.length > 0 && value.every(isRecord)
    ? value.map(entry => valueText(key, entry, type))
    : [valueText(key, value, type)];
