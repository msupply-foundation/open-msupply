//! Keeping a tender line's ranks whole (spec/procurement/evaluation/rules.md, "Ranking quotes").
//!
//! Only a line's acceptable quotes have a rank, and they are ranked 1, 2, 3 and so on with no
//! gaps and no two the same. The line's preferred quote is always ranked 1. The others follow
//! cost (the lowest compared unit cost first, figures.rs) until an evaluator ranks one of them by hand;
//! from then on the line keeps the evaluators' order, closing up when a quote stops being
//! acceptable and ranking a newly acceptable quote last.
//!
//! Every function here writes inside the caller's transaction and logs nothing: a rank the
//! server moves because of another change is recorded by that change's entry
//! (spec/procurement/evaluation/rules.md, "Activity log").

use std::{cmp::Ordering, collections::HashMap};

use repository::{
    CurrencyFilter, CurrencyRepository, EqualFilter, NameRowRepository, RepositoryError,
    StorageConnection, TenderExchangeRateRowRepository, TenderLineFilter, TenderLineRepository,
    TenderLineRow, TenderLineRowRepository, TenderQuoteEvaluationOutcome, TenderQuoteFilter,
    TenderQuoteRepository, TenderQuoteRow, TenderQuoteRowRepository, TenderSupplierFilter,
    TenderSupplierRepository,
};

use super::figures::{
    SupplierNameKey, costs_equal, quote_figures, store_currency_rate, supplier_name_order,
};

/// A quote with what ranking it by cost needs.
struct RankedQuote {
    row: TenderQuoteRow,
    supplier_name: String,
    supplier_name_id: String,
    /// `None` when the tender has no rate for its currency, or it has no pack size: it is
    /// ranked after every quote that can be costed.
    compared_unit_cost: Option<f64>,
}

impl RankedQuote {
    fn is_acceptable(&self) -> bool {
        self.row.evaluation_outcome == TenderQuoteEvaluationOutcome::Acceptable
    }

    fn supplier_name_key(&self) -> SupplierNameKey<'_> {
        SupplierNameKey {
            supplier_name: &self.supplier_name,
            supplier_name_id: &self.supplier_name_id,
            manufacturer: &self.row.manufacturer,
            quote_id: &self.row.id,
        }
    }
}

/// Cost order: the lowest compared unit cost first, a quote that can't be costed last, and
/// quotes with equal costs in the supplier-name order (supplier name, then manufacturer).
fn cost_order(a: &RankedQuote, b: &RankedQuote) -> Ordering {
    let by_cost = match (a.compared_unit_cost, b.compared_unit_cost) {
        (Some(a), Some(b)) if costs_equal(a, b) => Ordering::Equal,
        (Some(a), Some(b)) => a.total_cmp(&b),
        (Some(_), None) => Ordering::Less,
        (None, Some(_)) => Ordering::Greater,
        (None, None) => Ordering::Equal,
    };
    by_cost.then_with(|| supplier_name_order(&a.supplier_name_key(), &b.supplier_name_key()))
}

/// The preferred quote before every other: it is always ranked 1.
fn preferred_first(a: &RankedQuote, b: &RankedQuote) -> Ordering {
    b.row.is_preferred.cmp(&a.row.is_preferred)
}

