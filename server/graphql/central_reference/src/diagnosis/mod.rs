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
pub struct CentralDiagnosisQueries;

#[Object]
impl CentralDiagnosisQueries {
    /// Every diagnosis, past its validTill or not.
    pub async fn diagnoses(
        &self,
        ctx: &Context<'_>,
        store_id: String,
    ) -> Result<CentralDiagnosisConnector> {
        diagnoses(ctx, &store_id)
    }
}

#[derive(Default, Clone)]
pub struct CentralDiagnosisMutations;

#[Object]
impl CentralDiagnosisMutations {
    pub async fn insert_diagnosis(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: InsertCentralDiagnosisInput,
    ) -> Result<InsertCentralDiagnosisResponse> {
        insert_diagnosis(ctx, &store_id, input)
    }

    pub async fn update_diagnosis(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: UpdateCentralDiagnosisInput,
    ) -> Result<UpdateCentralDiagnosisResponse> {
        update_diagnosis(ctx, &store_id, input)
    }

    /// Refused while a prescription or prescription request refers to it: end it with
    /// validTill instead.
    pub async fn delete_diagnosis(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        id: String,
    ) -> Result<DeleteCentralDiagnosisResponse> {
        delete_diagnosis(ctx, &store_id, &id)
    }
}

pub struct CentralDiagnosisCodeRequired;
#[Object]
impl CentralDiagnosisCodeRequired {
    pub async fn description(&self) -> &str {
        "A diagnosis needs a code"
    }
}

pub struct CentralDiagnosisDescriptionRequired;
#[Object]
impl CentralDiagnosisDescriptionRequired {
    pub async fn description(&self) -> &str {
        "A diagnosis needs a description"
    }
}

#[cfg(test)]
mod tests;
