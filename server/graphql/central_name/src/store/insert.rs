use super::{CentralStoreMode, CentralStoreNode};
use crate::validate;
use async_graphql::*;
use graphql_core::{
    ContextExt,
    simple_generic_errors::{RecordAlreadyExist, UniqueValueKey, UniqueValueViolation},
    standard_graphql_error::StandardGraphqlError,
};
use service::{
    auth::Resource,
    central_records::store::{InsertStore, SaveStoreError, insert_store as insert},
    name::upsert::UpsertNameError,
    store::UpsertStoreError,
};

#[derive(InputObject)]
pub struct InsertCentralStoreInput {
    pub id: String,
    /// The id of the store's name row; a new one when left out.
    pub name_id: Option<String>,
    /// The store's code, which its name has too.
    pub code: String,
    pub name: String,
    pub site_id: i32,
    pub store_mode: CentralStoreMode,
    pub supplying_store_id: Option<String>,
}

central_error!(CentralStoreCodeRequired, "A store needs a code");
central_error!(CentralStoreNameRequired, "A store needs a name");
central_error!(
    CentralStoreCodeReserved,
    "This code belongs to a system name, which the server needs"
);
central_error!(
    CentralStoreNameAlreadyExists,
    "The id given for the store's name is already a name's"
);
central_error!(CentralStoreSiteNotFound, "The site isn't on this server");
central_error!(
    CentralStoreSupplyingStoreNotFound,
    "The supplying store isn't on this server"
);
central_error!(CentralStoreSuppliesItself, "A store can't supply itself");
central_error!(
    CentralStoreLocksOutSelf,
    "This is your last store on this server. You can't disable it or move it to another site, or \
     you couldn't log in again"
);

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum InsertCentralStoreErrorInterface {
    StoreAlreadyExists(RecordAlreadyExist),
    NameAlreadyExists(CentralStoreNameAlreadyExists),
    CodeRequired(CentralStoreCodeRequired),
    NameRequired(CentralStoreNameRequired),
    /// Another store, or another store's name, has the code.
    DuplicateCode(UniqueValueViolation),
    CodeReserved(CentralStoreCodeReserved),
    SiteNotFound(CentralStoreSiteNotFound),
    SupplyingStoreNotFound(CentralStoreSupplyingStoreNotFound),
    SuppliesItself(CentralStoreSuppliesItself),
}

#[derive(SimpleObject)]
pub struct InsertCentralStoreError {
    pub error: InsertCentralStoreErrorInterface,
}

#[derive(Union)]
pub enum InsertCentralStoreResponse {
    Error(InsertCentralStoreError),
    Response(CentralStoreNode),
}

pub fn insert_store(
    ctx: &Context<'_>,
    store_id: &str,
    input: InsertCentralStoreInput,
) -> Result<InsertCentralStoreResponse> {
    let user = validate(ctx, Resource::MutateCentralStores, store_id)?;
    let service_context = ctx
        .service_provider()
        .context(store_id.to_string(), user.user_id)?;

    let InsertCentralStoreInput {
        id,
        name_id,
        code,
        name,
        site_id,
        store_mode,
        supplying_store_id,
    } = input;
    let input = InsertStore {
        id,
        name_id,
        code,
        name,
        site_id,
        store_mode: store_mode.to_row(),
        supplying_store_id,
    };
    match insert(&service_context, input) {
        Ok(store) => Ok(InsertCentralStoreResponse::Response(CentralStoreNode {
            store,
        })),
        Err(error) => Ok(InsertCentralStoreResponse::Error(InsertCentralStoreError {
            error: map_error(error)?,
        })),
    }
}

fn map_error(error: SaveStoreError) -> Result<InsertCentralStoreErrorInterface> {
    use InsertCentralStoreErrorInterface as Out;
    use StandardGraphqlError::*;
    let formatted_error = format!("{error:#?}");

    let graphql_error = match error {
        SaveStoreError::StoreAlreadyExists => {
            return Ok(Out::StoreAlreadyExists(RecordAlreadyExist));
        }
        SaveStoreError::NameAlreadyExists => {
            return Ok(Out::NameAlreadyExists(CentralStoreNameAlreadyExists));
        }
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
        SaveStoreError::NameRule(UpsertNameError::NameRequired) => {
            return Ok(Out::NameRequired(CentralStoreNameRequired));
        }
        SaveStoreError::NameRule(UpsertNameError::Protected) => {
            return Ok(Out::CodeReserved(CentralStoreCodeReserved));
        }
        // A new store gets a new name of type STORE, with no custom data or freight factor, and
        // no user has it yet
        SaveStoreError::Rule(_) | SaveStoreError::NameRule(_) => InternalError(formatted_error),
        // An insert never looks for a saved store
        SaveStoreError::StoreDoesNotExist => InternalError(formatted_error),
        SaveStoreError::DatabaseError(_) => InternalError(formatted_error),
    };

    Err(graphql_error.extend())
}