/// The tender's quotes that `filter` picks, each with its supplier and compared unit cost in
/// the store's currency.
fn ranked_quotes(
    connection: &StorageConnection,
    tender_id: &str,
    filter: TenderQuoteFilter,
) -> Result<Vec<RankedQuote>, RepositoryError> {
    let quotes = TenderQuoteRepository::new(connection).query_by_filter(filter)?;
    if quotes.is_empty() {
        return Ok(Vec::new());
    }
    let tender = EqualFilter::equal_to(tender_id.to_string());
    let supplier_name_ids: HashMap<String, String> = TenderSupplierRepository::new(connection)
        .query_by_filter(TenderSupplierFilter::new().tender_id(tender))?
        .into_iter()
        .map(|supplier| (supplier.id, supplier.supplier_name_id))
        .collect();
    let mut name_ids: Vec<String> = supplier_name_ids.values().cloned().collect();
    name_ids.sort();
    name_ids.dedup();
    let names: HashMap<String, String> = NameRowRepository::new(connection)
        .find_many_by_id(&name_ids)?
        .into_iter()
        .map(|name| (name.id, name.name))
        .collect();
    let tender_rates: HashMap<String, f64> = TenderExchangeRateRowRepository::new(connection)
        .find_many_by_tender_id(tender_id)?
        .into_iter()
        .map(|rate| (rate.currency_id, rate.rate))
        .collect();
    let home_currency_id = CurrencyRepository::new(connection)
        .query_by_filter(CurrencyFilter::new())?
        .into_iter()
        .find(|currency| currency.currency_row.is_home_currency)
        .map(|currency| currency.currency_row.id);

    Ok(quotes
        .into_iter()
        .map(|row| {
            let rate = store_currency_rate(&row.currency_id, home_currency_id.as_deref(), |id| {
                tender_rates.get(id).copied()
            });
            let supplier_name_id = supplier_name_ids
                .get(&row.tender_supplier_id)
                .cloned()
                .unwrap_or_default();
            RankedQuote {
                compared_unit_cost: quote_figures(&row, rate).compared_unit_cost,
                supplier_name: names.get(&supplier_name_id).cloned().unwrap_or_default(),
                supplier_name_id,
                row,
            }
        })
        .collect())
}

/// Saves each quote's new rank, writing only the quotes whose rank changed. Quotes left out
/// of `ranked` have no rank.
fn save_ranks(
    connection: &StorageConnection,
    quotes: &[RankedQuote],
    ranked: &[&RankedQuote],
) -> Result<(), RepositoryError> {
    let repository = TenderQuoteRowRepository::new(connection);
    let new_ranks: HashMap<&str, i32> = ranked
        .iter()
        .enumerate()
        .map(|(index, quote)| (quote.row.id.as_str(), index as i32 + 1))
        .collect();
    for quote in quotes {
        let rank = new_ranks.get(quote.row.id.as_str()).copied();
        if quote.row.rank != rank {
            repository.upsert_one(&TenderQuoteRow {
                rank,
                ..quote.row.clone()
            })?;
        }
    }
    Ok(())
}

/// Ranks the line's acceptable quotes 1 to n, the preferred quote first and the rest by cost,
/// and takes the rank of every other quote. `leaving` is a quote about to be deleted: it is
/// ranked as if already gone.
fn rank_by_cost(
    connection: &StorageConnection,
    line: &TenderLineRow,
    leaving: Option<&str>,
) -> Result<(), RepositoryError> {
    let quotes = line_quotes(connection, line)?;
    let mut ranked: Vec<&RankedQuote> = quotes
        .iter()
        .filter(|quote| quote.is_acceptable() && Some(quote.row.id.as_str()) != leaving)
        .collect();
    ranked.sort_by(|a, b| preferred_first(a, b).then_with(|| cost_order(a, b)));
    save_ranks(connection, &quotes, &ranked)
}

/// Keeps the evaluators' order on a line ranked by hand: the preferred quote first, then its
/// acceptable quotes in their order, closed up to 1 to n, a quote that became acceptable ranked
/// after them (in cost order, if there are several), and every other quote losing its rank.
fn close_up_ranks(
    connection: &StorageConnection,
    line: &TenderLineRow,
    leaving: Option<&str>,
) -> Result<(), RepositoryError> {
    let quotes = line_quotes(connection, line)?;
    let mut ranked: Vec<&RankedQuote> = quotes
        .iter()
        .filter(|quote| quote.is_acceptable() && Some(quote.row.id.as_str()) != leaving)
        .collect();
    ranked.sort_by(|a, b| {
        preferred_first(a, b).then_with(|| match (a.row.rank, b.row.rank) {
            (Some(a_rank), Some(b_rank)) => a_rank.cmp(&b_rank).then_with(|| cost_order(a, b)),
            (Some(_), None) => Ordering::Less,
            (None, Some(_)) => Ordering::Greater,
            (None, None) => cost_order(a, b),
        })
    });
    save_ranks(connection, &quotes, &ranked)
}

fn line_quotes(
    connection: &StorageConnection,
    line: &TenderLineRow,
) -> Result<Vec<RankedQuote>, RepositoryError> {
    ranked_quotes(
        connection,
        &line.tender_id,
        TenderQuoteFilter::new().tender_line_id(EqualFilter::equal_to(line.id.clone())),
    )
}

