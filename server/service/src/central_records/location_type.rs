use crate::{
    location_type::{
        DeleteLocationTypeError, UpsertLocationTypeError, delete_location_type as delete,
        location_type_errors, upsert_location_type_unchecked,
    },
    service_provider::ServiceContext,
};
use repository::{
    LocationTypeRow, LocationTypeRowRepository, LocationTypeUser, RepositoryError,
    StorageConnection,
};

pub struct InsertLocationType {
    pub id: String,
    pub code: String,
    pub name: String,
    pub min_temperature: f64,
    pub max_temperature: f64,
}

/// `None` keeps the saved value.
#[derive(Default)]
pub struct UpdateLocationType {
    pub id: String,
    pub code: Option<String>,
    pub name: Option<String>,
    pub min_temperature: Option<f64>,
    pub max_temperature: Option<f64>,
}

#[derive(Debug, PartialEq)]
pub enum SaveLocationTypeError {
    LocationTypeAlreadyExists,
    LocationTypeDoesNotExist,
    /// The first rule the location type breaks, in the order `location_type_errors` checks them.
    Rule(UpsertLocationTypeError),
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for SaveLocationTypeError {
    fn from(error: RepositoryError) -> Self {
        SaveLocationTypeError::DatabaseError(error)
    }
}

#[derive(Debug, PartialEq)]
pub enum RemoveLocationTypeError {
    LocationTypeDoesNotExist,
    /// The first kind of record found that refers to it.
    InUse(LocationTypeUser),
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for RemoveLocationTypeError {
    fn from(error: RepositoryError) -> Self {
        RemoveLocationTypeError::DatabaseError(error)
    }
}

/// Every location type, by code.
pub fn location_types(ctx: &ServiceContext) -> Result<Vec<LocationTypeRow>, RepositoryError> {
    LocationTypeRowRepository::new(&ctx.connection).find_all()
}

pub fn insert_location_type(
    ctx: &ServiceContext,
    input: InsertLocationType,
) -> Result<LocationTypeRow, SaveLocationTypeError> {
    ctx.connection
        .transaction_sync(|connection| {
            if LocationTypeRowRepository::new(connection)
                .find_one_by_id(&input.id)?
                .is_some()
            {
                return Err(SaveLocationTypeError::LocationTypeAlreadyExists);
            }
            let InsertLocationType {
                id,
                code,
                name,
                min_temperature,
                max_temperature,
            } = input;
            let location_type = LocationTypeRow {
                id,
                name,
                min_temperature,
                max_temperature,
                code,
            };
            save(connection, location_type)
        })
        .map_err(|error| error.to_inner_error())
}

pub fn update_location_type(
    ctx: &ServiceContext,
    input: UpdateLocationType,
) -> Result<LocationTypeRow, SaveLocationTypeError> {
    ctx.connection
        .transaction_sync(|connection| {
            let Some(saved) =
                LocationTypeRowRepository::new(connection).find_one_by_id(&input.id)?
            else {
                return Err(SaveLocationTypeError::LocationTypeDoesNotExist);
            };
            let UpdateLocationType {
                id: _,
                code,
                name,
                min_temperature,
                max_temperature,
            } = input;
            let location_type = LocationTypeRow {
                name: name.unwrap_or(saved.name),
                min_temperature: min_temperature.unwrap_or(saved.min_temperature),
                max_temperature: max_temperature.unwrap_or(saved.max_temperature),
                code: code.unwrap_or(saved.code),
                id: saved.id,
            };
            save(connection, location_type)
        })
        .map_err(|error| error.to_inner_error())
}

/// Refused while anything refers to it, as the import's `delete` column is. Returns the id.
pub fn delete_location_type(
    ctx: &ServiceContext,
    id: &str,
) -> Result<String, RemoveLocationTypeError> {
    ctx.connection
        .transaction_sync(|connection| {
            if LocationTypeRowRepository::new(connection)
                .find_one_by_id(id)?
                .is_none()
            {
                return Err(RemoveLocationTypeError::LocationTypeDoesNotExist);
            }
            delete(connection, id).map_err(|error| match error {
                DeleteLocationTypeError::InUse(user) => RemoveLocationTypeError::InUse(user),
                DeleteLocationTypeError::DatabaseError(error) => {
                    RemoveLocationTypeError::DatabaseError(error)
                }
            })?;
            Ok(id.to_string())
        })
        .map_err(|error| error.to_inner_error())
}

fn save(
    connection: &StorageConnection,
    location_type: LocationTypeRow,
) -> Result<LocationTypeRow, SaveLocationTypeError> {
    if let Some(error) = location_type_errors(connection, &location_type)?
        .into_iter()
        .next()
    {
        return Err(SaveLocationTypeError::Rule(error));
    }
    upsert_location_type_unchecked(connection, &location_type)?;
    Ok(location_type)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::central_records::test_helpers::{changelog_mark, context, logged_since};
    use repository::{
        ChangelogTableName, ItemRow, ItemRowRepository, RowActionType, mock::MockDataInserts,
    };

    fn cold_room() -> InsertLocationType {
        InsertLocationType {
            id: "cold".to_string(),
            code: "COLD".to_string(),
            name: "Cold room".to_string(),
            min_temperature: 2.0,
            max_temperature: 8.0,
        }
    }

    #[actix_rt::test]
    async fn a_new_location_type_is_saved_and_logged_for_sync() {
        let ctx = context(
            "central_records_location_type_insert",
            MockDataInserts::none(),
        )
        .await;
        let mark = changelog_mark(&ctx.connection);

        let location_type = insert_location_type(&ctx, cold_room()).unwrap();

        assert_eq!(
            location_type,
            LocationTypeRow {
                id: "cold".to_string(),
                name: "Cold room".to_string(),
                min_temperature: 2.0,
                max_temperature: 8.0,
                code: "COLD".to_string(),
            }
        );
        assert_eq!(
            LocationTypeRowRepository::new(&ctx.connection)
                .find_one_by_id("cold")
                .unwrap(),
            Some(location_type)
        );
        assert_eq!(
            logged_since(&ctx.connection, mark),
            [(
                ChangelogTableName::LocationType,
                "cold".to_string(),
                RowActionType::Upsert
            )]
        );
        assert_eq!(
            insert_location_type(&ctx, cold_room()),
            Err(SaveLocationTypeError::LocationTypeAlreadyExists)
        );
    }

    #[actix_rt::test]
    async fn an_update_changes_only_what_it_is_given() {
        let ctx = context(
            "central_records_location_type_update",
            MockDataInserts::none(),
        )
        .await;
        insert_location_type(&ctx, cold_room()).unwrap();

        let changed = update_location_type(
            &ctx,
            UpdateLocationType {
                id: "cold".to_string(),
                max_temperature: Some(10.0),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(changed.code, "COLD");
        assert_eq!(changed.name, "Cold room");
        assert_eq!(changed.min_temperature, 2.0);
        assert_eq!(changed.max_temperature, 10.0);

        assert_eq!(
            update_location_type(
                &ctx,
                UpdateLocationType {
                    id: "missing".to_string(),
                    ..Default::default()
                }
            ),
            Err(SaveLocationTypeError::LocationTypeDoesNotExist)
        );
    }

    #[actix_rt::test]
    async fn the_import_rules_apply_and_a_refused_save_changes_nothing() {
        let ctx = context(
            "central_records_location_type_rules",
            MockDataInserts::none(),
        )
        .await;
        insert_location_type(&ctx, cold_room()).unwrap();
        let mark = changelog_mark(&ctx.connection);

        for (input, error) in [
            (
                InsertLocationType {
                    id: "blank".to_string(),
                    code: " ".to_string(),
                    ..cold_room()
                },
                UpsertLocationTypeError::CodeRequired,
            ),
            (
                InsertLocationType {
                    id: "blank".to_string(),
                    code: "BLANK".to_string(),
                    name: "".to_string(),
                    ..cold_room()
                },
                UpsertLocationTypeError::NameRequired,
            ),
            (
                InsertLocationType {
                    id: "backwards".to_string(),
                    code: "BACK".to_string(),
                    min_temperature: 8.0,
                    max_temperature: 2.0,
                    ..cold_room()
                },
                UpsertLocationTypeError::MaxBelowMin,
            ),
            (
                InsertLocationType {
                    id: "second".to_string(),
                    ..cold_room()
                },
                UpsertLocationTypeError::DuplicateCode {
                    other_id: "cold".to_string(),
                },
            ),
        ] {
            assert_eq!(
                insert_location_type(&ctx, input),
                Err(SaveLocationTypeError::Rule(error))
            );
        }
        assert_eq!(location_types(&ctx).unwrap().len(), 1);
        assert_eq!(logged_since(&ctx.connection, mark), []);
    }

    #[actix_rt::test]
    async fn a_location_type_is_deleted_unless_in_use() {
        let ctx = context(
            "central_records_location_type_delete",
            MockDataInserts::none().items(),
        )
        .await;
        insert_location_type(&ctx, cold_room()).unwrap();
        insert_location_type(
            &ctx,
            InsertLocationType {
                id: "frozen".to_string(),
                code: "FROZEN".to_string(),
                ..cold_room()
            },
        )
        .unwrap();
        ItemRowRepository::new(&ctx.connection)
            .upsert_one(&ItemRow {
                id: "vaccine".to_string(),
                restricted_location_type_id: Some("cold".to_string()),
                ..Default::default()
            })
            .unwrap();
        let mark = changelog_mark(&ctx.connection);

        assert_eq!(
            delete_location_type(&ctx, "cold"),
            Err(RemoveLocationTypeError::InUse(LocationTypeUser::Item))
        );
        assert_eq!(
            delete_location_type(&ctx, "missing"),
            Err(RemoveLocationTypeError::LocationTypeDoesNotExist)
        );
        assert_eq!(logged_since(&ctx.connection, mark), []);

        assert_eq!(
            delete_location_type(&ctx, "frozen"),
            Ok("frozen".to_string())
        );
        let ids: Vec<String> = location_types(&ctx)
            .unwrap()
            .into_iter()
            .map(|row| row.id)
            .collect();
        // The mock items bring location types of their own.
        assert!(ids.contains(&"cold".to_string()));
        assert!(!ids.contains(&"frozen".to_string()));
        assert_eq!(
            logged_since(&ctx.connection, mark),
            [(
                ChangelogTableName::LocationType,
                "frozen".to_string(),
                RowActionType::Delete
            )]
        );
    }
}
