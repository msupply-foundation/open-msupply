use crate::{
    NullableUpdate, nullable_update,
    service_provider::ServiceContext,
    unit::{UpsertUnitError, unit_errors, upsert_unit_unchecked},
};
use repository::{RepositoryError, UnitRow, UnitRowRepository};

pub struct InsertUnit {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
    pub index: i32,
}

/// `None` keeps the saved value.
#[derive(Default)]
pub struct UpdateUnit {
    pub id: String,
    pub name: Option<String>,
    pub description: Option<NullableUpdate<String>>,
    pub index: Option<i32>,
    /// A unit is never deleted, as items and history refer to it: it's made inactive.
    pub is_active: Option<bool>,
}

#[derive(Debug, PartialEq)]
pub enum SaveUnitError {
    UnitAlreadyExists,
    UnitDoesNotExist,
    /// The first rule the unit breaks, in the order `unit_errors` checks them.
    Rule(UpsertUnitError),
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for SaveUnitError {
    fn from(error: RepositoryError) -> Self {
        SaveUnitError::DatabaseError(error)
    }
}

/// Every unit, inactive ones too, by index then name: the order they are listed in.
pub fn units(ctx: &ServiceContext) -> Result<Vec<UnitRow>, RepositoryError> {
    let mut units = UnitRowRepository::new(&ctx.connection).find_all()?;
    units.sort_by(|a, b| (a.index, a.name.to_lowercase()).cmp(&(b.index, b.name.to_lowercase())));
    Ok(units)
}

pub fn insert_unit(ctx: &ServiceContext, input: InsertUnit) -> Result<UnitRow, SaveUnitError> {
    ctx.connection
        .transaction_sync(|connection| {
            if UnitRowRepository::new(connection)
                .find_one_by_id(&input.id)?
                .is_some()
            {
                return Err(SaveUnitError::UnitAlreadyExists);
            }
            let InsertUnit {
                id,
                name,
                description,
                index,
            } = input;
            let unit = UnitRow {
                id,
                name,
                description,
                index,
                is_active: true,
            };
            save(connection, unit)
        })
        .map_err(|error| error.to_inner_error())
}

pub fn update_unit(ctx: &ServiceContext, input: UpdateUnit) -> Result<UnitRow, SaveUnitError> {
    ctx.connection
        .transaction_sync(|connection| {
            let Some(saved) = UnitRowRepository::new(connection).find_one_by_id(&input.id)? else {
                return Err(SaveUnitError::UnitDoesNotExist);
            };
            let UpdateUnit {
                id: _,
                name,
                description,
                index,
                is_active,
            } = input;
            let unit = UnitRow {
                name: name.unwrap_or(saved.name),
                description: nullable_update(&description, saved.description),
                index: index.unwrap_or(saved.index),
                is_active: is_active.unwrap_or(saved.is_active),
                id: saved.id,
            };
            save(connection, unit)
        })
        .map_err(|error| error.to_inner_error())
}

fn save(
    connection: &repository::StorageConnection,
    unit: UnitRow,
) -> Result<UnitRow, SaveUnitError> {
    if let Some(error) = unit_errors(connection, &unit)?.into_iter().next() {
        return Err(SaveUnitError::Rule(error));
    }
    upsert_unit_unchecked(connection, &unit)?;
    Ok(unit)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::central_records::test_helpers::{changelog_mark, context, logged_since};
    use repository::{ChangelogTableName, RowActionType, mock::MockDataInserts};

    fn tablet() -> InsertUnit {
        InsertUnit {
            id: "tablet".to_string(),
            name: "Tablet".to_string(),
            description: Some("One tablet".to_string()),
            index: 2,
        }
    }

    #[actix_rt::test]
    async fn a_new_unit_is_saved_active_and_logged_for_sync() {
        let ctx = context("central_records_unit_insert", MockDataInserts::none()).await;
        let mark = changelog_mark(&ctx.connection);

        let unit = insert_unit(&ctx, tablet()).unwrap();

        assert_eq!(
            unit,
            UnitRow {
                id: "tablet".to_string(),
                name: "Tablet".to_string(),
                description: Some("One tablet".to_string()),
                index: 2,
                is_active: true,
            }
        );
        assert_eq!(
            UnitRowRepository::new(&ctx.connection)
                .find_one_by_id("tablet")
                .unwrap(),
            Some(unit)
        );
        assert_eq!(
            logged_since(&ctx.connection, mark),
            [(
                ChangelogTableName::Unit,
                "tablet".to_string(),
                RowActionType::Upsert
            )]
        );
    }

    #[actix_rt::test]
    async fn an_id_is_used_once() {
        let ctx = context("central_records_unit_insert_twice", MockDataInserts::none()).await;
        insert_unit(&ctx, tablet()).unwrap();

        assert_eq!(
            insert_unit(&ctx, tablet()),
            Err(SaveUnitError::UnitAlreadyExists)
        );
    }

    #[actix_rt::test]
    async fn an_update_changes_only_what_it_is_given() {
        let ctx = context("central_records_unit_update", MockDataInserts::none()).await;
        insert_unit(&ctx, tablet()).unwrap();

        let renamed = update_unit(
            &ctx,
            UpdateUnit {
                id: "tablet".to_string(),
                name: Some("Tab".to_string()),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(renamed.name, "Tab");
        assert_eq!(renamed.description, Some("One tablet".to_string()));
        assert_eq!(renamed.index, 2);
        assert!(renamed.is_active);

        let cleared = update_unit(
            &ctx,
            UpdateUnit {
                id: "tablet".to_string(),
                description: Some(NullableUpdate { value: None }),
                is_active: Some(false),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(cleared.name, "Tab");
        assert_eq!(cleared.description, None);
        assert!(!cleared.is_active);
    }

    #[actix_rt::test]
    async fn an_update_needs_a_saved_unit() {
        let ctx = context(
            "central_records_unit_update_missing",
            MockDataInserts::none(),
        )
        .await;

        assert_eq!(
            update_unit(
                &ctx,
                UpdateUnit {
                    id: "missing".to_string(),
                    ..Default::default()
                }
            ),
            Err(SaveUnitError::UnitDoesNotExist)
        );
    }

    #[actix_rt::test]
    async fn the_import_rules_apply_and_a_refused_save_changes_nothing() {
        let ctx = context("central_records_unit_rules", MockDataInserts::none()).await;
        insert_unit(&ctx, tablet()).unwrap();
        let mark = changelog_mark(&ctx.connection);

        assert_eq!(
            insert_unit(
                &ctx,
                InsertUnit {
                    id: "blank".to_string(),
                    name: " ".to_string(),
                    ..tablet()
                }
            ),
            Err(SaveUnitError::Rule(UpsertUnitError::NameRequired))
        );
        assert_eq!(
            insert_unit(
                &ctx,
                InsertUnit {
                    id: "second".to_string(),
                    name: "tablet".to_string(),
                    ..tablet()
                }
            ),
            Err(SaveUnitError::Rule(UpsertUnitError::DuplicateName {
                other_id: "tablet".to_string()
            }))
        );
        assert_eq!(units(&ctx).unwrap().len(), 1);
        assert_eq!(logged_since(&ctx.connection, mark), []);
    }

    #[actix_rt::test]
    async fn units_are_listed_by_index_then_name_inactive_ones_too() {
        let ctx = context("central_records_unit_list", MockDataInserts::none()).await;
        for (id, name, index) in [("c", "Vial", 1), ("b", "bottle", 1), ("a", "Ampoule", 0)] {
            insert_unit(
                &ctx,
                InsertUnit {
                    id: id.to_string(),
                    name: name.to_string(),
                    description: None,
                    index,
                },
            )
            .unwrap();
        }
        update_unit(
            &ctx,
            UpdateUnit {
                id: "c".to_string(),
                is_active: Some(false),
                ..Default::default()
            },
        )
        .unwrap();

        let ids: Vec<String> = units(&ctx)
            .unwrap()
            .into_iter()
            .map(|unit| unit.id)
            .collect();
        assert_eq!(ids, vec!["a", "b", "c"]);
    }
}
