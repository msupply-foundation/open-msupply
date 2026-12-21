//! The names (stores, customers, suppliers) a master list is given to. A join is added or deleted
//! outright, as the import's `DELETE` does: there's nothing on one to change.

use super::find_master_list;
use crate::{
    master_list::upsert_name_join::{
        UpsertMasterListNameJoinError, delete_master_list_name_join as delete_join,
        master_list_name_join_errors, upsert_master_list_name_join_unchecked,
    },
    service_provider::ServiceContext,
};
use repository::{
    EqualFilter, MasterListNameJoinFilter, MasterListNameJoinRepository, MasterListNameJoinRow,
    NameRow, NameRowRepository, NameRowType, RepositoryError, StorageConnection, StoreFilter,
    StoreRepository, StoreRow,
};
use std::collections::HashMap;
use util::constants::MISSING_PROGRAM;

/// A join with its name, and the name's store if it's one.
#[derive(Debug, Clone, PartialEq)]
pub struct CentralMasterListNameJoin {
    pub join: MasterListNameJoinRow,
    pub name: NameRow,
    pub store: Option<StoreRow>,
}

pub struct InsertMasterListNameJoin {
    pub id: String,
    pub master_list_id: String,
    pub name_id: String,
}

#[derive(Debug, PartialEq)]
pub enum SaveMasterListNameJoinError {
    JoinAlreadyExists,
    MasterListDoesNotExist,
    NameDoesNotExist,
    /// Patients are given no master lists here, as the import gives them none.
    NameIsPatient,
    /// A name the server needs, as the import refuses one.
    NameIsSystemName,
    /// The first rule the join breaks, in the order `master_list_name_join_errors` checks them.
    Rule(UpsertMasterListNameJoinError),
    DatabaseError(RepositoryError),
}

#[derive(Debug, PartialEq)]
pub enum DeleteMasterListNameJoinError {
    JoinDoesNotExist,
    /// A join to the placeholder master list, which the import doesn't change either.
    Protected,
    NameIsPatient,
    NameIsSystemName,
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for SaveMasterListNameJoinError {
    fn from(error: RepositoryError) -> Self {
        SaveMasterListNameJoinError::DatabaseError(error)
    }
}

impl From<RepositoryError> for DeleteMasterListNameJoinError {
    fn from(error: RepositoryError) -> Self {
        DeleteMasterListNameJoinError::DatabaseError(error)
    }
}

/// Every join of the master list, by name in any letter case, then code.
pub fn master_list_name_joins(
    ctx: &ServiceContext,
    master_list_id: &str,
) -> Result<Vec<CentralMasterListNameJoin>, RepositoryError> {
    let joins = MasterListNameJoinRepository::new(&ctx.connection).query_by_filter(
        MasterListNameJoinFilter {
            master_list_id: Some(EqualFilter::equal_to(master_list_id.to_string())),
            ..Default::default()
        },
    )?;
    let name_ids: Vec<String> = joins.iter().map(|(join, _)| join.name_id.clone()).collect();
    let mut stores: HashMap<String, StoreRow> = StoreRepository::new(&ctx.connection)
        .query_by_filter(StoreFilter {
            name_id: Some(EqualFilter::equal_any(name_ids)),
            ..Default::default()
        })?
        .into_iter()
        .map(|store| (store.store_row.name_id.clone(), store.store_row))
        .collect();

    let mut joins: Vec<CentralMasterListNameJoin> = joins
        .into_iter()
        .map(|(join, name)| CentralMasterListNameJoin {
            store: stores.remove(&name.id),
            join,
            name,
        })
        .collect();
    joins.sort_by(|a, b| {
        let key = |join: &CentralMasterListNameJoin| {
            (
                join.name.name.to_lowercase(),
                join.name.code.clone(),
                join.join.id.clone(),
            )
        };
        key(a).cmp(&key(b))
    });
    Ok(joins)
}

pub fn insert_master_list_name_join(
    ctx: &ServiceContext,
    input: InsertMasterListNameJoin,
) -> Result<CentralMasterListNameJoin, SaveMasterListNameJoinError> {
    ctx.connection
        .transaction_sync(|connection| {
            if MasterListNameJoinRepository::new(connection)
                .find_one_by_id(&input.id)?
                .is_some()
            {
                return Err(SaveMasterListNameJoinError::JoinAlreadyExists);
            }
            if find_master_list(connection, &input.master_list_id)?.is_none() {
                return Err(SaveMasterListNameJoinError::MasterListDoesNotExist);
            }
            let Some(name) = NameRowRepository::new(connection).find_one_by_id(&input.name_id)?
            else {
                return Err(SaveMasterListNameJoinError::NameDoesNotExist);
            };
            match name_error(&name) {
                Some(NameError::Patient) => return Err(SaveMasterListNameJoinError::NameIsPatient),
                Some(NameError::SystemName) => {
                    return Err(SaveMasterListNameJoinError::NameIsSystemName);
                }
                None => {}
            }
            let InsertMasterListNameJoin {
                id,
                master_list_id,
                name_id,
            } = input;
            let join = MasterListNameJoinRow {
                id,
                master_list_id,
                name_id,
            };
            if let Some(error) = master_list_name_join_errors(connection, None, &join)?
                .into_iter()
                .next()
            {
                return Err(SaveMasterListNameJoinError::Rule(error));
            }
            upsert_master_list_name_join_unchecked(connection, &join)?;
            let store = store_of(connection, &name.id)?;
            Ok(CentralMasterListNameJoin { join, name, store })
        })
        .map_err(|error| error.to_inner_error())
}

/// Takes the master list away from the name, returning the join's id.
pub fn delete_master_list_name_join(
    ctx: &ServiceContext,
    id: &str,
) -> Result<String, DeleteMasterListNameJoinError> {
    ctx.connection
        .transaction_sync(|connection| {
            let Some(saved) = MasterListNameJoinRepository::new(connection).find_one_by_id(id)?
            else {
                return Err(DeleteMasterListNameJoinError::JoinDoesNotExist);
            };
            if saved.master_list_id == MISSING_PROGRAM {
                return Err(DeleteMasterListNameJoinError::Protected);
            }
            let name = NameRowRepository::new(connection).find_one_by_id(&saved.name_id)?;
            match name.as_ref().and_then(name_error) {
                Some(NameError::Patient) => {
                    return Err(DeleteMasterListNameJoinError::NameIsPatient);
                }
                Some(NameError::SystemName) => {
                    return Err(DeleteMasterListNameJoinError::NameIsSystemName);
                }
                None => {}
            }
            delete_join(connection, &saved.id)?;
            Ok(saved.id)
        })
        .map_err(|error| error.to_inner_error())
}

enum NameError {
    Patient,
    SystemName,
}

/// Whose master lists the import doesn't change, held here too.
fn name_error(name: &NameRow) -> Option<NameError> {
    if name.r#type == NameRowType::Patient {
        return Some(NameError::Patient);
    }
    if name.is_system_name() {
        return Some(NameError::SystemName);
    }
    None
}

