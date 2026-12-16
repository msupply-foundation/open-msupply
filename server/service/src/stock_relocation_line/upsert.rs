use repository::{
    RepositoryError, StockRelocationLineRow, StockRelocationLineRowRepository, StockRelocationRow,
    StockRelocationRowRepository, StockRelocationStatus, StorageConnection, TransactionError,
};

use crate::service_provider::ServiceContext;
use crate::stock_relocation::validate::{
    CheckedMovement, LineMovement, ValidateMovementError, validate_line_movement,
};

#[derive(Debug, Clone, PartialEq, Default)]
pub struct UpsertStockRelocationLine {
    pub id: String,
    pub stock_relocation_id: String,
    pub stock_line_id: String,
    pub number_of_packs: f64,
    pub destination_location_id: Option<String>,
}

/// What [`validate`] found in the store: the line's relocation, and its movement.
struct Checked {
    relocation: StockRelocationRow,
    movement: CheckedMovement,
}

#[derive(Debug, PartialEq)]
pub enum UpsertStockRelocationLineError {
    StockRelocationDoesNotExist,
    StockRelocationFinalised,
    LineBelongsToAnotherRelocation,
    ValidateMovement(ValidateMovementError),
    DatabaseError(RepositoryError),
}

pub fn upsert_stock_relocation_line(
    ctx: &ServiceContext,
    store_id: &str,
    input: UpsertStockRelocationLine,
) -> Result<StockRelocationLineRow, UpsertStockRelocationLineError> {
    ctx.connection
        .transaction_sync(|connection| {
            let checked = validate(connection, store_id, &input)?;
            let row = generate(input, checked);
            StockRelocationLineRowRepository::new(connection).upsert_one(&row)?;

            Ok(row)
        })
        .map_err(|error: TransactionError<UpsertStockRelocationLineError>| error.to_inner_error())
}

/// The relocation and destination come from the records [`validate`] found in the store, not
/// the input's ids.
fn generate(input: UpsertStockRelocationLine, checked: Checked) -> StockRelocationLineRow {
    StockRelocationLineRow {
        id: input.id,
        stock_relocation_id: checked.relocation.id,
        stock_line_id: input.stock_line_id,
        destination_stock_line_id: None,
        source_location_id: checked.movement.stock_line.stock_line_row.location_id,
        destination_location_id: checked.movement.destination.map(|location| location.id),
        number_of_packs: input.number_of_packs,
    }
}

fn validate(
    connection: &StorageConnection,
    store_id: &str,
    input: &UpsertStockRelocationLine,
) -> Result<Checked, UpsertStockRelocationLineError> {
    use UpsertStockRelocationLineError::*;

    let relocation = StockRelocationRowRepository::new(connection)
        .find_one_by_id(store_id, &input.stock_relocation_id)?
        .ok_or(StockRelocationDoesNotExist)?;
    if relocation.status == StockRelocationStatus::Finalised {
        return Err(StockRelocationFinalised);
    }

    // An existing line is only edited in its own relocation, which was checked above
    if let Some(existing_line) =
        StockRelocationLineRowRepository::new(connection).find_one_by_id(&input.id)?
        && existing_line.stock_relocation_id != relocation.id
    {
        return Err(LineBelongsToAnotherRelocation);
    }

    let movement = validate_line_movement(
        connection,
        store_id,
        &LineMovement {
            stock_line_id: input.stock_line_id.clone(),
            number_of_packs: input.number_of_packs,
            destination_location_id: input.destination_location_id.clone(),
        },
    )
    .map_err(ValidateMovement)?;

    Ok(Checked {
        relocation,
        movement,
    })
}

impl From<RepositoryError> for UpsertStockRelocationLineError {
    fn from(error: RepositoryError) -> Self {
        UpsertStockRelocationLineError::DatabaseError(error)
    }
}

#[cfg(test)]
mod test {
    use repository::{
        StockLineRow, StockLineRowRepository, StockRelocationRow, StockRelocationRowRepository,
        mock::{MockDataInserts, mock_location_1, mock_location_on_hold},
        test_db::setup_all,
    };
    use util::uuid::uuid;

    use crate::service_provider::{ServiceContext, ServiceProvider};
    use crate::stock_relocation::insert::InsertStockRelocation;

    use super::*;

    fn stock_line(id: &str, on_hold: bool) -> StockLineRow {
        StockLineRow {
            id: id.to_string(),
            item_id: "item_a".to_string(),
            store_id: "store_a".to_string(),
            batch: Some("batch1".to_string()),
            pack_size: 1.0,
            available_number_of_packs: 10.0,
            total_number_of_packs: 10.0,
            on_hold,
            ..Default::default()
        }
    }

