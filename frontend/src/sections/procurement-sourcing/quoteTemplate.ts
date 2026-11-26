import { t } from '@/intl';
import type { SelectOption } from '@/ui/elements/selectors/Select';
import {
  DEFAULT_SORT,
  shownSuppliers,
  type InvitedSupplier,
  type TenderStatus,
} from './invitedSuppliers';
import type { Incoterm } from '../procurement-plan/planDetails';
import type { TenderQuoteTemplatePreviewResult } from './tenderSuppliers.generated';

// The Quote template window and its download (spec/procurement/sourcing
// ui-surface SR6, SR3 header, rules § the quote template): the supplier choice,
// the DRAFT note, the preview of the top block and the columns, and the file.
//
// The preview shows the template as the downloaded file has it, so its
// headings, section labels and top-block labels are the template's own words
// (legacy mSupply's MVP quote template), not the app's: the server writes
// them, in English, from one layout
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

/** The download route, `/tender_quote_template/{store}/{invited supplier}`. */
export const quoteTemplateUrl = (
  storeId: string,
  tenderSupplierId: string
): string =>
  `/tender_quote_template/${encodeURIComponent(storeId)}/${encodeURIComponent(
    tenderSupplierId
  )}`;

/**
 * The generic template's route,
 * `/tender_quote_template/{store}/generic/{tender}`.
 */
export const genericTemplateUrl = (storeId: string, tenderId: string): string =>
  `/tender_quote_template/${encodeURIComponent(
    storeId
  )}/generic/${encodeURIComponent(tenderId)}`;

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
 * What the generic template shows for the supplier's name, in the template's
 * own English (server/service/src/tender_quote/quote_template/layout.rs).
 */
export const GENERIC_SUPPLIER_NAME = 'Filled in by the supplier';

/**
 * The template's top block, each label as the MVP template writes it with its
 * value: the supplier's code and name, and the identifiers loading reads back.
 * The generic template is for no one supplier (no supplier chosen): it has no
 * code, and the supplier writes their name in.
 */
export const topBlock = (
  tender: PreviewTender,
  supplier: InvitedSupplier | undefined
): { label: string; value: string }[] => [
  { label: 'Supplier code :', value: supplier?.supplier.code ?? '' },
  {
    label: 'Supplier Name :',
    value: supplier?.supplier.name ?? GENERIC_SUPPLIER_NAME,
  },
  { label: 'Supplier ID :', value: supplier?.id ?? GENERIC_TEMPLATE },
  { label: 'Tender ID :', value: tender.id },
];

/** A label over a run of the template's columns, above the headings. */
export type TemplateSection = { label: string; span: number };

/**
 * The two section rows above the headings: who fills in each part, then the
 * tender's description over its columns and which of the supplier's are
 * mandatory. A tender with no description is named by its number.
 */
export const templateSections = (
  tender: PreviewTender
): TemplateSection[][] => [
  [
    { label: 'Prefilled by mSupply Tender module', span: 10 },
    { label: 'To be completed by supplier', span: 10 },
  ],
  [
    {
      label: tender.description?.trim() || `Tender ${tender.number}`,
      span: 10,
    },
    { label: 'Mandatory fields', span: 8 },
    { label: 'Non Mandatory fields', span: 2 },
  ],
];

export type TemplateColumn = {
  heading: string;
  /** What the tender gives, for a tender column; blank for a supplier's. */
  value?: (line: PreviewLine) => string;
  numeric?: boolean;
};

const number = (value: number | null | undefined): string =>
  value === null || value === undefined ? '' : String(value);

/** The Incoterms 2020 names, in English as the template writes them. */
const INCOTERM_NAME: Record<Incoterm, string> = {
  EXW: 'Ex Works',
  FCA: 'Free Carrier',
  CPT: 'Carriage Paid To',
  CIP: 'Carriage and Insurance Paid To',
  DAP: 'Delivered at Place',
  DPU: 'Delivered at Place Unloaded',
  DDP: 'Delivered Duty Paid',
  FAS: 'Free Alongside Ship',
  FOB: 'Free on Board',
  CFR: 'Cost and Freight',
  CIF: 'Cost, Insurance and Freight',
};

/**
 * The price heading names the tender's Incoterm by its code and name:
 * "Offered price per pack [CIF - Cost, Insurance and Freight]".
 */
export const priceHeading = (incoterm: Incoterm | null | undefined): string =>
  incoterm
    ? `Offered price per pack [${incoterm} - ${INCOTERM_NAME[incoterm]}]`
    : 'Offered price per pack';

/**
 * The template's columns, A to T, with the MVP template's headings: what the
 * tender gives, then what the supplier fills in. No column holds anything for
 * staff only: the tender's and supplier's notes, a line's internal comment
 * and its estimated price aren't on the template.
 */
export const templateColumns = (
  incoterm: Incoterm | null | undefined
): TemplateColumn[] => [
  {
    heading: 'Line#',
    value: line => String(line.lineNumber),
    numeric: true,
  },
  { heading: 'Internal Line ID', value: line => line.id },
  { heading: 'Item Code#', value: line => line.itemCode },
  { heading: 'Item Name', value: line => line.itemName },
  {
    heading: 'Product Specifications',
    value: line => line.productSpecifications ?? '',
  },
  {
    heading: 'Requested Number of Packs',
    value: line => number(line.numberOfPacks),
    numeric: true,
  },
  {
    heading: 'Requested Pack Size',
    value: line => number(line.packSize),
    numeric: true,
  },
  {
    heading: 'Requested Total Qty',
    value: line => number(line.totalQuantity),
    numeric: true,
  },
  { heading: 'Conditions', value: line => line.supplyConditions ?? '' },
  { heading: 'Units', value: line => line.unitName ?? '' },
  { heading: 'Offered Number of Packs' },
  { heading: 'Offered Pack Size' },
  { heading: priceHeading(incoterm) },
  { heading: 'Currency' },
  { heading: 'Product expiry' },
  { heading: 'Delivery Time' },
  { heading: 'Manufacturer' },
  { heading: 'Method of delivery' },
  { heading: 'Supplier Identifier [Inventory item code / name]' },
  { heading: 'Comments' },
];

/** One preview row per tender line, in line-number order. */
export const previewRows = (lines: readonly PreviewLine[]): PreviewLine[] =>
  [...lines].sort((a, b) => a.lineNumber - b.lineNumber);
