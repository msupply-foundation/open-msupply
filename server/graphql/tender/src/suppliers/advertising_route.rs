use async_graphql::*;
use graphql_core::{
    ContextExt,
    simple_generic_errors::{RecordBelongsToAnotherStore, RecordNotFound},
    standard_graphql_error::{StandardGraphqlError::InternalError, validate_auth},
};
use repository::TenderRow;
use service::auth::{Resource, ResourceAccessRequest};
use service::tender_supplier::{
    UpdateTenderAdvertisingRouteError as ServiceError,
    UpdateTenderAdvertisingRouteInput as ServiceInput,
};

use super::errors::{
    AdvertisingRouteLocked, DirectContractingIsSentByUser, NotConnectedToHsh,
    OnlyApproverCanLeaveHsh, TenderSentToSupplier,
};
use crate::{
    mutations::mutate_tender_context,
    queries::parse_time_zone,
    types::{TenderAdvertisingRoute, TenderNode},
};

#[derive(InputObject)]
pub struct UpdateTenderAdvertisingRouteInput {
    pub tender_id: String,
    pub advertising_route: TenderAdvertisingRoute,
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "&str"))]
pub enum UpdateTenderAdvertisingRouteErrorInterface {
    RecordNotFound(RecordNotFound),
    RecordBelongsToAnotherStore(RecordBelongsToAnotherStore),
    AdvertisingRouteLocked(AdvertisingRouteLocked),
    NotConnectedToHsh(NotConnectedToHsh),
    TenderSentToSupplier(TenderSentToSupplier),
    DirectContractingIsSentByUser(DirectContractingIsSentByUser),
    OnlyApproverCanLeaveHsh(OnlyApproverCanLeaveHsh),
}

#[derive(SimpleObject)]
pub struct UpdateTenderAdvertisingRouteError {
    pub error: UpdateTenderAdvertisingRouteErrorInterface,
}

#[derive(Union)]
pub enum UpdateTenderAdvertisingRouteResponse {
    Error(UpdateTenderAdvertisingRouteError),
    Response(TenderNode),
}

pub fn update_tender_advertising_route(
    ctx: &Context<'_>,
    store_id: &str,
    input: UpdateTenderAdvertisingRouteInput,
) -> Result<UpdateTenderAdvertisingRouteResponse> {
    let service_context = mutate_tender_context(ctx, store_id)?;
    // A procurement approver is a user who can confirm tenders in the store.
    let user_can_confirm = validate_auth(
        ctx,
        &ResourceAccessRequest {
            resource: Resource::ConfirmTender,
            store_id: Some(store_id.to_string()),
            require_central_standalone: false,
        },
    )
    .is_ok();
    let result = ctx
        .service_provider()
        .tender_supplier_service
        .update_tender_advertising_route(
            &service_context,
            store_id,
            ServiceInput {
                tender_id: input.tender_id,
                advertising_route: input.advertising_route.into(),
                user_can_confirm,
            },
        );
    map_response(result)
}

fn map_response(
    from: Result<TenderRow, ServiceError>,
) -> Result<UpdateTenderAdvertisingRouteResponse> {
    match from {
        Ok(tender) => Ok(UpdateTenderAdvertisingRouteResponse::Response(
            TenderNode::from_domain(tender, parse_time_zone(None)?),
        )),
        Err(error) => Ok(UpdateTenderAdvertisingRouteResponse::Error(
            UpdateTenderAdvertisingRouteError {
                error: map_error(error)?,
            },
        )),
    }
}

fn map_error(error: ServiceError) -> Result<UpdateTenderAdvertisingRouteErrorInterface> {
    use UpdateTenderAdvertisingRouteErrorInterface as Interface;
    let formatted_error = format!("{error:#?}");

    let structured = match error {
        ServiceError::TenderDoesNotExist => Interface::RecordNotFound(RecordNotFound),
        ServiceError::NotThisStoreTender => {
            Interface::RecordBelongsToAnotherStore(RecordBelongsToAnotherStore)
        }
        ServiceError::RouteLocked => Interface::AdvertisingRouteLocked(AdvertisingRouteLocked),
        ServiceError::NotConnectedToHsh => Interface::NotConnectedToHsh(NotConnectedToHsh),
        ServiceError::TenderSentToSupplier => Interface::TenderSentToSupplier(TenderSentToSupplier),
        ServiceError::DirectContractingIsSentByUser => {
            Interface::DirectContractingIsSentByUser(DirectContractingIsSentByUser)
        }
        ServiceError::OnlyApproverCanLeaveHsh => {
            Interface::OnlyApproverCanLeaveHsh(OnlyApproverCanLeaveHsh)
        }
        ServiceError::UpdatedRecordNotFound | ServiceError::DatabaseError(_) => {
            return Err(InternalError(formatted_error).extend());
        }
    };

    Ok(structured)
}
