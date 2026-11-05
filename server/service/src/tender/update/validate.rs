use repository::{
    CustomFieldFilter, CustomFieldOptionRowRepository, CustomFieldRepository, CustomFieldValueType,
    EqualFilter, RepositoryError, StorageConnection, TenderRow, TenderSourcingType, TenderStatus,
    TenderSupplierRowRepository, TenderTerm,
};

use super::{TenderDetailField, UpdateTenderError, UpdateTenderInput};
use crate::{
    NullableUpdate, custom_field::check_custom_fields_patch, tender::TENDER_CUSTOM_FIELD_SCOPE,
};

/// The custom fields must be the tender scope's, each value of its field's type, and an option
/// field's value one of its options that hasn't been removed.
pub(super) fn validate_custom_fields(
    connection: &StorageConnection,
    input: &UpdateTenderInput,
) -> Result<(), UpdateTenderError> {
    let Some(patch) = &input.custom_fields else {
        return Ok(());
    };
    if let Some(problem) = check_custom_fields_patch(connection, TENDER_CUSTOM_FIELD_SCOPE, patch)?
    {
        return Err(problem.into());
    }

    for (key, value) in patch {
        let Some(option_id) = value.as_str() else {
            continue;
        };
        let field = CustomFieldRepository::new(connection)
            .query_by_filter(CustomFieldFilter {
                key: Some(EqualFilter::equal_to(key.clone())),
                ..Default::default()
            })?
            .pop();
        let Some(field) = field else { continue };
        if field.custom_field.value_type != CustomFieldValueType::Option {
            continue;
        }
        let is_option = CustomFieldOptionRowRepository::new(connection)
            .find_many_by_custom_field_ids(std::slice::from_ref(&field.custom_field.id))?
            .into_iter()
            .any(|option| option.id == option_id && option.deleted_datetime.is_none());
        if !is_option {
            return Err(UpdateTenderError::UnknownCustomFieldOption {
                key: key.clone(),
                value: option_id.to_string(),
            });
        }
    }
    Ok(())
}

/// Checks a change that alters the tender: `updated` is `tender` with the input applied.
pub(super) fn validate_change(
    connection: &StorageConnection,
    tender: &TenderRow,
    updated: &TenderRow,
    input: &UpdateTenderInput,
) -> Result<(), UpdateTenderError> {
    match tender.status {
        TenderStatus::Finalised => return Err(UpdateTenderError::TenderIsFinalised),
        TenderStatus::Planning => {}
        // After Planning, only the notes can change.
        TenderStatus::Confirmed
        | TenderStatus::Advertised
        | TenderStatus::ResponsesReceived
        | TenderStatus::Evaluation
        | TenderStatus::NegotiationAndAward => {
            if let Some(field) = changed_fields(tender, updated)
                .into_iter()
                .find(|field| *field != TenderDetailField::Notes)
            {
                return Err(UpdateTenderError::FieldReadOnly(field));
            }
        }
    }

    let is_direct = updated.sourcing_type == TenderSourcingType::DirectContracting;
    if is_direct && gives_value(&input.method) {
        return Err(UpdateTenderError::MethodNotAllowedForDirectContracting);
    }
    if is_direct
        && tender.sourcing_type != TenderSourcingType::DirectContracting
        && invited_supplier_count(connection, &tender.id)? > 1
    {
        return Err(UpdateTenderError::TooManySuppliersForDirectContracting);
    }

    let gives_period = gives_value(&input.contract_period_years)
        || gives_value(&input.contract_period_months)
        || gives_value(&input.contract_period_days);
    if gives_period {
        if updated.term != Some(TenderTerm::ContractPeriod) {
            return Err(UpdateTenderError::ContractPeriodNeedsContractPeriodTerm);
        }
        let parts = [
            updated.contract_period_years,
            updated.contract_period_months,
            updated.contract_period_days,
        ];
        let any_negative = parts.iter().any(|part| part.is_some_and(|part| part < 0));
        let any_positive = parts.iter().any(|part| part.is_some_and(|part| part > 0));
        if any_negative || !any_positive {
            return Err(UpdateTenderError::InvalidContractPeriod);
        }
    }
    if gives_value(&input.contract_end_date) && updated.term != Some(TenderTerm::ContractEndDate) {
        return Err(UpdateTenderError::ContractEndDateNeedsContractEndDateTerm);
    }

    Ok(())
}

fn gives_value<T>(update: &Option<NullableUpdate<T>>) -> bool {
    matches!(update, Some(NullableUpdate { value: Some(_) }))
}

fn invited_supplier_count(
    connection: &StorageConnection,
    tender_id: &str,
) -> Result<usize, RepositoryError> {
    Ok(TenderSupplierRowRepository::new(connection)
        .find_many_by_tender_id(tender_id)?
        .len())
}

/// The details that differ between the two, in the plan's field order.
pub(super) fn changed_fields(tender: &TenderRow, updated: &TenderRow) -> Vec<TenderDetailField> {
    use TenderDetailField as Field;
    let candidates = [
        (
            Field::SourcingType,
            tender.sourcing_type != updated.sourcing_type,
        ),
        (Field::Reference, tender.reference != updated.reference),
        (
            Field::Description,
            tender.description != updated.description,
        ),
        (Field::Method, tender.method != updated.method),
        (Field::Incoterm, tender.incoterm != updated.incoterm),
        (Field::Workflow, tender.workflow != updated.workflow),
        (
            Field::CustomFields,
            tender.custom_fields != updated.custom_fields,
        ),
        (
            Field::PlannedAdvertisementDatetime,
            tender.planned_advertisement_datetime != updated.planned_advertisement_datetime,
        ),
        (
            Field::ResponseDeadlineDatetime,
            tender.response_deadline_datetime != updated.response_deadline_datetime,
        ),
        (Field::Term, tender.term != updated.term),
        (
            Field::ContractPeriod,
            tender.contract_period_years != updated.contract_period_years
                || tender.contract_period_months != updated.contract_period_months
                || tender.contract_period_days != updated.contract_period_days,
        ),
        (
            Field::ContractEndDate,
            tender.contract_end_date != updated.contract_end_date,
        ),
        (Field::Notes, tender.notes != updated.notes),
    ];
    candidates
        .into_iter()
        .filter_map(|(field, changed)| changed.then_some(field))
        .collect()
}