    async fn setup(test: &str) -> (ServiceProvider, ServiceContext) {
        let (_, _, connection_manager, _) = setup_all(test, MockDataInserts::all()).await;
        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context("store_a".to_string(), "user_account_a".to_string())
            .unwrap();
        (service_provider, context)
    }

    fn new_movement(service_provider: &ServiceProvider, ctx: &ServiceContext) -> String {
        let id = uuid();
        service_provider
            .stock_relocation_service
            .insert_stock_relocation(
                ctx,
                "store_a",
                InsertStockRelocation {
                    id: id.clone(),
                    comment: None,
                },
            )
            .unwrap();
        id
    }

    #[actix_rt::test]
    async fn upsert_stock_relocation_line_success() {
        let (service_provider, ctx) = setup("upsert_stock_relocation_line_success").await;
        StockLineRowRepository::new(&ctx.connection)
            .upsert_one(&stock_line("held_sl", true))
            .unwrap();

        let movement_id = new_movement(&service_provider, &ctx);

        let line = upsert_stock_relocation_line(
            &ctx,
            "store_a",
            UpsertStockRelocationLine {
                id: uuid(),
                stock_relocation_id: movement_id,
                stock_line_id: "held_sl".to_string(),
                number_of_packs: 4.0,
                destination_location_id: Some(mock_location_1().id),
            },
        )
        .unwrap();

        assert_eq!(line.stock_line_id, "held_sl");
        assert_eq!(line.source_location_id, None);
        assert_eq!(line.number_of_packs, 4.0);
        assert_eq!(line.destination_location_id, Some(mock_location_1().id));
        assert_eq!(line.destination_stock_line_id, None);

        let updated = upsert_stock_relocation_line(
            &ctx,
            "store_a",
            UpsertStockRelocationLine {
                id: line.id.clone(),
                stock_relocation_id: line.stock_relocation_id.clone(),
                stock_line_id: "held_sl".to_string(),
                number_of_packs: 6.0,
                destination_location_id: Some(mock_location_1().id),
            },
        )
        .unwrap();
        assert_eq!(updated.id, line.id);
        assert_eq!(updated.number_of_packs, 6.0);
    }

    #[actix_rt::test]
    async fn upsert_line_validation_errors() {
        let (service_provider, ctx) = setup("upsert_line_validation_errors").await;
        StockLineRowRepository::new(&ctx.connection)
            .upsert_one(&stock_line("ok_sl", false))
            .unwrap();
        let movement_id = new_movement(&service_provider, &ctx);

        let upsert = |number_of_packs: f64, destination: Option<String>| {
            upsert_stock_relocation_line(
                &ctx,
                "store_a",
                UpsertStockRelocationLine {
                    id: uuid(),
                    stock_relocation_id: movement_id.clone(),
                    stock_line_id: "ok_sl".to_string(),
                    number_of_packs,
                    destination_location_id: destination,
                },
            )
        };

        assert_eq!(
            upsert(999.0, Some(mock_location_1().id)),
            Err(UpsertStockRelocationLineError::ValidateMovement(
                ValidateMovementError::NotEnoughStock("ok_sl".to_string())
            ))
        );
        assert_eq!(
            upsert(0.0, Some(mock_location_1().id)),
            Err(UpsertStockRelocationLineError::ValidateMovement(
                ValidateMovementError::InvalidNumberOfPacks
            ))
        );
        assert_eq!(
            upsert_stock_relocation_line(
                &ctx,
                "store_a",
                UpsertStockRelocationLine {
                    id: uuid(),
                    stock_relocation_id: uuid(),
                    stock_line_id: "ok_sl".to_string(),
                    number_of_packs: 1.0,
                    destination_location_id: Some(mock_location_1().id),
                }
            ),
            Err(UpsertStockRelocationLineError::StockRelocationDoesNotExist)
        );
        assert_eq!(
            upsert_stock_relocation_line(
                &ctx,
                "store_b",
                UpsertStockRelocationLine {
                    id: uuid(),
                    stock_relocation_id: movement_id,
                    stock_line_id: "ok_sl".to_string(),
                    number_of_packs: 1.0,
                    destination_location_id: Some(mock_location_1().id),
                }
            ),
            Err(UpsertStockRelocationLineError::StockRelocationDoesNotExist)
        );
    }

