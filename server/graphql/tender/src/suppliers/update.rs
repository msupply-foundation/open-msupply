use async_graphql::*;
use chrono::NaiveDate;
use graphql_core::{
    ContextExt,
    generic_inputs::NullableUpdateInput,
    simple_generic_errors::{RecordBelongsToAnotherStore, RecordNotFound},
    standard_graphql_error::StandardGraphqlError::InternalError,
};
use service::{
    NullableUpdate,
    tender::today_in_time_zone,
    tender_supplier::{
        UpdateTenderSupplierError as ServiceError, UpdateTenderSupplierInput as ServiceInput,
    },
};

use super::{
    errors::{
        DateRespondedBeforeDateSent, DateRespondedInFuture, DateSentInFuture,
        TenderSupplierDatesFromHsh, ValidUntilDateNotAfterResponse,
    },
    query::tender_suppliers_with_details,
    types::TenderSupplierNode,
};
use crate::{
    errors::TenderIsFinalised, mutations::mutate_tender_context, queries::parse_time_zone,
};

/// An invited supplier's response details. A field left out is not changed; a nullable update
/// with no value clears it.
#[derive(InputObject)]
pub struct UpdateTenderSupplierInput {
    pub id: String,
    pub date_sent: Option<NullableUpdateInput<NaiveDate>>,
    pub date_responded: Option<NullableUpdateInput<NaiveDate>>,
    pub supplier_reference: Option<NullableUpdateInput<String>>,
    pub valid_until_date: Option<NullableUpdateInput<NaiveDate>>,
    pub supplier_comment: Option<NullableUpdateInput<String>>,
    /// For staff only
    pub notes: Option<NullableUpdateInput<String>>,
}

fn nullable<T: InputType>(update: Option<NullableUpdateInput<T>>) -> Option<NullableUpdate<T>> {
    update.map(|update| NullableUpdate {
        value: update.value,
    })
}

impl UpdateTenderSupplierInput {
    pub fn to_domain(self) -> ServiceInput {
        let UpdateTenderSupplierInput {
            id,
            date_sent,
            date_responded,
            supplier_reference,
            valid_until_date,
            supplier_comment,
            notes,
        } = self;
        ServiceInput {
            id,
            date_sent: nullable(date_sent),
            date_responded: nullable(date_responded),
            supplier_reference: nullable(supplier_reference),
            valid_until_date: nullable(valid_until_date),
            supplier_comment: nullable(supplier_comment),
            notes: nullable(notes),
        }
    }
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "&str"))]
pub enum UpdateTenderSupplierErrorInterface {
    RecordNotFound(RecordNotFound),
    RecordBelongsToAnotherStore(RecordBelongsToAnotherStore),
    TenderIsFinalised(TenderIsFinalised),
    TenderSupplierDatesFromHsh(TenderSupplierDatesFromHsh),
    DateSentInFuture(DateSentInFuture),
    DateRespondedInFuture(DateRespondedInFuture),
    DateRespondedBeforeDateSent(DateRespondedBeforeDateSent),
    ValidUntilDateNotAfterResponse(ValidUntilDateNotAfterResponse),
}

#[derive(SimpleObject)]
pub struct UpdateTenderSupplierError {
    pub error: UpdateTenderSupplierErrorInterface,
}

#[derive(Union)]
pub enum UpdateTenderSupplierResponse {
    Error(UpdateTenderSupplierError),
    Response(TenderSupplierNode),
}

pub fn update_tender_supplier(
    ctx: &Context<'_>,
    store_id: &str,
    input: UpdateTenderSupplierInput,
    timezone_offset: Option<i32>,
) -> Result<UpdateTenderSupplierResponse> {
    let today = today_in_time_zone(&parse_time_zone(timezone_offset)?);
    let service_context = mutate_tender_context(ctx, store_id)?;
    let result = ctx
        .service_provider()
        .tender_supplier_service
        .update_tender_supplier(&service_context, store_id, input.to_domain(), today);

    let updated = match result {
        Ok(row) => row,
        Err(error) => {
            return Ok(UpdateTenderSupplierResponse::Error(
                UpdateTenderSupplierError {
                    error: map_error(error)?,
                },
            ));
        }
    };
    let supplier =
        tender_suppliers_with_details(ctx, &service_context, store_id, &updated.tender_id)?
            .into_iter()
            .find(|supplier| supplier.tender_supplier.id == updated.id)
            .ok_or_else(|| InternalError("Updated supplier not found".to_string()).extend())?;
    Ok(UpdateTenderSupplierResponse::Response(
        TenderSupplierNode::from_domain(supplier),
    ))
}

fn map_error(error: ServiceError) -> Result<UpdateTenderSupplierErrorInterface> {
    use UpdateTenderSupplierErrorInterface as Interface;
    let formatted_error = format!("{error:#?}");

    let structured = match error {
        ServiceError::TenderSupplierDoesNotExist => Interface::RecordNotFound(RecordNotFound),
        ServiceError::NotThisStoreTender => {
            Interface::RecordBelongsToAnotherStore(RecordBelongsToAnotherStore)
        }
        ServiceError::TenderIsFinalised => Interface::TenderIsFinalised(TenderIsFinalised),
        ServiceError::DatesFromHsh => {
            Interface::TenderSupplierDatesFromHsh(TenderSupplierDatesFromHsh)
        }
        ServiceError::DateSentInFuture => Interface::DateSentInFuture(DateSentInFuture),
        ServiceError::DateRespondedInFuture => {
            Interface::DateRespondedInFuture(DateRespondedInFuture)
        }
        ServiceError::DateRespondedBeforeDateSent => {
            Interface::DateRespondedBeforeDateSent(DateRespondedBeforeDateSent)
        }
        ServiceError::ValidUntilDateNotAfterResponse => {
            Interface::ValidUntilDateNotAfterResponse(ValidUntilDateNotAfterResponse)
        }
        ServiceError::UpdatedRecordNotFound | ServiceError::DatabaseError(_) => {
            return Err(InternalError(formatted_error).extend());
        }
    };

    Ok(structured)
}
