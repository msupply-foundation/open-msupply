use chrono::NaiveDate;
use repository::{
    ActivityLogType, RepositoryError, TenderSupplierRow, TenderSupplierRowRepository,
    TransactionError,
};
use serde::Serialize;

use super::{common::supplier_name, suppliers_locked};
use crate::{
    NullableUpdate,
    activity_log::activity_log_entry_with_diff_keeping,
    service_provider::ServiceContext,
    tender::common::{TenderLookupError, find_store_tender},
};

#[cfg(test)]
mod test;

/// An invited supplier's response details (spec/procurement/sourcing/rules.md, "Supplier
/// response details"). A field left `None` is not changed; a `NullableUpdate` with no value
/// clears it.
#[derive(PartialEq, Debug, Clone, Default)]
pub struct UpdateTenderSupplierInput {
    pub id: String,
    pub date_sent: Option<NullableUpdate<NaiveDate>>,
    pub date_responded: Option<NullableUpdate<NaiveDate>>,
    pub supplier_reference: Option<NullableUpdate<String>>,
    pub valid_until_date: Option<NullableUpdate<NaiveDate>>,
    pub supplier_comment: Option<NullableUpdate<String>>,
    /// For staff only.
    pub notes: Option<NullableUpdate<String>>,
}

#[derive(PartialEq, Debug)]
pub enum UpdateTenderSupplierError {
    TenderSupplierDoesNotExist,
    NotThisStoreTender,
    /// Nothing on a finalised tender can change.
    TenderIsFinalised,
    /// Once an upload to Health Supply Hub has started, the dates sent and responded come from
    /// HSH.
    DatesFromHsh,
    /// The date sent can't be later than today.
    DateSentInFuture,
    /// The date responded can't be later than today.
    DateRespondedInFuture,
    /// The date responded can't be earlier than the date sent.
    DateRespondedBeforeDateSent,
    /// The valid-until date must be later than the date responded, or than the date sent when
    /// there is no date responded.
    ValidUntilDateNotAfterResponse,
    UpdatedRecordNotFound,
    DatabaseError(RepositoryError),
}

/// The response details as a "supplier's response details changed" log entry holds them: only
/// the details that changed, each with its old and new value, and always the supplier's name.
/// Each key is the kebab-case name of the detail's `label.*` translation key.
#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
struct TenderSupplierLog {
    supplier: String,
    date_sent: Option<NaiveDate>,
    date_responded: Option<NaiveDate>,
    supplier_reference: Option<String>,
    #[serde(rename = "valid-until")]
    valid_until_date: Option<NaiveDate>,
    supplier_comment: Option<String>,
    notes: Option<String>,
}

impl TenderSupplierLog {
    fn new(supplier: &str, row: &TenderSupplierRow) -> Self {
        TenderSupplierLog {
            supplier: supplier.to_string(),
            date_sent: row.date_sent,
            date_responded: row.date_responded,
            supplier_reference: row.supplier_reference.clone(),
            valid_until_date: row.valid_until_date,
            supplier_comment: row.supplier_comment.clone(),
            notes: row.notes.clone(),
        }
    }
}

/// Changes an invited supplier's response details. They stay editable until the tender is
/// Finalised. `today` is the user's day.
pub fn update_tender_supplier(
    ctx: &ServiceContext,
    store_id: &str,
    input: UpdateTenderSupplierInput,
    today: NaiveDate,
) -> Result<TenderSupplierRow, UpdateTenderSupplierError> {
    ctx.connection
        .transaction_sync(|connection| {
            let repository = TenderSupplierRowRepository::new(connection);
            let supplier = repository
                .find_one_by_id(&input.id)?
                .ok_or(UpdateTenderSupplierError::TenderSupplierDoesNotExist)?;
            let tender = find_store_tender(connection, store_id, &supplier.tender_id)?;
            if suppliers_locked(&tender) {
                return Err(UpdateTenderSupplierError::TenderIsFinalised);
            }

            let updated = generate(&supplier, input);
            if updated == supplier {
                return Ok(supplier);
            }
            if tender.hsh_upload_started()
                && (updated.date_sent != supplier.date_sent
                    || updated.date_responded != supplier.date_responded)
            {
                return Err(UpdateTenderSupplierError::DatesFromHsh);
            }
            validate_dates(&supplier, &updated, today)?;
            repository.upsert_one(&updated)?;

            let name = supplier_name(connection, &updated)?;
            activity_log_entry_with_diff_keeping(
                ctx,
                ActivityLogType::TenderSupplierUpdated,
                Some(tender.id.clone()),
                Some(&TenderSupplierLog::new(&name, &supplier)),
                &TenderSupplierLog::new(&name, &updated),
                &["supplier"],
            )?;

            repository
                .find_one_by_id(&updated.id)?
                .ok_or(UpdateTenderSupplierError::UpdatedRecordNotFound)
        })
        .map_err(|error: TransactionError<UpdateTenderSupplierError>| error.to_inner_error())
}

