//! An invited supplier's quote template: the tender's lines as an Excel workbook the supplier
//! fills in and returns (spec/procurement/sourcing/rules.md, "The quote template").

use std::collections::HashMap;

use chrono::{DateTime, NaiveDateTime, TimeZone, Utc};
use chrono_tz::Tz;
use repository::{
    CurrencyFilter, CurrencyRepository, EqualFilter, Incoterm, ItemRow, ItemRowRepository,
    NameRowRepository, RepositoryError, StorageConnection, StoreFilter, StoreRepository,
    TenderLineFilter, TenderLineRepository, TenderLineRow, TenderMethod, TenderRow, TenderStatus,
    TenderSupplierFilter, TenderSupplierRepository, UnitRowRepository,
};

use crate::{
    service_provider::ServiceContext,
    tender::common::{TenderLookupError, find_store_tender},
};
use layout::{GENERIC_SUPPLIER_ID, GENERIC_SUPPLIER_NAME};

pub mod layout;
mod workbook;

#[cfg(test)]
mod test;

/// A produced quote template: the workbook's bytes and the name to download it as.
#[derive(Debug, Clone)]
pub struct QuoteTemplateFile {
    pub file_name: String,
    pub bytes: Vec<u8>,
}

#[derive(Debug, PartialEq)]
pub enum GenerateQuoteTemplateError {
    TenderSupplierDoesNotExist,
    /// The generic template's tender doesn't exist.
    TenderDoesNotExist,
    NotThisStoreTender,
    /// The invited supplier's name can't be read, because it was deleted. The name id.
    SupplierNameNotFound(String),
    /// A tender line's item can't be read. The item id.
    ItemNotFound(String),
    WorkbookError(String),
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for GenerateQuoteTemplateError {
    fn from(error: RepositoryError) -> Self {
        GenerateQuoteTemplateError::DatabaseError(error)
    }
}

impl From<TenderLookupError> for GenerateQuoteTemplateError {
    fn from(error: TenderLookupError) -> Self {
        match error {
            // The invited supplier's tender is always there: the supplier row refers to it.
            TenderLookupError::DoesNotExist => {
                GenerateQuoteTemplateError::TenderSupplierDoesNotExist
            }
            TenderLookupError::NotThisStore => GenerateQuoteTemplateError::NotThisStoreTender,
            TenderLookupError::DatabaseError(error) => error.into(),
        }
    }
}

/// What the template shows of the tender and the invited supplier.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct QuoteTemplate {
    pub is_draft: bool,
    /// The tender is a competitive Request for Tender, so a supplier's response is a bid, not a
    /// quote, and the file is named for one (frontend/kdd/wording-context).
    pub is_bid: bool,
    pub organisation_name: String,
    pub tender_id: String,
    pub tender_number: i64,
    pub tender_description: String,
    pub tender_supplier_id: String,
    pub supplier_code: String,
    pub supplier_name: String,
    pub respond_by: String,
    /// The Incoterm's code and name.
    pub incoterm: String,
    pub incoterm_code: Option<String>,
    pub lines: Vec<QuoteTemplateLine>,
    /// The codes of open mSupply's currencies.
    pub currencies: Vec<String>,
}

impl QuoteTemplate {
    /// The generic template, made for no one supplier.
    pub fn is_generic(&self) -> bool {
        self.tender_supplier_id == GENERIC_SUPPLIER_ID
    }
}

/// What a template row shows of a tender line. The tender's notes, the supplier's notes and the
/// line's internal comment are for staff only, so they aren't here.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct QuoteTemplateLine {
    pub id: String,
    pub line_number: i64,
    pub item_code: String,
    pub item_name: String,
    pub specifications: String,
    pub unit: String,
    pub pack_size: Option<f64>,
    pub number_of_packs: Option<i32>,
    pub total_quantity: Option<f64>,
    pub supply_conditions: String,
}

/// The invited supplier's quote template, at any of the tender's statuses. `timezone` is the
/// downloading user's IANA time zone name, which the response deadline is written in; without
/// one, or with one chrono-tz doesn't know, it is written in UTC.
pub fn generate_quote_template(
    ctx: &ServiceContext,
    store_id: &str,
    tender_supplier_id: &str,
    timezone: Option<&str>,
) -> Result<QuoteTemplateFile, GenerateQuoteTemplateError> {
    let timezone = timezone.and_then(|name| name.parse::<Tz>().ok());
    let template = quote_template(&ctx.connection, store_id, tender_supplier_id, timezone)?;
    template_file(template)
}

