use chrono::{NaiveDate, NaiveDateTime};
use repository::{
    ActivityLogType, CustomFieldValueType, Incoterm, RepositoryError, TenderMethod, TenderRow,
    TenderRowRepository, TenderSourcingType, TenderTerm, TenderWorkflow, TransactionError,
};

use crate::{
    NullableUpdate,
    activity_log::activity_log_entry_with_diff,
    custom_field::CustomFieldPatchProblem,
    service_provider::ServiceContext,
    tender::common::{TenderLookupError, find_store_tender_for_update},
};

mod generate;
mod log;
#[cfg(test)]
mod test;
mod validate;

use generate::generate;
use log::TenderDetailsLog;
use validate::{validate_change, validate_custom_fields};

/// The plan details (spec/procurement/plan/rules.md, "Tender details"). A field left `None` is
/// not changed; a `NullableUpdate` with no value clears it.
#[derive(PartialEq, Debug, Clone, Default)]
pub struct UpdateTenderInput {
    pub id: String,
    pub sourcing_type: Option<TenderSourcingType>,
    pub reference: Option<NullableUpdate<String>>,
    pub description: Option<NullableUpdate<String>>,
    pub method: Option<NullableUpdate<TenderMethod>>,
    pub incoterm: Option<NullableUpdate<Incoterm>>,
    pub workflow: Option<TenderWorkflow>,
    /// Merged into `tender.custom_fields`, the category among them; a null value deletes the key.
    pub custom_fields: Option<serde_json::Map<String, serde_json::Value>>,
    pub planned_advertisement_datetime: Option<NullableUpdate<NaiveDateTime>>,
    pub response_deadline_datetime: Option<NullableUpdate<NaiveDateTime>>,
    pub term: Option<NullableUpdate<TenderTerm>>,
    pub contract_period_years: Option<NullableUpdate<i32>>,
    pub contract_period_months: Option<NullableUpdate<i32>>,
    pub contract_period_days: Option<NullableUpdate<i32>>,
    pub contract_end_date: Option<NullableUpdate<NaiveDate>>,
    pub notes: Option<NullableUpdate<String>>,
}

/// A plan detail, named by an error when a change to it is rejected.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TenderDetailField {
    SourcingType,
    Reference,
    Description,
    Method,
    Incoterm,
    Workflow,
    /// The custom fields, the category among them.
    CustomFields,
    PlannedAdvertisementDatetime,
    ResponseDeadlineDatetime,
    Term,
    ContractPeriod,
    ContractEndDate,
    Notes,
}

#[derive(PartialEq, Debug)]
pub enum UpdateTenderError {
    TenderDoesNotExist,
    NotThisStoreTender,
    /// Nothing on a finalised tender can change.
    TenderIsFinalised,
    /// The detail is read only at the tender's status: after Planning, only the notes change.
    FieldReadOnly(TenderDetailField),
    /// A direct-contracting tender has no method.
    MethodNotAllowedForDirectContracting,
    /// A direct-contracting tender has at most one invited supplier.
    TooManySuppliersForDirectContracting,
    /// Each part 0 or more, and at least one more than 0.
    InvalidContractPeriod,
    /// A contract period is kept only while the term is contract period.
    ContractPeriodNeedsContractPeriodTerm,
    /// A contract end date is kept only while the term is contract end date.
    ContractEndDateNeedsContractEndDateTerm,
    UnknownCustomFieldKey(String),
    InvalidCustomFieldValue {
        key: String,
        expected: CustomFieldValueType,
    },
    /// The value isn't one of the field's options, such as a category the organisation
    /// doesn't have.
    UnknownCustomFieldOption {
        key: String,
        value: String,
    },
    UpdatedRecordNotFound,
    DatabaseError(RepositoryError),
}

pub fn update_tender(
    ctx: &ServiceContext,
    store_id: &str,
    input: UpdateTenderInput,
) -> Result<TenderRow, UpdateTenderError> {
    ctx.connection
        .transaction_sync(|connection| {
            let tender = find_store_tender_for_update(connection, store_id, &input.id)?;
            validate_custom_fields(connection, &input)?;
            let updated = generate(&tender, &input);
            if updated == tender {
                return Ok(tender);
            }
            validate_change(connection, &tender, &updated, &input)?;

            let repository = TenderRowRepository::new(connection);
            repository.upsert_one(&updated)?;

            activity_log_entry_with_diff(
                ctx,
                ActivityLogType::TenderDetailsChanged,
                Some(updated.id.clone()),
                Some(&TenderDetailsLog::from(&tender)),
                &TenderDetailsLog::from(&updated),
            )?;

            repository
                .find_one_by_id(&updated.id)?
                .ok_or(UpdateTenderError::UpdatedRecordNotFound)
        })
        .map_err(|error: TransactionError<UpdateTenderError>| error.to_inner_error())
}

impl From<RepositoryError> for UpdateTenderError {
    fn from(error: RepositoryError) -> Self {
        UpdateTenderError::DatabaseError(error)
    }
}

impl From<TenderLookupError> for UpdateTenderError {
    fn from(error: TenderLookupError) -> Self {
        match error {
            TenderLookupError::DoesNotExist => UpdateTenderError::TenderDoesNotExist,
            TenderLookupError::NotThisStore => UpdateTenderError::NotThisStoreTender,
            TenderLookupError::DatabaseError(error) => UpdateTenderError::DatabaseError(error),
        }
    }
}

impl From<CustomFieldPatchProblem> for UpdateTenderError {
    fn from(problem: CustomFieldPatchProblem) -> Self {
        match problem {
            CustomFieldPatchProblem::UnknownKey(key) => {
                UpdateTenderError::UnknownCustomFieldKey(key)
            }
            CustomFieldPatchProblem::WrongValueType { key, expected } => {
                UpdateTenderError::InvalidCustomFieldValue { key, expected }
            }
        }
    }
}
