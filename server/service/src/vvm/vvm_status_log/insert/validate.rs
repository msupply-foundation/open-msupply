use repository::{StockLineRow, StockLineRowRepository, StorageConnection};

use crate::vvm::vvm_status_log::validate::{check_vvm_status_exists, get_vvm_status_log};

use super::{InsertVVMStatusLogError, InsertVVMStatusLogInput};

/// The stock line the status is for, read within the store: another store's stock line is
/// `StockLineDoesNotExist`, as an unknown id is.
pub fn validate(
    input: &InsertVVMStatusLogInput,
    store_id: &str,
    connection: &StorageConnection,
) -> Result<StockLineRow, InsertVVMStatusLogError> {
    let vvm_status_log = get_vvm_status_log(&input.id, connection)?;
    if vvm_status_log.is_some() {
        return Err(InsertVVMStatusLogError::VVMStatusLogAlreadyExists);
    }

    if !check_vvm_status_exists(&input.status_id, connection)? {
        return Err(InsertVVMStatusLogError::VVMStatusDoesNotExist);
    }

    StockLineRowRepository::new(connection)
        .find_one_by_id(store_id, &input.stock_line_id)?
        .ok_or(InsertVVMStatusLogError::StockLineDoesNotExist)
}
