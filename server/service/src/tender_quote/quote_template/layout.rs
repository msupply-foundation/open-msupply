//! Where everything is in a quote template (spec/procurement/sourcing/ui-surface.md, SR6, "The
//! template's columns"). Producing the template writes these cells and loading a returned one
//! reads them back, so both go by the constants here and a change to the layout is made once.
//!
//! The quote sheet, top to bottom:
//!
//! | Row                  | What it holds                                                    |
//! | -------------------- | ---------------------------------------------------------------- |
//! | [`DRAFT_ROW`]        | The DRAFT banner while the tender is in Planning, blank after    |
//! | [`ORGANISATION_ROW`] | The store's organisation name                                    |
//! | [`TOP_BLOCK_ROWS`]   | A label in column A and its value in column B                    |
//! | [`HEADING_ROW`]      | The column headings, an asterisk on each required one            |
//! | [`HINT_ROW`]         | The hint under each heading that has one                         |
//! | [`FIRST_LINE_ROW`].. | One row per tender line, in line-number order                    |
//!
//! The lists sheet has the DRAFT banner in [`DRAFT_ROW`], headings in [`LISTS_HEADING_ROW`] and
//! the values from [`LISTS_FIRST_ROW`] down: currencies in [`CURRENCY_LIST_COLUMN`], delivery
//! methods in [`DELIVERY_METHOD_LIST_COLUMN`].

use repository::TenderDeliveryMethod;

/// The sheet with the top block and the lines.
pub const QUOTE_SHEET_NAME: &str = "Quote";
/// The sheet with the currencies and delivery methods the lists offer.
pub const LISTS_SHEET_NAME: &str = "Lists";

/// The first row of every sheet: the DRAFT banner while the tender is in Planning.
pub const DRAFT_ROW: u32 = 1;
/// What marks a template DRAFT: the banner in [`DRAFT_ROW`] starts with it, and each sheet's
/// page header holds it.
pub const DRAFT_MARK: &str = "DRAFT";
pub const DRAFT_BANNER: &str =
    "DRAFT: the tender isn't confirmed yet. Don't quote on this template.";

/// The store's organisation name, in column A.
pub const ORGANISATION_ROW: u32 = 2;

/// The top block's rows: its label in column A, its value in column B.
pub const TENDER_ROW: u32 = 3;
pub const SUPPLIER_ROW: u32 = 4;
pub const RESPOND_BY_ROW: u32 = 5;
pub const INCOTERM_ROW: u32 = 6;
pub const TENDER_ID_ROW: u32 = 7;
pub const SUPPLIER_ID_ROW: u32 = 8;
pub const TOP_BLOCK_ROWS: [(u32, &str); 6] = [
    (TENDER_ROW, "Tender"),
    (SUPPLIER_ROW, "Supplier"),
    (RESPOND_BY_ROW, "Respond by"),
    (INCOTERM_ROW, "Incoterm"),
    (TENDER_ID_ROW, "Tender ID"),
    (SUPPLIER_ID_ROW, "Supplier ID"),
];
pub const TOP_BLOCK_LABEL_COLUMN: u32 = 1;
pub const TOP_BLOCK_VALUE_COLUMN: u32 = 2;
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

pub const HEADING_ROW: u32 = 10;
pub const HINT_ROW: u32 = 11;
pub const FIRST_LINE_ROW: u32 = 12;

/// What the tender gives, locked, then what the supplier fills in, in the template's column
/// order. Column A is [`QuoteTemplateColumn::LineId`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, strum::EnumIter)]
pub enum QuoteTemplateColumn {
    // What the tender gives
    LineId,
    LineNumber,
    ItemCode,
    ItemName,
    Specifications,
    Unit,
    RequestedPackSize,
    RequestedPacks,
    RequestedTotal,
    SupplyConditions,
    // What the supplier fills in
    SupplierReference,
    OfferedNumberOfPacks,
    OfferedPackSize,
    PricePerPack,
    Currency,
    ShelfLife,
    Manufacturer,
    BrandName,
    CountryOfOrigin,
    ManufacturerLeadTimeWeeks,
    DeliveryTimeWeeks,
    DeliveryMethod,
    LeadTimeComment,
    SupplierComment,
}

impl QuoteTemplateColumn {
    /// The column's number, 1 for column A.
    pub fn number(self) -> u32 {
        use strum::IntoEnumIterator;
        Self::iter().position(|column| column == self).unwrap() as u32 + 1
    }

    /// Whether the supplier fills it in: only these columns are unlocked.
    pub fn is_supplier_column(self) -> bool {
        self.number() >= Self::SupplierReference.number()
    }

    /// Whether a quote can't be loaded without it (spec/procurement/sourcing/rules.md, "A
    /// quote's details"). Only supplier columns are required.
    pub fn is_required(self) -> bool {
        use QuoteTemplateColumn::*;
        matches!(
            self,
            OfferedNumberOfPacks
                | OfferedPackSize
                | PricePerPack
                | Currency
                | ShelfLife
                | Manufacturer
                | ManufacturerLeadTimeWeeks
                | DeliveryTimeWeeks
                | DeliveryMethod
        )
    }

