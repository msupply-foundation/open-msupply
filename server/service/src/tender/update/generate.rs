use repository::{TenderAdvertisingRoute, TenderMethod, TenderRow, TenderSourcingType, TenderTerm};

use super::UpdateTenderInput;
use crate::{custom_field::apply_custom_fields_patch, nullable_update};

/// The tender with the input applied, and the details that follow from it.
pub(super) fn generate(tender: &TenderRow, input: &UpdateTenderInput) -> TenderRow {
    let UpdateTenderInput {
        id: _,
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
    } = input.clone();
    let mut updated = tender.clone();

    let became_direct = sourcing_type == Some(TenderSourcingType::DirectContracting)
        && tender.sourcing_type != TenderSourcingType::DirectContracting;
    if let Some(sourcing_type) = sourcing_type {
        updated.sourcing_type = sourcing_type;
    }
    updated.method = nullable_update(&method, updated.method);
    // Direct contracting has no method; one given with the change is rejected by validation.
    if became_direct {
        updated.method = None;
        // A direct-contracting tender is always sent by the user, to its one supplier.
        updated.advertising_route = Some(TenderAdvertisingRoute::Other);
    }
    let became_rfq =
        updated.method == Some(TenderMethod::Rfq) && tender.method != Some(TenderMethod::Rfq);

    updated.reference = nullable_update(&reference, updated.reference);
    updated.description = nullable_update(&description, updated.description);
    updated.incoterm = nullable_update(&incoterm, updated.incoterm);
    if let Some(workflow) = workflow {
        updated.workflow = workflow;
    }
    updated.custom_fields = apply_custom_fields_patch(updated.custom_fields, custom_fields);
    updated.planned_advertisement_datetime = nullable_update(
        &planned_advertisement_datetime,
        updated.planned_advertisement_datetime,
    );
    updated.response_deadline_datetime = nullable_update(
        &response_deadline_datetime,
        updated.response_deadline_datetime,
    );
    updated.notes = nullable_update(&notes, updated.notes);

    // A tender with no term chosen yet becomes a one-off purchase when it becomes RFQ or direct
    // contracting. A term it already has, No term included, or one given with the change, is
    // kept.
    updated.term = nullable_update(&term, updated.term);
    if term.is_none() && updated.term.is_none() && (became_rfq || became_direct) {
        updated.term = Some(TenderTerm::OneOff);
    }

    updated.contract_period_years =
        nullable_update(&contract_period_years, updated.contract_period_years);
    updated.contract_period_months =
        nullable_update(&contract_period_months, updated.contract_period_months);
    updated.contract_period_days =
        nullable_update(&contract_period_days, updated.contract_period_days);
    updated.contract_end_date = nullable_update(&contract_end_date, updated.contract_end_date);

    // Months alone hold the period: giving or clearing them clears any years and days the row
    // has, so a period can't be stored as, say, 1 year and 36 months.
    if contract_period_months.is_some() {
        updated.contract_period_years = None;
        updated.contract_period_days = None;
    }

    // Choosing another term clears the period and the end date it doesn't use.
    if updated.term != tender.term {
        if updated.term != Some(TenderTerm::ContractPeriod) {
            updated.contract_period_years = None;
            updated.contract_period_months = None;
            updated.contract_period_days = None;
        }
        if updated.term != Some(TenderTerm::ContractEndDate) {
            updated.contract_end_date = None;
        }
    }

    updated
}
