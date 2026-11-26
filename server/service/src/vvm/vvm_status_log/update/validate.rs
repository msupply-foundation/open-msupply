use repository::{StockLineRowRepository, vvm_status::vvm_status_log_row::VVMStatusLogRow};

use super::{UpdateVVMStatusLogError, UpdateVVMStatusLogInput};
use crate::{StorageConnection, vvm::vvm_status_log::validate::get_vvm_status_log};

pub fn validate(
    input: &UpdateVVMStatusLogInput,
    store_id: &str,
    connection: &StorageConnection,
) -> Result<VVMStatusLogRow, UpdateVVMStatusLogError> {
    let vvm_status_log = get_vvm_status_log(&input.id, connection)?;
    let vvm_status_log = match vvm_status_log {
        Some(vvm_status_log) => vvm_status_log,
        None => return Err(UpdateVVMStatusLogError::VVMStatusLogDoesNotExist),
    };

    // Read the entry's stock line within the store: the entry's own store_id is only the
    // store the request that created it named. Another store's stock reads as not found.
    if StockLineRowRepository::new(connection)
        .find_one_by_id(store_id, &vvm_status_log.stock_line_id)?
        .is_none()
    {
        return Err(UpdateVVMStatusLogError::VVMStatusLogDoesNotExist);
    }

    Ok(vvm_status_log)
}
