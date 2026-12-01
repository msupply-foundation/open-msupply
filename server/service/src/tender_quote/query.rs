//! Reading a tender's quotes: an invited supplier's, a line's, or all of them, with what each
//! shows of its supplier, line and currency and how many documents it has. Seeing quotes needs
//! "view suppliers' quotes", which the API layer checks before it calls the service.

use std::collections::HashMap;

use repository::{
    CurrencyFilter, CurrencyRepository, EqualFilter, ItemRow, ItemRowRepository, NameRow,
    NameRowRepository, Pagination, RepositoryError, StorageConnection, TenderDocumentFilter,
    TenderDocumentRepository, TenderLineFilter, TenderLineRepository, TenderLineRow,
    TenderQuoteFilter, TenderQuoteRepository, TenderQuoteRow, TenderSupplierFilter,
    TenderSupplierRepository,
};

use crate::{
    service_provider::ServiceContext,
    tender::common::{TenderLookupError, find_store_tender},
    tender_document::tender_document_versions,
};

/// Which of the tender's quotes to read: every one, or those of an invited supplier, of a
/// line, or both.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct TenderQuotesFilter {
    pub tender_supplier_id: Option<String>,
    pub tender_line_id: Option<String>,
}

/// A quote with what it shows of its supplier, line and currency.
#[derive(Clone, Debug, PartialEq)]
pub struct TenderQuoteDetail {
    pub quote: TenderQuoteRow,
    pub supplier_name_id: String,
    pub supplier_name: String,
    pub supplier_code: String,
    pub line_number: i64,
    pub item_id: String,
    pub item_code: String,
    /// The item name kept at confirmation, or the item's own before then.
    pub item_name: String,
    pub currency_code: String,
    /// The quote's photos and attachments with a version not removed.
    pub document_count: u32,
}

#[derive(Debug, PartialEq)]
pub enum GetTenderQuotesError {
    TenderDoesNotExist,
    NotThisStoreTender,
    DatabaseError(RepositoryError),
}

/// The tender's quotes in line-number order, then supplier-name order.
pub fn get_tender_quotes(
    ctx: &ServiceContext,
    store_id: &str,
    tender_id: &str,
    filter: TenderQuotesFilter,
) -> Result<Vec<TenderQuoteDetail>, GetTenderQuotesError> {
    let connection = &ctx.connection;
    let tender = find_store_tender(connection, store_id, tender_id)?;

    let mut quote_filter =
        TenderQuoteFilter::new().tender_id(EqualFilter::equal_to(tender.id.clone()));
    if let Some(id) = filter.tender_supplier_id {
        quote_filter = quote_filter.tender_supplier_id(EqualFilter::equal_to(id));
    }
    if let Some(id) = filter.tender_line_id {
        quote_filter = quote_filter.tender_line_id(EqualFilter::equal_to(id));
    }
    let quotes = TenderQuoteRepository::new(connection).query(
        Pagination::all(),
        Some(quote_filter),
        None,
    )?;
    Ok(quote_details(connection, quotes)?)
}

