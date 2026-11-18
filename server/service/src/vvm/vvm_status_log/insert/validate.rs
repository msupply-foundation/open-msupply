use repository::{RepositoryError, StorageConnection};

use crate::{
    common::{CommonStockLineError, check_stock_line_exists},
    vvm::vvm_status_log::validate::{check_vvm_status_exists, get_vvm_status_log},
};

use super::{InsertVVMStatusLogError, InsertVVMStatusLogInput};

pub fn validate(
    input: &InsertVVMStatusLogInput,
    store_id: &str,
    connection: &StorageConnection,
) -> Result<(), InsertVVMStatusLogError> {
    let vvm_status_log = get_vvm_status_log(&input.id, connection)?;
    if vvm_status_log.is_some() {
        return Err(InsertVVMStatusLogError::VVMStatusLogAlreadyExists);
    }

    if !check_vvm_status_exists(&input.status_id, connection)? {
        return Err(InsertVVMStatusLogError::VVMStatusDoesNotExist);
    }

    check_stock_line_exists(connection, store_id, &input.stock_line_id).map_err(
        |error| match error {
            CommonStockLineError::DatabaseError(RepositoryError::NotFound) => {
                InsertVVMStatusLogError::StockLineDoesNotExist
            }
            CommonStockLineError::StockLineDoesNotBelongToStore => {
                InsertVVMStatusLogError::StockLineDoesNotBelongToStore
            }
            CommonStockLineError::DatabaseError(error) => {
                InsertVVMStatusLogError::DatabaseError(error)
            }
        },
    )?;

    Ok(())
}
