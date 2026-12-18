use super::CentralNameProtected;
use crate::validate;
use async_graphql::*;
use graphql_core::{
    ContextExt,
    simple_generic_errors::{RecordAlreadyExist, RecordNotFound},
    standard_graphql_error::StandardGraphqlError,
};
use graphql_types::types::DeleteResponse;
use service::{
    auth::Resource,
    central_records::name_store_join::{
        self as service_join, InsertNameStoreJoin, NameStore, SaveNameStoreJoinError,
        SetNameVisibility, UpdateNameStoreJoin,
    },
    name_store_join::UpsertNameStoreJoinError,
};

/// A store that sees a name, through the join.
pub struct CentralNameStoreJoinNode {
    pub name_store: NameStore,
}

#[Object]
impl CentralNameStoreJoinNode {
    /// The join's id.
    pub async fn id(&self) -> &str {
        &self.name_store.join.id
    }

    pub async fn name_id(&self) -> &str {
        &self.name_store.join.name_id
    }

    pub async fn store_id(&self) -> &str {
        &self.name_store.store.store_row.id
    }

    pub async fn store_code(&self) -> &str {
        &self.name_store.store.store_row.code
    }

    pub async fn store_name(&self) -> &str {
        &self.name_store.store.name_row.name
    }

    /// Whether the store sees the name as a customer.
    pub async fn name_is_customer(&self) -> bool {
        self.name_store.join.name_is_customer
    }

    /// Whether the store sees the name as a supplier.
    pub async fn name_is_supplier(&self) -> bool {
        self.name_store.join.name_is_supplier
    }
}

#[derive(SimpleObject)]
pub struct CentralNameStoreJoinConnector {
    pub total_count: u32,
    pub nodes: Vec<CentralNameStoreJoinNode>,
}

impl CentralNameStoreJoinConnector {
    fn from_vec(name_stores: Vec<NameStore>) -> Self {
        CentralNameStoreJoinConnector {
            total_count: name_stores.len() as u32,
            nodes: name_stores
                .into_iter()
                .map(|name_store| CentralNameStoreJoinNode { name_store })
                .collect(),
        }
    }
}

pub fn name_stores(
    ctx: &Context<'_>,
    store_id: &str,
    name_id: &str,
) -> Result<CentralNameStoreJoinConnector> {
    validate(ctx, Resource::QueryCentralRecords, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let name_stores = service_join::name_stores(&service_context, name_id)
        .map_err(StandardGraphqlError::from_repository_error)?;
    Ok(CentralNameStoreJoinConnector::from_vec(name_stores))
}

#[derive(InputObject)]
pub struct SetCentralNameVisibilityInput {
    pub name_id: String,
    /// Every store that should see the name.
    pub store_ids: Vec<String>,
}

#[derive(InputObject)]
pub struct InsertCentralNameStoreJoinInput {
    pub id: String,
    pub name_id: String,
    /// The store that is to see the name.
    pub store_id: String,
    /// The name's own when left out.
    pub name_is_customer: Option<bool>,
    /// The name's own when left out.
    pub name_is_supplier: Option<bool>,
}

/// A field left out keeps its saved value. A join's store and name never change.
#[derive(InputObject)]
pub struct UpdateCentralNameStoreJoinInput {
    pub id: String,
    pub name_is_customer: Option<bool>,
    pub name_is_supplier: Option<bool>,
}

/// Some of the stores aren't on this server.
pub struct CentralNameStoresNotFound(pub Vec<String>);

#[Object]
impl CentralNameStoresNotFound {
    pub async fn description(&self) -> &str {
        "A store isn't on this server"
    }

    pub async fn store_ids(&self) -> &Vec<String> {
        &self.0
    }
}

central_error!(
    CentralNameDeleted,
    "The name is deleted, so no more stores can see it"
);
central_error!(
    CentralNameStoreJoinDuplicate,
    "The store already sees the name"
);

/// The errors of every mutation of which stores see a name. `RecordNotFound` is the name for
/// `setNameVisibility` and `insertNameStoreJoin`, and the join for the others.
#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum CentralNameStoreJoinErrorInterface {
    JoinAlreadyExists(RecordAlreadyExist),
    /// Also a patient, or a patient's join.
    NotFound(RecordNotFound),
    NameProtected(CentralNameProtected),
    StoresNotFound(CentralNameStoresNotFound),
    NameDeleted(CentralNameDeleted),
    DuplicateJoin(CentralNameStoreJoinDuplicate),
}

#[derive(SimpleObject)]
pub struct CentralNameStoreJoinError {
    pub error: CentralNameStoreJoinErrorInterface,
}

