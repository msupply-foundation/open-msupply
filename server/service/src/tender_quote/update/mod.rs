//! Changing one of a supplier's quotes (spec/procurement/sourcing/rules.md, "Changing a
//! supplier's quotes" and "A quote's details"; spec/procurement/rules.md, "Activity log").

use repository::{
    ActivityLogType, CurrencyRowRepository, RepositoryError, TenderDeliveryMethod, TenderQuoteRow,
    TenderQuoteRowRepository, TransactionError,
};

use super::{
    TenderQuoteDetail,
    log::{QUOTE_CHANGE_KEPT_KEYS, QuoteIdentity, QuoteLog},
    query::quote_details,
    write::{QuoteWriteCheckError, check_quote_changeable, reason_given},
};
use crate::{
    NullableUpdate, activity_log::activity_log_entry_with_diff_keeping,
    service_provider::ServiceContext, tender_evaluation::rerank_line_after_cost_change,
    tender_exchange_rate::add_tender_exchange_rate_for_currency,
};

#[cfg(test)]
mod test;

/// A change to a quote's details, with the reason for it. A detail left `None` is not changed;
/// a nullable update with no value, or blank text, clears an optional detail.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct UpdateTenderQuoteInput {
    pub id: String,
    pub supplier_reference: Option<NullableUpdate<String>>,
    pub offered_number_of_packs: Option<f64>,
    pub offered_pack_size: Option<f64>,
    pub price_per_pack: Option<f64>,
    pub currency_id: Option<String>,
    pub shelf_life: Option<String>,
    pub manufacturer: Option<String>,
    pub brand_name: Option<NullableUpdate<String>>,
    pub country_of_origin: Option<NullableUpdate<String>>,
    pub manufacturer_lead_time_weeks: Option<i32>,
    pub delivery_time_weeks: Option<i32>,
    pub delivery_method: Option<TenderDeliveryMethod>,
    pub lead_time_comment: Option<NullableUpdate<String>>,
    pub supplier_comment: Option<NullableUpdate<String>>,
    pub reason: String,
}

/// A detail of a quote a change can be rejected for.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TenderQuoteDetailField {
    OfferedNumberOfPacks,
    OfferedPackSize,
    PricePerPack,
    ShelfLife,
    Manufacturer,
    ManufacturerLeadTimeWeeks,
    DeliveryTimeWeeks,
}

#[derive(Debug, PartialEq)]
pub enum UpdateTenderQuoteError {
    TenderQuoteDoesNotExist,
    NotThisStoreTender,
    /// Quotes are changed from Responses Received on.
    QuotesNotReceived,
    TenderIsFinalised,
    /// Every change to a quote needs a reason.
    ReasonRequired,
    /// The offered number of packs, offered pack size and price per pack are more than 0.
    NotMoreThanZero(TenderQuoteDetailField),
    /// The shelf life and the manufacturer can't be blank.
    DetailRequired(TenderQuoteDetailField),
    /// The lead and delivery times are 0 weeks or more.
    NegativeWeeks(TenderQuoteDetailField),
    /// Not one of open mSupply's currencies.
    CurrencyDoesNotExist,
    DatabaseError(RepositoryError),
}

/// Changes the quote's details, keeping its evaluation outcome and preferred mark. A change to
/// its price, pack size or currency re-ranks its line while the line's ranks follow cost, and a
/// currency the tender has no rate for gets open mSupply's. The change is logged twice, against
/// the tender and against the quote, as a diff of the quote that always names the supplier, the
/// line and the reason. A change that leaves every detail as it was changes nothing and isn't
/// logged.
pub fn update_tender_quote(
    ctx: &ServiceContext,
    store_id: &str,
    input: UpdateTenderQuoteInput,
) -> Result<TenderQuoteDetail, UpdateTenderQuoteError> {
    let quote_id = input.id.clone();
    ctx.connection
        .transaction_sync(|connection| {
            let checked = check_quote_changeable(connection, store_id, &input.id)?;
            let reason =
                reason_given(&input.reason).ok_or(UpdateTenderQuoteError::ReasonRequired)?;
            validate(connection, &input)?;

            let old = checked.quote;
            let mut new = generate(&old, &input);
            if same_details(&old, &new) {
                return Ok(());
            }
            new.change_reason = Some(reason);
            TenderQuoteRowRepository::new(connection).upsert_one(&new)?;

            if new.currency_id != old.currency_id {
                add_tender_exchange_rate_for_currency(
                    connection,
                    &checked.tender.id,
                    &new.currency_id,
                )?;
            }
            let cost_changed = new.price_per_pack != old.price_per_pack
                || new.offered_pack_size != old.offered_pack_size
                || new.currency_id != old.currency_id;
            if cost_changed {
                rerank_line_after_cost_change(connection, &checked.line.id)?;
            }

            // Read back, so the entry holds a rank the re-ranking moved.
            let new = TenderQuoteRowRepository::new(connection)
                .find_one_by_id(&new.id)?
                .ok_or(RepositoryError::NotFound)?;
            let identity = QuoteIdentity::of(connection, &new, &checked.line)?;
            let old_log = QuoteLog::new(connection, &identity, &old)?;
            let new_log = QuoteLog::new(connection, &identity, &new)?;
            for record_id in [&checked.tender.id, &new.id] {
                activity_log_entry_with_diff_keeping(
                    ctx,
                    ActivityLogType::TenderQuoteChanged,
                    Some(record_id.clone()),
                    Some(&old_log),
                    &new_log,
                    QUOTE_CHANGE_KEPT_KEYS,
                )?;
            }
            Ok(())
        })
        .map_err(|error: TransactionError<UpdateTenderQuoteError>| error.to_inner_error())?;

    let quote = TenderQuoteRowRepository::new(&ctx.connection)
        .find_one_by_id(&quote_id)?
        .ok_or(UpdateTenderQuoteError::TenderQuoteDoesNotExist)?;
    quote_details(&ctx.connection, vec![quote])?
        .pop()
        .ok_or(UpdateTenderQuoteError::TenderQuoteDoesNotExist)
}

