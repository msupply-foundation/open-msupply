//! Loading an invited supplier's quotes from the quote template they returned
//! (spec/procurement/sourcing/rules.md, "Loading quotes", "A quote's details" and "Changing a
//! supplier's quotes").
//!
//! The file is checked by [`prepare_tender_quotes_load`], which writes nothing: it is the dry
//! run, and it names the returned quote template document the file is kept under. The caller
//! stores the file under that document, then [`load_tender_quotes`] checks it again and keeps
//! the quotes, all in one transaction. The load is refused when the supplier's quotes have been
//! loaded since the check, so it never replaces quotes the user wasn't shown. The abilities are checked by the caller: loading needs
//! "create and edit tenders" and "view suppliers' quotes", and replacing also "change suppliers'
//! quotes".

use std::collections::{HashMap, HashSet};

use chrono::{NaiveDate, NaiveDateTime, Utc};
use repository::{
    ActivityLogType, CurrencyFilter, CurrencyRepository, CurrencyRow, EqualFilter, ItemRow,
    ItemRowRepository, NameRowRepository, RepositoryError, StorageConnection,
    TenderAdvertisingRoute, TenderLineFilter, TenderLineRepository, TenderQuoteEvaluationOutcome,
    TenderQuoteFilter, TenderQuoteRepository, TenderQuoteRow, TenderQuoteRowRepository, TenderRow,
    TenderRowRepository, TenderStatus, TenderSupplierRow, TenderSupplierRowRepository,
    TransactionError,
};
use serde::Serialize;
use util::uuid::uuid;

use crate::{
    activity_log::{activity_log_entry, activity_log_entry_with_diff},
    service_provider::ServiceContext,
    tender::{
        common::{TenderLookupError, find_store_tender},
        confirm::StatusLog,
    },
    tender_document::{
        RecordReturnedQuoteTemplateInput, StoredTenderDocumentFile, UploadTenderDocumentError,
        upload::{prepare_returned_quote_template, record_returned_quote_template},
    },
    tender_exchange_rate::{add_tender_exchange_rate_for_currency, seed_tender_exchange_rates},
    tender_quote::{
        delete_quotes::delete_quotes_with_documents,
        details::{Manufacturers, match_key},
        query::document_counts,
        quote_template::layout::GENERIC_SUPPLIER_ID,
    },
};

mod read;
mod rows;

#[cfg(test)]
mod test;

use read::{QuoteSheet, ReadQuoteSheetError, read_quote_sheet};
use rows::{LineForQuotes, RowChecks, check_rows};
pub use rows::{QuoteFromFile, QuoteRowProblem, RefusedQuoteRow};

/// A returned quote template for one invited supplier.
#[derive(Clone, Debug, PartialEq)]
pub struct TenderQuotesFile {
    pub tender_supplier_id: String,
    pub file_name: String,
    /// The file: the Excel workbook, or a CSV saved from it.
    pub bytes: Vec<u8>,
}

/// What loading the file keeps, and each filled-in row it leaves out.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TenderQuotesFileCheck {
    pub file_name: String,
    /// The rows that load, in the file's order.
    pub quotes: Vec<QuoteFromFile>,
    pub refused_rows: Vec<RefusedQuoteRow>,
    /// Each manufacturer the loading rows name that matches none of open mSupply's, in the order
    /// the file first gives it: those quotes load with no manufacturer linked.
    pub new_manufacturers: Vec<String>,
    /// Each manufacturer the loading rows name that matches more than one of open mSupply's, in
    /// the order the file first gives it: those quotes load with no manufacturer linked either.
    pub ambiguous_manufacturers: Vec<String>,
    /// The supplier's quotes the load replaces: none on its first load.
    pub replaced_quote_count: usize,
    /// When the supplier's quotes were last loaded, as the check found it: none when they never
    /// have been. Sent back with the load as
    /// [`LoadTenderQuotesInput::checked_quotes_loaded_datetime`].
    pub quotes_loaded_datetime: Option<NaiveDateTime>,
}

/// The dry run, with the returned quote template document the file is kept under.
#[derive(Clone, Debug, PartialEq)]
pub struct PreparedTenderQuotesLoad {
    pub check: TenderQuotesFileCheck,
    /// Store the file under [`crate::tender_document::TENDER_DOCUMENT_TABLE_NAME`] and this id.
    pub document_id: String,
}

