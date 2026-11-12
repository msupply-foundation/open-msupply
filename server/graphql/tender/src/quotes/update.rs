use async_graphql::*;
use graphql_core::{
    ContextExt, generic_inputs::NullableUpdateInput, simple_generic_errors::RecordNotFound,
    standard_graphql_error::StandardGraphqlError::InternalError,
};
use service::{
    NullableUpdate,
    tender_quote::{
        TenderQuoteDetail, UpdateTenderQuoteError as ServiceError,
        UpdateTenderQuoteInput as ServiceInput,
    },
};

use super::{
    errors::{
        TenderQuoteChangeReasonRequired, TenderQuoteCurrencyNotFound,
        TenderQuoteDetailNotMoreThanZero, TenderQuoteDetailRequired, TenderQuoteWeeksNegative,
        TenderQuotesNotReceived,
    },
    quote_write_context,
    types::TenderQuoteNode,
};
use crate::{errors::TenderIsFinalised, evaluation::types::TenderDeliveryMethod};

/// A change to one quote's details, with the reason for it. A detail left out is not changed;
/// a nullable update with no value, or blank text, clears an optional detail
#[derive(InputObject)]
pub struct UpdateTenderQuoteInput {
    pub id: String,
    pub supplier_reference: Option<NullableUpdateInput<String>>,
    pub offered_number_of_packs: Option<f64>,
    pub offered_pack_size: Option<f64>,
    /// In the quote's currency
    pub price_per_pack: Option<f64>,
    pub currency_id: Option<String>,
    pub shelf_life: Option<String>,
    pub manufacturer: Option<String>,
    pub brand_name: Option<NullableUpdateInput<String>>,
    pub country_of_origin: Option<NullableUpdateInput<String>>,
    pub manufacturer_lead_time_weeks: Option<i32>,
    pub delivery_time_weeks: Option<i32>,
    pub delivery_method: Option<TenderDeliveryMethod>,
    pub lead_time_comment: Option<NullableUpdateInput<String>>,
    pub supplier_comment: Option<NullableUpdateInput<String>>,
    /// Why the quote is changed: kept on the quote and in the log
    pub reason: String,
}

fn nullable(update: Option<NullableUpdateInput<String>>) -> Option<NullableUpdate<String>> {
    update.map(|update| NullableUpdate {
        value: update.value,
    })
}

impl UpdateTenderQuoteInput {
    pub fn to_domain(self) -> ServiceInput {
        let UpdateTenderQuoteInput {
            id,
            supplier_reference,
            offered_number_of_packs,
            offered_pack_size,
            price_per_pack,
            currency_id,
            shelf_life,
            manufacturer,
            brand_name,
            country_of_origin,
            manufacturer_lead_time_weeks,
            delivery_time_weeks,
            delivery_method,
            lead_time_comment,
            supplier_comment,
            reason,
        } = self;
        ServiceInput {
            id,
            supplier_reference: nullable(supplier_reference),
            offered_number_of_packs,
            offered_pack_size,
            price_per_pack,
            currency_id,
            shelf_life,
            manufacturer,
            brand_name: nullable(brand_name),
            country_of_origin: nullable(country_of_origin),
            manufacturer_lead_time_weeks,
            delivery_time_weeks,
            delivery_method: delivery_method.map(Into::into),
            lead_time_comment: nullable(lead_time_comment),
            supplier_comment: nullable(supplier_comment),
            reason,
        }
    }
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "&str"))]
pub enum UpdateTenderQuoteErrorInterface {
    /// The quote isn't on one of the store's tenders
    RecordNotFound(RecordNotFound),
    TenderQuotesNotReceived(TenderQuotesNotReceived),
    TenderIsFinalised(TenderIsFinalised),
    TenderQuoteChangeReasonRequired(TenderQuoteChangeReasonRequired),
    TenderQuoteDetailNotMoreThanZero(TenderQuoteDetailNotMoreThanZero),
    TenderQuoteDetailRequired(TenderQuoteDetailRequired),
    TenderQuoteWeeksNegative(TenderQuoteWeeksNegative),
    TenderQuoteCurrencyNotFound(TenderQuoteCurrencyNotFound),
}

#[derive(SimpleObject)]
pub struct UpdateTenderQuoteError {
    pub error: UpdateTenderQuoteErrorInterface,
}

#[derive(Union)]
pub enum UpdateTenderQuoteResponse {
    Error(UpdateTenderQuoteError),
    Response(TenderQuoteNode),
}

pub fn update_tender_quote(
    ctx: &Context<'_>,
    store_id: &str,
    input: UpdateTenderQuoteInput,
) -> Result<UpdateTenderQuoteResponse> {
    let service_context = quote_write_context(ctx, store_id)?;
    map_response(
        ctx.service_provider()
            .tender_quote_service
            .update_tender_quote(&service_context, store_id, input.to_domain()),
    )
}

fn map_response(
    from: Result<TenderQuoteDetail, ServiceError>,
) -> Result<UpdateTenderQuoteResponse> {
    match from {
        Ok(quote) => Ok(UpdateTenderQuoteResponse::Response(
            TenderQuoteNode::from_domain(quote),
        )),
        Err(error) => Ok(UpdateTenderQuoteResponse::Error(UpdateTenderQuoteError {
            error: map_error(error)?,
        })),
    }
}

fn map_error(error: ServiceError) -> Result<UpdateTenderQuoteErrorInterface> {
    use UpdateTenderQuoteErrorInterface as Interface;
    let formatted_error = format!("{error:#?}");

    let structured = match error {
        // A quote on another store's tender isn't one this store can see.
        ServiceError::TenderQuoteDoesNotExist | ServiceError::NotThisStoreTender => {
            Interface::RecordNotFound(RecordNotFound)
        }
        ServiceError::QuotesNotReceived => {
            Interface::TenderQuotesNotReceived(TenderQuotesNotReceived)
        }
        ServiceError::TenderIsFinalised => Interface::TenderIsFinalised(TenderIsFinalised),
        ServiceError::ReasonRequired => {
            Interface::TenderQuoteChangeReasonRequired(TenderQuoteChangeReasonRequired)
        }
        ServiceError::NotMoreThanZero(field) => {
            Interface::TenderQuoteDetailNotMoreThanZero(TenderQuoteDetailNotMoreThanZero(field))
        }
        ServiceError::DetailRequired(field) => {
            Interface::TenderQuoteDetailRequired(TenderQuoteDetailRequired(field))
        }
        ServiceError::NegativeWeeks(field) => {
            Interface::TenderQuoteWeeksNegative(TenderQuoteWeeksNegative(field))
        }
        ServiceError::CurrencyDoesNotExist => {
            Interface::TenderQuoteCurrencyNotFound(TenderQuoteCurrencyNotFound)
        }
        ServiceError::DatabaseError(_) => return Err(InternalError(formatted_error).extend()),
    };

    Ok(structured)
}
