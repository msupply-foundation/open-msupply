use crate::{
    invoice_line::validate::check_active_item_exists,
    requisition::common::check_requisition_row_exists,
    requisition_line::{
        common::{check_item_exists_in_requisition, check_requisition_line_exists},
        request_requisition_line::{InsertRequestRequisitionLine, insert::OutError},
    },
    validate::check_other_party_store_is_disabled,
};
use repository::{RequisitionRow, RequisitionStatus, RequisitionType, StorageConnection};

pub fn validate(
    connection: &StorageConnection,
    store_id: &str,
    input: &InsertRequestRequisitionLine,
) -> Result<RequisitionRow, OutError> {
    if (check_requisition_line_exists(connection, &input.id)?).is_some() {
        return Err(OutError::RequisitionLineAlreadyExists);
    }

    let requisition_row = check_requisition_row_exists(connection, &input.requisition_id)?
        .ok_or(OutError::RequisitionDoesNotExist)?;

    if requisition_row.program_id.is_some() {
        return Err(OutError::CannotAddItemToProgramRequisition);
    }

    if requisition_row.store_id != store_id {
        return Err(OutError::NotThisStoreRequisition);
    }

    if requisition_row.r#type != RequisitionType::Request {
        return Err(OutError::NotARequestRequisition);
    }

    if requisition_row.status != RequisitionStatus::Draft {
        return Err(OutError::CannotEditRequisition);
    }

    if check_other_party_store_is_disabled(connection, store_id, &requisition_row.name_id)? {
        return Err(OutError::CannotEditRequisition);
    }

    if (check_item_exists_in_requisition(connection, &input.requisition_id, &input.item_id)?)
        .is_some()
    {
        return Err(OutError::ItemAlreadyExistInRequisition);
    }

    if check_active_item_exists(connection, &input.item_id)?.is_none() {
        return Err(OutError::ItemDoesNotExist);
    }

    Ok(requisition_row)
}
