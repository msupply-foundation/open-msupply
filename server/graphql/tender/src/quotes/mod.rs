//! A tender's quotes (spec/procurement/sourcing, spec/procurement/evaluation): each invited
//! supplier's and each line's, changing and deleting one, and a supplier's quotes across the
//! store's tenders. A supplier's quotes are loaded from its returned quote template through the
//! server's `/tender_returned_quote_template/{store}/{tender supplier}` route.

use async_graphql::*;
use graphql_core::{ContextExt, standard_graphql_error::validate_auth};
use service::{
    auth::{Resource, ResourceAccessRequest},
    service_provider::ServiceContext,
};

pub mod delete;
pub mod errors;
pub mod query;
pub mod supplier_quotes;
pub mod types;
pub mod update;

#[cfg(test)]
mod tests;
#[cfg(test)]
mod write_tests;

use delete::{DeleteTenderQuoteInput, DeleteTenderQuoteResponse, delete_tender_quote};
use query::{TenderQuoteFilterInput, TenderQuotesResponse, get_tender_quotes};
use supplier_quotes::{SupplierTenderQuoteConnector, get_supplier_tender_quotes};
use update::{UpdateTenderQuoteInput, UpdateTenderQuoteResponse, update_tender_quote};

/// Checks the user has each of `resources` in the store, and gives the service context.
fn context_with(
    ctx: &Context<'_>,
    store_id: &str,
    resources: &[Resource],
) -> Result<ServiceContext> {
    let mut user_id = String::new();
    for resource in resources {
        user_id = validate_auth(
            ctx,
            &ResourceAccessRequest {
                resource: resource.clone(),
                store_id: Some(store_id.to_string()),
                require_central_standalone: false,
            },
        )?
        .user_id;
    }
    Ok(ctx
        .service_provider()
        .context(store_id.to_string(), user_id)?)
}

/// Seeing quotes needs "view tenders" and "view suppliers' quotes".
pub(crate) fn quote_read_context(ctx: &Context<'_>, store_id: &str) -> Result<ServiceContext> {
    context_with(
        ctx,
        store_id,
        &[Resource::QueryTender, Resource::QueryTenderQuote],
    )
}

/// Changing and deleting a quote need "change suppliers' quotes", and "view suppliers' quotes"
/// since each shows the quote.
pub(crate) fn quote_write_context(ctx: &Context<'_>, store_id: &str) -> Result<ServiceContext> {
    context_with(
        ctx,
        store_id,
        &[Resource::MutateTenderQuote, Resource::QueryTenderQuote],
    )
}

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

    /// The supplier's quotes on the store's tenders at every status, the newest tender's first
    /// and each tender's in line-number order: the supplier's Quotes tab. Empty except on the
    /// central server. Needs the "view tenders" and "view suppliers' quotes" permissions
    pub async fn supplier_tender_quotes(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        #[graphql(desc = "The supplier's name id")] supplier_id: String,
    ) -> Result<SupplierTenderQuoteConnector> {
        get_supplier_tender_quotes(ctx, &store_id, &supplier_id)
    }
}

#[derive(Default, Clone)]
pub struct TenderQuoteMutations;

#[Object]
impl TenderQuoteMutations {
    /// Changes one quote's details, with a reason, keeping how it was judged. Needs the "change
    /// suppliers' quotes" and "view suppliers' quotes" permissions
    pub async fn update_tender_quote(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: UpdateTenderQuoteInput,
    ) -> Result<UpdateTenderQuoteResponse> {
        update_tender_quote(ctx, &store_id, input)
    }

    /// Deletes one quote with its documents, with a reason. Its line's ranks close up. Needs the
    /// "change suppliers' quotes" and "view suppliers' quotes" permissions
    pub async fn delete_tender_quote(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: DeleteTenderQuoteInput,
    ) -> Result<DeleteTenderQuoteResponse> {
        delete_tender_quote(ctx, &store_id, input)
    }
}
