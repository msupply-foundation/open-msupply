use async_graphql::*;
use graphql_core::{
    ContextExt,
    dynamic_filter::{parse_dynamic_filter, validate_custom_field_filter_keys},
    generic_filters::StringFilterInput,
    pagination::PaginationInput,
    simple_generic_errors::{NodeError, NodeErrorInterface},
    standard_graphql_error::{StandardGraphqlError, StandardGraphqlError::InternalError},
};
use graphql_types::types::NameNode;
use repository::{NameCondition, PaginationOption, StringFilter};
use service::{
    ListError,
    service_provider::ServiceContext,
    tender_supplier::{
        GetInvitableSuppliersError, GetTenderSuppliersError, InvitableSupplierFilter,
        TenderSupplierWithDetails,
    },
};

use super::{query_tender_access, types::TenderSupplierConnector};

#[derive(Union)]
pub enum TenderSuppliersResponse {
    Error(NodeError),
    Response(TenderSupplierConnector),
}

pub fn get_tender_suppliers(
    ctx: &Context<'_>,
    store_id: &str,
    tender_id: &str,
) -> Result<TenderSuppliersResponse> {
    let user_id = query_tender_access(ctx, store_id)?;
    let service_context = ctx
        .service_provider()
        .context(store_id.to_string(), user_id)?;
    let result = ctx
        .service_provider()
        .tender_supplier_service
        .get_tender_suppliers(&service_context, store_id, tender_id);
    Ok(match result {
        Ok(suppliers) => {
            TenderSuppliersResponse::Response(TenderSupplierConnector::from_domain(suppliers))
        }
        // A tender of another store is as good as missing to this one.
        Err(GetTenderSuppliersError::TenderDoesNotExist)
        | Err(GetTenderSuppliersError::NotThisStoreTender) => {
            TenderSuppliersResponse::Error(NodeError {
                error: NodeErrorInterface::record_not_found(),
            })
        }
        Err(error @ GetTenderSuppliersError::SupplierNameNotFound(_)) => {
            return Err(InternalError(format!("{error:#?}")).extend());
        }
        Err(GetTenderSuppliersError::DatabaseError(error)) => {
            return Err(StandardGraphqlError::from_repository_error(error));
        }
    })
}

/// The tender's invited suppliers with their details, for a mutation's response.
pub(crate) fn tender_suppliers_with_details(
    ctx: &Context<'_>,
    service_context: &ServiceContext,
    store_id: &str,
    tender_id: &str,
) -> Result<Vec<TenderSupplierWithDetails>> {
    ctx.service_provider()
        .tender_supplier_service
        .get_tender_suppliers(service_context, store_id, tender_id)
        .map_err(|error| InternalError(format!("{error:#?}")).extend())
}

/// Narrows the suppliers that can be invited, as the supplier list narrows suppliers
#[derive(InputObject, Clone)]
pub struct TenderInvitableSupplierFilterInput {
    /// Search across name or code
    pub code_or_name: Option<StringFilterInput>,
    /// Dynamic filter condition AST, on the custom-field keys visible for the "supplier"
    /// table scope, as the names query takes it, e.g.
    /// `{"And": [{"CustomField": {"key": "k", "filter": {"Text": {"Like": "abc"}}}}]}`
    pub dynamic_filter: Option<serde_json::Value>,
}

#[derive(SimpleObject)]
pub struct TenderInvitableSupplierConnector {
    pub total_count: u32,
    pub nodes: Vec<NameNode>,
}

#[derive(Union)]
pub enum TenderInvitableSuppliersResponse {
    Error(NodeError),
    Response(TenderInvitableSupplierConnector),
}

pub fn get_invitable_suppliers(
    ctx: &Context<'_>,
    store_id: &str,
    tender_id: &str,
    page: Option<PaginationInput>,
    filter: Option<TenderInvitableSupplierFilterInput>,
) -> Result<TenderInvitableSuppliersResponse> {
    let user_id = query_tender_access(ctx, store_id)?;
    let service_context = ctx
        .service_provider()
        .context(store_id.to_string(), user_id)?;

    let filter = match filter {
        Some(TenderInvitableSupplierFilterInput {
            code_or_name,
            dynamic_filter,
        }) => {
            let dynamic_filter: Option<NameCondition::Inner> =
                parse_dynamic_filter(dynamic_filter)?;
            if let Some(condition) = &dynamic_filter {
                validate_custom_field_filter_keys(
                    &service_context.connection,
                    "supplier",
                    &condition.custom_field_conditions(),
                )?;
            }
            InvitableSupplierFilter {
                code_or_name: code_or_name.map(StringFilter::from),
                dynamic_filter,
            }
        }
        None => InvitableSupplierFilter::default(),
    };

    let result = ctx
        .service_provider()
        .tender_supplier_service
        .get_invitable_suppliers(
            &service_context,
            store_id,
            tender_id,
            page.map(PaginationOption::from),
            filter,
        );
    Ok(match result {
        Ok(suppliers) => {
            TenderInvitableSuppliersResponse::Response(TenderInvitableSupplierConnector {
                total_count: suppliers.count,
                nodes: suppliers
                    .rows
                    .into_iter()
                    .map(NameNode::from_domain)
                    .collect(),
            })
        }
        Err(GetInvitableSuppliersError::TenderDoesNotExist)
        | Err(GetInvitableSuppliersError::NotThisStoreTender) => {
            TenderInvitableSuppliersResponse::Error(NodeError {
                error: NodeErrorInterface::record_not_found(),
            })
        }
        Err(GetInvitableSuppliersError::ListError(error)) => {
            return Err(StandardGraphqlError::from_list_error(error));
        }
        Err(GetInvitableSuppliersError::DatabaseError(error)) => {
            return Err(StandardGraphqlError::from_list_error(
                ListError::DatabaseError(error),
            ));
        }
    })
}