#[derive(Clone, Debug, PartialEq)]
pub struct LoadTenderQuotesInput {
    pub file: TenderQuotesFile,
    /// Why the supplier's quotes are replaced; needed when it has quotes.
    pub reason: Option<String>,
    /// [`TenderQuotesFileCheck::quotes_loaded_datetime`] from the check the user saw: the load
    /// is refused when the supplier's quotes have been loaded since.
    pub checked_quotes_loaded_datetime: Option<NaiveDateTime>,
    /// From [`PreparedTenderQuotesLoad::document_id`].
    pub document_id: String,
    /// The stored file.
    pub stored_file: StoredTenderDocumentFile,
}

/// The loaded quotes.
#[derive(Clone, Debug, PartialEq)]
pub struct LoadedTenderQuotes {
    pub check: TenderQuotesFileCheck,
    pub quote_ids: Vec<String>,
    pub tender: TenderRow,
}

#[derive(Debug, PartialEq)]
pub enum LoadTenderQuotesError {
    TenderSupplierDoesNotExist,
    /// Quotes are loaded from Advertised on.
    TenderNotAdvertised,
    /// While the tender is Advertised, quotes are loaded only once its response deadline has
    /// passed, so no supplier's quotes are seen before the others are in.
    ResponseDeadlineNotPassed,
    TenderIsFinalised,
    FileNameRequired,
    /// Neither an Excel workbook nor a CSV.
    FileUnreadable(String),
    NotAQuoteTemplate,
    TemplateOfAnotherTender,
    TemplateOfAnotherSupplier,
    /// The template's headings or identifiers have moved, so its values can't be read as the
    /// details their columns hold.
    TemplateLayoutChanged,
    /// The file has no row that can be loaded: each filled-in row it has is refused.
    NoLoadableRows(Vec<RefusedQuoteRow>),
    /// Replacing is refused while any of the supplier's quotes has been evaluated.
    QuotesAlreadyEvaluated,
    /// Quotes downloaded from Health Supply Hub are never replaced by a quote template.
    QuotesDownloadedFromHsh,
    /// A tender advertised through Health Supply Hub gets its quotes from HSH, never from a quote
    /// template, so a supplier can't end up with both.
    TenderAdvertisedThroughHsh,
    /// Replacing the supplier's quotes needs a reason.
    ReplaceReasonRequired,
    /// The supplier's quotes were loaded after the file was checked, so the check no longer
    /// says what the load replaces.
    QuotesChangedSinceCheck,
    /// The returned quote template couldn't be kept.
    ReturnedQuoteTemplate(UploadTenderDocumentError),
    DatabaseError(RepositoryError),
}

/// Checks the file for the invited supplier and finds the returned quote template document it
/// is kept under. Nothing is written.
pub fn prepare_tender_quotes_load(
    ctx: &ServiceContext,
    store_id: &str,
    file: &TenderQuotesFile,
) -> Result<PreparedTenderQuotesLoad, LoadTenderQuotesError> {
    let connection = &ctx.connection;
    let supplier = invited_supplier(connection, store_id, &file.tender_supplier_id)?;
    let tender = find_store_tender(connection, store_id, &supplier.tender_id)?;
    let (check, _) = check_file(connection, &tender, &supplier, file)?;
    let target = prepare_returned_quote_template(ctx, store_id, &supplier.id, &file.file_name)
        .map_err(LoadTenderQuotesError::ReturnedQuoteTemplate)?;
    Ok(PreparedTenderQuotesLoad {
        check,
        document_id: target.document_id,
    })
}

