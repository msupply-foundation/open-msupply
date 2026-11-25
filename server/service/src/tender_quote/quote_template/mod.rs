//! An invited supplier's quote template: the tender's lines as an Excel workbook the supplier
//! fills in and returns (spec/procurement/sourcing/rules.md, "The quote template").

use std::collections::HashMap;

use repository::{
    CurrencyFilter, CurrencyRepository, EqualFilter, Incoterm, ItemRow, ItemRowRepository,
    NameFilter, NameRepository, NameRowRepository, RepositoryError, StorageConnection,
    TenderLineFilter, TenderLineRepository, TenderLineRow, TenderStatus, TenderSupplierFilter,
    TenderSupplierRepository, UnitRowRepository,
};

use crate::{
    service_provider::ServiceContext,
    tender::common::{TenderLookupError, find_store_tender},
};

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
    pub tender_id: String,
    pub tender_number: i64,
    /// The tender's description, or "Tender _number_" when it has none.
    pub tender_name: String,
    pub tender_supplier_id: String,
    pub supplier_code: String,
    pub supplier_name: String,
    /// The Incoterm's code and name.
    pub incoterm: Option<(&'static str, &'static str)>,
    pub lines: Vec<QuoteTemplateLine>,
    /// The codes of open mSupply's currencies.
    pub currencies: Vec<String>,
    /// Open mSupply's manufacturers, by name.
    pub manufacturers: Vec<QuoteTemplateManufacturer>,
}

/// A manufacturer the template's Manufacturer column offers.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct QuoteTemplateManufacturer {
    pub id: String,
    pub code: String,
    pub name: String,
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

/// The invited supplier's quote template, at any of the tender's statuses.
pub fn generate_quote_template(
    ctx: &ServiceContext,
    store_id: &str,
    tender_supplier_id: &str,
) -> Result<QuoteTemplateFile, GenerateQuoteTemplateError> {
    let template = quote_template(&ctx.connection, store_id, tender_supplier_id)?;
    let bytes = workbook::write(&template).map_err(GenerateQuoteTemplateError::WorkbookError)?;
    Ok(QuoteTemplateFile {
        file_name: file_name(&template),
        bytes,
    })
}

/// "_tender number_-_supplier code_ quote template.xlsx", with " DRAFT" before ".xlsx" while the
/// tender is in Planning (spec/procurement/sourcing/ui-surface.md, SR6).
fn file_name(template: &QuoteTemplate) -> String {
    let draft = if template.is_draft { " DRAFT" } else { "" };
    format!(
        "{}-{} quote template{draft}.xlsx",
        template.tender_number, template.supplier_code
    )
}

fn quote_template(
    connection: &StorageConnection,
    store_id: &str,
    tender_supplier_id: &str,
) -> Result<QuoteTemplate, GenerateQuoteTemplateError> {
    let supplier = TenderSupplierRepository::new(connection)
        .query_one(
            TenderSupplierFilter::new().id(EqualFilter::equal_to(tender_supplier_id.to_string())),
        )?
        .ok_or(GenerateQuoteTemplateError::TenderSupplierDoesNotExist)?;
    let tender = find_store_tender(connection, store_id, &supplier.tender_id)?;
    let is_draft = tender.status == TenderStatus::Planning;

    let supplier_name = NameRowRepository::new(connection)
        .find_one_by_id(&supplier.supplier_name_id)?
        .ok_or_else(|| {
            GenerateQuoteTemplateError::SupplierNameNotFound(supplier.supplier_name_id.clone())
        })?;
    let lines = template_lines(connection, &tender.id, !is_draft)?;
    let currencies = CurrencyRepository::new(connection)
        .query_by_filter(CurrencyFilter::new().is_active(true))?
        .into_iter()
        .map(|currency| currency.currency_row.code)
        .collect();
    let mut manufacturers: Vec<QuoteTemplateManufacturer> = NameRepository::new(connection)
        .query_by_filter(
            &tender.store_id,
            NameFilter {
                is_manufacturer: Some(true),
                ..Default::default()
            },
        )?
        .into_iter()
        .map(|name| QuoteTemplateManufacturer {
            id: name.name_row.id,
            code: name.name_row.code,
            name: name.name_row.name,
        })
        .collect();
    manufacturers.sort_by_key(|manufacturer| manufacturer.name.to_lowercase());

    let tender_name = tender
        .description
        .clone()
        .filter(|description| !description.trim().is_empty())
        .unwrap_or_else(|| format!("Tender {}", tender.tender_number));
    Ok(QuoteTemplate {
        is_draft,
        tender_id: tender.id.clone(),
        tender_number: tender.tender_number,
        tender_name,
        tender_supplier_id: supplier.id,
        supplier_code: supplier_name.code,
        supplier_name: supplier_name.name,
        incoterm: tender
            .incoterm
            .map(|incoterm| (incoterm_code(incoterm), incoterm_name(incoterm))),
        lines,
        currencies,
        manufacturers,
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
