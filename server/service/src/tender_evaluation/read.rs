//! A tender's lines and quotes as evaluation reads them: each quote with its supplier,
//! currency, figures and lowest mark, and each line with its counts and preferred-quote state
//! (spec/procurement/evaluation/rules.md, "Comparing quotes" and "The list of tender lines").
//!
//! The figures are worked out here from the stored values rather than in SQL: they need the
//! quote, the tender's rates and the home currency, and a tender has at most a few hundred
//! quotes, so sorting and filtering by them in memory costs less than a query joining the
//! three tables.

use std::collections::{HashMap, HashSet};

use repository::{
    CurrencyFilter, CurrencyRepository, EqualFilter, NameRowRepository, RepositoryError,
    StorageConnection, TenderExchangeRateFilter, TenderExchangeRateRepository, TenderLineFilter,
    TenderLineRepository, TenderLineRow, TenderQuoteEvaluationOutcome, TenderQuoteFilter,
    TenderQuoteRepository, TenderQuoteRow, TenderRow, TenderSupplierFilter,
    TenderSupplierRepository,
};

use chrono::NaiveDate;

use super::{
    figures::{
        ComparedQuote, QuoteFigures, SupplierNameKey, costs_equal, lowest_quote_ids, quote_figures,
        store_currency_rate, supplier_name_order,
    },
    shelf_life::{offered_shelf_life_months, required_shelf_life_months},
};
use crate::{
    service_provider::ServiceContext,
    tender::common::{TenderLookupError, find_store_tender},
    tender_document::query::get_tender_documents,
};

/// A quote with what evaluation shows beside it.
#[derive(Clone, Debug, PartialEq)]
pub struct EvaluationQuote {
    pub quote: TenderQuoteRow,
    pub supplier_name_id: String,
    pub supplier_name: String,
    pub currency_code: String,
    pub figures: QuoteFigures,
    /// Whether it is one of its line's lowest quotes.
    pub is_lowest: bool,
    /// The quote's own documents: its photos and attachments for this line.
    pub documents_count: u32,
    /// The supplier's documents, for the whole quote.
    pub supplier_documents_count: u32,
    /// The quote's shelf life in whole months, read from its shelf life or expiry; negative
    /// once an expiry date has passed. `None` when it can't be read.
    pub shelf_life_months: Option<i32>,
}

impl EvaluationQuote {
    pub fn supplier_name_key(&self) -> SupplierNameKey<'_> {
        SupplierNameKey {
            supplier_name: &self.supplier_name,
            supplier_name_id: &self.supplier_name_id,
            manufacturer: &self.quote.manufacturer,
            quote_id: &self.quote.id,
        }
    }

    pub fn is_evaluated(&self) -> bool {
        self.quote.evaluation_outcome != TenderQuoteEvaluationOutcome::NotEvaluated
    }
}

impl ComparedQuote for EvaluationQuote {
    fn quote_id(&self) -> &str {
        &self.quote.id
    }

    fn evaluation_outcome(&self) -> TenderQuoteEvaluationOutcome {
        self.quote.evaluation_outcome
    }

    fn compared_unit_cost(&self) -> Option<f64> {
        self.figures.compared_unit_cost
    }
}

/// What a line's preferred quote reads in the list of lines.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PreferredQuoteState {
    /// The line has a preferred quote: the list shows its supplier.
    Preferred,
    NoQuotesReceived,
    /// The line has quotes, at least one acceptable or disqualified, and none preferred.
    NoPreferredQuote,
    /// The line has quotes and none is acceptable or disqualified.
    NotEvaluated,
}

/// A tender line with its quotes, in supplier-name order, and its counts.
#[derive(Clone, Debug, PartialEq)]
pub struct EvaluationLine {
    pub line: TenderLineRow,
    pub quotes: Vec<EvaluationQuote>,
    pub supplier_count: u32,
    /// Quotes acceptable or disqualified.
    pub evaluated_count: u32,
    pub acceptable_count: u32,
    pub disqualified_count: u32,
    pub preferred_quote_state: PreferredQuoteState,
    /// The line's preferred quote has a quote beside it, not disqualified, with a lower
    /// compared unit cost. A quote that can't be costed is compared with nothing.
    pub preferred_is_not_cheapest: bool,
    /// The shelf life the line's supply conditions ask for, in whole months. `None` when they
    /// name none that can be read.
    pub required_shelf_life_months: Option<i32>,
}

impl EvaluationLine {
    pub fn quote_count(&self) -> u32 {
        self.quotes.len() as u32
    }

    pub fn has_quotes(&self) -> bool {
        !self.quotes.is_empty()
    }

