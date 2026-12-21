//! Warnings, and the warnings an item carries. Neither can be removed yet: remote sites have no
//! way to apply a delete for either table, and neither has a column to hide a row with.

use crate::{
    errors::{CentralItemDoesNotExist, CentralWarningDoesNotExist, central_error},
    validate,
};
use async_graphql::*;
use graphql_core::{
    ContextExt,
    simple_generic_errors::{
        RecordAlreadyExist, RecordNotFound, UniqueValueKey, UniqueValueViolation,
    },
    standard_graphql_error::StandardGraphqlError,
};
use repository::{ItemWarningJoinRow, WarningRow};
use service::{
    auth::Resource,
    central_records::item_warning::{
        self as service_warning, InsertItemWarningJoin, InsertWarning, SaveItemWarningJoinError,
        SaveWarningError, UpdateItemWarningJoin, UpdateWarning,
    },
    item_warning_join::UpsertItemWarningJoinError,
    warning::UpsertWarningError,
};

pub struct CentralWarningNode {
    pub warning: WarningRow,
}

#[Object]
impl CentralWarningNode {
    pub async fn id(&self) -> &str {
        &self.warning.id
    }

    pub async fn code(&self) -> &str {
        &self.warning.code
    }

    pub async fn warning_text(&self) -> &str {
        &self.warning.warning_text
    }
}

#[derive(SimpleObject)]
pub struct CentralWarningConnector {
    pub total_count: u32,
    pub nodes: Vec<CentralWarningNode>,
}

/// A warning an item carries, through its join.
pub struct CentralItemWarningNode {
    pub join: ItemWarningJoinRow,
    pub warning: WarningRow,
}

#[Object]
impl CentralItemWarningNode {
    /// The join's id, for `updateItemWarningJoin`.
    pub async fn id(&self) -> &str {
        &self.join.id
    }

    pub async fn item_id(&self) -> &str {
        &self.join.item_id
    }

    pub async fn warning_id(&self) -> &str {
        &self.join.warning_id
    }

    /// A priority warning is shown first.
    pub async fn priority(&self) -> bool {
        self.join.priority
    }

    pub async fn warning(&self) -> CentralWarningNode {
        CentralWarningNode {
            warning: self.warning.clone(),
        }
    }
}

/// A join as saved, without its warning.
pub struct CentralItemWarningJoinNode {
    pub join: ItemWarningJoinRow,
}

#[Object]
impl CentralItemWarningJoinNode {
    pub async fn id(&self) -> &str {
        &self.join.id
    }

    pub async fn item_id(&self) -> &str {
        &self.join.item_id
    }

    pub async fn warning_id(&self) -> &str {
        &self.join.warning_id
    }

    pub async fn priority(&self) -> bool {
        self.join.priority
    }
}

#[derive(InputObject)]
pub struct InsertCentralWarningInput {
    pub id: String,
    pub code: String,
    pub warning_text: String,
}

/// A field left out keeps its saved value.
#[derive(InputObject)]
pub struct UpdateCentralWarningInput {
    pub id: String,
    pub code: Option<String>,
    pub warning_text: Option<String>,
}

#[derive(InputObject)]
pub struct InsertCentralItemWarningJoinInput {
    pub id: String,
    pub item_id: String,
    pub warning_id: String,
    pub priority: bool,
}

/// A field left out keeps its saved value. The item and warning can't change.
#[derive(InputObject)]
pub struct UpdateCentralItemWarningJoinInput {
    pub id: String,
    pub priority: Option<bool>,
}

central_error!(CentralWarningTextRequired, "A warning needs its text");
central_error!(
    CentralItemAlreadyHasWarning,
    "The item already has this warning"
);

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum CentralWarningErrorInterface {
    /// Insert only.
    WarningAlreadyExists(RecordAlreadyExist),
    /// Update only.
    WarningDoesNotExist(RecordNotFound),
    WarningTextRequired(CentralWarningTextRequired),
    /// Another warning has the code.
    DuplicateCode(UniqueValueViolation),
}

/// Shared by `insertWarning` and `updateWarning`.
#[derive(SimpleObject)]
pub struct CentralWarningError {
    pub error: CentralWarningErrorInterface,
}

#[derive(Union)]
pub enum CentralWarningResponse {
    Error(CentralWarningError),
    Response(CentralWarningNode),
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum CentralItemWarningJoinErrorInterface {
    /// Insert only.
    ItemWarningJoinAlreadyExists(RecordAlreadyExist),
    /// Update only.
    ItemWarningJoinDoesNotExist(RecordNotFound),
    ItemDoesNotExist(CentralItemDoesNotExist),
    WarningDoesNotExist(CentralWarningDoesNotExist),
    AlreadyHasWarning(CentralItemAlreadyHasWarning),
}

/// Shared by `insertItemWarningJoin` and `updateItemWarningJoin`.
#[derive(SimpleObject)]
pub struct CentralItemWarningJoinError {
    pub error: CentralItemWarningJoinErrorInterface,
}

#[derive(Union)]
pub enum CentralItemWarningJoinResponse {
    Error(CentralItemWarningJoinError),
    Response(CentralItemWarningJoinNode),
}

#[derive(Default, Clone)]
pub struct CentralItemWarningQueries;

#[Object]
impl CentralItemWarningQueries {
    /// Every warning, by code.
    pub async fn warnings(
        &self,
        ctx: &Context<'_>,
        store_id: String,
    ) -> Result<CentralWarningConnector> {
        validate(ctx, Resource::QueryCentralRecords, &store_id)?;
        let service_context = ctx.service_provider().basic_context()?;
        let warnings = service_warning::warnings(&service_context)
            .map_err(StandardGraphqlError::from_repository_error)?;
        Ok(CentralWarningConnector {
            total_count: warnings.len() as u32,
            nodes: warnings
                .into_iter()
                .map(|warning| CentralWarningNode { warning })
                .collect(),
        })
    }
}

#[derive(Default, Clone)]
pub struct CentralItemWarningMutations;

#[Object]
impl CentralItemWarningMutations {
    pub async fn insert_warning(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: InsertCentralWarningInput,
    ) -> Result<CentralWarningResponse> {
        validate(ctx, Resource::MutateCentralItems, &store_id)?;
        let service_context = ctx.service_provider().basic_context()?;
        let InsertCentralWarningInput {
            id,
            code,
            warning_text,
        } = input;
        warning_response(service_warning::insert_warning(
            &service_context,
            InsertWarning {
                id,
                code,
                warning_text,
            },
        ))
    }

