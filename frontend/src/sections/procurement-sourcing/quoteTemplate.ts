import { t } from '@/intl';
import type { SelectOption } from '@/ui/elements/selectors/Select';
import { incotermLabel } from '../procurement-plan/planDetails';
import {
  DEFAULT_SORT,
  shownSuppliers,
  type InvitedSupplier,
  type TenderStatus,
} from './invitedSuppliers';
import type { TenderQuoteTemplatePreviewResult } from './tenderSuppliers.generated';

// The Quote template window and its download (spec/procurement/sourcing
// ui-surface SR6, SR3 header, rules § the quote template): the supplier choice,
// the DRAFT note, the preview of the top block and the columns, and the file.
//
// The preview shows the template as the downloaded file has it, so its
// headings and top-block labels are the template's own words, not the app's:
// the server writes them, in English, from one layout
// (server/service/src/tender_quote/quote_template/layout.rs) that this mirrors.

type PreviewTender = TenderQuoteTemplatePreviewResult['tender'];
export type PreviewLine =
  TenderQuoteTemplatePreviewResult['tenderLines']['nodes'][number];

// ── The window ──────────────────────────────────────────────────────────────

/**
 * For supplier's value for the generic template, for any supplier: the
 * server's Supplier ID for it, so a returned one loads on whichever supplier
 * it is uploaded on.
 */
export const GENERIC_TEMPLATE = 'ANY';

/**
 * For supplier: All suppliers (generic) first, then the invited suppliers in
 * the list's order (by name).
 */
export const supplierOptions = (
  suppliers: readonly InvitedSupplier[]
): SelectOption[] => [
  { value: GENERIC_TEMPLATE, label: t('tender.sourcing.template-generic') },
  ...shownSuppliers(suppliers, '', DEFAULT_SORT).map(row => ({
    value: row.id,
    label: `${row.supplier.code} · ${row.supplier.name}`,
  })),
];

/** The window opens on the generic template. */
export const firstSupplierId = (): string => GENERIC_TEMPLATE;

/** "Marked DRAFT until the tender is confirmed." shows in Planning only. */
export const showsDraftNote = (status: TenderStatus | undefined): boolean =>
  status === 'PLANNING';

/**
 * Download needs a supplier chosen and at least one tender line: a template
 * with no lines has nothing to quote on.
 */
export const canDownload = (
  supplierId: string | undefined,
  lineCount: number | undefined
): boolean => !!supplierId && lineCount !== undefined && lineCount > 0;

/** With no items, the window says so in place of the preview. */
export const showsNoItems = (lineCount: number | undefined): boolean =>
  lineCount === 0;

// ── The file ────────────────────────────────────────────────────────────────

/** The user's IANA time zone, which the template writes Respond by in. */
export const userTimeZone = (): string =>
  Intl.DateTimeFormat().resolvedOptions().timeZone;

/**
 * The download route, `/tender_quote_template/{store}/{invited supplier}`,
 * with the time zone the template writes Respond by in.
 */
export const quoteTemplateUrl = (
  storeId: string,
  tenderSupplierId: string,
  timezone: string = userTimeZone()
): string =>
  `/tender_quote_template/${encodeURIComponent(storeId)}/${encodeURIComponent(
    tenderSupplierId
  )}?timezone=${encodeURIComponent(timezone)}`;

/**
 * The generic template's route, `/tender_quote_template/{store}/generic/
 * {tender}`, with the time zone the template writes Respond by in.
 */
export const genericTemplateUrl = (
  storeId: string,
  tenderId: string,
  timezone: string = userTimeZone()
): string =>
  `/tender_quote_template/${encodeURIComponent(
    storeId
  )}/generic/${encodeURIComponent(tenderId)}?timezone=${encodeURIComponent(
    timezone
  )}`;

/**
 * "_tender number_ quote template.xlsx" for the generic template, with
 * " DRAFT" before ".xlsx" in Planning.
 */
