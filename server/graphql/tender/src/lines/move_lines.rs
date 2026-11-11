use async_graphql::*;
use graphql_core::{
    ContextExt,
    simple_generic_errors::{RecordBelongsToAnotherStore, RecordNotFound},
    standard_graphql_error::StandardGraphqlError,
};
use repository::TenderLineRow;
use service::tender_line::{
    MoveTenderLinesError as ServiceError, MoveTenderLinesInput as ServiceInput,
};

use super::{
    errors::{TenderLineNotOnTender, TenderLineNumberOutOfRange},
    lines_connector,
    types::TenderLineConnector,
};
use crate::{errors::TenderNotInPlanning, mutations::mutate_tender_context};

#[derive(InputObject)]
pub struct MoveTenderLinesInput {
    pub tender_id: String,
    /// The lines to move. They keep their order among themselves
    pub ids: Vec<String>,
    /// Where the first moved line goes: from 1 to the number of lines less the number moved,
    /// plus 1
    pub line_number: i64,
}

#[derive(Interface)]
#[graphql(name = "MoveTenderLinesErrorInterface")]
#[graphql(field(name = "description", ty = "&str"))]
pub enum MoveErrorInterface {
    RecordNotFound(RecordNotFound),
    RecordBelongsToAnotherStore(RecordBelongsToAnotherStore),
    TenderNotInPlanning(TenderNotInPlanning),
    TenderLineNotOnTender(TenderLineNotOnTender),
    TenderLineNumberOutOfRange(TenderLineNumberOutOfRange),
}

#[derive(SimpleObject)]
#[graphql(name = "MoveTenderLinesError")]
pub struct MoveError {
    pub error: MoveErrorInterface,
}

#[derive(Union)]
#[graphql(name = "MoveTenderLinesResponse")]
pub enum MoveResponse {
    Error(MoveError),
    /// Every line of the tender, renumbered
    Response(TenderLineConnector),
}

/// Moves the lines to a line number and renumbers every line to match
pub fn move_tender_lines(
    ctx: &Context<'_>,
    store_id: &str,
    input: MoveTenderLinesInput,
) -> Result<MoveResponse> {
    let service_context = mutate_tender_context(ctx, store_id)?;
    let MoveTenderLinesInput {
        tender_id,
        ids,
        line_number,
    } = input;
    let result = ctx
        .service_provider()
        .tender_line_service
        .move_tender_lines(
            &service_context,
            store_id,
            ServiceInput {
                tender_id: tender_id.clone(),
                ids,
                line_number,
            },
        );
    map_response(ctx, store_id, &tender_id, result)
}

fn map_response(
    ctx: &Context<'_>,
    store_id: &str,
    tender_id: &str,
    from: Result<Vec<TenderLineRow>, ServiceError>,
) -> Result<MoveResponse> {
    match from {
        Ok(_) => Ok(MoveResponse::Response(lines_connector(
            ctx, store_id, tender_id, None,
        )?)),
        Err(error) => Ok(MoveResponse::Error(MoveError {
            error: map_error(error)?,
        })),
    }
}

fn map_error(error: ServiceError) -> Result<MoveErrorInterface> {
    use MoveErrorInterface as Interface;
    let formatted_error = format!("{error:#?}");

    let structured = match error {
        ServiceError::TenderDoesNotExist => Interface::RecordNotFound(RecordNotFound),
        ServiceError::NotThisStoreTender => {
            Interface::RecordBelongsToAnotherStore(RecordBelongsToAnotherStore)
        }
        ServiceError::TenderNotInPlanning => Interface::TenderNotInPlanning(TenderNotInPlanning),
        ServiceError::TenderLineDoesNotExist(id) => {
            Interface::TenderLineNotOnTender(TenderLineNotOnTender(id))
        }
        ServiceError::LineNumberOutOfRange { max } => {
            Interface::TenderLineNumberOutOfRange(TenderLineNumberOutOfRange { max })
        }
        ServiceError::DatabaseError(_) => {
            return Err(StandardGraphqlError::InternalError(formatted_error).extend());
        }
    };
    Ok(structured)
}