/// Keeps every row of the file that can be loaded as the supplier's quotes, not evaluated,
/// replacing any it has. The first load on an advertised tender moves it to Responses Received.
/// The invited supplier gets `today` as its date responded if it has none, where its dates keep
/// their rules, and records the file's name and when it was loaded; the file is kept as the
/// next version of its returned quote template.
pub fn load_tender_quotes(
    ctx: &ServiceContext,
    store_id: &str,
    input: LoadTenderQuotesInput,
    today: NaiveDate,
) -> Result<LoadedTenderQuotes, LoadTenderQuotesError> {
    ctx.connection
        .transaction_sync(|connection| {
            let tender_id =
                invited_supplier(connection, store_id, &input.file.tender_supplier_id)?.tender_id;
            // Locked until the transaction ends, so two loads on one tender run one after the
            // other: only the first makes the move to Responses Received, and the second sees
            // the quotes the first kept.
            let tender = TenderRowRepository::new(connection)
                .find_one_by_id_for_update(store_id, &tender_id)?
                .ok_or(LoadTenderQuotesError::TenderSupplierDoesNotExist)?;
            // Read under the lock, so a load that finished while this one waited is seen.
            let supplier = invited_supplier(connection, store_id, &input.file.tender_supplier_id)?;
            // Before anything is written or the file is recorded as the next version of the
            // supplier's returned quote template.
            if supplier.quotes_loaded_datetime != input.checked_quotes_loaded_datetime {
                return Err(LoadTenderQuotesError::QuotesChangedSinceCheck);
            }
            let (check, existing) = check_file(connection, &tender, &supplier, &input.file)?;

            let reason = input
                .reason
                .clone()
                .filter(|reason| !reason.trim().is_empty());
            if !existing.is_empty() && reason.is_none() {
                return Err(LoadTenderQuotesError::ReplaceReasonRequired);
            }
            let now = Utc::now().naive_utc();
            let supplier_name = NameRowRepository::new(connection)
                .find_one_by_id(&supplier.supplier_name_id)?
                .map(|name| name.name)
                .unwrap_or_default();

            let replaced = replaced_quotes_log(connection, &tender.id, &existing)?;
            let existing_ids: Vec<String> = existing.iter().map(|quote| quote.id.clone()).collect();
            delete_quotes_with_documents(connection, &existing_ids)?;

            let quote_repository = TenderQuoteRowRepository::new(connection);
            let mut quote_ids = Vec::new();
            for quote in &check.quotes {
                let row = new_quote(&supplier.id, quote);
                quote_repository.upsert_one(&row)?;
                quote_ids.push(row.id);
            }

            if tender.status == TenderStatus::Advertised {
                move_to_responses_received(ctx, connection, &tender, now)?;
            }
            // After the status move, which a currency's rate must not overwrite: adding a rate
            // re-reads the tender to clear its rates' confirmation.
            let currency_ids: HashSet<&str> = check
                .quotes
                .iter()
                .map(|quote| quote.currency_id.as_str())
                .collect();
            for currency_id in currency_ids {
                add_tender_exchange_rate_for_currency(
                    connection,
                    store_id,
                    &tender.id,
                    currency_id,
                )?;
            }

            TenderSupplierRowRepository::new(connection).upsert_one(&TenderSupplierRow {
                date_responded: supplier
                    .date_responded
                    .or_else(|| date_responded_keeps_rules(&supplier, today).then_some(today)),
                quotes_file_name: Some(input.file.file_name.clone()),
                quotes_loaded_datetime: Some(now),
                ..supplier.clone()
            })?;

            record_returned_quote_template(
                ctx,
                store_id,
                RecordReturnedQuoteTemplateInput {
                    tender_supplier_id: supplier.id.clone(),
                    file_name: input.file.file_name.clone(),
                    document_id: input.document_id.clone(),
                    file: input.stored_file.clone(),
                },
            )
            .map_err(LoadTenderQuotesError::ReturnedQuoteTemplate)?;

            match reason.filter(|_| !existing.is_empty()) {
                Some(reason) => activity_log_entry(
                    ctx,
                    ActivityLogType::TenderQuotesReplaced,
                    Some(tender.id.clone()),
                    Some(to_json(&ReplacedQuotesLog { quotes: replaced })),
                    Some(to_json(&QuotesReplacedLog {
                        supplier: &supplier_name,
                        file_name: &input.file.file_name,
                        quote_count: quote_ids.len(),
                        reason: &reason,
                    })),
                )?,
                None => activity_log_entry(
                    ctx,
                    ActivityLogType::TenderQuotesLoaded,
                    Some(tender.id.clone()),
                    None,
                    Some(to_json(&QuotesLoadedLog {
                        supplier: &supplier_name,
                        file_name: &input.file.file_name,
                        quote_count: quote_ids.len(),
                    })),
                )?,
            }

            let tender = TenderRowRepository::new(connection)
                // Any store's read: the tender checked above, read back after the load
                .find_one_by_id_any_store(&tender.id)?
                .ok_or(LoadTenderQuotesError::TenderSupplierDoesNotExist)?;
            Ok(LoadedTenderQuotes {
                check,
                quote_ids,
                tender,
            })
        })
        .map_err(|error: TransactionError<LoadTenderQuotesError>| error.to_inner_error())
}

fn invited_supplier(
    connection: &StorageConnection,
    store_id: &str,
    tender_supplier_id: &str,
) -> Result<TenderSupplierRow, LoadTenderQuotesError> {
    TenderSupplierRowRepository::new(connection)
        .find_one_by_id(store_id, tender_supplier_id)?
        .ok_or(LoadTenderQuotesError::TenderSupplierDoesNotExist)
}

