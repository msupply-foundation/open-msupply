//! Where everything is in a quote template: legacy mSupply's MVP quote template
//! (spec/procurement/sourcing/ui-surface.md, SR6, "The template's columns"). Producing the
//! template writes these cells and loading a returned one reads them back, so both go by the
//! constants here and a change to the layout is made once.
//!
//! The quote sheet, top to bottom:
//!
//! | Row                   | What it holds                                                   |
//! | --------------------- | --------------------------------------------------------------- |
//! | [`DRAFT_ROW`]         | The DRAFT banner while the tender is in Planning, blank after   |
//! | [`TOP_BLOCK_ROWS`]    | A label in column D and its value in column E; instructions G–P |
//! | [`SECTION_ROW`]       | Who fills in each part: the tender's columns, the supplier's    |
//! | [`SUBSECTION_ROW`]    | The tender's description; the mandatory and optional columns   |
//! | [`HEADING_ROW`]       | The column headings                                             |
//! | [`FIRST_LINE_ROW`]..  | One row per tender line, in line-number order                   |
//!
//! The manufacturer list sheet has headings in row 1 and a manufacturer on each row from
//! [`LIST_FIRST_ROW`]; the currency list sheet has its heading in row 1 and a currency code on
//! each row from [`LIST_FIRST_ROW`].

/// The sheet with the top block and the lines.
pub const QUOTE_SHEET_NAME: &str = "TenderItems";
/// The sheet listing open mSupply's manufacturers.
pub const MANUFACTURER_LIST_SHEET_NAME: &str = "ManufacturerList";
/// The sheet listing open mSupply's currencies.
pub const CURRENCY_LIST_SHEET_NAME: &str = "CurrencyList";

/// The first row of the quote sheet: the DRAFT banner while the tender is in Planning.
pub const DRAFT_ROW: u32 = 1;
/// What marks a template DRAFT: the banner in [`DRAFT_ROW`] starts with it, and each sheet's
/// page header holds it.
pub const DRAFT_MARK: &str = "DRAFT";
pub const DRAFT_BANNER: &str =
    "DRAFT: the tender isn't confirmed yet. Don't quote on this template.";

/// The top block's rows: its label in column D, its value in column E.
pub const SUPPLIER_CODE_ROW: u32 = 2;
pub const SUPPLIER_NAME_ROW: u32 = 3;
pub const SUPPLIER_ID_ROW: u32 = 4;
pub const TENDER_ID_ROW: u32 = 5;
/// Each label as the MVP template writes it, spaces and all.
pub const TOP_BLOCK_ROWS: [(u32, &str); 4] = [
    (SUPPLIER_CODE_ROW, "Supplier code : "),
    (SUPPLIER_NAME_ROW, "Supplier Name : "),
    (SUPPLIER_ID_ROW, "Supplier ID :"),
    (TENDER_ID_ROW, "Tender ID :"),
];
pub const TOP_BLOCK_LABEL_COLUMN: u32 = 4;
pub const TOP_BLOCK_VALUE_COLUMN: u32 = 5;
/// The tender's id, read back to check a returned template is one of this tender's.
pub const TENDER_ID_CELL: (u32, u32) = (TOP_BLOCK_VALUE_COLUMN, TENDER_ID_ROW);
/// The invited supplier's id, read back to check a returned template is this supplier's.
pub const SUPPLIER_ID_CELL: (u32, u32) = (TOP_BLOCK_VALUE_COLUMN, SUPPLIER_ID_ROW);
/// The Supplier ID of the generic template, made for no one supplier: a returned one loads for
/// whichever invited supplier it is uploaded on.
pub const GENERIC_SUPPLIER_ID: &str = "ANY";
/// What the generic template shows in place of a supplier's name, in a cell the supplier can
/// fill in.
pub const GENERIC_SUPPLIER_NAME: &str = "Filled in by the supplier";

/// Who fills in each part of the sheet, each label across its columns.
pub const SECTION_ROW: u32 = 8;
/// The tender's description over its columns; which of the supplier's columns are mandatory.
pub const SUBSECTION_ROW: u32 = 9;
pub const HEADING_ROW: u32 = 10;
pub const FIRST_LINE_ROW: u32 = 11;
/// The heading row's height, so each heading shows whole when it wraps.
pub const HEADING_ROW_HEIGHT: f64 = 52.0;
/// The top block's rows are taller, so the instructions beside them fit.
pub const TOP_BLOCK_ROW_HEIGHT: f64 = 21.0;

