//! Item categories, and putting an item in one or taking it out. Neither is ever hard deleted:
//! remote sites can't apply it, so both are marked deleted.

use crate::{
    errors::{CentralCategoryDoesNotExist, CentralItemDoesNotExist, central_error},
    validate,
};
use async_graphql::*;
use graphql_core::{
    ContextExt,
    generic_inputs::NullableUpdateInput,
    simple_generic_errors::{
        RecordAlreadyExist, RecordNotFound, UniqueValueKey, UniqueValueViolation,
    },
    standard_graphql_error::StandardGraphqlError,
};
use repository::{CategoryRow, item_category_row::ItemCategoryJoinRow};
use service::{
    NullableUpdate,
    auth::Resource,
    central_records::item_category::{
        self as service_category, InsertCategory, SaveCategoryError, SetItemCategoryError,
        UpdateCategory,
    },
    item::category::{UpsertCategoryError, UpsertItemCategoryJoinError},
};

pub struct CentralCategoryNode {
    pub category: CategoryRow,
}

#[Object]
impl CentralCategoryNode {
    pub async fn id(&self) -> &str {
        &self.category.id
    }

    pub async fn name(&self) -> &str {
        &self.category.name
    }

    pub async fn description(&self) -> &Option<String> {
        &self.category.description
    }

    pub async fn parent_id(&self) -> &Option<String> {
        &self.category.parent_id
    }

    /// A deleted category is kept, so the items in it can still name it.
    pub async fn is_deleted(&self) -> bool {
        self.category.deleted_datetime.is_some()
    }
}

#[derive(SimpleObject)]
pub struct CentralCategoryConnector {
    pub total_count: u32,
    pub nodes: Vec<CentralCategoryNode>,
}

/// An item's place in a category.
pub struct CentralItemCategoryJoinNode {
    pub join: ItemCategoryJoinRow,
}

#[Object]
impl CentralItemCategoryJoinNode {
    pub async fn id(&self) -> &str {
        &self.join.id
    }

    pub async fn item_id(&self) -> &str {
        &self.join.item_id
    }

    pub async fn category_id(&self) -> &str {
        &self.join.category_id
    }

    /// `true` once the item is taken out of the category.
    pub async fn is_deleted(&self) -> bool {
        self.join.deleted_datetime.is_some()
    }
}

#[derive(InputObject)]
pub struct InsertCentralCategoryInput {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
    pub parent_id: Option<String>,
}

/// A field left out keeps its saved value.
#[derive(InputObject)]
pub struct UpdateCentralCategoryInput {
    pub id: String,
    pub name: Option<String>,
    pub description: Option<NullableUpdateInput<String>>,
    pub parent_id: Option<NullableUpdateInput<String>>,
    /// `true` deletes the category (it's kept, marked deleted); `false` brings it back.
    pub is_deleted: Option<bool>,
}

#[derive(InputObject)]
pub struct CentralItemCategoryInput {
    pub item_id: String,
    pub category_id: String,
}

central_error!(CentralCategoryNameRequired, "A category needs a name");
central_error!(
    CentralCategoryParentDoesNotExist,
    "The parent category doesn't exist or is deleted"
);
central_error!(
    CentralCategoryParentLoop,
    "A category can't be under itself or one of the categories under it"
);

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum CentralCategoryErrorInterface {
    /// Insert only.
    CategoryAlreadyExists(RecordAlreadyExist),
    /// Update only.
    CategoryDoesNotExist(RecordNotFound),
    NameRequired(CentralCategoryNameRequired),
    /// Another category under the same parent has the name.
    DuplicateName(UniqueValueViolation),
    ParentDoesNotExist(CentralCategoryParentDoesNotExist),
    ParentLoop(CentralCategoryParentLoop),
}

/// Shared by `insertCategory` and `updateCategory`.
#[derive(SimpleObject)]
pub struct CentralCategoryError {
    pub error: CentralCategoryErrorInterface,
}

#[derive(Union)]
pub enum CentralCategoryResponse {
    Error(CentralCategoryError),
    Response(CentralCategoryNode),
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum CentralItemCategoryErrorInterface {
    /// Unassign only: the item isn't in the category.
    NotInCategory(RecordNotFound),
    ItemDoesNotExist(CentralItemDoesNotExist),
    CategoryDoesNotExist(CentralCategoryDoesNotExist),
}

#[derive(SimpleObject)]
pub struct CentralItemCategoryError {
    pub error: CentralItemCategoryErrorInterface,
}

#[derive(Union)]
pub enum CentralItemCategoryResponse {
    Error(CentralItemCategoryError),
    Response(CentralItemCategoryJoinNode),
}

#[derive(Default, Clone)]
pub struct CentralItemCategoryQueries;

#[Object]
impl CentralItemCategoryQueries {
    /// Every category, deleted ones too, by name.
    pub async fn categories(
        &self,
        ctx: &Context<'_>,
        store_id: String,
    ) -> Result<CentralCategoryConnector> {
        validate(ctx, Resource::QueryCentralRecords, &store_id)?;
        let service_context = ctx.service_provider().basic_context()?;
        let categories = service_category::categories(&service_context)
            .map_err(StandardGraphqlError::from_repository_error)?;
        Ok(CentralCategoryConnector {
            total_count: categories.len() as u32,
            nodes: categories
                .into_iter()
                .map(|category| CentralCategoryNode { category })
                .collect(),
        })
    }
}

#[derive(Default, Clone)]
pub struct CentralItemCategoryMutations;

#[Object]
impl CentralItemCategoryMutations {
    pub async fn insert_category(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: InsertCentralCategoryInput,
    ) -> Result<CentralCategoryResponse> {
        validate(ctx, Resource::MutateCentralItems, &store_id)?;
        let service_context = ctx.service_provider().basic_context()?;
        let InsertCentralCategoryInput {
            id,
            name,
            description,
            parent_id,
        } = input;
        category_response(service_category::insert_category(
            &service_context,
            InsertCategory {
                id,
                name,
                description,
                parent_id,
            },
        ))
    }