    /// Every one of its quotes is acceptable or disqualified. A line with no quotes isn't
    /// evaluated: there is nothing to evaluate.
    pub fn is_evaluated(&self) -> bool {
        self.has_quotes() && self.evaluated_count == self.quote_count()
    }

    pub fn preferred_quote(&self) -> Option<&EvaluationQuote> {
        self.quotes.iter().find(|quote| quote.quote.is_preferred)
    }

    /// The evaluators are done with the line: it has a preferred quote, or every quote is
    /// disqualified, so there is none to prefer. A line with no quotes isn't reviewed.
    pub fn is_reviewed(&self) -> bool {
        self.has_quotes()
            && (self.preferred_quote().is_some() || self.disqualified_count == self.quote_count())
    }

    fn new(line: TenderLineRow, mut quotes: Vec<EvaluationQuote>) -> EvaluationLine {
        quotes.sort_by(|a, b| supplier_name_order(&a.supplier_name_key(), &b.supplier_name_key()));
        let lowest: HashSet<String> = lowest_quote_ids(&quotes).into_iter().collect();
        for quote in quotes.iter_mut() {
            quote.is_lowest = lowest.contains(&quote.quote.id);
        }

        let with_outcome = |outcome: TenderQuoteEvaluationOutcome| {
            quotes
                .iter()
                .filter(|quote| quote.quote.evaluation_outcome == outcome)
                .count() as u32
        };
        let acceptable_count = with_outcome(TenderQuoteEvaluationOutcome::Acceptable);
        let disqualified_count = with_outcome(TenderQuoteEvaluationOutcome::Disqualified);
        let evaluated_count = acceptable_count + disqualified_count;
        let supplier_count = quotes
            .iter()
            .map(|quote| quote.quote.tender_supplier_id.as_str())
            .collect::<HashSet<_>>()
            .len() as u32;

        let preferred = quotes.iter().find(|quote| quote.quote.is_preferred);
        let preferred_quote_state = match (quotes.is_empty(), preferred, evaluated_count) {
            (true, _, _) => PreferredQuoteState::NoQuotesReceived,
            (false, Some(_), _) => PreferredQuoteState::Preferred,
            (false, None, 0) => PreferredQuoteState::NotEvaluated,
            (false, None, _) => PreferredQuoteState::NoPreferredQuote,
        };
        let preferred_is_not_cheapest = preferred
            .and_then(|preferred| preferred.figures.compared_unit_cost)
            .is_some_and(|preferred_cost| {
                quotes.iter().any(|quote| {
                    !quote.quote.is_preferred
                        && quote.quote.evaluation_outcome
                            != TenderQuoteEvaluationOutcome::Disqualified
                        && quote.figures.compared_unit_cost.is_some_and(|cost| {
                            cost < preferred_cost && !costs_equal(cost, preferred_cost)
                        })
                })
            });

        let required_shelf_life_months = line
            .supply_conditions
            .as_deref()
            .and_then(required_shelf_life_months);

        EvaluationLine {
            required_shelf_life_months,
            line,
            quotes,
            supplier_count,
            evaluated_count,
            acceptable_count,
            disqualified_count,
            preferred_quote_state,
            preferred_is_not_cheapest,
        }
    }
}

#[derive(Debug, PartialEq)]
pub enum TenderEvaluationReadError {
    TenderDoesNotExist,
    /// The tender has no line with the id.
    TenderLineDoesNotExist,
    DatabaseError(RepositoryError),
}

/// The tender's lines, in line-number order, each with its quotes. The tender must be the
/// store's. `today` is the user's date, which a shelf life given as an expiry date is counted
/// from.
pub(crate) fn tender_evaluation_lines(
    ctx: &ServiceContext,
    store_id: &str,
    tender_id: &str,
    today: NaiveDate,
) -> Result<(TenderRow, Vec<EvaluationLine>), TenderEvaluationReadError> {
    let connection = &ctx.connection;
    let tender = find_store_tender(connection, store_id, tender_id)?;

    let lines = TenderLineRepository::new(connection).query_by_filter(
        TenderLineFilter::new().tender_id(EqualFilter::equal_to(tender_id.to_string())),
    )?;
    let mut quotes_by_line = tender_evaluation_quotes(ctx, store_id, &tender, today)?;

    let lines = lines
        .into_iter()
        .map(|line| {
            let quotes = quotes_by_line.remove(&line.id).unwrap_or_default();
            EvaluationLine::new(line, quotes)
        })
        .collect();
    Ok((tender, lines))
}

