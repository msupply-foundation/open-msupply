use async_graphql::*;
use chrono::{DateTime, NaiveDate, Utc};
use graphql_core::{
    ContextExt,
    generic_inputs::NullableUpdateInput,
    simple_generic_errors::{RecordBelongsToAnotherStore, RecordNotFound},
    standard_graphql_error::StandardGraphqlError::InternalError,
};
use repository::TenderRow;
use service::{
    NullableUpdate,
    tender::{UpdateTenderError as ServiceError, UpdateTenderInput as ServiceInput},
};

use super::mutate_tender_context;
use crate::{
    errors::{
        ContractEndDateNeedsContractEndDateTerm, ContractPeriodNeedsContractPeriodTerm,
        InvalidContractPeriod, MethodNotAllowedForDirectContracting, TenderFieldReadOnly,
        TenderInvalidCustomFieldValue, TenderIsFinalised, TenderUnknownCustomFieldKey,
        TenderUnknownCustomFieldOption, TooManySuppliersForDirectContracting,
    },
    queries::parse_time_zone,
    types::{Incoterm, TenderMethod, TenderNode, TenderSourcingType, TenderTerm, TenderWorkflow},
};

/// Sets or clears a value: a missing `value` clears it.
#[derive(InputObject, Clone)]
#[graphql(concrete(name = "NullableTenderMethodUpdate", params(TenderMethod)))]
#[graphql(concrete(name = "NullableIncotermUpdate", params(Incoterm)))]
#[graphql(concrete(name = "NullableTenderTermUpdate", params(TenderTerm)))]
pub struct NullableEnumUpdate<T: InputType> {
    pub value: Option<T>,
}

/// The plan details. A field left out is not changed; a nullable update with no value clears
/// the field.
#[derive(InputObject)]
#[graphql(name = "UpdateTenderInput")]
pub struct UpdateInput {
    pub id: String,
    /// Changing to direct contracting clears the method
    pub sourcing_type: Option<TenderSourcingType>,
    pub reference: Option<NullableUpdateInput<String>>,
    pub description: Option<NullableUpdateInput<String>>,
    pub method: Option<NullableEnumUpdate<TenderMethod>>,
    pub incoterm: Option<NullableEnumUpdate<Incoterm>>,
    pub workflow: Option<TenderWorkflow>,
    /// Merged into the tender's custom fields, the category among them; a null value deletes
    /// the key
    pub custom_fields: Option<Json<serde_json::Map<String, serde_json::Value>>>,
    pub planned_advertisement_datetime: Option<NullableUpdateInput<DateTime<Utc>>>,
    pub response_deadline_datetime: Option<NullableUpdateInput<DateTime<Utc>>>,
    /// Choosing another term clears the contract period and end date
    pub term: Option<NullableEnumUpdate<TenderTerm>>,
    pub contract_period_years: Option<NullableUpdateInput<i32>>,
    pub contract_period_months: Option<NullableUpdateInput<i32>>,
    pub contract_period_days: Option<NullableUpdateInput<i32>>,
    pub contract_end_date: Option<NullableUpdateInput<NaiveDate>>,
    pub notes: Option<NullableUpdateInput<String>>,
}

fn nullable<T, U: From<T>>(update: Option<NullableUpdateInput<T>>) -> Option<NullableUpdate<U>>
where
    T: InputType,
{
    update.map(|update| NullableUpdate {
        value: update.value.map(U::from),
    })
}

fn nullable_enum<T, U: From<T>>(update: Option<NullableEnumUpdate<T>>) -> Option<NullableUpdate<U>>
where
    T: InputType,
{
    update.map(|update| NullableUpdate {
        value: update.value.map(U::from),
    })
}

fn nullable_datetime(
    update: Option<NullableUpdateInput<DateTime<Utc>>>,
) -> Option<NullableUpdate<chrono::NaiveDateTime>> {
    update.map(|update| NullableUpdate {
        value: update.value.map(|datetime| datetime.naive_utc()),
    })
}

impl UpdateInput {
    pub fn to_domain(self) -> ServiceInput {
        let UpdateInput {
            id,
            sourcing_type,
            reference,
            description,
            method,
            incoterm,
            workflow,
            custom_fields,
            planned_advertisement_datetime,
            response_deadline_datetime,
            term,
            contract_period_years,
            contract_period_months,
            contract_period_days,
            contract_end_date,
            notes,
        } = self;

        ServiceInput {
            id,
            sourcing_type: sourcing_type.map(Into::into),
            reference: nullable(reference),
            description: nullable(description),
            method: nullable_enum(method),
            incoterm: nullable_enum(incoterm),
            workflow: workflow.map(Into::into),
            custom_fields: custom_fields.map(|json| json.0),
            planned_advertisement_datetime: nullable_datetime(planned_advertisement_datetime),
            response_deadline_datetime: nullable_datetime(response_deadline_datetime),
            term: nullable_enum(term),
            contract_period_years: nullable(contract_period_years),
            contract_period_months: nullable(contract_period_months),
            contract_period_days: nullable(contract_period_days),
            contract_end_date: nullable(contract_end_date),
            notes: nullable(notes),
        }
    }
}