/// What loading the file would keep, and the supplier's quotes it replaces, when the file can
/// be loaded at the tender's status.
fn check_file(
    connection: &StorageConnection,
    tender: &TenderRow,
    supplier: &TenderSupplierRow,
    file: &TenderQuotesFile,
) -> Result<(TenderQuotesFileCheck, Vec<TenderQuoteRow>), LoadTenderQuotesError> {
    if tender.advertising_route == Some(TenderAdvertisingRoute::Hsh) {
        return Err(LoadTenderQuotesError::TenderAdvertisedThroughHsh);
    }
    match tender.status {
        TenderStatus::Planning | TenderStatus::Confirmed => {
            return Err(LoadTenderQuotesError::TenderNotAdvertised);
        }
        TenderStatus::Finalised => return Err(LoadTenderQuotesError::TenderIsFinalised),
        TenderStatus::Advertised => {
            if tender
                .response_deadline_datetime
                .is_some_and(|deadline| deadline > Utc::now().naive_utc())
            {
                return Err(LoadTenderQuotesError::ResponseDeadlineNotPassed);
            }
        }
        TenderStatus::ResponsesReceived
        | TenderStatus::Evaluation
        | TenderStatus::NegotiationAndAward => {}
    }
    if file.file_name.trim().is_empty() {
        return Err(LoadTenderQuotesError::FileNameRequired);
    }

    let sheet = read_quote_sheet(&file.bytes)?;
    check_identifiers(&sheet, tender, supplier)?;
    if !sheet.has_template_headings() {
        return Err(LoadTenderQuotesError::TemplateLayoutChanged);
    }

    let lines = tender_lines(connection, &tender.id)?;
    let currencies = currencies_by_code(connection)?;
    let manufacturers = Manufacturers::load(connection, &tender.store_id)?;
    let (quotes, refused_rows) = check_rows(
        &sheet,
        &RowChecks {
            lines: &lines,
            currencies: &currencies,
            manufacturers: &manufacturers,
        },
    );
    if quotes.is_empty() {
        return Err(LoadTenderQuotesError::NoLoadableRows(refused_rows));
    }

    let existing = TenderQuoteRepository::new(connection).query_by_filter(
        TenderQuoteFilter::new().tender_supplier_id(EqualFilter::equal_to(supplier.id.clone())),
    )?;
    if existing
        .iter()
        .any(|quote| quote.hsh_quote_line_id.is_some())
    {
        return Err(LoadTenderQuotesError::QuotesDownloadedFromHsh);
    }
    let evaluated = existing
        .iter()
        .any(|quote| quote.evaluation_outcome != TenderQuoteEvaluationOutcome::NotEvaluated);
    if evaluated {
        return Err(LoadTenderQuotesError::QuotesAlreadyEvaluated);
    }

    Ok((
        TenderQuotesFileCheck {
            file_name: file.file_name.clone(),
            new_manufacturers: unlinked_manufacturers(&quotes, |name| {
                !manufacturers.has_several(name)
            }),
            ambiguous_manufacturers: unlinked_manufacturers(&quotes, |name| {
                manufacturers.has_several(name)
            }),
            quotes,
            refused_rows,
            replaced_quote_count: existing.len(),
            quotes_loaded_datetime: supplier.quotes_loaded_datetime,
        },
        existing,
    ))
}

/// The manufacturers the quotes name with no link that `include` keeps, each once, ignoring
/// capitals and extra spaces as linking does, in the order the file first gives them.
fn unlinked_manufacturers(quotes: &[QuoteFromFile], include: impl Fn(&str) -> bool) -> Vec<String> {
    let mut seen = HashSet::new();
    quotes
        .iter()
        .filter(|quote| quote.manufacturer_id.is_none() && include(&quote.manufacturer))
        .filter(|quote| seen.insert(match_key(&quote.manufacturer)))
        .map(|quote| quote.manufacturer.clone())
        .collect()
}

/// The template names the tender and the invited supplier it was produced for.
fn check_identifiers(
    sheet: &QuoteSheet,
    tender: &TenderRow,
    supplier: &TenderSupplierRow,
) -> Result<(), LoadTenderQuotesError> {
    if sheet.tender_id() != Some(tender.id.as_str()) {
        return Err(LoadTenderQuotesError::TemplateOfAnotherTender);
    }
    // The generic template is for whichever invited supplier it is uploaded on.
    let for_supplier = sheet.tender_supplier_id();
    if for_supplier != Some(supplier.id.as_str()) && for_supplier != Some(GENERIC_SUPPLIER_ID) {
        return Err(LoadTenderQuotesError::TemplateOfAnotherSupplier);
    }
    Ok(())
}