/// The tender's generic quote template, for any supplier: the supplier writes their name in,
/// and a returned one loads for whichever invited supplier it is uploaded on
/// (spec/procurement/sourcing/rules.md, "The quote template"). It needs no invited supplier.
pub fn generate_generic_quote_template(
    ctx: &ServiceContext,
    store_id: &str,
    tender_id: &str,
    timezone: Option<&str>,
) -> Result<QuoteTemplateFile, GenerateQuoteTemplateError> {
    let timezone = timezone.and_then(|name| name.parse::<Tz>().ok());
    let tender =
        find_store_tender(&ctx.connection, store_id, tender_id).map_err(|error| match error {
            TenderLookupError::DoesNotExist => GenerateQuoteTemplateError::TenderDoesNotExist,
            error => error.into(),
        })?;
    let template = template_for(
        &ctx.connection,
        &tender,
        TemplateSupplier {
            tender_supplier_id: GENERIC_SUPPLIER_ID.to_string(),
            code: String::new(),
            name: GENERIC_SUPPLIER_NAME.to_string(),
        },
        timezone,
    )?;
    template_file(template)
}

fn template_file(template: QuoteTemplate) -> Result<QuoteTemplateFile, GenerateQuoteTemplateError> {
    let bytes = workbook::write(&template).map_err(GenerateQuoteTemplateError::WorkbookError)?;
    Ok(QuoteTemplateFile {
        file_name: file_name(&template),
        bytes,
    })
}

/// The response deadline as the template's Respond by writes it, in the downloading user's time
/// zone with that zone's offset from UTC, so a supplier elsewhere can still read the moment
/// exactly: "2027-04-01 06:00 (UTC+13:00)" (spec/procurement/sourcing/ui-surface.md, SR6).
pub(crate) fn respond_by(deadline: NaiveDateTime, timezone: Option<Tz>) -> String {
    let deadline: DateTime<Utc> = Utc.from_utc_datetime(&deadline);
    let local = match timezone {
        Some(timezone) => deadline.with_timezone(&timezone).fixed_offset(),
        None => deadline.fixed_offset(),
    };
    local.format("%Y-%m-%d %H:%M (UTC%:z)").to_string()
}

/// "_tender number_-_supplier code_ quote template.xlsx", or "_tender number_ quote
/// template.xlsx" for the generic one, with " DRAFT" before ".xlsx" while the tender is in
/// Planning (spec/procurement/sourcing/ui-surface.md, SR6). On an RFT it is a "bid template", as
/// the Source tab calls it there.
fn file_name(template: &QuoteTemplate) -> String {
    let draft = if template.is_draft { " DRAFT" } else { "" };
    let kind = if template.is_bid { "bid" } else { "quote" };
    if template.is_generic() {
        format!("{} {kind} template{draft}.xlsx", template.tender_number)
    } else {
        format!(
            "{}-{} {kind} template{draft}.xlsx",
            template.tender_number, template.supplier_code
        )
    }
}

/// Who the template is for: an invited supplier, or anyone for the generic one.
struct TemplateSupplier {
    tender_supplier_id: String,
    code: String,
    name: String,
}

fn quote_template(
    connection: &StorageConnection,
    store_id: &str,
    tender_supplier_id: &str,
    timezone: Option<Tz>,
) -> Result<QuoteTemplate, GenerateQuoteTemplateError> {
    let supplier = TenderSupplierRepository::new(connection)
        .query_one(
            TenderSupplierFilter::new().id(EqualFilter::equal_to(tender_supplier_id.to_string())),
        )?
        .ok_or(GenerateQuoteTemplateError::TenderSupplierDoesNotExist)?;
    let tender = find_store_tender(connection, store_id, &supplier.tender_id)?;
    let supplier_name = NameRowRepository::new(connection)
        .find_one_by_id(&supplier.supplier_name_id)?
        .ok_or_else(|| {
            GenerateQuoteTemplateError::SupplierNameNotFound(supplier.supplier_name_id.clone())
        })?;
    template_for(
        connection,
        &tender,
        TemplateSupplier {
            tender_supplier_id: supplier.id,
            code: supplier_name.code,
            name: supplier_name.name,
        },
        timezone,
    )
}

fn template_for(
    connection: &StorageConnection,
    tender: &TenderRow,
    supplier: TemplateSupplier,
    timezone: Option<Tz>,
) -> Result<QuoteTemplate, GenerateQuoteTemplateError> {
    let is_draft = tender.status == TenderStatus::Planning;

    let organisation_name = StoreRepository::new(connection)
        .query_one(StoreFilter::new().id(EqualFilter::equal_to(tender.store_id.clone())))?
        .map(|store| store.name_row.name)
        .unwrap_or_default();
    let lines = template_lines(connection, &tender.id, !is_draft)?;
    let currencies = CurrencyRepository::new(connection)
        .query_by_filter(CurrencyFilter::new().is_active(true))?
        .into_iter()
        .map(|currency| currency.currency_row.code)
        .collect();

    Ok(QuoteTemplate {
        is_draft,
        is_bid: tender.method == Some(TenderMethod::Rft),
        organisation_name,
        tender_id: tender.id.clone(),
        tender_number: tender.tender_number,
        tender_description: tender.description.clone().unwrap_or_default(),
        tender_supplier_id: supplier.tender_supplier_id,
        supplier_code: supplier.code,
        supplier_name: supplier.name,
        respond_by: tender
            .response_deadline_datetime
            .map(|deadline| respond_by(deadline, timezone))
            .unwrap_or_default(),
        incoterm: tender
            .incoterm
            .map(|incoterm| format!("{} ({})", incoterm_code(incoterm), incoterm_name(incoterm)))
            .unwrap_or_default(),
        incoterm_code: tender
            .incoterm
            .map(|incoterm| incoterm_code(incoterm).to_string()),
        lines,
        currencies,
    })
}