/// Each given detail is checked as a loaded quote's is (spec/procurement/sourcing/rules.md, "A
/// quote's details").
fn validate(
    connection: &repository::StorageConnection,
    input: &UpdateTenderQuoteInput,
) -> Result<(), UpdateTenderQuoteError> {
    use TenderQuoteDetailField::*;
    use UpdateTenderQuoteError::*;
    for (field, value) in [
        (OfferedNumberOfPacks, input.offered_number_of_packs),
        (OfferedPackSize, input.offered_pack_size),
        (PricePerPack, input.price_per_pack),
    ] {
        if let Some(value) = value
            && !(value.is_finite() && value > 0.0)
        {
            return Err(NotMoreThanZero(field));
        }
    }
    for (field, value) in [
        (ShelfLife, &input.shelf_life),
        (Manufacturer, &input.manufacturer),
    ] {
        if let Some(value) = value
            && value.trim().is_empty()
        {
            return Err(DetailRequired(field));
        }
    }
    for (field, value) in [
        (
            ManufacturerLeadTimeWeeks,
            input.manufacturer_lead_time_weeks,
        ),
        (DeliveryTimeWeeks, input.delivery_time_weeks),
    ] {
        if let Some(value) = value
            && value < 0
        {
            return Err(NegativeWeeks(field));
        }
    }
    if let Some(currency_id) = &input.currency_id
        && CurrencyRowRepository::new(connection)
            .find_one_by_id(currency_id)?
            .is_none()
    {
        return Err(CurrencyDoesNotExist);
    }
    Ok(())
}

/// Optional text from the user: blank or only spaces is no text.
fn optional_text(update: &Option<NullableUpdate<String>>, old: &Option<String>) -> Option<String> {
    match update {
        Some(NullableUpdate { value }) => value
            .as_ref()
            .filter(|text| !text.trim().is_empty())
            .map(|text| text.trim().to_string()),
        None => old.clone(),
    }
}

fn generate(old: &TenderQuoteRow, input: &UpdateTenderQuoteInput) -> TenderQuoteRow {
    let text = |value: &Option<String>, old: &String| {
        value
            .as_ref()
            .map(|value| value.trim().to_string())
            .unwrap_or_else(|| old.clone())
    };
    TenderQuoteRow {
        supplier_reference: optional_text(&input.supplier_reference, &old.supplier_reference),
        offered_number_of_packs: input
            .offered_number_of_packs
            .unwrap_or(old.offered_number_of_packs),
        offered_pack_size: input.offered_pack_size.unwrap_or(old.offered_pack_size),
        price_per_pack: input.price_per_pack.unwrap_or(old.price_per_pack),
        currency_id: input
            .currency_id
            .clone()
            .unwrap_or_else(|| old.currency_id.clone()),
        shelf_life: text(&input.shelf_life, &old.shelf_life),
        manufacturer: text(&input.manufacturer, &old.manufacturer),
        brand_name: optional_text(&input.brand_name, &old.brand_name),
        country_of_origin: optional_text(&input.country_of_origin, &old.country_of_origin),
        manufacturer_lead_time_weeks: input
            .manufacturer_lead_time_weeks
            .unwrap_or(old.manufacturer_lead_time_weeks),
        delivery_time_weeks: input.delivery_time_weeks.unwrap_or(old.delivery_time_weeks),
        delivery_method: input.delivery_method.unwrap_or(old.delivery_method),
        lead_time_comment: optional_text(&input.lead_time_comment, &old.lead_time_comment),
        supplier_comment: optional_text(&input.supplier_comment, &old.supplier_comment),
        ..old.clone()
    }
}

/// Whether the two hold the same details the supplier offered.
fn same_details(old: &TenderQuoteRow, new: &TenderQuoteRow) -> bool {
    old == &TenderQuoteRow {
        change_reason: old.change_reason.clone(),
        ..new.clone()
    }
}

impl From<RepositoryError> for UpdateTenderQuoteError {
    fn from(error: RepositoryError) -> Self {
        UpdateTenderQuoteError::DatabaseError(error)
    }
}

impl From<QuoteWriteCheckError> for UpdateTenderQuoteError {
    fn from(error: QuoteWriteCheckError) -> Self {
        match error {
            QuoteWriteCheckError::TenderQuoteDoesNotExist => {
                UpdateTenderQuoteError::TenderQuoteDoesNotExist
            }
            QuoteWriteCheckError::NotThisStoreTender => UpdateTenderQuoteError::NotThisStoreTender,
            QuoteWriteCheckError::QuotesNotReceived => UpdateTenderQuoteError::QuotesNotReceived,
            QuoteWriteCheckError::TenderIsFinalised => UpdateTenderQuoteError::TenderIsFinalised,
            QuoteWriteCheckError::DatabaseError(error) => {
                UpdateTenderQuoteError::DatabaseError(error)
            }
        }
    }
}
