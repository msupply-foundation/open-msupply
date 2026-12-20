mod delete;
mod insert;
mod queries;
mod update;

use async_graphql::*;
pub use delete::*;
pub use insert::*;
pub use queries::*;
pub use update::*;

#[derive(Default, Clone)]
pub struct CentralAbbreviationQueries;

#[Object]
impl CentralAbbreviationQueries {
    /// Every abbreviation.
    pub async fn abbreviations(
        &self,
        ctx: &Context<'_>,
        store_id: String,
    ) -> Result<CentralAbbreviationConnector> {
        abbreviations(ctx, &store_id)
    }
}

#[derive(Default, Clone)]
pub struct CentralAbbreviationMutations;

#[Object]
impl CentralAbbreviationMutations {
    pub async fn insert_abbreviation(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: InsertCentralAbbreviationInput,
    ) -> Result<InsertCentralAbbreviationResponse> {
        insert_abbreviation(ctx, &store_id, input)
    }

    pub async fn update_abbreviation(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: UpdateCentralAbbreviationInput,
    ) -> Result<UpdateCentralAbbreviationResponse> {
        update_abbreviation(ctx, &store_id, input)
    }

    /// Nothing refers to an abbreviation, so it's deleted outright.
    pub async fn delete_abbreviation(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        id: String,
    ) -> Result<DeleteCentralAbbreviationResponse> {
        delete_abbreviation(ctx, &store_id, &id)
    }
}

pub struct CentralAbbreviationTextRequired;
#[Object]
impl CentralAbbreviationTextRequired {
    pub async fn description(&self) -> &str {
        "An abbreviation needs its text"
    }
}

pub struct CentralAbbreviationExpansionRequired;
#[Object]
impl CentralAbbreviationExpansionRequired {
    pub async fn description(&self) -> &str {
        "An abbreviation needs the text it expands to"
    }
}

#[cfg(test)]
mod tests;
