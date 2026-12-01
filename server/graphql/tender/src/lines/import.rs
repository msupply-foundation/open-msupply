use async_graphql::*;
use graphql_core::{
    ContextExt,
    simple_generic_errors::{RecordBelongsToAnotherStore, RecordNotFound},
    standard_graphql_error::StandardGraphqlError,
};
use repository::{EqualFilter, TenderLineRow};
use service::tender_line::{
    ImportTenderLineInput as ServiceLineInput, ImportTenderLinesError as ServiceError,
    ImportTenderLinesInput as ServiceInput,
};

use super::{
    insert::{self, InsertErrorInterface},
    lines_connector,
    types::{TenderLineConnector, TenderLineQuantityInput},
};
use crate::{errors::TenderNotInPlanning, mutations::mutate_tender_context};

/// One row of the file, as the review left it
#[derive(InputObject)]
pub struct ImportTenderLineInput {
    pub id: String,
    /// An item visible in the store
    pub item_id: String,
    pub quantity: Option<TenderLineQuantityInput>,
    pub supply_conditions: Option<String>,
    pub internal_comment: Option<String>,
}

#[derive(InputObject)]
pub struct ImportTenderLinesInput {
    pub tender_id: String,
    /// The name of the file the rows came from, for the tender's log
    pub file_name: String,
    /// The name of the master list the rows came from, when they did: the tender's log names
    /// it in place of the file name
    pub master_list_name: Option<String>,
    /// In the file's row order
    pub lines: Vec<ImportTenderLineInput>,
}

impl ImportTenderLinesInput {
    pub fn to_domain(self) -> ServiceInput {
        let ImportTenderLinesInput {
            tender_id,
            file_name,
            master_list_name,
            lines,
        } = self;
        ServiceInput {
            tender_id,
            file_name,
            master_list_name,
            lines: lines
                .into_iter()
                .map(
                    |ImportTenderLineInput {
                         id,
                         item_id,
                         quantity,
                         supply_conditions,
                         internal_comment,
                     }| ServiceLineInput {
                        id,
                        item_id,
                        quantity: quantity.unwrap_or_default().to_domain(),
                        supply_conditions,
                        internal_comment,
                    },
                )
                .collect(),
        }
    }
}

/// A row the server rejects as it would reject the line added on its own. No line is added
pub struct ImportTenderLineRejected {
    pub index: usize,
    pub id: String,
    pub error: InsertErrorInterface,
}

#[Object]
impl ImportTenderLineRejected {
    pub async fn description(&self) -> &str {
        "A row can't be added, so no line was added"
    }

    /// The row's place in the input, from 0
    pub async fn index(&self) -> usize {
        self.index
    }

    /// The row's line id
    pub async fn id(&self) -> &str {
        &self.id
    }

    /// Why the row can't be added
    pub async fn error(&self) -> &InsertErrorInterface {
        &self.error
    }
}

#[derive(Interface)]
#[graphql(name = "ImportTenderLinesErrorInterface")]
#[graphql(field(name = "description", ty = "&str"))]
pub enum ImportErrorInterface {
    RecordNotFound(RecordNotFound),
    RecordBelongsToAnotherStore(RecordBelongsToAnotherStore),
    TenderNotInPlanning(TenderNotInPlanning),
    ImportTenderLineRejected(ImportTenderLineRejected),
}

#[derive(SimpleObject)]
#[graphql(name = "ImportTenderLinesError")]
pub struct ImportError {
    pub error: ImportErrorInterface,
}

#[derive(Union)]
#[graphql(name = "ImportTenderLinesResponse")]
pub enum ImportResponse {
    Error(ImportError),
    /// The lines added, in the rows' order
    Response(TenderLineConnector),
}

/// Adds a line for each row, numbered after the existing lines in the rows' order, or none
/// when any row is rejected. Existing lines aren't changed
pub fn import_tender_lines(
    ctx: &Context<'_>,
    store_id: &str,
    input: ImportTenderLinesInput,
) -> Result<ImportResponse> {
    let service_context = mutate_tender_context(ctx, store_id)?;
    let tender_id = input.tender_id.clone();
    let result = ctx
        .service_provider()
        .tender_line_service
        .import_tender_lines(&service_context, store_id, input.to_domain());
    map_response(ctx, store_id, &tender_id, result)
}

fn map_response(
    ctx: &Context<'_>,
    store_id: &str,
    tender_id: &str,
    from: Result<Vec<TenderLineRow>, ServiceError>,
) -> Result<ImportResponse> {
    match from {
        Ok(lines) => {
            let ids = lines.into_iter().map(|line| line.id).collect();
            Ok(ImportResponse::Response(lines_connector(
                ctx,
                store_id,
                tender_id,
                Some(EqualFilter::equal_any(ids)),
            )?))
        }
        Err(error) => Ok(ImportResponse::Error(ImportError {
            error: map_error(error)?,
        })),
    }
}

fn map_error(error: ServiceError) -> Result<ImportErrorInterface> {
    use ImportErrorInterface as Interface;
    let formatted_error = format!("{error:#?}");

    let structured = match error {
        ServiceError::TenderDoesNotExist => Interface::RecordNotFound(RecordNotFound),
        ServiceError::NotThisStoreTender => {
            Interface::RecordBelongsToAnotherStore(RecordBelongsToAnotherStore)
        }
        ServiceError::TenderNotInPlanning => Interface::TenderNotInPlanning(TenderNotInPlanning),
        ServiceError::LineRejected { index, id, error } => {
            Interface::ImportTenderLineRejected(ImportTenderLineRejected {
                index,
                id,
                error: insert::map_error(error)?,
            })
        }
        ServiceError::DatabaseError(_) => {
            return Err(StandardGraphqlError::InternalError(formatted_error).extend());
        }
    };
    Ok(structured)
}
