use async_graphql::*;
use graphql_core::{
    ContextExt,
    simple_generic_errors::{NodeError, NodeErrorInterface},
    standard_graphql_error::{StandardGraphqlError, validate_auth},
};
use service::{
    auth::{Resource, ResourceAccessRequest},
    tender_document::GetTenderDocumentsError,
};

use crate::types::TenderDocumentNode;

#[derive(SimpleObject)]
pub struct TenderDocumentConnector {
    pub total_count: u32,
    pub nodes: Vec<TenderDocumentNode>,
}

#[derive(Union)]
pub enum TenderSupplierDocumentsResponse {
    Error(NodeError),
    Response(TenderDocumentConnector),
}

pub fn get_tender_supplier_documents(
    ctx: &Context<'_>,
    store_id: &str,
    tender_id: &str,
    tender_supplier_id: &str,
) -> Result<TenderSupplierDocumentsResponse> {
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
    let result = ctx
        .service_provider()
        .tender_document_service
        .get_tender_supplier_documents(&service_context, store_id, tender_id, tender_supplier_id);

    Ok(match result {
        Ok(documents) => TenderSupplierDocumentsResponse::Response(TenderDocumentConnector {
            total_count: documents.len() as u32,
            nodes: documents
                .into_iter()
                .map(TenderDocumentNode::from_domain)
                .collect(),
        }),
        // A tender of another store is as good as missing to this one.
        Err(GetTenderDocumentsError::TenderDoesNotExist)
        | Err(GetTenderDocumentsError::NotThisStoreTender)
        | Err(GetTenderDocumentsError::TenderSupplierDoesNotExist) => {
            TenderSupplierDocumentsResponse::Error(NodeError {
                error: NodeErrorInterface::record_not_found(),
            })
        }
        Err(GetTenderDocumentsError::DatabaseError(error)) => {
            return Err(StandardGraphqlError::from_repository_error(error));
        }
    })
}
