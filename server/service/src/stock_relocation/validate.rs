use crate::common::{CommonStockLineError, check_stock_line_exists};
use repository::{
    LocationRow, LocationRowRepository, RepositoryError, StockLine, StorageConnection,
};
use util::EPSILON;

pub struct LineMovement {
    pub stock_line_id: String,
    pub number_of_packs: f64,
    pub destination_location_id: Option<String>,
}

/// A movement that passed [`validate_line_movement`]: its stock line and, when it names one,
/// its destination location.
pub struct CheckedMovement {
    pub stock_line: StockLine,
    pub destination: Option<LocationRow>,
}

#[derive(Debug, PartialEq)]
pub enum ValidateMovementError {
    StockLineDoesNotExist,
    NotThisStoreStockLine,
    DestinationLocationDoesNotExist,
    IncorrectLocationType,
    NotEnoughStock(String),
    InvalidNumberOfPacks,
    SourceAndDestinationLocationSame,
    DatabaseError(RepositoryError),
}

pub fn validate_line_movement(
    connection: &StorageConnection,
    store_id: &str,
    movement: &LineMovement,
) -> Result<CheckedMovement, ValidateMovementError> {
    use ValidateMovementError::*;

    let stock_line = check_stock_line_exists(connection, store_id, &movement.stock_line_id)
        .map_err(|err| match err {
            CommonStockLineError::DatabaseError(RepositoryError::NotFound) => StockLineDoesNotExist,
            CommonStockLineError::StockLineDoesNotBelongToStore => NotThisStoreStockLine,
            CommonStockLineError::DatabaseError(error) => DatabaseError(error),
        })?;

    // A held location is not checked on either side: on hold stops stock being issued,
    // not relocated, so stock can be moved into a held location (quarantine) and out of
    // one (release). Moving needs the Edit stock permission, which every stock
    // relocation mutation requires.

    if movement.number_of_packs < 1.0 {
        return Err(InvalidNumberOfPacks);
    }
    if movement.number_of_packs > stock_line.stock_line_row.available_number_of_packs + EPSILON {
        return Err(NotEnoughStock(stock_line.stock_line_row.id.clone()));
    }

    let destination = match &movement.destination_location_id {
        Some(destination_location_id) => {
            if stock_line.location_row.as_ref().map(|l| &l.id) == Some(destination_location_id) {
                return Err(SourceAndDestinationLocationSame);
            }

            let destination = LocationRowRepository::new(connection)
                .find_one_by_id(store_id, destination_location_id)?
                .ok_or(DestinationLocationDoesNotExist)?;
            if let Some(restricted_type) = &stock_line.item_row.restricted_location_type_id
                && destination.location_type_id.as_ref() != Some(restricted_type)
            {
                return Err(IncorrectLocationType);
            }
            Some(destination)
        }
        None => None,
    };

    Ok(CheckedMovement {
        stock_line,
        destination,
    })
}

impl From<RepositoryError> for ValidateMovementError {
    fn from(error: RepositoryError) -> Self {
        ValidateMovementError::DatabaseError(error)
    }
}