    /// Whether loading reads it as a number: the line's number, and the supplier's packs, pack
    /// size, price and weeks.
    pub fn holds_number(self) -> bool {
        use QuoteTemplateColumn::*;
        matches!(
            self,
            LineNumber
                | OfferedNumberOfPacks
                | OfferedPackSize
                | PricePerPack
                | ManufacturerLeadTimeWeeks
                | DeliveryTimeWeeks
        )
    }

    /// The column's name where a loaded template's row is reported, such as `PRICE_PER_PACK`.
    pub fn key(self) -> &'static str {
        use QuoteTemplateColumn::*;
        match self {
            LineId => "LINE_ID",
            LineNumber => "LINE_NUMBER",
            ItemCode => "ITEM_CODE",
            ItemName => "ITEM_NAME",
            Specifications => "SPECIFICATIONS",
            Unit => "UNIT",
            RequestedPackSize => "REQUESTED_PACK_SIZE",
            RequestedPacks => "REQUESTED_PACKS",
            RequestedTotal => "REQUESTED_TOTAL",
            SupplyConditions => "SUPPLY_CONDITIONS",
            SupplierReference => "SUPPLIER_REFERENCE",
            OfferedNumberOfPacks => "OFFERED_NUMBER_OF_PACKS",
            OfferedPackSize => "OFFERED_PACK_SIZE",
            PricePerPack => "PRICE_PER_PACK",
            Currency => "CURRENCY",
            ShelfLife => "SHELF_LIFE",
            Manufacturer => "MANUFACTURER",
            BrandName => "BRAND_NAME",
            CountryOfOrigin => "COUNTRY_OF_ORIGIN",
            ManufacturerLeadTimeWeeks => "MANUFACTURER_LEAD_TIME_WEEKS",
            DeliveryTimeWeeks => "DELIVERY_TIME_WEEKS",
            DeliveryMethod => "DELIVERY_METHOD",
            LeadTimeComment => "LEAD_TIME_COMMENT",
            SupplierComment => "SUPPLIER_COMMENT",
        }
    }

    /// The heading, without the required mark. The price heading names the tender's Incoterm
    /// code, which [`price_heading`] adds.
    pub fn heading(self) -> &'static str {
        use QuoteTemplateColumn::*;
        match self {
            LineId => "Line ID",
            LineNumber => "Line",
            ItemCode => "Code",
            ItemName => "Item",
            Specifications => "Specifications",
            Unit => "Unit",
            RequestedPackSize => "Requested pack size",
            RequestedPacks => "Requested packs",
            RequestedTotal => "Requested total",
            SupplyConditions => "Supply conditions",
            SupplierReference => "Supplier identifier",
            OfferedNumberOfPacks => "Offered number of packs",
            OfferedPackSize => "Offered pack size",
            PricePerPack => "Price per pack",
            Currency => "Currency",
            ShelfLife => "Product expiry / shelf life after manufacture",
            Manufacturer => "Manufacturer",
            BrandName => "Product brand / trade name",
            CountryOfOrigin => "Country of origin",
            ManufacturerLeadTimeWeeks => "Manufacturer lead time (weeks)",
            DeliveryTimeWeeks => "Delivery time (weeks)",
            DeliveryMethod => "Delivery method",
            LeadTimeComment => "Lead time comment",
            SupplierComment => "Comments",
        }
    }

    /// The hint under the heading, for the columns that have one.
    pub fn hint(self) -> Option<&'static str> {
        use QuoteTemplateColumn::*;
        match self {
            SupplierReference => Some("Your own reference for this line"),
            Currency | DeliveryMethod => Some("Chosen from the list"),
            ShelfLife => {
                Some("An expiry date for stock already made, or the shelf life after manufacture")
            }
            ManufacturerLeadTimeWeeks => {
                Some("Order to product ready for shipment; 0 for existing stock")
            }
            DeliveryTimeWeeks => Some("After the manufacturer lead time"),
            _ => None,
        }
    }
}

/// The mark after a required column's heading.
pub const REQUIRED_MARK: &str = " *";

/// The price column's heading: it names the tender's Incoterm code, so the supplier prices on
/// it.
pub fn price_heading(incoterm_code: Option<&str>) -> String {
    match incoterm_code {
        Some(code) => format!("{} ({code})", QuoteTemplateColumn::PricePerPack.heading()),
        None => QuoteTemplateColumn::PricePerPack.heading().to_string(),
    }
}

pub const LISTS_HEADING_ROW: u32 = 2;
pub const LISTS_FIRST_ROW: u32 = 3;
pub const CURRENCY_LIST_COLUMN: u32 = 1;
pub const DELIVERY_METHOD_LIST_COLUMN: u32 = 2;
pub const CURRENCY_LIST_HEADING: &str = "Currencies";
pub const DELIVERY_METHOD_LIST_HEADING: &str = "Delivery methods";

/// Each delivery method as the template's list offers it, and as loading reads it back.
pub const DELIVERY_METHODS: [(TenderDeliveryMethod, &str); 3] = [
    (TenderDeliveryMethod::Sea, "Sea"),
    (TenderDeliveryMethod::Air, "Air"),
    (TenderDeliveryMethod::Road, "Road"),
];