/// The tender's lines by id, each with its item code and the item name it shows: the one kept
/// at confirmation, or the item's own before then.
fn tender_lines(
    connection: &StorageConnection,
    tender_id: &str,
) -> Result<HashMap<String, LineForQuotes>, RepositoryError> {
    let lines = TenderLineRepository::new(connection).query_by_filter(
        TenderLineFilter::new().tender_id(EqualFilter::equal_to(tender_id.to_string())),
    )?;
    let item_ids = lines.iter().map(|line| line.item_id.clone()).collect();
    let items: HashMap<String, ItemRow> = ItemRowRepository::new(connection)
        .find_many_by_id(&item_ids)?
        .into_iter()
        .map(|item| (item.id.clone(), item))
        .collect();
    Ok(lines
        .into_iter()
        .map(|line| {
            let item = items.get(&line.item_id);
            let for_quotes = LineForQuotes {
                id: line.id.clone(),
                line_number: line.line_number,
                item_code: item.map(|item| item.code.clone()).unwrap_or_default(),
                item_name: line
                    .item_name
                    .clone()
                    .or_else(|| item.map(|item| item.name.clone()))
                    .unwrap_or_default(),
            };
            (line.id, for_quotes)
        })
        .collect())
}

/// Every one of open mSupply's currencies, active or not, by upper-case code.
pub(crate) fn currencies_by_code(
    connection: &StorageConnection,
) -> Result<HashMap<String, CurrencyRow>, RepositoryError> {
    Ok(CurrencyRepository::new(connection)
        .query_by_filter(CurrencyFilter::new())?
        .into_iter()
        .map(|currency| {
            let row = currency.currency_row;
            (row.code.to_uppercase(), row)
        })
        .collect())
}

fn new_quote(tender_supplier_id: &str, quote: &QuoteFromFile) -> TenderQuoteRow {
    TenderQuoteRow {
        id: uuid(),
        tender_supplier_id: tender_supplier_id.to_string(),
        tender_line_id: quote.tender_line_id.clone(),
        evaluation_outcome: TenderQuoteEvaluationOutcome::NotEvaluated,
        is_preferred: false,
        rank: None,
        change_reason: None,
        supplier_reference: quote.supplier_reference.clone(),
        offered_number_of_packs: quote.offered_number_of_packs,
        offered_pack_size: quote.offered_pack_size,
        price_per_pack: quote.price_per_pack,
        currency_id: quote.currency_id.clone(),
        shelf_life: quote.shelf_life.clone(),
        manufacturer: quote.manufacturer.clone(),
        manufacturer_id: quote.manufacturer_id.clone(),
        delivery_time: quote.delivery_time.clone(),
        delivery_method: quote.delivery_method.clone(),
        supplier_comment: quote.supplier_comment.clone(),
        price_adjustment_percent: 0.0,
        evaluator_comment: None,
        hsh_quote_line_id: None,
    }
}

/// Moves the advertised tender to Responses Received, logged as every status move is, and gives
/// it its exchange rates.
pub(crate) fn move_to_responses_received(
    ctx: &ServiceContext,
    connection: &StorageConnection,
    tender: &TenderRow,
    now: NaiveDateTime,
) -> Result<(), RepositoryError> {
    let moved = TenderRow {
        status: TenderStatus::ResponsesReceived,
        responses_received_datetime: Some(now),
        ..tender.clone()
    };
    TenderRowRepository::new(connection).upsert_one(&moved)?;
    activity_log_entry_with_diff(
        ctx,
        ActivityLogType::TenderResponsesReceived,
        Some(moved.id.clone()),
        Some(&StatusLog::from(tender)),
        &StatusLog::from(&moved),
    )?;
    seed_tender_exchange_rates(connection, &tender.id)?;
    Ok(())
}

/// Whether `today` as the supplier's date responded keeps its response details valid: the date
/// responded can't be earlier than the date sent, and the valid-until date must be later than
/// it (spec/procurement/sourcing/rules.md, "Supplier response details").
pub(crate) fn date_responded_keeps_rules(supplier: &TenderSupplierRow, today: NaiveDate) -> bool {
    supplier.date_sent.is_none_or(|sent| sent <= today)
        && supplier
            .valid_until_date
            .is_none_or(|valid_until| valid_until > today)
}