/// How to fill in the template, in a box beside the top block, its title in bold.
pub const INSTRUCTIONS_RANGE: &str = "G2:P6";
pub const INSTRUCTIONS_TITLE: &str = "How to fill in your quote";
pub const INSTRUCTIONS: &str = "1. Fill in the green columns for each line.
2. To offer more than one product for a line, copy the whole row, paste it below, and change the green columns. Do not drag the row down. See the link below for help.
3. Do not change the grey columns or anything above the column headings, and do not add, move or delete columns. If you do, we cannot upload your quote.";
/// The link under the instructions, to the help on offering more than one product.
pub const HELP_LINK_RANGE: &str = "G7:P7";
pub const HELP_LINK_TEXT: &str = "How to offer more than one product for a line";
pub const HELP_LINK_URL: &str = "https://docs.msupply.foundation/health-supply-hub/supplier/faq/#i-want-to-offer-more-than-one-product-for-a-particular-quote-item-how-do-i-do-that";
/// The instructions box's fill and border, as ARGB.
pub const INSTRUCTIONS_FILL: &str = "FFFFF2CC";
pub const INSTRUCTIONS_BORDER: &str = "FFBF9000";

/// The fills that tell the tender's columns (grey) from the supplier's (green): dark behind the
/// section rows, which carry white bold text, and light on every line row.
pub const TENDER_SECTION_FILL: &str = "FF595959";
pub const SUPPLIER_SECTION_FILL: &str = "FF2E7D32";
pub const SECTION_TEXT_COLOUR: &str = "FFFFFFFF";
pub const TENDER_LINE_FILL: &str = "FFEDEDED";
pub const SUPPLIER_LINE_FILL: &str = "FFE2F0D9";

/// A label over a run of columns, as the MVP template fills it.
pub struct Section {
    pub row: u32,
    pub first: QuoteTemplateColumn,
    pub last: QuoteTemplateColumn,
    /// None for the tender's description.
    pub label: Option<&'static str>,
    /// The fill, as ARGB.
    pub fill: &'static str,
}

pub const SECTIONS: [Section; 5] = [
    Section {
        row: SECTION_ROW,
        first: QuoteTemplateColumn::LineNumber,
        last: QuoteTemplateColumn::Unit,
        label: Some("Prefilled by mSupply Tender module"),
        fill: TENDER_SECTION_FILL,
    },
    Section {
        row: SECTION_ROW,
        first: QuoteTemplateColumn::OfferedNumberOfPacks,
        last: QuoteTemplateColumn::SupplierComment,
        label: Some("To be completed by supplier"),
        fill: SUPPLIER_SECTION_FILL,
    },
    Section {
        row: SUBSECTION_ROW,
        first: QuoteTemplateColumn::LineNumber,
        last: QuoteTemplateColumn::Unit,
        label: None,
        fill: TENDER_SECTION_FILL,
    },
    Section {
        row: SUBSECTION_ROW,
        first: QuoteTemplateColumn::OfferedNumberOfPacks,
        last: QuoteTemplateColumn::DeliveryMethod,
        label: Some("Mandatory fields"),
        fill: SUPPLIER_SECTION_FILL,
    },
    Section {
        row: SUBSECTION_ROW,
        first: QuoteTemplateColumn::SupplierReference,
        last: QuoteTemplateColumn::SupplierComment,
        label: Some("Non Mandatory fields"),
        fill: SUPPLIER_SECTION_FILL,
    },
];

/// What the tender gives, then what the supplier fills in, in the template's column order.
/// Column A is [`QuoteTemplateColumn::LineNumber`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, strum::EnumIter)]
pub enum QuoteTemplateColumn {
    // What the tender gives
    LineNumber,
    LineId,
    ItemCode,
    ItemName,
    Specifications,
    RequestedPacks,
    RequestedPackSize,
    RequestedTotal,
    SupplyConditions,
    Unit,
    // What the supplier fills in
    OfferedNumberOfPacks,
    OfferedPackSize,
    PricePerPack,
    Currency,
    ShelfLife,
    DeliveryTime,
    Manufacturer,
    DeliveryMethod,
    SupplierReference,
    SupplierComment,
}

impl QuoteTemplateColumn {
    /// Every column, A first.
    pub fn all() -> impl Iterator<Item = QuoteTemplateColumn> {
        use strum::IntoEnumIterator;
        Self::iter()
    }

    /// The column's number, 1 for column A.
    pub fn number(self) -> u32 {
        use strum::IntoEnumIterator;
        Self::iter().position(|column| column == self).unwrap() as u32 + 1
    }

    /// Whether the supplier fills it in.
    pub fn is_supplier_column(self) -> bool {
        self.number() >= Self::OfferedNumberOfPacks.number()
    }