fn generate(supplier: &TenderSupplierRow, input: UpdateTenderSupplierInput) -> TenderSupplierRow {
    fn apply<T>(current: Option<T>, update: Option<NullableUpdate<T>>) -> Option<T> {
        match update {
            Some(NullableUpdate { value }) => value,
            None => current,
        }
    }
    let UpdateTenderSupplierInput {
        id: _,
        date_sent,
        date_responded,
        supplier_reference,
        valid_until_date,
        supplier_comment,
        notes,
    } = input;
    let mut updated = supplier.clone();
    updated.date_sent = apply(updated.date_sent, date_sent);
    updated.date_responded = apply(updated.date_responded, date_responded);
    updated.supplier_reference = apply(updated.supplier_reference, supplier_reference);
    updated.valid_until_date = apply(updated.valid_until_date, valid_until_date);
    updated.supplier_comment = apply(updated.supplier_comment, supplier_comment);
    updated.notes = apply(updated.notes, notes);
    updated
}

/// The date rules are checked only for the dates a save changes, so an untouched saved date never
/// blocks a save: a date that was today when it was entered stays valid, and a supplier whose
/// saved dates are already out of order can still have its other details changed. A rule that
/// compares two dates runs when either of them changes, against the other as it is after the
/// change.
fn validate_dates(
    current: &TenderSupplierRow,
    updated: &TenderSupplierRow,
    today: NaiveDate,
) -> Result<(), UpdateTenderSupplierError> {
    use UpdateTenderSupplierError as Error;

    let sent_changed = current.date_sent != updated.date_sent;
    let responded_changed = current.date_responded != updated.date_responded;
    let after_today = |date: Option<NaiveDate>| date.is_some_and(|d| d > today);
    if sent_changed && after_today(updated.date_sent) {
        return Err(Error::DateSentInFuture);
    }
    if responded_changed && after_today(updated.date_responded) {
        return Err(Error::DateRespondedInFuture);
    }
    if (sent_changed || responded_changed)
        && let (Some(sent), Some(responded)) = (updated.date_sent, updated.date_responded)
        && responded < sent
    {
        return Err(Error::DateRespondedBeforeDateSent);
    }
    // The valid-until date is compared with the date responded, or the date sent when there is
    // no date responded.
    let response = |row: &TenderSupplierRow| row.date_responded.or(row.date_sent);
    let valid_until_changed = current.valid_until_date != updated.valid_until_date;
    if (valid_until_changed || response(current) != response(updated))
        && let (Some(valid_until), Some(response)) = (updated.valid_until_date, response(updated))
        && valid_until <= response
    {
        return Err(Error::ValidUntilDateNotAfterResponse);
    }
    Ok(())
}

impl From<RepositoryError> for UpdateTenderSupplierError {
    fn from(error: RepositoryError) -> Self {
        UpdateTenderSupplierError::DatabaseError(error)
    }
}

impl From<TenderLookupError> for UpdateTenderSupplierError {
    fn from(error: TenderLookupError) -> Self {
        match error {
            // An invited supplier always has its tender.
            TenderLookupError::DoesNotExist => {
                UpdateTenderSupplierError::TenderSupplierDoesNotExist
            }
            TenderLookupError::NotThisStore => UpdateTenderSupplierError::NotThisStoreTender,
            TenderLookupError::DatabaseError(error) => {
                UpdateTenderSupplierError::DatabaseError(error)
            }
        }
    }
}