    #[actix_rt::test]
    async fn upsert_line_in_another_relocation() {
        let (service_provider, ctx) = setup("upsert_line_in_another_relocation").await;
        let connection = &ctx.connection;
        StockLineRowRepository::new(connection)
            .upsert_one(&stock_line("ok_sl", false))
            .unwrap();
        let movement_id = new_movement(&service_provider, &ctx);
        let other_movement_id = new_movement(&service_provider, &ctx);

        // A line on store B's finalised relocation
        let store_b_stock_line = StockLineRow {
            store_id: "store_b".to_string(),
            ..stock_line("store_b_sl", false)
        };
        StockLineRowRepository::new(connection)
            .upsert_one(&store_b_stock_line)
            .unwrap();
        let store_b_relocation = StockRelocationRow {
            id: "store_b_relocation".to_string(),
            store_id: "store_b".to_string(),
            status: StockRelocationStatus::Finalised,
            created_by: "user_account_a".to_string(),
            ..Default::default()
        };
        StockRelocationRowRepository::new(connection)
            .upsert_one(&store_b_relocation)
            .unwrap();
        let store_b_line = StockRelocationLineRow {
            id: "store_b_line".to_string(),
            stock_relocation_id: store_b_relocation.id.clone(),
            stock_line_id: store_b_stock_line.id.clone(),
            destination_location_id: None,
            number_of_packs: 2.0,
            ..Default::default()
        };
        StockRelocationLineRowRepository::new(connection)
            .upsert_one(&store_b_line)
            .unwrap();

        // A line on this store's other relocation
        let other_line = upsert_stock_relocation_line(
            &ctx,
            "store_a",
            UpsertStockRelocationLine {
                id: "other_line".to_string(),
                stock_relocation_id: other_movement_id.clone(),
                stock_line_id: "ok_sl".to_string(),
                number_of_packs: 1.0,
                destination_location_id: Some(mock_location_1().id),
            },
        )
        .unwrap();

        let upsert_into_movement = |line_id: &str| {
            upsert_stock_relocation_line(
                &ctx,
                "store_a",
                UpsertStockRelocationLine {
                    id: line_id.to_string(),
                    stock_relocation_id: movement_id.clone(),
                    stock_line_id: "ok_sl".to_string(),
                    number_of_packs: 3.0,
                    destination_location_id: Some(mock_location_1().id),
                },
            )
        };

        // Another store's line can't be overwritten or moved in
        assert_eq!(
            upsert_into_movement(&store_b_line.id),
            Err(UpsertStockRelocationLineError::LineBelongsToAnotherRelocation)
        );
        // Nor can this store's line move between relocations
        assert_eq!(
            upsert_into_movement(&other_line.id),
            Err(UpsertStockRelocationLineError::LineBelongsToAnotherRelocation)
        );

        // Both lines are unchanged and nothing was added
        let line_repo = StockRelocationLineRowRepository::new(connection);
        assert_eq!(
            line_repo.find_one_by_id(&store_b_line.id).unwrap(),
            Some(store_b_line)
        );
        assert_eq!(
            line_repo.find_one_by_id(&other_line.id).unwrap(),
            Some(other_line)
        );
        assert!(
            line_repo
                .find_many_by_stock_relocation_id(&movement_id)
                .unwrap()
                .is_empty()
        );
    }

    // On hold stops issuing, not relocation: a held location is accepted as a line's
    // destination (moving stock into quarantine) and as its source (releasing it).
    #[actix_rt::test]
    async fn upsert_line_into_and_out_of_held_location() {
        let (service_provider, ctx) = setup("upsert_line_into_and_out_of_held_location").await;
        let repo = StockLineRowRepository::new(&ctx.connection);
        repo.upsert_one(&stock_line("bulk_sl", false)).unwrap();
        repo.upsert_one(&StockLineRow {
            location_id: Some(mock_location_on_hold().id),
            ..stock_line("quarantined_sl", false)
        })
        .unwrap();
        let movement_id = new_movement(&service_provider, &ctx);

        let into_held = upsert_stock_relocation_line(
            &ctx,
            "store_a",
            UpsertStockRelocationLine {
                id: uuid(),
                stock_relocation_id: movement_id.clone(),
                stock_line_id: "bulk_sl".to_string(),
                number_of_packs: 10.0,
                destination_location_id: Some(mock_location_on_hold().id),
            },
        )
        .unwrap();
        assert_eq!(
            into_held.destination_location_id,
            Some(mock_location_on_hold().id)
        );

        let out_of_held = upsert_stock_relocation_line(
            &ctx,
            "store_a",
            UpsertStockRelocationLine {
                id: uuid(),
                stock_relocation_id: movement_id,
                stock_line_id: "quarantined_sl".to_string(),
                number_of_packs: 10.0,
                destination_location_id: Some(mock_location_1().id),
            },
        )
        .unwrap();
        assert_eq!(
            out_of_held.source_location_id,
            Some(mock_location_on_hold().id)
        );
        assert_eq!(
            out_of_held.destination_location_id,
            Some(mock_location_1().id)
        );
    }
}
