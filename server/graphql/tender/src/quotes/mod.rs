//! A tender's quotes (spec/procurement/sourcing, spec/procurement/evaluation): each invited
//! supplier's and each line's. A supplier's quotes are loaded from its returned quote template
//! through the server's `/tender_returned_quote_template/{store}/{tender supplier}` route.

use async_graphql::*;

pub mod query;
pub mod types;

#[cfg(test)]
mod tests;

use query::{TenderQuoteFilterInput, TenderQuotesResponse, get_tender_quotes};

#[derive(Default, Clone)]
pub struct TenderQuoteQueries;

#[Object]
impl TenderQuoteQueries {
    /// The tender's quotes, in line-number then supplier-name order: every quote, an invited
    /// supplier's, a line's, or one supplier's for one line. Needs the "view suppliers' quotes"
    /// permission
    pub async fn tender_quotes(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        tender_id: String,
        filter: Option<TenderQuoteFilterInput>,
    ) -> Result<TenderQuotesResponse> {
        get_tender_quotes(ctx, &store_id, &tender_id, filter)
    }
}

// A part with no operations is `EmptyMutation`, async-graphql's object with no fields: an
// `#[Object]` must have at least one field, and the part adds nothing to the schema. Loading
// quotes is the server's route.
// TO-DO: replace the alias with this folder's own `#[Object]` struct when it has a mutation.
pub type TenderQuoteMutations = async_graphql::EmptyMutation;