/// The tender's quotes, by tender line id, each with its supplier, currency and figures. The
/// lowest marks are left to [`EvaluationLine`], which compares a line's quotes.
fn tender_evaluation_quotes(
    ctx: &ServiceContext,
    store_id: &str,
    tender: &TenderRow,
    today: NaiveDate,
) -> Result<HashMap<String, Vec<EvaluationQuote>>, TenderEvaluationReadError> {
    let connection = &ctx.connection;
    let tender_id = EqualFilter::equal_to(tender.id.clone());

    let quotes = TenderQuoteRepository::new(connection)
        .query_by_filter(TenderQuoteFilter::new().tender_id(tender_id.clone()))?;
    let supplier_name_ids: HashMap<String, String> = TenderSupplierRepository::new(connection)
        .query_by_filter(TenderSupplierFilter::new().tender_id(tender_id.clone()))?
        .into_iter()
        .map(|supplier| (supplier.id, supplier.supplier_name_id))
        .collect();
    let names = supplier_names(connection, supplier_name_ids.values().cloned().collect())?;
    let tender_rates: HashMap<String, f64> = TenderExchangeRateRepository::new(connection)
        .query_by_filter(TenderExchangeRateFilter::new().tender_id(tender_id))?
        .into_iter()
        .map(|rate| (rate.currency_id, rate.rate))
        .collect();
    let currencies = CurrencyRepository::new(connection).query_by_filter(CurrencyFilter::new())?;
    let home_currency_id = currencies
        .iter()
        .find(|currency| currency.currency_row.is_home_currency)
        .map(|currency| currency.currency_row.id.clone());
    let currency_codes: HashMap<String, String> = currencies
        .into_iter()
        .map(|currency| (currency.currency_row.id, currency.currency_row.code))
        .collect();

    let mut quote_documents: HashMap<String, u32> = HashMap::new();
    let mut supplier_documents: HashMap<String, u32> = HashMap::new();
    let documents = get_tender_documents(ctx, store_id, &tender.id, None).map_err(|error| {
        use crate::tender_document::GetTenderDocumentsError as Error;
        match error {
            // Only the supplier documents query looks up a supplier, so the tender's documents
            // never fail with `TenderSupplierDoesNotExist`.
            Error::TenderDoesNotExist | Error::TenderSupplierDoesNotExist => {
                TenderEvaluationReadError::TenderDoesNotExist
            }
            Error::DatabaseError(error) => TenderEvaluationReadError::DatabaseError(error),
        }
    })?;
    for document in documents {
        if let Some(quote_id) = document.document.tender_quote_id {
            *quote_documents.entry(quote_id).or_default() += 1;
        } else if let Some(supplier_id) = document.document.tender_supplier_id {
            *supplier_documents.entry(supplier_id).or_default() += 1;
        }
    }

    let mut by_line: HashMap<String, Vec<EvaluationQuote>> = HashMap::new();
    for quote in quotes {
        let supplier_name_id = supplier_name_ids
            .get(&quote.tender_supplier_id)
            .cloned()
            .unwrap_or_default();
        let rate = store_currency_rate(&quote.currency_id, home_currency_id.as_deref(), |id| {
            tender_rates.get(id).copied()
        });
        let evaluation_quote = EvaluationQuote {
            figures: quote_figures(&quote, rate),
            supplier_name: names.get(&supplier_name_id).cloned().unwrap_or_default(),
            supplier_name_id,
            currency_code: currency_codes
                .get(&quote.currency_id)
                .cloned()
                .unwrap_or_default(),
            is_lowest: false,
            documents_count: quote_documents.get(&quote.id).copied().unwrap_or_default(),
            supplier_documents_count: supplier_documents
                .get(&quote.tender_supplier_id)
                .copied()
                .unwrap_or_default(),
            shelf_life_months: offered_shelf_life_months(&quote.shelf_life, today),
            quote,
        };
        by_line
            .entry(evaluation_quote.quote.tender_line_id.clone())
            .or_default()
            .push(evaluation_quote);
    }
    Ok(by_line)
}

fn supplier_names(
    connection: &StorageConnection,
    name_ids: Vec<String>,
) -> Result<HashMap<String, String>, RepositoryError> {
    let mut name_ids = name_ids;
    name_ids.sort();
    name_ids.dedup();
    Ok(NameRowRepository::new(connection)
        .find_many_by_id(&name_ids)?
        .into_iter()
        .map(|name| (name.id, name.name))
        .collect())
}

impl From<RepositoryError> for TenderEvaluationReadError {
    fn from(error: RepositoryError) -> Self {
        TenderEvaluationReadError::DatabaseError(error)
    }
}

impl From<TenderLookupError> for TenderEvaluationReadError {
    fn from(error: TenderLookupError) -> Self {
        match error {
            TenderLookupError::DoesNotExist => TenderEvaluationReadError::TenderDoesNotExist,
            TenderLookupError::DatabaseError(error) => {
                TenderEvaluationReadError::DatabaseError(error)
            }
        }
    }
}