/// Makes the line's ranks whole after one of its quotes changes outcome or cost: ranked by
/// cost again while the line follows cost, otherwise closed up with a newly acceptable quote
/// ranked last.
pub(crate) fn settle_line_ranks(
    connection: &StorageConnection,
    line: &TenderLineRow,
) -> Result<(), RepositoryError> {
    if line.is_ranked_by_hand {
        close_up_ranks(connection, line, None)
    } else {
        rank_by_cost(connection, line, None)
    }
}

/// Ranks the line's acceptable quotes by cost, whether or not it was ranked by hand. Setting
/// the line back to follow cost is the caller's.
pub(crate) fn rerank_line_by_cost(
    connection: &StorageConnection,
    line: &TenderLineRow,
) -> Result<(), RepositoryError> {
    rank_by_cost(connection, line, None)
}

/// Re-ranks the tender's lines whose ranks follow cost, after one of its exchange rates
/// changes: a rate changes what each quote costs in the store's currency. A line ranked by
/// hand keeps its order. The caller runs it inside the rate change's transaction.
pub fn rerank_after_rate_change(
    connection: &StorageConnection,
    tender_id: &str,
) -> Result<(), RepositoryError> {
    let lines = TenderLineRepository::new(connection).query_by_filter(
        TenderLineFilter::new().tender_id(EqualFilter::equal_to(tender_id.to_string())),
    )?;
    for line in lines.iter().filter(|line| !line.is_ranked_by_hand) {
        rank_by_cost(connection, line, None)?;
    }
    Ok(())
}

/// Re-ranks a line by cost if its ranks follow cost, after one of its quotes' price, pack size
/// or currency changes (spec/procurement/sourcing/rules.md, "Changing a supplier's quotes"). A
/// line ranked by hand keeps its order. The caller runs it inside the change's transaction,
/// after saving the quote, and must hold the tender row's lock (`check_evaluation_open` takes
/// it): the function reads the line's quotes and writes back only the ranks that changed, so a
/// by-hand rank committed in between could leave two quotes with the same rank on Postgres.
pub fn rerank_line_after_cost_change(
    connection: &StorageConnection,
    tender_line_id: &str,
) -> Result<(), RepositoryError> {
    // Any store's read: the caller checked the line's tender is the store's and holds its lock
    let Some(line) =
        TenderLineRowRepository::new(connection).find_one_by_id_any_store(tender_line_id)?
    else {
        return Ok(());
    };
    if line.is_ranked_by_hand {
        return Ok(());
    }
    rank_by_cost(connection, &line, None)
}

/// Takes a quote that is about to be deleted out of its line's ranks and preferred mark: it
/// loses its rank and mark, and each quote ranked after it moves up one place. The line is left
/// with no preferred quote if it was the one. The caller runs it inside the delete's
/// transaction, before deleting the quote, and must hold the tender row's lock
/// (`check_evaluation_open` takes it): the function reads the line's quotes and writes back only
/// the ranks that changed, so a by-hand rank committed in between could leave two quotes with
/// the same rank on Postgres.
pub fn take_quote_out_of_ranks(
    connection: &StorageConnection,
    tender_quote_id: &str,
) -> Result<(), RepositoryError> {
    let repository = TenderQuoteRowRepository::new(connection);
    // Any store's read: the caller checked the quote's tender is the store's and holds its lock
    let Some(quote) = repository.find_one_by_id_any_store(tender_quote_id)? else {
        return Ok(());
    };
    let Some(line) =
        TenderLineRowRepository::new(connection).find_one_by_id_any_store(&quote.tender_line_id)?
    else {
        return Ok(());
    };
    if quote.rank.is_some() || quote.is_preferred {
        repository.upsert_one(&TenderQuoteRow {
            rank: None,
            is_preferred: false,
            ..quote
        })?;
    }
    // Closing up keeps the other quotes' order whether the line follows cost or not: a quote
    // leaving changes no other quote's cost.
    close_up_ranks(connection, &line, Some(tender_quote_id))
}

#[cfg(test)]
mod test;
