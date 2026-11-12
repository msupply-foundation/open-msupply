use async_graphql::*;
use graphql_core::{
    ContextExt,
    simple_generic_errors::{NodeError, NodeErrorInterface},
    standard_graphql_error::{StandardGraphqlError, validate_auth},
};
use service::{
    auth::{Resource, ResourceAccessRequest},
    tender_quote::{GetTenderQuotesError, TenderQuotesFilter},
};

use super::types::TenderQuoteNode;

/// Which of the tender's quotes to read: both given is one supplier's quotes for one line
#[derive(InputObject, Default)]
pub struct TenderQuoteFilterInput {
    pub tender_supplier_id: Option<String>,
    pub tender_line_id: Option<String>,
}

#[derive(SimpleObject)]
pub struct TenderQuoteConnector {
    pub total_count: u32,
    pub nodes: Vec<TenderQuoteNode>,
}

#[derive(Union)]
pub enum TenderQuotesResponse {
    Error(NodeError),
    Response(TenderQuoteConnector),
}

pub fn get_tender_quotes(
    ctx: &Context<'_>,
    store_id: &str,
    tender_id: &str,
    filter: Option<TenderQuoteFilterInput>,
) -> Result<TenderQuotesResponse> {
    let mut user_id = String::new();
    for resource in [Resource::QueryTender, Resource::QueryTenderQuote] {
        user_id = validate_auth(
            ctx,
            &ResourceAccessRequest {
                resource,
                store_id: Some(store_id.to_string()),
                require_central_standalone: false,
            },
        )?
        .user_id;
    }
    let service_context = ctx
        .service_provider()
        .context(store_id.to_string(), user_id)?;
    let TenderQuoteFilterInput {
        tender_supplier_id,
        tender_line_id,
    } = filter.unwrap_or_default();
    let result = ctx
        .service_provider()
        .tender_quote_service
        .get_tender_quotes(
            &service_context,
            store_id,
            tender_id,
            TenderQuotesFilter {
                tender_supplier_id,
                tender_line_id,
            },
        );

    Ok(match result {
        Ok(quotes) => TenderQuotesResponse::Response(TenderQuoteConnector {
            total_count: quotes.len() as u32,
            nodes: quotes
                .into_iter()
                .map(TenderQuoteNode::from_domain)
                .collect(),
        }),
        // A tender of another store is as good as missing to this one.
        Err(GetTenderQuotesError::TenderDoesNotExist)
        | Err(GetTenderQuotesError::NotThisStoreTender) => TenderQuotesResponse::Error(NodeError {
            error: NodeErrorInterface::record_not_found(),
        }),
        Err(GetTenderQuotesError::DatabaseError(error)) => {
            return Err(StandardGraphqlError::from_repository_error(error));
        }
    })
}
