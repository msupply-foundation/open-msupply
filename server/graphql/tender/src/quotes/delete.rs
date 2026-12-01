use async_graphql::*;
use graphql_core::{
    ContextExt, simple_generic_errors::RecordNotFound,
    standard_graphql_error::StandardGraphqlError::InternalError,
};
use graphql_types::types::DeleteResponse as GenericDeleteResponse;
use service::tender_quote::{
    DeleteTenderQuoteError as ServiceError, DeleteTenderQuoteInput as ServiceInput,
};

use super::{
    errors::{TenderQuoteChangeReasonRequired, TenderQuotesNotReceived},
    quote_write_context,
};
use crate::errors::TenderIsFinalised;

#[derive(InputObject)]
pub struct DeleteTenderQuoteInput {
    pub id: String,
    /// Why the quote is deleted: kept in the log
    pub reason: String,
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "&str"))]
pub enum DeleteTenderQuoteErrorInterface {
    /// The quote isn't on one of the store's tenders
    RecordNotFound(RecordNotFound),
    TenderQuotesNotReceived(TenderQuotesNotReceived),
    TenderIsFinalised(TenderIsFinalised),
    TenderQuoteChangeReasonRequired(TenderQuoteChangeReasonRequired),
    DownloadedFromHsh(crate::errors::DownloadedFromHsh),
}

#[derive(SimpleObject)]
pub struct DeleteTenderQuoteError {
    pub error: DeleteTenderQuoteErrorInterface,
}

#[derive(Union)]
pub enum DeleteTenderQuoteResponse {
    Error(DeleteTenderQuoteError),
    Response(GenericDeleteResponse),
}

pub fn delete_tender_quote(
    ctx: &Context<'_>,
    store_id: &str,
    input: DeleteTenderQuoteInput,
) -> Result<DeleteTenderQuoteResponse> {
    let service_context = quote_write_context(ctx, store_id)?;
    let DeleteTenderQuoteInput { id, reason } = input;
    let result = ctx
        .service_provider()
        .tender_quote_service
        .delete_tender_quote(&service_context, store_id, ServiceInput { id, reason });
    Ok(match result {
        Ok(id) => DeleteTenderQuoteResponse::Response(GenericDeleteResponse(id)),
        Err(error) => DeleteTenderQuoteResponse::Error(DeleteTenderQuoteError {
            error: map_error(error)?,
        }),
    })
}

fn map_error(error: ServiceError) -> Result<DeleteTenderQuoteErrorInterface> {
    use DeleteTenderQuoteErrorInterface as Interface;
    let formatted_error = format!("{error:#?}");

    let structured = match error {
        // A quote on another store's tender isn't one this store can see.
        ServiceError::TenderQuoteDoesNotExist | ServiceError::NotThisStoreTender => {
            Interface::RecordNotFound(RecordNotFound)
        }
        ServiceError::QuotesNotReceived => {
            Interface::TenderQuotesNotReceived(TenderQuotesNotReceived)
        }
        ServiceError::TenderIsFinalised => Interface::TenderIsFinalised(TenderIsFinalised),
        ServiceError::ReasonRequired => {
            Interface::TenderQuoteChangeReasonRequired(TenderQuoteChangeReasonRequired)
        }
        ServiceError::DownloadedFromHsh => {
            Interface::DownloadedFromHsh(crate::errors::DownloadedFromHsh)
        }
        ServiceError::DatabaseError(_) => return Err(InternalError(formatted_error).extend()),
    };

    Ok(structured)
}
