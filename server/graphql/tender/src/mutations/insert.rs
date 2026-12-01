use async_graphql::*;
use graphql_core::{
    ContextExt, simple_generic_errors::RecordAlreadyExist,
    standard_graphql_error::StandardGraphqlError::InternalError,
};
use repository::TenderRow;
use service::tender::{InsertTenderError as ServiceError, InsertTenderInput as ServiceInput};

use super::mutate_tender_context;
use crate::{
    errors::{MethodNotAllowedForDirectContracting, NotACentralServerStore, TenderMethodRequired},
    queries::parse_time_zone,
    types::{TenderMethod, TenderNode, TenderSourcingType},
};

#[derive(InputObject)]
#[graphql(name = "InsertTenderInput")]
pub struct InsertInput {
    pub id: String,
    pub description: Option<String>,
    pub sourcing_type: TenderSourcingType,
    /// Required for a competitive tender; a direct-contracting tender has none
    pub method: Option<TenderMethod>,
}

impl InsertInput {
    pub fn to_domain(self) -> ServiceInput {
        let InsertInput {
            id,
            description,
            sourcing_type,
            method,
        } = self;
        ServiceInput {
            id,
            description,
            sourcing_type: sourcing_type.into(),
            method: method.map(Into::into),
        }
    }
}

#[derive(Interface)]
#[graphql(name = "InsertTenderErrorInterface")]
#[graphql(field(name = "description", ty = "&str"))]
pub enum InsertErrorInterface {
    RecordAlreadyExist(RecordAlreadyExist),
    NotACentralServerStore(NotACentralServerStore),
    TenderMethodRequired(TenderMethodRequired),
    MethodNotAllowedForDirectContracting(MethodNotAllowedForDirectContracting),
}

#[derive(SimpleObject)]
#[graphql(name = "InsertTenderError")]
pub struct InsertError {
    pub error: InsertErrorInterface,
}

#[derive(Union)]
#[graphql(name = "InsertTenderResponse")]
pub enum InsertResponse {
    Error(InsertError),
    Response(TenderNode),
}

pub fn insert_tender(
    ctx: &Context<'_>,
    store_id: &str,
    input: InsertInput,
) -> Result<InsertResponse> {
    let service_context = mutate_tender_context(ctx, store_id)?;
    map_response(ctx.service_provider().tender_service.insert_tender(
        &service_context,
        store_id,
        input.to_domain(),
    ))
}

fn map_response(from: Result<TenderRow, ServiceError>) -> Result<InsertResponse> {
    match from {
        Ok(tender) => Ok(InsertResponse::Response(TenderNode::from_domain(
            tender,
            parse_time_zone(None)?,
        ))),
        Err(error) => Ok(InsertResponse::Error(InsertError {
            error: map_error(error)?,
        })),
    }
}

fn map_error(error: ServiceError) -> Result<InsertErrorInterface> {
    let formatted_error = format!("{error:#?}");

    let graphql_error = match error {
        ServiceError::NotACentralServerStore => {
            return Ok(InsertErrorInterface::NotACentralServerStore(
                NotACentralServerStore,
            ));
        }
        ServiceError::MethodRequiredForCompetitive => {
            return Ok(InsertErrorInterface::TenderMethodRequired(
                TenderMethodRequired,
            ));
        }
        ServiceError::MethodNotAllowedForDirectContracting => {
            return Ok(InsertErrorInterface::MethodNotAllowedForDirectContracting(
                MethodNotAllowedForDirectContracting,
            ));
        }
        ServiceError::TenderAlreadyExists => {
            return Ok(InsertErrorInterface::RecordAlreadyExist(RecordAlreadyExist));
        }
        ServiceError::DatabaseError(_) => InternalError(formatted_error),
    };

    Err(graphql_error.extend())
}