    /// There's no delete: `isDeleted` marks the category deleted.
    pub async fn update_category(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: UpdateCentralCategoryInput,
    ) -> Result<CentralCategoryResponse> {
        validate(ctx, Resource::MutateCentralItems, &store_id)?;
        let service_context = ctx.service_provider().basic_context()?;
        let nullable = |input: Option<NullableUpdateInput<String>>| {
            input.map(|input| NullableUpdate { value: input.value })
        };
        let UpdateCentralCategoryInput {
            id,
            name,
            description,
            parent_id,
            is_deleted,
        } = input;
        category_response(service_category::update_category(
            &service_context,
            UpdateCategory {
                id,
                name,
                description: nullable(description),
                parent_id: nullable(parent_id),
                is_deleted,
            },
        ))
    }

    /// Puts the item in the category; nothing changes if it's already in it.
    pub async fn assign_item_category(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: CentralItemCategoryInput,
    ) -> Result<CentralItemCategoryResponse> {
        validate(ctx, Resource::MutateCentralItems, &store_id)?;
        let service_context = ctx.service_provider().basic_context()?;
        join_response(service_category::assign_item_category(
            &service_context,
            &input.item_id,
            &input.category_id,
        ))
    }

    /// Takes the item out of the category. The join is kept, marked deleted.
    pub async fn unassign_item_category(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: CentralItemCategoryInput,
    ) -> Result<CentralItemCategoryResponse> {
        validate(ctx, Resource::MutateCentralItems, &store_id)?;
        let service_context = ctx.service_provider().basic_context()?;
        match service_category::unassign_item_category(
            &service_context,
            &input.item_id,
            &input.category_id,
        ) {
            Ok(None) => Ok(CentralItemCategoryResponse::Error(
                CentralItemCategoryError {
                    error: CentralItemCategoryErrorInterface::NotInCategory(RecordNotFound),
                },
            )),
            Ok(Some(join)) => join_response(Ok(join)),
            Err(error) => join_response(Err(error)),
        }
    }
}

fn category_response(
    result: Result<CategoryRow, SaveCategoryError>,
) -> Result<CentralCategoryResponse> {
    use CentralCategoryErrorInterface as Out;
    let error = match result {
        Ok(category) => {
            return Ok(CentralCategoryResponse::Response(CentralCategoryNode {
                category,
            }));
        }
        Err(error) => error,
    };
    let formatted_error = format!("{error:#?}");
    let error = match error {
        SaveCategoryError::CategoryAlreadyExists => Out::CategoryAlreadyExists(RecordAlreadyExist),
        SaveCategoryError::CategoryDoesNotExist => Out::CategoryDoesNotExist(RecordNotFound),
        SaveCategoryError::Rule(rule) => match rule {
            UpsertCategoryError::NameRequired => Out::NameRequired(CentralCategoryNameRequired),
            UpsertCategoryError::DuplicateName { .. } => {
                Out::DuplicateName(UniqueValueViolation(UniqueValueKey::Name))
            }
            UpsertCategoryError::ParentDoesNotExist => {
                Out::ParentDoesNotExist(CentralCategoryParentDoesNotExist)
            }
            UpsertCategoryError::ParentLoop => Out::ParentLoop(CentralCategoryParentLoop),
        },
        SaveCategoryError::DatabaseError(_) => {
            return Err(StandardGraphqlError::InternalError(formatted_error).extend());
        }
    };
    Ok(CentralCategoryResponse::Error(CentralCategoryError {
        error,
    }))
}

fn join_response(
    result: Result<ItemCategoryJoinRow, SetItemCategoryError>,
) -> Result<CentralItemCategoryResponse> {
    use CentralItemCategoryErrorInterface as Out;
    let error = match result {
        Ok(join) => {
            return Ok(CentralItemCategoryResponse::Response(
                CentralItemCategoryJoinNode { join },
            ));
        }
        Err(error) => error,
    };
    let formatted_error = format!("{error:#?}");
    let error = match error {
        SetItemCategoryError::Rule(UpsertItemCategoryJoinError::ItemDoesNotExist) => {
            Out::ItemDoesNotExist(CentralItemDoesNotExist)
        }
        SetItemCategoryError::Rule(UpsertItemCategoryJoinError::CategoryDoesNotExist) => {
            Out::CategoryDoesNotExist(CentralCategoryDoesNotExist)
        }
        SetItemCategoryError::DatabaseError(_) => {
            return Err(StandardGraphqlError::InternalError(formatted_error).extend());
        }
    };
    Ok(CentralItemCategoryResponse::Error(
        CentralItemCategoryError { error },
    ))
}

#[cfg(test)]
mod tests;