/// Each quote with what it shows of its supplier, line and currency, in the quotes' order.
pub(crate) fn quote_details(
    connection: &StorageConnection,
    quotes: Vec<TenderQuoteRow>,
) -> Result<Vec<TenderQuoteDetail>, RepositoryError> {
    if quotes.is_empty() {
        return Ok(Vec::new());
    }
    let line_ids: Vec<String> = quotes
        .iter()
        .map(|quote| quote.tender_line_id.clone())
        .collect();
    let lines: HashMap<String, TenderLineRow> = TenderLineRepository::new(connection)
        .query_by_filter(TenderLineFilter::new().id(EqualFilter::equal_any(line_ids)))?
        .into_iter()
        .map(|line| (line.id.clone(), line))
        .collect();
    let item_ids = lines.values().map(|line| line.item_id.clone()).collect();
    let items: HashMap<String, ItemRow> = ItemRowRepository::new(connection)
        .find_many_by_id(&item_ids)?
        .into_iter()
        .map(|item| (item.id.clone(), item))
        .collect();
    let supplier_ids: Vec<String> = quotes
        .iter()
        .map(|quote| quote.tender_supplier_id.clone())
        .collect();
    let suppliers: HashMap<String, String> = TenderSupplierRepository::new(connection)
        .query_by_filter(TenderSupplierFilter::new().id(EqualFilter::equal_any(supplier_ids)))?
        .into_iter()
        .map(|supplier| (supplier.id, supplier.supplier_name_id))
        .collect();
    let name_ids: Vec<String> = suppliers.values().cloned().collect();
    let names: HashMap<String, NameRow> = NameRowRepository::new(connection)
        .find_many_by_id(&name_ids)?
        .into_iter()
        .map(|name| (name.id.clone(), name))
        .collect();
    let currencies: HashMap<String, String> = CurrencyRepository::new(connection)
        .query_by_filter(CurrencyFilter::new())?
        .into_iter()
        .map(|currency| (currency.currency_row.id, currency.currency_row.code))
        .collect();
    let document_counts = document_counts(
        connection,
        quotes.iter().map(|quote| quote.id.clone()).collect(),
    )?;

    Ok(quotes
        .into_iter()
        .map(|quote| {
            let line = lines.get(&quote.tender_line_id);
            let item = line.and_then(|line| items.get(&line.item_id));
            let supplier_name_id = suppliers
                .get(&quote.tender_supplier_id)
                .cloned()
                .unwrap_or_default();
            let name = names.get(&supplier_name_id);
            TenderQuoteDetail {
                supplier_name: name.map(|name| name.name.clone()).unwrap_or_default(),
                supplier_code: name.map(|name| name.code.clone()).unwrap_or_default(),
                supplier_name_id,
                line_number: line.map(|line| line.line_number).unwrap_or_default(),
                item_id: line.map(|line| line.item_id.clone()).unwrap_or_default(),
                item_code: item.map(|item| item.code.clone()).unwrap_or_default(),
                item_name: line
                    .and_then(|line| line.item_name.clone())
                    .or_else(|| item.map(|item| item.name.clone()))
                    .unwrap_or_default(),
                currency_code: currencies
                    .get(&quote.currency_id)
                    .cloned()
                    .unwrap_or_default(),
                document_count: document_counts.get(&quote.id).copied().unwrap_or_default(),
                quote,
            }
        })
        .collect())
}

/// How many documents each quote has with a version not removed.
pub(crate) fn document_counts(
    connection: &StorageConnection,
    quote_ids: Vec<String>,
) -> Result<HashMap<String, u32>, RepositoryError> {
    let documents = TenderDocumentRepository::new(connection).query_by_filter(
        TenderDocumentFilter::new().tender_quote_id(EqualFilter::equal_any(quote_ids)),
    )?;
    let shown: std::collections::HashSet<String> = tender_document_versions(
        connection,
        documents
            .iter()
            .map(|document| document.id.clone())
            .collect(),
    )?
    .into_iter()
    .map(|version| version.tender_document_id)
    .collect();
    let mut counts = HashMap::new();
    for document in documents {
        if let Some(quote_id) = document.tender_quote_id
            && shown.contains(&document.id)
        {
            *counts.entry(quote_id).or_default() += 1;
        }
    }
    Ok(counts)
}

impl From<RepositoryError> for GetTenderQuotesError {
    fn from(error: RepositoryError) -> Self {
        GetTenderQuotesError::DatabaseError(error)
    }
}

impl From<TenderLookupError> for GetTenderQuotesError {
    fn from(error: TenderLookupError) -> Self {
        match error {
            TenderLookupError::DoesNotExist => GetTenderQuotesError::TenderDoesNotExist,
            TenderLookupError::NotThisStore => GetTenderQuotesError::NotThisStoreTender,
            TenderLookupError::DatabaseError(error) => GetTenderQuotesError::DatabaseError(error),
        }
    }
}