export const genericFileName = (tenderNumber: number, draft: boolean): string =>
  t(
    draft
      ? 'tender.sourcing.template-generic-file-name-draft'
      : 'tender.sourcing.template-generic-file-name',
    { number: tenderNumber }
  );

/**
 * "_tender number_-_supplier code_ quote template.xlsx", with " DRAFT" before
 * ".xlsx" while the tender is in Planning.
 */
export const templateFileName = (
  tenderNumber: number,
  supplierCode: string,
  draft: boolean
): string =>
  t(
    draft
      ? 'tender.sourcing.template-file-name-draft'
      : 'tender.sourcing.template-file-name',
    { number: tenderNumber, code: supplierCode }
  );

/**
 * The file name from the response's Content-Disposition (the server names the
 * file), in its plain `filename="…"` or encoded `filename*=UTF-8''…` form;
 * `fallback` when it has neither.
 */
export const fileNameFromDisposition = (
  disposition: string | null,
  fallback: string
): string => {
  if (!disposition) return fallback;
  const extended = disposition.match(/filename\*=(?:UTF-8'')?([^;]+)/i);
  if (extended) {
    try {
      return decodeURIComponent(extended[1].trim().replace(/^"|"$/g, ''));
    } catch {
      // Fall through to the plain form.
    }
  }
  const plain = disposition.match(/filename="?([^";]+)"?/i);
  return plain ? plain[1].trim() : fallback;
};

export type TemplateFetch =
  | { kind: 'success'; blob: Blob; fileName: string }
  | { kind: 'error'; message: string };

/**
 * Fetches a supplier's quote template with the session cookie. Never throws:
 * a failure comes back as `error` with what to show.
 */
export const fetchQuoteTemplate = async (
  storeId: string,
  tenderSupplierId: string,
  fallbackName: string,
  fetcher: typeof fetch = fetch
): Promise<TemplateFetch> =>
  fetchTemplate(
    quoteTemplateUrl(storeId, tenderSupplierId),
    fallbackName,
    fetcher
  );

/** Fetches a template from its route; never throws. */
export const fetchTemplate = async (
  url: string,
  fallbackName: string,
  fetcher: typeof fetch = fetch
): Promise<TemplateFetch> => {
  try {
    const response = await fetcher(url, { credentials: 'same-origin' });
    if (!response.ok)
      return { kind: 'error', message: `HTTP ${response.status}` };
    return {
      kind: 'success',
      blob: await response.blob(),
      fileName: fileNameFromDisposition(
        response.headers.get('content-disposition'),
        fallbackName
      ),
    };
  } catch (error) {
    return {
      kind: 'error',
      message: error instanceof Error ? error.message : String(error),
    };
  }
};

// ── The preview ─────────────────────────────────────────────────────────────

/**
 * The response deadline as the template writes it: in `timeZone` (the user's),
 * with that zone's offset from UTC at the deadline, so a supplier elsewhere
 * can still read the moment exactly: `YYYY-MM-DD HH:MM (UTC±HH:MM)`.
 */
export const respondBy = (
  deadline: string | null | undefined,
  timeZone: string = userTimeZone()
): string => {
  if (!deadline) return '';
  const d = new Date(deadline);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'longOffset',
  }).formatToParts(d);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find(p => p.type === type)?.value ?? '';
  // `longOffset` reads "GMT+13:00", or plain "GMT" at UTC.
  const offset = part('timeZoneName').replace('GMT', '') || '+00:00';
  return `${part('year')}-${part('month')}-${part('day')} ${part(
    'hour'
  )}:${part('minute')} (UTC${offset})`;
};

/**
 * What the generic template shows for the supplier, in the template's own
 * English (server/service/src/tender_quote/quote_template/layout.rs).
 */
export const GENERIC_SUPPLIER_NAME = 'Filled in by the supplier';

/**
 * The template's top block: the store's organisation name, then each label
 * with its value. The supplier's identifier is the invited supplier's, or
 * the generic template's (no supplier chosen).
 */
