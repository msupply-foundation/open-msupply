use repository::{
    EqualFilter, InvoiceLine, InvoiceLineFilter, InvoiceLineRepository, InvoiceLineRow,
    InvoiceLineRowRepository, InvoiceRow, ItemRow, ItemRowRepository, RepositoryError,
    StocktakeLineFilter, StocktakeLineRepository, StorageConnection,
};

pub fn check_number_of_packs(number_of_packs_option: Option<f64>) -> bool {
    if let Some(number_of_packs) = number_of_packs_option {
        // Don't use <= 0.0 or else can't 0 out inbound shipment lines
        if number_of_packs < 0.0 {
            return false;
        }
    }
    true
}

pub fn check_price_is_not_negative(price_option: Option<f64>) -> bool {
    // Zero is valid, donated and free of charge stock has no price
    !matches!(price_option, Some(price) if price < 0.0)
}

pub fn check_active_item_exists(
    connection: &StorageConnection,
    id: &str,
) -> Result<Option<ItemRow>, RepositoryError> {
    ItemRowRepository::new(connection).find_active_by_id(id)
}

/// For a movement an inactive item's stock can still make.
pub fn check_item_exists_including_inactive(
    connection: &StorageConnection,
    id: &str,
) -> Result<Option<ItemRow>, RepositoryError> {
    ItemRowRepository::new(connection).find_one_by_id(id)
}

pub fn check_line_row_exists(
    connection: &StorageConnection,
    id: &str,
) -> Result<Option<InvoiceLineRow>, RepositoryError> {
    InvoiceLineRowRepository::new(connection).find_one_by_id(id)
}

pub fn check_line_exists(
    connection: &StorageConnection,
    id: &str,
) -> Result<Option<InvoiceLine>, RepositoryError> {
    Ok(InvoiceLineRepository::new(connection)
        .query_by_filter(InvoiceLineFilter::new().id(EqualFilter::equal_to(id.to_string())))?
        .pop())
}

pub fn check_line_belongs_to_invoice(line: &InvoiceLineRow, invoice: &InvoiceRow) -> bool {
    if line.invoice_id != invoice.id {
        return false;
    }
    true
}

/// Whether no stocktake counts the stock a stock-in line brought in. A stocktake line
/// that names the stock line holds on to it, so the line's stock can't be deleted.
pub fn check_line_not_associated_with_stocktake(
    connection: &StorageConnection,
    line: &InvoiceLineRow,
) -> Result<bool, RepositoryError> {
    let Some(stock_line_id) = &line.stock_line_id else {
        return Ok(true);
    };
    let count = StocktakeLineRepository::new(connection).count(
        Some(
            StocktakeLineFilter::new().stock_line_id(EqualFilter::equal_to(stock_line_id.clone())),
        ),
        None,
    )?;
    Ok(count == 0)
}

#[derive(Clone, Debug, PartialEq, Default)]
pub struct ReductionBelowZeroError {
    pub stock_line_id: String,
    pub line_id: String,
}