    /// There's no delete yet: remote sites can't apply one.
    pub async fn update_warning(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: UpdateCentralWarningInput,
    ) -> Result<CentralWarningResponse> {
        validate(ctx, Resource::MutateCentralItems, &store_id)?;
        let service_context = ctx.service_provider().basic_context()?;
        let UpdateCentralWarningInput {
            id,
            code,
            warning_text,
        } = input;
        warning_response(service_warning::update_warning(
            &service_context,
            UpdateWarning {
                id,
                code,
                warning_text,
            },
        ))
    }

    pub async fn insert_item_warning_join(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: InsertCentralItemWarningJoinInput,
    ) -> Result<CentralItemWarningJoinResponse> {
        validate(ctx, Resource::MutateCentralItems, &store_id)?;
        let service_context = ctx.service_provider().basic_context()?;
        let InsertCentralItemWarningJoinInput {
            id,
            item_id,
            warning_id,
            priority,
        } = input;
        join_response(service_warning::insert_item_warning_join(
            &service_context,
            InsertItemWarningJoin {
                id,
                item_id,
                warning_id,
                priority,
            },
        ))
    }

    /// There's no delete yet: remote sites can't apply one.
    pub async fn update_item_warning_join(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: UpdateCentralItemWarningJoinInput,
    ) -> Result<CentralItemWarningJoinResponse> {
        validate(ctx, Resource::MutateCentralItems, &store_id)?;
        let service_context = ctx.service_provider().basic_context()?;
        let UpdateCentralItemWarningJoinInput { id, priority } = input;
        join_response(service_warning::update_item_warning_join(
            &service_context,
            UpdateItemWarningJoin { id, priority },
        ))
    }
}

fn warning_response(
    result: Result<WarningRow, SaveWarningError>,
) -> Result<CentralWarningResponse> {
    use CentralWarningErrorInterface as Out;
    let error = match result {
        Ok(warning) => {
            return Ok(CentralWarningResponse::Response(CentralWarningNode {
                warning,
            }));
        }
        Err(error) => error,
    };
    let formatted_error = format!("{error:#?}");
    let error = match error {
        SaveWarningError::WarningAlreadyExists => Out::WarningAlreadyExists(RecordAlreadyExist),
        SaveWarningError::WarningDoesNotExist => Out::WarningDoesNotExist(RecordNotFound),
        SaveWarningError::Rule(UpsertWarningError::WarningTextRequired) => {
            Out::WarningTextRequired(CentralWarningTextRequired)
        }
        SaveWarningError::Rule(UpsertWarningError::DuplicateCode { .. }) => {
            Out::DuplicateCode(UniqueValueViolation(UniqueValueKey::Code))
        }
        SaveWarningError::DatabaseError(_) => {
            return Err(StandardGraphqlError::InternalError(formatted_error).extend());
        }
    };
    Ok(CentralWarningResponse::Error(CentralWarningError { error }))
}

fn join_response(
    result: Result<ItemWarningJoinRow, SaveItemWarningJoinError>,
) -> Result<CentralItemWarningJoinResponse> {
    use CentralItemWarningJoinErrorInterface as Out;
    let error = match result {
        Ok(join) => {
            return Ok(CentralItemWarningJoinResponse::Response(
                CentralItemWarningJoinNode { join },
            ));
        }
        Err(error) => error,
    };
    let formatted_error = format!("{error:#?}");
    let error = match error {
        SaveItemWarningJoinError::ItemWarningJoinAlreadyExists => {
            Out::ItemWarningJoinAlreadyExists(RecordAlreadyExist)
        }
        SaveItemWarningJoinError::ItemWarningJoinDoesNotExist => {
            Out::ItemWarningJoinDoesNotExist(RecordNotFound)
        }
        SaveItemWarningJoinError::Rule(rule) => match rule {
            UpsertItemWarningJoinError::ItemDoesNotExist => {
                Out::ItemDoesNotExist(CentralItemDoesNotExist)
            }
            UpsertItemWarningJoinError::WarningDoesNotExist => {
                Out::WarningDoesNotExist(CentralWarningDoesNotExist)
            }
            UpsertItemWarningJoinError::DuplicateJoin { .. } => {
                Out::AlreadyHasWarning(CentralItemAlreadyHasWarning)
            }
        },
        SaveItemWarningJoinError::DatabaseError(_) => {
            return Err(StandardGraphqlError::InternalError(formatted_error).extend());
        }
    };
    Ok(CentralItemWarningJoinResponse::Error(
        CentralItemWarningJoinError { error },
    ))
}

#[cfg(test)]
mod tests;
