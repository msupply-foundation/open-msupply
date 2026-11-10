//! Re-ranking a tender's lines when an exchange rate changes: a line whose ranks follow cost
//! is ranked again, since a rate changes what each quote costs in the store's currency
//! (spec/procurement/evaluation/rules.md, ranking quotes).

use repository::{RepositoryError, StorageConnection};

/// Re-ranks the tender's lines whose ranks follow cost, after one of its exchange rates
/// changes. The caller runs it inside the rate change's transaction.
pub fn rerank_after_rate_change(
    _connection: &StorageConnection,
    _tender_id: &str,
) -> Result<(), RepositoryError> {
    // TO-DO: re-rank each of the tender's cost-ranked lines here by its quotes' cost in the
    // store's currency.
    Ok(())
}
