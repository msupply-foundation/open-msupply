use async_graphql::*;
use graphql_core::{
    ContextExt,
    simple_generic_errors::{
        NodeError, NodeErrorInterface, RecordBelongsToAnotherStore, RecordNotFound,
    },
    standard_graphql_error::{
        StandardGraphqlError::{self, InternalError},
        validate_auth,
    },
};
use repository::TenderRow;
use service::{
    auth::{AuthDeniedKind, AuthError, Resource, ResourceAccessRequest},
    tender::{ConfirmTenderError as ServiceError, ConfirmTenderInput as ServiceInput},
};

use super::errors::{CannotConfirmOwnTender, ConfirmTenderNotInPlanning, TenderHasConfirmGaps};
use crate::{queries::parse_time_zone, types::TenderNode};

#[derive(InputObject)]
#[graphql(name = "ConfirmTenderInput")]
pub struct ConfirmInput {
    pub id: String,
}

#[derive(Interface)]
#[graphql(name = "ConfirmTenderErrorInterface")]
#[graphql(field(name = "description", ty = "&str"))]
pub enum ConfirmErrorInterface {
    RecordNotFound(RecordNotFound),
    RecordBelongsToAnotherStore(RecordBelongsToAnotherStore),
    ConfirmTenderNotInPlanning(ConfirmTenderNotInPlanning),
    CannotConfirmOwnTender(CannotConfirmOwnTender),
    TenderHasConfirmGaps(TenderHasConfirmGaps),
}

#[derive(SimpleObject)]
#[graphql(name = "ConfirmTenderError")]
pub struct ConfirmError {
    pub error: ConfirmErrorInterface,
}

#[derive(Union)]
#[graphql(name = "ConfirmTenderResponse")]
pub enum ConfirmResponse {
    Error(ConfirmError),
    Response(TenderNode),
}

fn confirm_access(store_id: &str) -> ResourceAccessRequest {
    ResourceAccessRequest {
        resource: Resource::ConfirmTender,
        store_id: Some(store_id.to_string()),
        require_central_standalone: false,
    }
}

pub fn confirm_tender(
    ctx: &Context<'_>,
    store_id: &str,
    input: ConfirmInput,
) -> Result<ConfirmResponse> {
    let user = validate_auth(ctx, &confirm_access(store_id))?;
    let service_provider = ctx.service_provider();
    let service_context = service_provider.context(store_id.to_string(), user.user_id)?;
    map_response(service_provider.tender_service.confirm_tender(
        &service_context,
        store_id,
        ServiceInput { id: input.id },
    ))
}

fn map_response(from: Result<TenderRow, ServiceError>) -> Result<ConfirmResponse> {
    match from {
        Ok(tender) => Ok(ConfirmResponse::Response(TenderNode::from_domain(
            tender,
            parse_time_zone(None)?,
        ))),
        Err(error) => Ok(ConfirmResponse::Error(ConfirmError {
            error: map_error(error)?,
        })),
    }
}

fn map_error(error: ServiceError) -> Result<ConfirmErrorInterface> {
    use ConfirmErrorInterface as Interface;
    let formatted_error = format!("{error:#?}");

    let structured = match error {
        ServiceError::TenderDoesNotExist => Interface::RecordNotFound(RecordNotFound),
        ServiceError::NotThisStoreTender => {
            Interface::RecordBelongsToAnotherStore(RecordBelongsToAnotherStore)
        }
        ServiceError::TenderNotInPlanning => {
            Interface::ConfirmTenderNotInPlanning(ConfirmTenderNotInPlanning)
        }
        ServiceError::CannotConfirmOwnTender => {
            Interface::CannotConfirmOwnTender(CannotConfirmOwnTender)
        }
        ServiceError::TenderHasGaps(gaps) => Interface::TenderHasConfirmGaps(TenderHasConfirmGaps(
            gaps.into_iter().map(Into::into).collect(),
        )),
        ServiceError::UpdatedRecordNotFound | ServiceError::DatabaseError(_) => {
            return Err(InternalError(formatted_error).extend());
        }
    };

    Ok(structured)
}

/// Why the user can't confirm the tender
#[derive(Enum, Copy, Clone, PartialEq, Eq, Debug)]
pub enum TenderCannotConfirmReason {
    /// The user doesn't have the "confirm tenders" ability in the store
    NoConfirmAbility,
    /// The user created the tender, and the store's "confirm own tender" preference is off
    OwnTender,
}

#[derive(SimpleObject)]
pub struct TenderConfirmPermissionNode {
    pub can_confirm: bool,
    /// Why not, when the user can't confirm
    pub reason: Option<TenderCannotConfirmReason>,
}

#[derive(Union)]
#[graphql(name = "TenderConfirmPermissionResponse")]
pub enum ConfirmPermissionResponse {
    Error(NodeError),
    Response(TenderConfirmPermissionNode),
}

/// Needs only "view tenders": a user who can't confirm is told why before they try.
pub fn get_tender_confirm_permission(
    ctx: &Context<'_>,
    store_id: &str,
    tender_id: &str,
) -> Result<ConfirmPermissionResponse> {
    let user = validate_auth(
        ctx,
        &ResourceAccessRequest {
            resource: Resource::QueryTender,
            store_id: Some(store_id.to_string()),
            require_central_standalone: false,
        },
    )?;
    let service_provider = ctx.service_provider();
    let service_context = service_provider.context(store_id.to_string(), user.user_id)?;

    let has_ability = match service_provider.validation_service.validate(
        &service_context,
        ctx.get_auth_data(),
        &ctx.get_auth_token(),
        &ctx.get_override_user_id(),
        &confirm_access(store_id),
    ) {
        Ok(_) => true,
        Err(AuthError::Denied(AuthDeniedKind::InsufficientPermission { .. })) => false,
        Err(error) => return Err(InternalError(format!("{error:?}")).extend()),
    };

    let own_tender_blocked = match service_provider.tender_service.own_tender_confirm_blocked(
        &service_context,
        store_id,
        tender_id,
    ) {
        Ok(blocked) => blocked,
        Err(ServiceError::TenderDoesNotExist) | Err(ServiceError::NotThisStoreTender) => {
            return Ok(ConfirmPermissionResponse::Error(NodeError {
                error: NodeErrorInterface::record_not_found(),
            }));
        }
        Err(error) => {
            return Err(StandardGraphqlError::InternalError(format!("{error:#?}")).extend());
        }
    };

    let reason = if !has_ability {
        Some(TenderCannotConfirmReason::NoConfirmAbility)
    } else if own_tender_blocked {
        Some(TenderCannotConfirmReason::OwnTender)
    } else {
        None
    };
    Ok(ConfirmPermissionResponse::Response(
        TenderConfirmPermissionNode {
            can_confirm: reason.is_none(),
            reason,
        },
    ))
}