export const topBlock = (
  organisationName: string,
  tender: PreviewTender,
  supplier: InvitedSupplier | undefined
): { organisation: string; rows: { label: string; value: string }[] } => ({
  organisation: organisationName,
  rows: [
    {
      label: 'Tender',
      value: [String(tender.number), tender.description ?? '']
        .filter(Boolean)
        .join(' '),
    },
    {
      label: 'Supplier',
      value: supplier
        ? `${supplier.supplier.code} ${supplier.supplier.name}`
        : GENERIC_SUPPLIER_NAME,
    },
    { label: 'Respond by', value: respondBy(tender.responseDeadlineDatetime) },
    {
      label: 'Incoterm',
      value: tender.incoterm ? incotermLabel(tender.incoterm) : '',
    },
    { label: 'Tender ID', value: tender.id },
    { label: 'Supplier ID', value: supplier?.id ?? GENERIC_TEMPLATE },
  ],
});

export type TemplateColumn = {
  heading: string;
  /** Marked with an asterisk after the heading. */
  required: boolean;
  hint?: string;
  /** What the tender gives, for a tender column; blank for a supplier's. */
  value?: (line: PreviewLine) => string;
  numeric?: boolean;
};

const number = (value: number | null | undefined): string =>
  value === null || value === undefined ? '' : String(value);

/**
 * The template's columns, in order: what the tender gives, then what the
 * supplier fills in. The price heading names the tender's Incoterm code. No
 * column holds anything for staff only: the tender's and supplier's notes,
 * a line's internal comment and its estimated price aren't on the template.
 */
export const templateColumns = (
  incotermCode: string | null | undefined
): TemplateColumn[] => [
  { heading: 'Line ID', required: false, value: line => line.id },
  {
    heading: 'Line',
    required: false,
    value: line => String(line.lineNumber),
    numeric: true,
  },
  { heading: 'Code', required: false, value: line => line.itemCode },
  { heading: 'Item', required: false, value: line => line.itemName },
  {
    heading: 'Specifications',
    required: false,
    value: line => line.productSpecifications ?? '',
  },
  { heading: 'Unit', required: false, value: line => line.unitName ?? '' },
  {
    heading: 'Requested pack size',
    required: false,
    value: line => number(line.packSize),
    numeric: true,
  },
  {
    heading: 'Requested packs',
    required: false,
    value: line => number(line.numberOfPacks),
    numeric: true,
  },
  {
    heading: 'Requested total',
    required: false,
    value: line => number(line.totalQuantity),
    numeric: true,
  },
  {
    heading: 'Supply conditions',
    required: false,
    value: line => line.supplyConditions ?? '',
  },
  {
    heading: 'Supplier identifier',
    required: false,
    hint: 'Your own reference for this line',
  },
  { heading: 'Offered number of packs', required: true },
  { heading: 'Offered pack size', required: true },
  {
    heading: incotermCode
      ? `Price per pack (${incotermCode})`
      : 'Price per pack',
    required: true,
  },
  { heading: 'Currency', required: true, hint: 'Chosen from the list' },
  {
    heading: 'Product expiry / shelf life after manufacture',
    required: true,
    hint: 'An expiry date for stock already made, or the shelf life after manufacture',
  },
  { heading: 'Manufacturer', required: true },
  { heading: 'Product brand / trade name', required: false },
  { heading: 'Country of origin', required: false },
  {
    heading: 'Manufacturer lead time (weeks)',
    required: true,
    hint: 'Order to product ready for shipment; 0 for existing stock',
  },
  {
    heading: 'Delivery time (weeks)',
    required: true,
    hint: 'After the manufacturer lead time',
  },
  { heading: 'Delivery method', required: true, hint: 'Chosen from the list' },
  { heading: 'Lead time comment', required: false },
  { heading: 'Comments', required: false },
];

/** A column's heading as the template writes it: " *" marks a required one. */
export const columnHeading = (column: TemplateColumn): string =>
  column.required ? `${column.heading} *` : column.heading;

/** One preview row per tender line, in line-number order. */
export const previewRows = (lines: readonly PreviewLine[]): PreviewLine[] =>
  [...lines].sort((a, b) => a.lineNumber - b.lineNumber);
