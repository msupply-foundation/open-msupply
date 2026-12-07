use repository::{
    ItemRowRepository, Requisition, StorageConnection,
    requisition_row::{RequisitionStatus, RequisitionType},
};

use crate::requisition::requisition_supply_status::RequisitionLineSupplyStatus;
use crate::requisition::{
    common::check_requisition_exists, requisition_supply_status::get_requisitions_supply_statuses,
};
use crate::validate::check_other_party_store_is_disabled;

use super::{CreateRequisitionShipment, OutError};

pub fn validate(
    connection: &StorageConnection,
    store_id: &str,
    input: &CreateRequisitionShipment,
) -> Result<(Requisition, Vec<RequisitionLineSupplyStatus>), OutError> {
    let requisition = check_requisition_exists(connection, &input.response_requisition_id)?
        .ok_or(OutError::RequisitionDoesNotExist)?;
    let requisition_row = &requisition.requisition_row;
    if requisition_row.store_id != store_id {
        return Err(OutError::NotThisStoreRequisition);
    }

    if requisition_row.r#type != RequisitionType::Response {
        return Err(OutError::NotAResponseRequisition);
    }

    if requisition_row.status != RequisitionStatus::New {
        return Err(OutError::CannotEditRequisition);
    }

    if check_other_party_store_is_disabled(connection, store_id, &requisition_row.name_id)? {
        return Err(OutError::CannotEditRequisition);
    }

    let supply_statuses =
        get_requisitions_supply_statuses(connection, vec![requisition_row.id.clone()])?;

    let remaining_to_supply =
        RequisitionLineSupplyStatus::lines_remaining_to_supply(supply_statuses);
    // An inactive item takes no placeholder, so it's left out; with only those remaining,
    // there's nothing to raise.
    let item_ids = remaining_to_supply
        .iter()
        .map(|line| line.item_id().to_string())
        .collect();
    let active_item_ids: Vec<String> = ItemRowRepository::new(connection)
        .find_many_active_by_id(&item_ids)?
        .into_iter()
        .map(|item| item.id)
        .collect();
    let remaining_to_supply: Vec<_> = remaining_to_supply
        .into_iter()
        .filter(|line| active_item_ids.iter().any(|id| id == line.item_id()))
        .collect();

    if remaining_to_supply.is_empty() {
        return Err(OutError::NothingRemainingToSupply);
    }

    Ok((requisition, remaining_to_supply))
}
