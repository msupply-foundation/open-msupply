//! The names (stores, customers, suppliers) a master list is given to.
use super::errors::{
    CentralMasterListNameDeleted, CentralMasterListNameIsPatient,
    CentralMasterListNameIsSystemName, CentralMasterListNameJoinDuplicate,
    CentralMasterListNameNotFound, CentralMasterListNotFound, CentralMasterListProtected,
};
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
    central_records::master_list::name_join::{
        self, CentralMasterListNameJoin, DeleteMasterListNameJoinError, InsertMasterListNameJoin,
        SaveMasterListNameJoinError,
    },
    master_list::upsert_name_join::UpsertMasterListNameJoinError,
};

pub struct CentralMasterListNameJoinNode {
    pub join: CentralMasterListNameJoin,
}

#[Object]
impl CentralMasterListNameJoinNode {
    pub async fn id(&self) -> &str {
        &self.join.join.id
    }

    pub async fn master_list_id(&self) -> &str {
        &self.join.join.master_list_id
    }

    pub async fn name_id(&self) -> &str {
        &self.join.name.id
    }

    pub async fn name_code(&self) -> &str {
        &self.join.name.code
    }

    pub async fn name_name(&self) -> &str {
        &self.join.name.name
    }

    /// Whether the name is a store's.
    pub async fn is_store(&self) -> bool {
        self.join.store.is_some()
    }

    pub async fn store_id(&self) -> Option<&str> {
        self.join.store.as_ref().map(|store| store.id.as_str())
    }

    pub async fn store_code(&self) -> Option<&str> {
        self.join.store.as_ref().map(|store| store.code.as_str())
    }
}

#[derive(SimpleObject)]
pub struct CentralMasterListNameJoinConnector {
    pub total_count: u32,
    pub nodes: Vec<CentralMasterListNameJoinNode>,
}

