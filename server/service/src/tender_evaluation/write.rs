//! What every evaluation write shares: the tender must be the store's, and evaluation must be
//! open at its status (spec/procurement/evaluation/rules.md, "Editing by status"). The
//! abilities a write needs are checked by the API layer before it calls the service.

use chrono::NaiveDateTime;
use repository::{
    ItemRowRepository, NameRowRepository, RepositoryError, StorageConnection, TenderLineRow,
    TenderQuoteRow, TenderRow, TenderStatus, TenderSupplierRowRepository,
};
use serde::Serialize;

use super::{
    line::{TenderEvaluationLineInput, get_tender_evaluation_line},
    read::{EvaluationLine, TenderEvaluationReadError},
};
use crate::{
    service_provider::ServiceContext,
    tender::common::{TenderLookupError, find_store_tender},
};

/// Why an evaluation write can't be made on the tender.
#[derive(Debug, PartialEq)]
pub enum EvaluationWriteCheckError {
    TenderDoesNotExist,
    NotThisStoreTender,
    /// Before Responses Received there are no quotes to evaluate.
    EvaluationNotStarted,
    /// At Responses Received, evaluation opens once the response deadline has passed.
    ResponseDeadlineNotPassed {
        response_deadline: NaiveDateTime,
    },
    /// A finalised tender's evaluation can't change.
    TenderIsFinalised,
    DatabaseError(RepositoryError),
}

/// The tender, when it is the store's and its evaluation can be changed at `now`: from
/// Responses Received once the response deadline has passed, through Evaluation and
/// Negotiation & Award, and not once it is Finalised.
pub fn check_evaluation_open(
    connection: &StorageConnection,
    store_id: &str,
    tender_id: &str,
    now: NaiveDateTime,
) -> Result<TenderRow, EvaluationWriteCheckError> {
    let tender = find_store_tender(connection, store_id, tender_id)?;
    match tender.status {
        TenderStatus::Planning | TenderStatus::Confirmed | TenderStatus::Advertised => {
            Err(EvaluationWriteCheckError::EvaluationNotStarted)
        }
        TenderStatus::ResponsesReceived => match tender.response_deadline_datetime {
            // A tender is confirmed only with a response deadline, so one with none has none
            // to wait for.
            Some(response_deadline) if response_deadline > now => {
                Err(EvaluationWriteCheckError::ResponseDeadlineNotPassed { response_deadline })
            }
            _ => Ok(tender),
        },
        TenderStatus::Evaluation | TenderStatus::NegotiationAndAward => Ok(tender),
        TenderStatus::Finalised => Err(EvaluationWriteCheckError::TenderIsFinalised),
    }
}

impl From<RepositoryError> for EvaluationWriteCheckError {
    fn from(error: RepositoryError) -> Self {
        EvaluationWriteCheckError::DatabaseError(error)
    }
}

impl From<TenderLookupError> for EvaluationWriteCheckError {
    fn from(error: TenderLookupError) -> Self {
        match error {
            TenderLookupError::DoesNotExist => EvaluationWriteCheckError::TenderDoesNotExist,
            TenderLookupError::NotThisStore => EvaluationWriteCheckError::NotThisStoreTender,
            TenderLookupError::DatabaseError(error) => {
                EvaluationWriteCheckError::DatabaseError(error)
            }
        }
    }
}

/// The keys every evaluation log entry keeps in its new values, so it names what was judged.
pub(crate) const QUOTE_IDENTITY_KEYS: &[&str] =
    &["supplier", "line-number", "item-code", "item-name"];
pub(crate) const LINE_IDENTITY_KEYS: &[&str] = &["line-number", "item-code", "item-name"];

/// A tender line as a log entry names it: its number, item code and item name.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "kebab-case")]
pub(crate) struct LineIdentity {
    pub line_number: i64,
    pub item_code: String,
    pub item_name: String,
}

impl LineIdentity {
    /// The item name copied onto the line when it was confirmed, or the item's own until then.
    pub(crate) fn of(
        connection: &StorageConnection,
        line: &TenderLineRow,
    ) -> Result<LineIdentity, RepositoryError> {
        let item = ItemRowRepository::new(connection).find_one_by_id(&line.item_id)?;
        let item_code = item
            .as_ref()
            .map(|item| item.code.clone())
            .unwrap_or_default();
        let item_name = line
            .item_name
            .clone()
            .or_else(|| item.map(|item| item.name))
            .unwrap_or_default();
        Ok(LineIdentity {
            line_number: line.line_number,
            item_code,
            item_name,
        })
    }
}

/// The name of the supplier whose quote it is.
pub(crate) fn quote_supplier_name(
    connection: &StorageConnection,
    quote: &TenderQuoteRow,
) -> Result<String, RepositoryError> {
    let Some(supplier) =
        TenderSupplierRowRepository::new(connection).find_one_by_id(&quote.tender_supplier_id)?
    else {
        return Ok(String::new());
    };
    Ok(NameRowRepository::new(connection)
        .find_one_by_id(&supplier.supplier_name_id)?
        .map(|name| name.name)
        .unwrap_or_default())
}

/// Text from the user: blank or only spaces is no text.
pub(crate) fn non_blank(text: Option<String>) -> Option<String> {
    text.filter(|text| !text.trim().is_empty())
}

/// The line as evaluation reads it, after a write: its quotes in supplier-name order, so the
/// marks the server moved are returned with the one changed.
pub(crate) fn line_after_write(
    ctx: &ServiceContext,
    store_id: &str,
    tender_id: &str,
    tender_line_id: &str,
) -> Result<EvaluationLine, TenderEvaluationReadError> {
    get_tender_evaluation_line(
        ctx,
        store_id,
        TenderEvaluationLineInput {
            tender_id: tender_id.to_string(),
            tender_line_id: tender_line_id.to_string(),
            sort: None,
        },
    )
    .map(|detail| detail.line)
}
