use super::{
    CentralStoreCodeRequired, CentralStoreCodeReserved, CentralStoreLocksOutSelf, CentralStoreMode,
    CentralStoreNameRequired, CentralStoreNode, CentralStoreSiteNotFound,
    CentralStoreSuppliesItself, CentralStoreSupplyingStoreNotFound,
};
use crate::validate;
use async_graphql::*;
use graphql_core::{
    ContextExt,
    generic_inputs::NullableUpdateInput,
    simple_generic_errors::{RecordNotFound, UniqueValueKey, UniqueValueViolation},
    standard_graphql_error::StandardGraphqlError,
};
use service::{
    NullableUpdate,
    auth::Resource,
    central_records::store::{SaveStoreError, UpdateStore, update_store as update},
    name::upsert::UpsertNameError,
    store::UpsertStoreError,
};

/// A field left out keeps its saved value.
#[derive(InputObject)]
pub struct UpdateCentralStoreInput {
    pub id: String,
    /// Changes the store's name's code too.
    pub code: Option<String>,
    pub name: Option<String>,
    /// Moves the store to another site, as `assignStoresToSite` does.
    pub site_id: Option<i32>,
    pub store_mode: Option<CentralStoreMode>,
    /// A store is never deleted: it's disabled.
    pub is_disabled: Option<bool>,
    pub supplying_store_id: Option<NullableUpdateInput<String>>,
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum UpdateCentralStoreErrorInterface {
    StoreDoesNotExist(RecordNotFound),
    CodeRequired(CentralStoreCodeRequired),
    NameRequired(CentralStoreNameRequired),
    /// Another store, or another store's name, has the code.
    DuplicateCode(UniqueValueViolation),
    CodeReserved(CentralStoreCodeReserved),
    SiteNotFound(CentralStoreSiteNotFound),
    SupplyingStoreNotFound(CentralStoreSupplyingStoreNotFound),
    SuppliesItself(CentralStoreSuppliesItself),
    /// The user saving would have no store on this server left to log in to.
    LocksOutSelf(CentralStoreLocksOutSelf),
}

#[derive(SimpleObject)]
pub struct UpdateCentralStoreError {
    pub error: UpdateCentralStoreErrorInterface,
}

#[derive(Union)]
pub enum UpdateCentralStoreResponse {
    Error(UpdateCentralStoreError),
    Response(CentralStoreNode),
}

pub fn update_store(
    ctx: &Context<'_>,
    store_id: &str,
    input: UpdateCentralStoreInput,
) -> Result<UpdateCentralStoreResponse> {
    let user = validate(ctx, Resource::MutateCentralStores, store_id)?;
    let service_context = ctx
        .service_provider()
        .context(store_id.to_string(), user.user_id)?;

    let UpdateCentralStoreInput {
        id,
        code,
        name,
        site_id,
        store_mode,
        is_disabled,
        supplying_store_id,
    } = input;
    let input = UpdateStore {
        id,
        code,
        name,
        site_id,
        store_mode: store_mode.map(CentralStoreMode::to_row),
        is_disabled,
        supplying_store_id: supplying_store_id.map(|id| NullableUpdate { value: id.value }),
    };
    match update(&service_context, input) {
        Ok(store) => Ok(UpdateCentralStoreResponse::Response(CentralStoreNode {
            store,
        })),
        Err(error) => Ok(UpdateCentralStoreResponse::Error(UpdateCentralStoreError {
            error: map_error(error)?,
        })),
    }
}

fn map_error(error: SaveStoreError) -> Result<UpdateCentralStoreErrorInterface> {
    use StandardGraphqlError::*;
    use UpdateCentralStoreErrorInterface as Out;
    let formatted_error = format!("{error:#?}");

    let graphql_error = match error {
        SaveStoreError::StoreDoesNotExist => return Ok(Out::StoreDoesNotExist(RecordNotFound)),
        SaveStoreError::SupplyingStoreDoesNotExist => {
            return Ok(Out::SupplyingStoreNotFound(
                CentralStoreSupplyingStoreNotFound,
            ));
        }
        SaveStoreError::SuppliesItself => {
            return Ok(Out::SuppliesItself(CentralStoreSuppliesItself));
        }
        SaveStoreError::Rule(UpsertStoreError::CodeRequired)
        | SaveStoreError::NameRule(UpsertNameError::CodeRequired) => {
            return Ok(Out::CodeRequired(CentralStoreCodeRequired));
        }
        SaveStoreError::Rule(UpsertStoreError::DuplicateCode { .. })
        | SaveStoreError::NameRule(UpsertNameError::DuplicateCode { .. }) => {
            return Ok(Out::DuplicateCode(UniqueValueViolation(
                UniqueValueKey::Code,
            )));
        }
        SaveStoreError::Rule(UpsertStoreError::SiteNotFound) => {
            return Ok(Out::SiteNotFound(CentralStoreSiteNotFound));
        }
        SaveStoreError::Rule(UpsertStoreError::LocksOutSelf) => {
            return Ok(Out::LocksOutSelf(CentralStoreLocksOutSelf));
        }
        SaveStoreError::NameRule(UpsertNameError::NameRequired) => {
            return Ok(Out::NameRequired(CentralStoreNameRequired));
        }
        SaveStoreError::NameRule(UpsertNameError::Protected) => {
            return Ok(Out::CodeReserved(CentralStoreCodeReserved));
        }
        // The update keeps the store's name, so its type, deletion and store are as saved; it
        // doesn't change the name's custom data or freight factor
        SaveStoreError::Rule(_) | SaveStoreError::NameRule(_) => InternalError(formatted_error),
        // An update never adds a store
        SaveStoreError::StoreAlreadyExists | SaveStoreError::NameAlreadyExists => {
            InternalError(formatted_error)
        }
        SaveStoreError::DatabaseError(_) => InternalError(formatted_error),
    };

    Err(graphql_error.extend())
}