fn store_of(
    connection: &StorageConnection,
    name_id: &str,
) -> Result<Option<StoreRow>, RepositoryError> {
    Ok(StoreRepository::new(connection)
        .query_one(StoreFilter {
            name_id: Some(EqualFilter::equal_to(name_id.to_string())),
            ..Default::default()
        })?
        .map(|store| store.store_row))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::central_records::{
        master_list::{InsertMasterList, insert_master_list},
        test_helpers::{changelog_mark, context, logged_since},
    };
    use chrono::NaiveDate;
    use repository::{
        ChangelogTableName, RowActionType,
        mock::{MockDataInserts, mock_name_store_a, mock_store_a},
    };

    async fn setup(db_name: &str) -> ServiceContext {
        let ctx = context(db_name, MockDataInserts::none().names().stores()).await;
        insert_master_list(
            &ctx,
            InsertMasterList {
                id: "eml".to_string(),
                name: "Essential medicines".to_string(),
                code: None,
                description: None,
                is_default_price_list: false,
                discount_percentage: None,
            },
        )
        .unwrap();
        let names = NameRowRepository::new(&ctx.connection);
        for (id, name, r#type, deleted) in [
            ("clinic", "Clinic", NameRowType::Facility, false),
            ("patient", "Patient", NameRowType::Patient, false),
            ("closed", "Closed", NameRowType::Facility, true),
        ] {
            names
                .upsert_one(&NameRow {
                    id: id.to_string(),
                    name: name.to_string(),
                    code: id.to_uppercase(),
                    r#type,
                    deleted_datetime: deleted.then(|| {
                        NaiveDate::from_ymd_opt(2025, 1, 1)
                            .unwrap()
                            .and_hms_opt(0, 0, 0)
                            .unwrap()
                    }),
                    ..Default::default()
                })
                .unwrap();
        }
        ctx
    }

    fn join(id: &str, name_id: &str) -> InsertMasterListNameJoin {
        InsertMasterListNameJoin {
            id: id.to_string(),
            master_list_id: "eml".to_string(),
            name_id: name_id.to_string(),
        }
    }

    #[actix_rt::test]
    async fn a_new_join_is_saved_with_its_store_and_logged_for_sync() {
        let ctx = setup("central_records_master_list_name_join_insert").await;
        let mark = changelog_mark(&ctx.connection);

        let saved = insert_master_list_name_join(&ctx, join("a", &mock_name_store_a().id)).unwrap();

        assert_eq!(saved.name.id, mock_name_store_a().id);
        assert_eq!(saved.store.map(|store| store.id), Some(mock_store_a().id));
        assert_eq!(
            logged_since(&ctx.connection, mark),
            [(
                ChangelogTableName::MasterListNameJoin,
                "a".to_string(),
                RowActionType::Upsert
            )]
        );
        let clinic = insert_master_list_name_join(&ctx, join("b", "clinic")).unwrap();
        assert_eq!(clinic.store, None);
    }

    #[actix_rt::test]
    async fn the_import_rules_apply_and_a_refused_save_changes_nothing() {
        let ctx = setup("central_records_master_list_name_join_rules").await;
        insert_master_list_name_join(&ctx, join("a", "clinic")).unwrap();
        let mark = changelog_mark(&ctx.connection);

        for (input, error) in [
            (
                join("a", "clinic"),
                SaveMasterListNameJoinError::JoinAlreadyExists,
            ),
            (
                join("b", "clinic"),
                SaveMasterListNameJoinError::Rule(UpsertMasterListNameJoinError::DuplicateJoin {
                    other_id: "a".to_string(),
                }),
            ),
            (
                join("b", "closed"),
                SaveMasterListNameJoinError::Rule(UpsertMasterListNameJoinError::NameDeleted),
            ),
            (
                join("b", "patient"),
                SaveMasterListNameJoinError::NameIsPatient,
            ),
            (
                join("b", "missing"),
                SaveMasterListNameJoinError::NameDoesNotExist,
            ),
            (
                InsertMasterListNameJoin {
                    master_list_id: "missing".to_string(),
                    ..join("b", "clinic")
                },
                SaveMasterListNameJoinError::MasterListDoesNotExist,
            ),
        ] {
            assert_eq!(insert_master_list_name_join(&ctx, input), Err(error));
        }
        assert_eq!(logged_since(&ctx.connection, mark), []);
    }

    #[actix_rt::test]
    async fn a_deleted_join_is_gone_and_logged_for_sync() {
        let ctx = setup("central_records_master_list_name_join_delete").await;
        insert_master_list_name_join(&ctx, join("a", "clinic")).unwrap();
        // One the import wouldn't change, saved by legacy mSupply.
        MasterListNameJoinRepository::new(&ctx.connection)
            .upsert_one(&MasterListNameJoinRow {
                id: "p".to_string(),
                master_list_id: "eml".to_string(),
                name_id: "patient".to_string(),
            })
            .unwrap();
        let mark = changelog_mark(&ctx.connection);

        assert_eq!(delete_master_list_name_join(&ctx, "a"), Ok("a".to_string()));
        assert_eq!(
            logged_since(&ctx.connection, mark),
            [(
                ChangelogTableName::MasterListNameJoin,
                "a".to_string(),
                RowActionType::Delete
            )]
        );
        assert_eq!(
            delete_master_list_name_join(&ctx, "a"),
            Err(DeleteMasterListNameJoinError::JoinDoesNotExist)
        );
        assert_eq!(
            delete_master_list_name_join(&ctx, "p"),
            Err(DeleteMasterListNameJoinError::NameIsPatient)
        );
        // The name can have the list again.
        insert_master_list_name_join(&ctx, join("b", "clinic")).unwrap();
    }

    #[actix_rt::test]
    async fn a_lists_joins_are_listed_by_name_with_their_stores() {
        let ctx = setup("central_records_master_list_name_join_list").await;
        insert_master_list_name_join(&ctx, join("a", "clinic")).unwrap();
        insert_master_list_name_join(&ctx, join("b", &mock_name_store_a().id)).unwrap();

        let listed: Vec<(String, Option<String>)> = master_list_name_joins(&ctx, "eml")
            .unwrap()
            .into_iter()
            .map(|join| (join.name.name, join.store.map(|store| store.id)))
            .collect();
        let mut expected = vec![
            ("Clinic".to_string(), None),
            (mock_name_store_a().name, Some(mock_store_a().id)),
        ];
        expected.sort_by_key(|(name, _)| name.to_lowercase());
        assert_eq!(listed, expected);
        assert_eq!(master_list_name_joins(&ctx, "missing").unwrap(), []);
    }
}
