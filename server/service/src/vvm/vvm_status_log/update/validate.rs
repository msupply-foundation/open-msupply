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

    // Check the store of the stock the entry is for: the entry's own store_id
    // is only the store the request that created it named
    let stock_line = StockLineRowRepository::new(connection)
        .find_one_by_id_any_store(&vvm_status_log.stock_line_id)?;
    if stock_line.is_none_or(|stock_line| stock_line.store_id != store_id) {
        return Err(UpdateVVMStatusLogError::VVMStatusLogDoesNotBelongToStore);
    }

    Ok(vvm_status_log)
}
