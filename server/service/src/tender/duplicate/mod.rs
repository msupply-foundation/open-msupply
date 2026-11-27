use chrono::Utc;
use repository::{
    ActivityLogType, EqualFilter, NumberRowType, RepositoryError, StorageConnection,
    TenderLineFilter, TenderLineRepository, TenderLineRow, TenderLineRowRepository, TenderRow,
    TenderRowRepository, TenderStatus, TenderTerm, TransactionError,
};
use util::uuid::uuid;

use crate::{
    InputWithResult,
    activity_log::activity_log_entry,
    number::next_number,
    service_provider::ServiceContext,
    tender::common::{TenderLookupError, can_create_tenders_in_store, find_store_tender},
};

#[cfg(test)]
mod test;

#[derive(PartialEq, Debug)]
pub enum DuplicateTenderError {
    TenderDoesNotExist,
    NotThisStoreTender,
    /// The store isn't hosted by the central server.
    NotACentralServerStore,
    DatabaseError(RepositoryError),
}

/// Each tender gets its own copy, in its own transaction. A tender at any status can be
/// duplicated, Finalised included.
pub fn duplicate_tenders(
    ctx: &ServiceContext,
    store_id: &str,
    ids: Vec<String>,
) -> Vec<InputWithResult<String, Result<TenderRow, DuplicateTenderError>>> {
    ids.into_iter()
        .map(|id| InputWithResult {
            result: duplicate_tender(ctx, store_id, &id),
            input: id,
        })
        .collect()
}

pub fn duplicate_tender(
    ctx: &ServiceContext,
    store_id: &str,
    id: &str,
) -> Result<TenderRow, DuplicateTenderError> {
    ctx.connection
        .transaction_sync(|connection| {
            let original = find_store_tender(connection, store_id, id)?;
            if !can_create_tenders_in_store(connection, store_id)? {
                return Err(DuplicateTenderError::NotACentralServerStore);
            }

            let copy = generate_copy(connection, &ctx.user_id, &original)?;
            TenderRowRepository::new(connection).upsert_one(&copy)?;
            copy_lines(connection, &original.id, &copy.id)?;

            // The entry names the original, so the copy can be tied to it.
            activity_log_entry(
                ctx,
                ActivityLogType::TenderCreated,
                Some(copy.id.clone()),
                Some(original.tender_number.to_string()),
                None,
            )?;

            Ok(copy)
        })
        .map_err(|error: TransactionError<DuplicateTenderError>| error.to_inner_error())
}

/// What is bought and how is copied; everything that belongs to the original's run is left
/// out (spec/procurement/overview/rules.md, "Duplicating tenders").
fn generate_copy(
    connection: &StorageConnection,
    user_id: &str,
    original: &TenderRow,
) -> Result<TenderRow, RepositoryError> {
    let TenderRow {
        id: _,
        store_id,
        tender_number: _,
        status: _,
        sourcing_type,
        advertising_route,
        description,
        method,
        term,
        contract_period_years,
        contract_period_months,
        contract_period_days,
        contract_end_date: _,
        incoterm,
        notes: _,
        reference: _,
        response_deadline_datetime: _,
        planned_advertisement_datetime: _,
        workflow,
        custom_fields,
        created_datetime: _,
        created_by: _,
        confirmed_datetime: _,
        confirmed_by: _,
        finalise_reason: _,
        finalise_comment: _,
        advertised_datetime: _,
        responses_received_datetime: _,
        evaluation_datetime: _,
        negotiation_and_award_datetime: _,
        finalised_datetime: _,
        exchange_rates_confirmed_datetime: _,
        hsh_uploaded_datetime: _,
        hsh_uploaded_by: _,
        hsh_upload_started_datetime: _,
    } = original.clone();

    // The contract period is kept only while the term is a contract period.
    let is_contract_period = term == Some(TenderTerm::ContractPeriod);
    let period = |part: Option<i32>| part.filter(|_| is_contract_period);

    Ok(TenderRow {
        id: uuid(),
        tender_number: next_number(connection, &NumberRowType::Tender, &store_id)?,
        store_id,
        status: TenderStatus::Planning,
        sourcing_type,
        advertising_route,
        description: description.map(|description| format!("{description} (copy)")),
        method,
        term,
        contract_period_years: period(contract_period_years),
        contract_period_months: period(contract_period_months),
        contract_period_days: period(contract_period_days),
        incoterm,
        notes: Some(format!("Duplicated from tender {}", original.tender_number)),
        workflow,
        // The category and any other custom field values.
        custom_fields,
        created_datetime: Utc::now().naive_utc(),
        created_by: user_id.to_string(),
        ..Default::default()
    })
}

/// The lines in the same order and with the same numbers, each with the details a planner
/// enters: its item, quantity, supply conditions, internal comment and estimated price. A copy
/// is in Planning, so the item details kept at the original's confirmation are left blank, and
/// the evaluation's note and ranking stay with the original.
fn copy_lines(
    connection: &StorageConnection,
    original_id: &str,
    copy_id: &str,
) -> Result<(), RepositoryError> {
    let lines = TenderLineRepository::new(connection).query_by_filter(
        TenderLineFilter::new().tender_id(EqualFilter::equal_to(original_id.to_string())),
    )?;
    let repository = TenderLineRowRepository::new(connection);
    for line in lines {
        repository.upsert_one(&TenderLineRow {
            id: uuid(),
            tender_id: copy_id.to_string(),
            line_number: line.line_number,
            item_id: line.item_id,
            pack_size: line.pack_size,
            number_of_packs: line.number_of_packs,
            total_quantity: line.total_quantity,
            supply_conditions: line.supply_conditions,
            internal_comment: line.internal_comment,
            estimated_price_per_unit: line.estimated_price_per_unit,
            ..Default::default()
        })?;
    }
    Ok(())
}

impl From<RepositoryError> for DuplicateTenderError {
    fn from(error: RepositoryError) -> Self {
        DuplicateTenderError::DatabaseError(error)
    }
}

impl From<TenderLookupError> for DuplicateTenderError {
    fn from(error: TenderLookupError) -> Self {
        match error {
            TenderLookupError::DoesNotExist => DuplicateTenderError::TenderDoesNotExist,
            TenderLookupError::NotThisStore => DuplicateTenderError::NotThisStoreTender,
            TenderLookupError::DatabaseError(error) => DuplicateTenderError::DatabaseError(error),
        }
    }
}
