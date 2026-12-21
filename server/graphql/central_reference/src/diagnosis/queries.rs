use crate::validate;
use async_graphql::*;
use chrono::NaiveDate;
use graphql_core::{ContextExt, standard_graphql_error::StandardGraphqlError};
use repository::DiagnosisRow;
use service::{auth::Resource, central_records::diagnosis};

pub struct CentralDiagnosisNode {
    pub diagnosis: DiagnosisRow,
}

#[Object]
impl CentralDiagnosisNode {
    pub async fn id(&self) -> &str {
        &self.diagnosis.id
    }

    pub async fn code(&self) -> &str {
        &self.diagnosis.code
    }

    pub async fn description(&self) -> &str {
        &self.diagnosis.description
    }

    pub async fn notes(&self) -> &Option<String> {
        &self.diagnosis.notes
    }

    /// Chosen on prescriptions until this date (not on it); none for no end.
    pub async fn valid_till(&self) -> Option<NaiveDate> {
        self.diagnosis.valid_till
    }
}

#[derive(SimpleObject)]
pub struct CentralDiagnosisConnector {
    pub total_count: u32,
    pub nodes: Vec<CentralDiagnosisNode>,
}

pub fn diagnoses(ctx: &Context<'_>, store_id: &str) -> Result<CentralDiagnosisConnector> {
    validate(ctx, Resource::QueryCentralRecords, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let diagnoses = diagnosis::diagnoses(&service_context)
        .map_err(StandardGraphqlError::from_repository_error)?;
    Ok(CentralDiagnosisConnector {
        total_count: diagnoses.len() as u32,
        nodes: diagnoses
            .into_iter()
            .map(|diagnosis| CentralDiagnosisNode { diagnosis })
            .collect(),
    })
}