/// The new values of a "supplier's quotes loaded" entry.
#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
struct QuotesLoadedLog<'a> {
    supplier: &'a str,
    file_name: &'a str,
    quote_count: usize,
}

/// The new values of a "supplier's quotes replaced" entry.
#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
struct QuotesReplacedLog<'a> {
    supplier: &'a str,
    file_name: &'a str,
    quote_count: usize,
    reason: &'a str,
}

/// The old values of a "supplier's quotes replaced" entry: every detail of each replaced quote.
#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
struct ReplacedQuotesLog {
    quotes: Vec<ReplacedQuoteLog>,
}

#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
struct ReplacedQuoteLog {
    id: String,
    line_number: Option<i64>,
    item_code: String,
    item_name: String,
    evaluation_outcome: String,
    is_preferred: bool,
    rank: Option<i32>,
    supplier_reference: Option<String>,
    offered_number_of_packs: f64,
    offered_pack_size: f64,
    price_per_pack: f64,
    currency_code: String,
    shelf_life: String,
    manufacturer: String,
    delivery_time: String,
    delivery_method: String,
    supplier_comment: Option<String>,
    price_adjustment_percent: f64,
    evaluator_comment: Option<String>,
    /// As the quote showed it: its documents with a version not removed.
    document_count: u32,
}

fn replaced_quotes_log(
    connection: &StorageConnection,
    tender_id: &str,
    quotes: &[TenderQuoteRow],
) -> Result<Vec<ReplacedQuoteLog>, RepositoryError> {
    if quotes.is_empty() {
        return Ok(Vec::new());
    }
    let lines = tender_lines(connection, tender_id)?;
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
        .iter()
        .map(|quote| {
            let line = lines.get(&quote.tender_line_id);
            ReplacedQuoteLog {
                id: quote.id.clone(),
                line_number: line.map(|line| line.line_number),
                item_code: line.map(|line| line.item_code.clone()).unwrap_or_default(),
                item_name: line.map(|line| line.item_name.clone()).unwrap_or_default(),
                evaluation_outcome: quote.evaluation_outcome.as_ref().to_string(),
                is_preferred: quote.is_preferred,
                rank: quote.rank,
                supplier_reference: quote.supplier_reference.clone(),
                offered_number_of_packs: quote.offered_number_of_packs,
                offered_pack_size: quote.offered_pack_size,
                price_per_pack: quote.price_per_pack,
                currency_code: currencies
                    .get(&quote.currency_id)
                    .cloned()
                    .unwrap_or_else(|| quote.currency_id.clone()),
                shelf_life: quote.shelf_life.clone(),
                manufacturer: quote.manufacturer.clone(),
                delivery_time: quote.delivery_time.clone(),
                delivery_method: quote.delivery_method.clone(),
                supplier_comment: quote.supplier_comment.clone(),
                price_adjustment_percent: quote.price_adjustment_percent,
                evaluator_comment: quote.evaluator_comment.clone(),
                document_count: document_counts.get(&quote.id).copied().unwrap_or_default(),
            }
        })
        .collect())
}

fn to_json(value: &impl Serialize) -> String {
    serde_json::to_string(value).unwrap_or_default()
}

impl From<RepositoryError> for LoadTenderQuotesError {
    fn from(error: RepositoryError) -> Self {
        LoadTenderQuotesError::DatabaseError(error)
    }
}

impl From<TenderLookupError> for LoadTenderQuotesError {
    fn from(error: TenderLookupError) -> Self {
        match error {
            // The invited supplier's tender is always there: the supplier row refers to it.
            TenderLookupError::DoesNotExist => LoadTenderQuotesError::TenderSupplierDoesNotExist,
            TenderLookupError::DatabaseError(error) => error.into(),
        }
    }
}

impl From<ReadQuoteSheetError> for LoadTenderQuotesError {
    fn from(error: ReadQuoteSheetError) -> Self {
        match error {
            ReadQuoteSheetError::Unreadable(reason) => {
                LoadTenderQuotesError::FileUnreadable(reason)
            }
            ReadQuoteSheetError::NotAQuoteTemplate => LoadTenderQuotesError::NotAQuoteTemplate,
            ReadQuoteSheetError::LayoutChanged => LoadTenderQuotesError::TemplateLayoutChanged,
        }
    }
}
