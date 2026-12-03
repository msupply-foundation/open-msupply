use crate::invoice::{
    UpdatePrescriptionStatus, can_cancel_invoice, check_invoice_exists, check_invoice_is_editable,
    check_invoice_store, check_invoice_type, check_status_change,
    custom_fields::check_invoice_custom_fields_patch, is_generated_dispensation,
};
use crate::validate::check_patient_exists;
use repository::{
    ClinicianLinkRowRepository, ClinicianRowRepository, ClinicianRowRepositoryTrait, EqualFilter,
    InvoiceLineFilter, InvoiceLineRepository, InvoiceLineType, RepositoryError,
};
use repository::{InvoiceRow, InvoiceType, StorageConnection};

use super::{UpdatePrescription, UpdatePrescriptionError};

pub fn validate(
    connection: &StorageConnection,
    store_id: &str,
    patch: &UpdatePrescription,
) -> Result<(InvoiceRow, bool), UpdatePrescriptionError> {
    use UpdatePrescriptionError::*;

    let invoice = check_invoice_exists(&patch.id, connection)?.ok_or(InvoiceDoesNotExist)?;
    if !check_invoice_store(&invoice, store_id) {
        return Err(NotThisStoreInvoice);
    }
    // "Verified" prescriptions can be updated to "Cancelled", which is the one
    // exception to normal "is_editable" rules.
    let is_editable = match &patch.status {
        // Trying to cancel, so we just check if we can we cancel this invoice
        Some(UpdatePrescriptionStatus::Cancelled) => can_cancel_invoice(&invoice),
        // Otherwise, check if invoice is editable
        _ => check_invoice_is_editable(&invoice),
    };

    if !is_editable {
        return Err(InvoiceIsNotEditable);
    }

    if !check_invoice_type(&invoice, InvoiceType::Prescription) {
        return Err(NotAPrescriptionInvoice);
    }

    if let Some(properties) = &patch.custom_fields
        && let Some(problem) =
            check_invoice_custom_fields_patch(connection, &invoice.r#type, properties)?
    {
        return Err(problem.into());
    }

    if let Some(clinician_id) = &patch.clinician_id
        && !check_clinician_exists(connection, &clinician_id.value)?
    {
        return Err(ClinicianDoesNotExist);
    }

    if let Some(field) = changed_prescriber_field(connection, &invoice, patch)? {
        return Err(CannotChangePrescriberField(field));
    }
    // Status check
    let status_changed = check_status_change(&invoice, patch.full_status());

    if let Some(patient_id) = &patch.patient_id {
        check_patient_exists(connection, patient_id)?.ok_or(PatientDoesNotExist)?;
    }

    if patch.backdated_datetime.is_some() {
        // Check if we have any lines allocated to this invoice, if so we can't backdate.
        // Service lines hold no stock, so they don't stop it.
        let line_count = InvoiceLineRepository::new(connection).count(Some(
            InvoiceLineFilter::new()
                .invoice_id(EqualFilter::equal_to(patch.id.to_string()))
                .r#type(InvoiceLineType::Service.not_equal_to()),
        ))?;
        if line_count > 0 {
            return Err(CantBackDate(
                "Can't backdate as invoice has allocated lines".to_string(),
            ));
        }
    }

    Ok((invoice, status_changed))
}

/// The first field the prescriber owns that this patch would CHANGE — `None`
/// when there is nothing to refuse (see `is_generated_dispensation`).
///
/// Re-sending a value the invoice already holds is not a change and passes. The
/// rule is that these cannot be CHANGED, not that they cannot be mentioned — so
/// a client that echoes unchanged fields alongside a real edit, or retries a
/// save, is not refused for fields it never touched. Both front ends do exactly
/// that: the legacy client builds its patch by spreading whatever the caller
/// passed.
fn changed_prescriber_field(
    connection: &StorageConnection,
    invoice: &InvoiceRow,
    patch: &UpdatePrescription,
) -> Result<Option<&'static str>, RepositoryError> {
    if !is_generated_dispensation(invoice) {
        return Ok(None);
    }

    if matches!(&patch.patient_id, Some(patient_id) if *patient_id != invoice.name_id) {
        return Ok(Some("patient"));
    }

    if let Some(diagnosis_id) = &patch.diagnosis_id
        && diagnosis_id.value != invoice.diagnosis_id
    {
        return Ok(Some("diagnosis"));
    }

    if let Some(clinician_id) = &patch.clinician_id {
        // The invoice holds the LINK id; the patch carries a clinician id, and
        // the two only coincide until someone merges two clinicians. Resolve
        // before comparing, so a merged clinician echoed back reads as
        // unchanged rather than as an edit.
        let current = match &invoice.clinician_link_id {
            None => None,
            Some(link_id) => ClinicianLinkRowRepository::new(connection)
                .find_one_by_id(link_id)?
                .map(|link| link.clinician_id),
        };
        if clinician_id.value != current {
            return Ok(Some("clinician"));
        }
    }

    Ok(None)
}

fn check_clinician_exists(
    connection: &StorageConnection,
    clinician_id: &Option<String>,
) -> Result<bool, RepositoryError> {
    let result = match clinician_id {
        None => true,
        Some(clinician_id) => ClinicianRowRepository::new(connection)
            .find_one_by_id(clinician_id)?
            .is_some(),
    };

    Ok(result)
}