/// The tender's lines in line-number order, with their items and units read in one query each.
fn template_lines(
    connection: &StorageConnection,
    tender_id: &str,
    is_frozen: bool,
) -> Result<Vec<QuoteTemplateLine>, GenerateQuoteTemplateError> {
    let lines = TenderLineRepository::new(connection).query_by_filter(
        TenderLineFilter::new().tender_id(EqualFilter::equal_to(tender_id.to_string())),
    )?;
    let item_ids = lines.iter().map(|line| line.item_id.clone()).collect();
    let items: HashMap<String, ItemRow> = ItemRowRepository::new(connection)
        .find_many_by_id(&item_ids)?
        .into_iter()
        .map(|item| (item.id.clone(), item))
        .collect();
    // A confirmed line shows the unit it kept, so only Planning needs the items' units.
    let unit_ids: Vec<String> = if is_frozen {
        Vec::new()
    } else {
        items
            .values()
            .filter_map(|item| item.unit_id.clone())
            .collect()
    };
    let units: HashMap<String, String> = UnitRowRepository::new(connection)
        .find_many_by_id(&unit_ids)?
        .into_iter()
        .map(|unit| (unit.id, unit.name))
        .collect();
    lines
        .into_iter()
        .map(|line| {
            let item = items
                .get(&line.item_id)
                .ok_or_else(|| GenerateQuoteTemplateError::ItemNotFound(line.item_id.clone()))?;
            Ok(template_line(is_frozen, line, item, &units))
        })
        .collect()
}

/// From confirmation on, the line's item name, unit and specifications are the ones it kept at
/// confirmation, a blank one staying blank; in Planning they are the item's current name and
/// unit, with no specifications (spec/procurement/rules.md, "Freezing item details at
/// confirmation"). The item code is always the item's current one.
fn template_line(
    is_frozen: bool,
    line: TenderLineRow,
    item: &ItemRow,
    units: &HashMap<String, String>,
) -> QuoteTemplateLine {
    let (item_name, unit, specifications) = if is_frozen {
        (
            line.item_name.unwrap_or_default(),
            line.unit_name.unwrap_or_default(),
            line.product_specifications.unwrap_or_default(),
        )
    } else {
        let unit = item
            .unit_id
            .as_ref()
            .and_then(|unit_id| units.get(unit_id))
            .cloned()
            .unwrap_or_default();
        // The item record holds no product specifications yet (spec/procurement/data.md,
        // `item`), so a line shows none until confirmation keeps them.
        (item.name.clone(), unit, String::new())
    };
    QuoteTemplateLine {
        id: line.id,
        line_number: line.line_number,
        item_code: item.code.clone(),
        item_name,
        specifications,
        unit,
        pack_size: line.pack_size,
        number_of_packs: line.number_of_packs,
        total_quantity: line.total_quantity,
        supply_conditions: line.supply_conditions.unwrap_or_default(),
    }
}

fn incoterm_code(incoterm: Incoterm) -> &'static str {
    use Incoterm::*;
    match incoterm {
        Exw => "EXW",
        Fca => "FCA",
        Cpt => "CPT",
        Cip => "CIP",
        Dap => "DAP",
        Dpu => "DPU",
        Ddp => "DDP",
        Fas => "FAS",
        Fob => "FOB",
        Cfr => "CFR",
        Cif => "CIF",
    }
}

/// The Incoterms 2020 names.
fn incoterm_name(incoterm: Incoterm) -> &'static str {
    use Incoterm::*;
    match incoterm {
        Exw => "Ex Works",
        Fca => "Free Carrier",
        Cpt => "Carriage Paid To",
        Cip => "Carriage and Insurance Paid To",
        Dap => "Delivered at Place",
        Dpu => "Delivered at Place Unloaded",
        Ddp => "Delivered Duty Paid",
        Fas => "Free Alongside Ship",
        Fob => "Free on Board",
        Cfr => "Cost and Freight",
        Cif => "Cost, Insurance and Freight",
    }
}