/// Every name the list is given to, by name.
pub fn master_list_name_joins(
    ctx: &Context<'_>,
    store_id: &str,
    master_list_id: &str,
) -> Result<CentralMasterListNameJoinConnector> {
    validate(ctx, Resource::QueryCentralRecords, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let joins = name_join::master_list_name_joins(&service_context, master_list_id)
        .map_err(StandardGraphqlError::from_repository_error)?;
    Ok(CentralMasterListNameJoinConnector {
        total_count: joins.len() as u32,
        nodes: joins
            .into_iter()
            .map(|join| CentralMasterListNameJoinNode { join })
            .collect(),
    })
}

#[derive(InputObject)]
pub struct InsertCentralMasterListNameJoinInput {
    pub id: String,
    pub master_list_id: String,
    pub name_id: String,
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum InsertCentralMasterListNameJoinErrorInterface {
    JoinAlreadyExists(RecordAlreadyExist),
    MasterListNotFound(CentralMasterListNotFound),
    NameNotFound(CentralMasterListNameNotFound),
    NameIsPatient(CentralMasterListNameIsPatient),
    NameIsSystemName(CentralMasterListNameIsSystemName),
    NameDeleted(CentralMasterListNameDeleted),
    DuplicateJoin(CentralMasterListNameJoinDuplicate),
    Protected(CentralMasterListProtected),
}

#[derive(SimpleObject)]
pub struct InsertCentralMasterListNameJoinError {
    pub error: InsertCentralMasterListNameJoinErrorInterface,
}

#[derive(Union)]
pub enum InsertCentralMasterListNameJoinResponse {
    Error(InsertCentralMasterListNameJoinError),
    Response(CentralMasterListNameJoinNode),
}

/// Gives the master list to the name.
pub fn insert_master_list_name_join(
    ctx: &Context<'_>,
    store_id: &str,
    input: InsertCentralMasterListNameJoinInput,
) -> Result<InsertCentralMasterListNameJoinResponse> {
    validate(ctx, Resource::MutateCentralMasterLists, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let InsertCentralMasterListNameJoinInput {
        id,
        master_list_id,
        name_id,
    } = input;
    let input = InsertMasterListNameJoin {
        id,
        master_list_id,
        name_id,
    };
    match name_join::insert_master_list_name_join(&service_context, input) {
        Ok(join) => Ok(InsertCentralMasterListNameJoinResponse::Response(
            CentralMasterListNameJoinNode { join },
        )),
        Err(error) => {
            use InsertCentralMasterListNameJoinErrorInterface as Out;
            let error = match error {
                SaveMasterListNameJoinError::JoinAlreadyExists => {
                    Out::JoinAlreadyExists(RecordAlreadyExist)
                }
                SaveMasterListNameJoinError::MasterListDoesNotExist => {
                    Out::MasterListNotFound(CentralMasterListNotFound)
                }
                SaveMasterListNameJoinError::NameDoesNotExist => {
                    Out::NameNotFound(CentralMasterListNameNotFound)
                }
                SaveMasterListNameJoinError::NameIsPatient => {
                    Out::NameIsPatient(CentralMasterListNameIsPatient)
                }
                SaveMasterListNameJoinError::NameIsSystemName => {
                    Out::NameIsSystemName(CentralMasterListNameIsSystemName)
                }
                SaveMasterListNameJoinError::Rule(rule) => match rule {
                    UpsertMasterListNameJoinError::NameDeleted => {
                        Out::NameDeleted(CentralMasterListNameDeleted)
                    }
                    UpsertMasterListNameJoinError::DuplicateJoin { other_id } => {
                        Out::DuplicateJoin(CentralMasterListNameJoinDuplicate { other_id })
                    }
                    UpsertMasterListNameJoinError::Protected => {
                        Out::Protected(CentralMasterListProtected)
                    }
                },
                SaveMasterListNameJoinError::DatabaseError(error) => {
                    return Err(StandardGraphqlError::from_repository_error(error));
                }
            };
            Ok(InsertCentralMasterListNameJoinResponse::Error(
                InsertCentralMasterListNameJoinError { error },
            ))
        }
    }
}

#[derive(InputObject)]
pub struct DeleteCentralMasterListNameJoinInput {
    pub id: String,
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum DeleteCentralMasterListNameJoinErrorInterface {
    JoinDoesNotExist(RecordNotFound),
    Protected(CentralMasterListProtected),
    NameIsPatient(CentralMasterListNameIsPatient),
    NameIsSystemName(CentralMasterListNameIsSystemName),
}

#[derive(SimpleObject)]
pub struct DeleteCentralMasterListNameJoinError {
    pub error: DeleteCentralMasterListNameJoinErrorInterface,
}

#[derive(Union)]
pub enum DeleteCentralMasterListNameJoinResponse {
    Error(DeleteCentralMasterListNameJoinError),
    Response(DeleteResponse),
}

/// Takes the master list away from the name. The join is deleted outright, as the import's
/// `DELETE` does.
pub fn delete_master_list_name_join(
    ctx: &Context<'_>,
    store_id: &str,
    input: DeleteCentralMasterListNameJoinInput,
) -> Result<DeleteCentralMasterListNameJoinResponse> {
    validate(ctx, Resource::MutateCentralMasterLists, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    match name_join::delete_master_list_name_join(&service_context, &input.id) {
        Ok(id) => Ok(DeleteCentralMasterListNameJoinResponse::Response(
            DeleteResponse(id),
        )),
        Err(error) => {
            use DeleteCentralMasterListNameJoinErrorInterface as Out;
            let error = match error {
                DeleteMasterListNameJoinError::JoinDoesNotExist => {
                    Out::JoinDoesNotExist(RecordNotFound)
                }
                DeleteMasterListNameJoinError::Protected => {
                    Out::Protected(CentralMasterListProtected)
                }
                DeleteMasterListNameJoinError::NameIsPatient => {
                    Out::NameIsPatient(CentralMasterListNameIsPatient)
                }
                DeleteMasterListNameJoinError::NameIsSystemName => {
                    Out::NameIsSystemName(CentralMasterListNameIsSystemName)
                }
                DeleteMasterListNameJoinError::DatabaseError(error) => {
                    return Err(StandardGraphqlError::from_repository_error(error));
                }
            };
            Ok(DeleteCentralMasterListNameJoinResponse::Error(
                DeleteCentralMasterListNameJoinError { error },
            ))
        }
    }
}