#[derive(Union)]
pub enum SetCentralNameVisibilityResponse {
    Error(CentralNameStoreJoinError),
    Response(CentralNameStoreJoinConnector),
}

#[derive(Union)]
pub enum SaveCentralNameStoreJoinResponse {
    Error(CentralNameStoreJoinError),
    Response(CentralNameStoreJoinNode),
}

#[derive(Union)]
pub enum DeleteCentralNameStoreJoinResponse {
    Error(CentralNameStoreJoinError),
    Response(DeleteResponse),
}

pub fn set_name_visibility(
    ctx: &Context<'_>,
    store_id: &str,
    input: SetCentralNameVisibilityInput,
) -> Result<SetCentralNameVisibilityResponse> {
    validate(ctx, Resource::MutateCentralNames, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let SetCentralNameVisibilityInput { name_id, store_ids } = input;
    Ok(
        match service_join::set_name_visibility(
            &service_context,
            SetNameVisibility { name_id, store_ids },
        ) {
            Ok(name_stores) => SetCentralNameVisibilityResponse::Response(
                CentralNameStoreJoinConnector::from_vec(name_stores),
            ),
            Err(error) => SetCentralNameVisibilityResponse::Error(map_error(error)?),
        },
    )
}

pub fn insert_name_store_join(
    ctx: &Context<'_>,
    store_id: &str,
    input: InsertCentralNameStoreJoinInput,
) -> Result<SaveCentralNameStoreJoinResponse> {
    validate(ctx, Resource::MutateCentralNames, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let InsertCentralNameStoreJoinInput {
        id,
        name_id,
        store_id,
        name_is_customer,
        name_is_supplier,
    } = input;
    save_response(service_join::insert_name_store_join(
        &service_context,
        InsertNameStoreJoin {
            id,
            name_id,
            store_id,
            name_is_customer,
            name_is_supplier,
        },
    ))
}

pub fn update_name_store_join(
    ctx: &Context<'_>,
    store_id: &str,
    input: UpdateCentralNameStoreJoinInput,
) -> Result<SaveCentralNameStoreJoinResponse> {
    validate(ctx, Resource::MutateCentralNames, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let UpdateCentralNameStoreJoinInput {
        id,
        name_is_customer,
        name_is_supplier,
    } = input;
    save_response(service_join::update_name_store_join(
        &service_context,
        UpdateNameStoreJoin {
            id,
            name_is_customer,
            name_is_supplier,
        },
    ))
}

pub fn delete_name_store_join(
    ctx: &Context<'_>,
    store_id: &str,
    id: &str,
) -> Result<DeleteCentralNameStoreJoinResponse> {
    validate(ctx, Resource::MutateCentralNames, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    Ok(
        match service_join::delete_name_store_join(&service_context, id) {
            Ok(id) => DeleteCentralNameStoreJoinResponse::Response(DeleteResponse(id)),
            Err(error) => DeleteCentralNameStoreJoinResponse::Error(map_error(error)?),
        },
    )
}

fn save_response(
    result: Result<NameStore, SaveNameStoreJoinError>,
) -> Result<SaveCentralNameStoreJoinResponse> {
    Ok(match result {
        Ok(name_store) => {
            SaveCentralNameStoreJoinResponse::Response(CentralNameStoreJoinNode { name_store })
        }
        Err(error) => SaveCentralNameStoreJoinResponse::Error(map_error(error)?),
    })
}

fn map_error(error: SaveNameStoreJoinError) -> Result<CentralNameStoreJoinError> {
    use CentralNameStoreJoinErrorInterface as Out;
    let error = match error {
        SaveNameStoreJoinError::JoinAlreadyExists => Out::JoinAlreadyExists(RecordAlreadyExist),
        SaveNameStoreJoinError::JoinDoesNotExist | SaveNameStoreJoinError::NameDoesNotExist => {
            Out::NotFound(RecordNotFound)
        }
        SaveNameStoreJoinError::NameProtected => Out::NameProtected(CentralNameProtected),
        SaveNameStoreJoinError::StoresDoNotExist(ids) => {
            Out::StoresNotFound(CentralNameStoresNotFound(ids))
        }
        SaveNameStoreJoinError::Rule(UpsertNameStoreJoinError::NameDeleted) => {
            Out::NameDeleted(CentralNameDeleted)
        }
        SaveNameStoreJoinError::Rule(UpsertNameStoreJoinError::DuplicateJoin { .. }) => {
            Out::DuplicateJoin(CentralNameStoreJoinDuplicate)
        }
        error @ SaveNameStoreJoinError::DatabaseError(_) => {
            return Err(StandardGraphqlError::InternalError(format!("{error:#?}")).extend());
        }
    };
    Ok(CentralNameStoreJoinError { error })
}