    /// Whether a quote can't be loaded without it (spec/procurement/sourcing/rules.md, "A
    /// quote's details"): the template's mandatory fields.
    pub fn is_required(self) -> bool {
        self.is_supplier_column() && self.number() <= Self::DeliveryMethod.number()
    }

    /// Whether loading reads it as a number: the line's number, and the supplier's packs, pack
    /// size and price.
    pub fn holds_number(self) -> bool {
        use QuoteTemplateColumn::*;
        matches!(
            self,
            LineNumber | OfferedNumberOfPacks | OfferedPackSize | PricePerPack
        )
    }

    /// The column's name where a loaded template's row is reported, such as `PRICE_PER_PACK`.
    pub fn key(self) -> &'static str {
        use QuoteTemplateColumn::*;
        match self {
            LineNumber => "LINE_NUMBER",
            LineId => "LINE_ID",
            ItemCode => "ITEM_CODE",
            ItemName => "ITEM_NAME",
            Specifications => "SPECIFICATIONS",
            RequestedPacks => "REQUESTED_PACKS",
            RequestedPackSize => "REQUESTED_PACK_SIZE",
            RequestedTotal => "REQUESTED_TOTAL",
            SupplyConditions => "SUPPLY_CONDITIONS",
            Unit => "UNIT",
            OfferedNumberOfPacks => "OFFERED_NUMBER_OF_PACKS",
            OfferedPackSize => "OFFERED_PACK_SIZE",
            PricePerPack => "PRICE_PER_PACK",
            Currency => "CURRENCY",
            ShelfLife => "SHELF_LIFE",
            DeliveryTime => "DELIVERY_TIME",
            Manufacturer => "MANUFACTURER",
            DeliveryMethod => "DELIVERY_METHOD",
            SupplierReference => "SUPPLIER_REFERENCE",
            SupplierComment => "SUPPLIER_COMMENT",
        }
    }

    /// The MVP template's heading. The price heading names the tender's Incoterm, which
    /// [`price_heading`] adds.
    pub fn heading(self) -> &'static str {
        use QuoteTemplateColumn::*;
        match self {
            LineNumber => "Line#",
            LineId => "Internal Line ID",
            ItemCode => "Item Code#",
            ItemName => "Item Name",
            Specifications => "Product Specifications",
            RequestedPacks => "Requested Number of Packs",
            RequestedPackSize => "Requested Pack Size",
            RequestedTotal => "Requested Total Qty",
            SupplyConditions => "Conditions",
            Unit => "Units",
            OfferedNumberOfPacks => "Offered Number of Packs",
            OfferedPackSize => "Offered Pack Size",
            PricePerPack => "Offered price per pack",
            Currency => "Currency",
            ShelfLife => "Product expiry",
            DeliveryTime => "Delivery Time",
            Manufacturer => "Manufacturer",
            DeliveryMethod => "Method of delivery",
            SupplierReference => "Supplier Identifier [Inventory item code / name]",
            SupplierComment => "Comments",
        }
    }

    /// The template's column width.
    pub fn width(self) -> f64 {
        use QuoteTemplateColumn::*;
        match self {
            LineNumber | Unit => 8.0,
            LineId => 15.0,
            ItemCode => 12.0,
            ItemName => 23.0,
            Specifications => 30.0,
            RequestedPacks | RequestedPackSize | RequestedTotal => 13.0,
            SupplyConditions => 14.0,
            OfferedNumberOfPacks | OfferedPackSize => 11.0,
            PricePerPack => 27.0,
            Currency | DeliveryMethod => 12.0,
            ShelfLife => 29.0,
            DeliveryTime => 14.0,
            Manufacturer | SupplierComment => 24.0,
            SupplierReference => 23.0,
        }
    }
}

/// The price column's heading: it names the tender's Incoterm by its code and name, so the
/// supplier prices on it: "Offered price per pack [CIF - Cost, Insurance and Freight]".
pub fn price_heading(incoterm: Option<(&str, &str)>) -> String {
    let heading = QuoteTemplateColumn::PricePerPack.heading();
    match incoterm {
        Some((code, name)) => format!("{heading} [{code} - {name}]"),
        None => heading.to_string(),
    }
}

/// The first row of values on each list sheet, under its headings.
pub const LIST_FIRST_ROW: u32 = 2;
/// The manufacturer list's columns: its id, code and name, the name being what the
/// Manufacturer column offers.
pub const MANUFACTURER_LIST_HEADINGS: [(&str, f64); 3] = [
    ("Manufacturer Id", 36.6328125),
    ("Manufacturer Code", 25.6328125),
    ("Manufacturer", 70.453125),
];
pub const MANUFACTURER_LIST_NAME_COLUMN: u32 = 3;
pub const CURRENCY_LIST_HEADING: &str = "Currency List";
