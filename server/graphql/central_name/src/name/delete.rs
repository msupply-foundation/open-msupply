use super::CentralNameProtected;
use crate::validate;
use async_graphql::*;
use graphql_core::{
    ContextExt, simple_generic_errors::RecordNotFound, standard_graphql_error::StandardGraphqlError,
};
use graphql_types::types::DeleteResponse;
use repository::NameUser;
use service::{
    auth::Resource,
    central_records::name::{DeleteNameError, delete_name as delete},
};

/// The name is used by a record that refers to it, so it can't be deleted.
pub struct CentralNameInUse(pub NameUser);

#[Object]
impl CentralNameInUse {
    pub async fn description(&self) -> String {
        let user = match self.0 {
            NameUser::Store => "a store, as its name",
            NameUser::Invoice => "an invoice",
            NameUser::InvoiceLine => "an invoice line, as its donor or manufacturer",
            NameUser::Requisition => "a requisition, as its other party or destination customer",
            NameUser::PurchaseOrder => "a purchase order",
            NameUser::PurchaseOrderLine => "a purchase order line, as its manufacturer",
            NameUser::StockLine => "a stock line",
            NameUser::StocktakeLine => "a stocktake line, as its donor or manufacturer",
            NameUser::RnrForm => "an R&R form",
            NameUser::IndicatorValue => "an indicator value, as its customer",
            NameUser::ItemVariant => "an item variant, as its manufacturer",
            NameUser::BarcodeProposal => "a barcode, as its manufacturer",
            NameUser::Asset => "an asset, as its donor",
            NameUser::Vaccination => "a vaccination, as where it was given",
        };
        format!("The name is used by {user}, so it can't be deleted")
    }
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum DeleteCentralNameErrorInterface {
    /// Also a patient, which isn't deleted here.
    NameDoesNotExist(RecordNotFound),
    Protected(CentralNameProtected),
    InUse(CentralNameInUse),
}

#[derive(SimpleObject)]
pub struct DeleteCentralNameError {
    pub error: DeleteCentralNameErrorInterface,
}

#[derive(Union)]
pub enum DeleteCentralNameResponse {
    Error(DeleteCentralNameError),
    Response(DeleteResponse),
}

pub fn delete_name(
    ctx: &Context<'_>,
    store_id: &str,
    id: &str,
) -> Result<DeleteCentralNameResponse> {
    validate(ctx, Resource::MutateCentralNames, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    use DeleteCentralNameErrorInterface as Out;
    let error = match delete(&service_context, id) {
        Ok(id) => return Ok(DeleteCentralNameResponse::Response(DeleteResponse(id))),
        Err(DeleteNameError::NameDoesNotExist) => Out::NameDoesNotExist(RecordNotFound),
        Err(DeleteNameError::Protected) => Out::Protected(CentralNameProtected),
        Err(DeleteNameError::InUse(user)) => Out::InUse(CentralNameInUse(user)),
        Err(error @ DeleteNameError::DatabaseError(_)) => {
            return Err(StandardGraphqlError::InternalError(format!("{error:#?}")).extend());
        }
    };
    Ok(DeleteCentralNameResponse::Error(DeleteCentralNameError {
        error,
    }))
}
