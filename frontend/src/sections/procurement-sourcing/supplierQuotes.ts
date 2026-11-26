import { formatNumber, homeCurrency, localisedDateTime, t } from '@/intl';
import type { DocumentFile } from '@/ui/elements/display/DocumentUploadPanel';
import { documentRows } from '../procurement/documents/tenderDocuments';
import { quotedPriceText } from '@/sections/procurement/quotePrice';
import type {
  TenderSupplierDocumentListResult,
  TenderSupplierQuotesResult,
} from './tenderSuppliers.generated';

// The supplier window's Quotes and Documents tabs (spec/procurement/sourcing
// ui-surface SR3, rules § abilities, § loading quotes): the quotes table's
// columns, and the supplier's documents with its returned quote templates.

// ── The quotes table ────────────────────────────────────────────────────────

type QuoteConnector = Extract<
  TenderSupplierQuotesResult['tenderQuotes'],
  { __typename: 'TenderQuoteConnector' }
>;
export type SupplierQuote = QuoteConnector['nodes'][number];

/** The supplier's quotes from the read, or none when it isn't a connector. */
export const supplierQuotesFrom = (
  response: TenderSupplierQuotesResult['tenderQuotes']
): SupplierQuote[] =>
  response.__typename === 'TenderQuoteConnector' ? response.nodes : [];

/**
 * What a row of the quotes table reads: a kept quote, or a row of a checked
 * file still to be loaded, which has no id or documents yet.
 */
export type QuoteTableRow = Pick<
  SupplierQuote,
  | 'lineNumber'
  | 'itemName'
  | 'offeredNumberOfPacks'
  | 'offeredPackSize'
  | 'pricePerPack'
  | 'currencyCode'
  | 'manufacturer'
  | 'shelfLife'
> & {
  id?: string;
  documentCount?: number;
  /** A kept quote's linked manufacturer's name; a quote from a file being
   * checked has only what the supplier wrote. */
  manufacturerName?: string;
};

export type QuoteColumn = {
  id: string;
  header: string;
  numeric: boolean;
  value: (row: QuoteTableRow) => string;
};

/**
 * The quotes table's columns, in order: Line, Item, Number of packs, Pack
 * size, Price per pack in the quote's currency (its code when that isn't the
 * store's, `home`), Manufacturer, Shelf life and Documents, how many the
 * quote has.
 */
export const quoteColumns = (home: string = homeCurrency()): QuoteColumn[] => [
  {
    id: 'lineNumber',
    header: t('label.line-number'),
    numeric: true,
    value: row => String(row.lineNumber),
  },
  {
    id: 'itemName',
    header: t('label.item'),
    numeric: false,
    value: row => row.itemName,
  },
  {
    id: 'numberOfPacks',
    header: t('label.number-of-packs'),
    numeric: true,
    value: row => formatNumber(row.offeredNumberOfPacks),
  },
  {
    id: 'packSize',
    header: t('label.pack-size'),
    numeric: true,
    value: row => formatNumber(row.offeredPackSize),
  },
  {
    id: 'pricePerPack',
    header: t('label.price-per-pack'),
    numeric: true,
    value: row => quotedPriceText(row, home),
  },
  {
    id: 'manufacturer',
    header: t('label.manufacturer'),
    numeric: false,
    value: row => row.manufacturerName ?? row.manufacturer,
  },
  {
    id: 'shelfLife',
    header: t('tender.quote.shelf-life'),
    numeric: false,
    value: row => row.shelfLife,
  },
  {
    id: 'documentCount',
    header: t('label.documents'),
    numeric: true,
    value: row =>
      row.documentCount === undefined ? '' : String(row.documentCount),
  },
];

// ── The Documents tab ───────────────────────────────────────────────────────

type DocumentConnector = Extract<
  TenderSupplierDocumentListResult['tenderSupplierDocuments'],
  { __typename: 'TenderDocumentConnector' }
>;
export type SupplierDocument = DocumentConnector['nodes'][number];

/** The supplier's documents from the read, or none on a node error. */
export const supplierDocumentsFrom = (
  response: TenderSupplierDocumentListResult['tenderSupplierDocuments']
): SupplierDocument[] =>
  response.__typename === 'TenderDocumentConnector' ? response.nodes : [];

/** The purposes the Documents tab lists: the supplier's own documents and
 * its returned quote templates. A quote's photos and attachments belong to
 * the quote, in its quote window, though the supplier's read lists them too. */
const DOCUMENTS_TAB_PURPOSES: readonly SupplierDocument['purpose'][] = [
  'FROM_SUPPLIER',
  'RETURNED_QUOTE_TEMPLATE',
];

/**
 * The number the Documents tab's label shows: the tab's own documents that
 * have a version, the returned quote templates as well as the supplier's own.
 */
export const supplierDocumentCount = (
  documents: readonly SupplierDocument[]
): number =>
  documents.filter(
    document =>
      DOCUMENTS_TAB_PURPOSES.includes(document.purpose) &&
      document.versions.length > 0
  ).length;

/**
 * The Returned quote templates panel's rows: the documents the supplier's
 * quotes were loaded from, newest version first under each, with no remove
 * action (a returned template is kept as the record of what was loaded). Each
 * version reads "Quotes loaded from this file _date and time_" in place of its
 * upload date. None while the supplier has none, and the panel is then not
 * shown.
 */
export const returnedTemplateRows = (
  documents: readonly SupplierDocument[]
): DocumentFile[] => {
  const captioned = (row: DocumentFile): DocumentFile => ({
    ...row,
    caption: returnedTemplateCaption(row),
    previousVersions: row.previousVersions?.map(captioned),
  });
  return documentRows(
    documents.filter(
      document => document.purpose === 'RETURNED_QUOTE_TEMPLATE'
    ),
    { canRemove: false }
  ).map(captioned);
};

/**
 * What each returned template's version reads: "Quotes loaded from this file
 * _date and time_", the time the version was uploaded, which is when the
 * quotes were loaded from it.
 */
export const returnedTemplateCaption = (version: {
  createdDatetime?: string | null;
}): string =>
  t('tender.sourcing.returned-template-version', {
    datetime: version.createdDatetime
      ? localisedDateTime(version.createdDatetime)
      : '',
  });