#[derive(Interface)]
#[graphql(name = "UpdateTenderErrorInterface")]
#[graphql(field(name = "description", ty = "&str"))]
pub enum UpdateErrorInterface {
    RecordNotFound(RecordNotFound),
    RecordBelongsToAnotherStore(RecordBelongsToAnotherStore),
    TenderIsFinalised(TenderIsFinalised),
    TenderFieldReadOnly(TenderFieldReadOnly),
    MethodNotAllowedForDirectContracting(MethodNotAllowedForDirectContracting),
    TooManySuppliersForDirectContracting(TooManySuppliersForDirectContracting),
    InvalidContractPeriod(InvalidContractPeriod),
    ContractPeriodNeedsContractPeriodTerm(ContractPeriodNeedsContractPeriodTerm),
    ContractEndDateNeedsContractEndDateTerm(ContractEndDateNeedsContractEndDateTerm),
    TenderUnknownCustomFieldKey(TenderUnknownCustomFieldKey),
    TenderInvalidCustomFieldValue(TenderInvalidCustomFieldValue),
    TenderUnknownCustomFieldOption(TenderUnknownCustomFieldOption),
}

#[derive(SimpleObject)]
#[graphql(name = "UpdateTenderError")]
pub struct UpdateError {
    pub error: UpdateErrorInterface,
}

#[derive(Union)]
#[graphql(name = "UpdateTenderResponse")]
pub enum UpdateResponse {
    Error(UpdateError),
    Response(TenderNode),
}

pub fn update_tender(
    ctx: &Context<'_>,
    store_id: &str,
    input: UpdateInput,
) -> Result<UpdateResponse> {
    let service_context = mutate_tender_context(ctx, store_id)?;
    map_response(ctx.service_provider().tender_service.update_tender(
        &service_context,
        store_id,
        input.to_domain(),
    ))
}

fn map_response(from: Result<TenderRow, ServiceError>) -> Result<UpdateResponse> {
    match from {
        Ok(tender) => Ok(UpdateResponse::Response(TenderNode::from_domain(
            tender,
            parse_time_zone(None)?,
        ))),
        Err(error) => Ok(UpdateResponse::Error(UpdateError {
            error: map_error(error)?,
        })),
    }
}

fn map_error(error: ServiceError) -> Result<UpdateErrorInterface> {
    use UpdateErrorInterface as Interface;
    let formatted_error = format!("{error:#?}");

    let structured = match error {
        ServiceError::TenderDoesNotExist => Interface::RecordNotFound(RecordNotFound),
        ServiceError::NotThisStoreTender => {
            Interface::RecordBelongsToAnotherStore(RecordBelongsToAnotherStore)
        }
        ServiceError::TenderIsFinalised => Interface::TenderIsFinalised(TenderIsFinalised),
        ServiceError::FieldReadOnly(field) => {
            Interface::TenderFieldReadOnly(TenderFieldReadOnly(field.into()))
        }
        ServiceError::MethodNotAllowedForDirectContracting => {
            Interface::MethodNotAllowedForDirectContracting(MethodNotAllowedForDirectContracting)
        }
        ServiceError::TooManySuppliersForDirectContracting => {
            Interface::TooManySuppliersForDirectContracting(TooManySuppliersForDirectContracting)
        }
        ServiceError::InvalidContractPeriod => {
            Interface::InvalidContractPeriod(InvalidContractPeriod)
        }
        ServiceError::ContractPeriodNeedsContractPeriodTerm => {
            Interface::ContractPeriodNeedsContractPeriodTerm(ContractPeriodNeedsContractPeriodTerm)
        }
        ServiceError::ContractEndDateNeedsContractEndDateTerm => {
            Interface::ContractEndDateNeedsContractEndDateTerm(
                ContractEndDateNeedsContractEndDateTerm,
            )
        }
        ServiceError::UnknownCustomFieldKey(key) => {
            Interface::TenderUnknownCustomFieldKey(TenderUnknownCustomFieldKey(key))
        }
        ServiceError::InvalidCustomFieldValue { key, expected } => {
            Interface::TenderInvalidCustomFieldValue(TenderInvalidCustomFieldValue {
                key,
                expected,
            })
        }
        ServiceError::UnknownCustomFieldOption { key, value } => {
            Interface::TenderUnknownCustomFieldOption(TenderUnknownCustomFieldOption { key, value })
        }
        ServiceError::UpdatedRecordNotFound | ServiceError::DatabaseError(_) => {
            return Err(InternalError(formatted_error).extend());
        }
    };

    Ok(structured)
}
