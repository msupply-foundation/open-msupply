//! Which stores see a name. A join is removed with a hard delete, as the import's `DELETE` does.
//!
//! The join's `name_is_customer` and `name_is_supplier` are its own: as in the import, changing
//! the name's flags leaves its joins as they are. A join added here without them takes the name's.

use crate::{
    name_store_join::{
        UpsertNameStoreJoinError, delete_name_store_join as delete_join, name_store_join_errors,
        upsert_name_store_join_unchecked,
    },
    service_provider::ServiceContext,
};
use repository::{
    EqualFilter, NameRow, NameRowRepository, NameRowType, NameStoreJoinFilter,
    NameStoreJoinRepository, NameStoreJoinRow, RepositoryError, StorageConnection, Store,
    StoreFilter, StoreRepository,
};
use std::collections::{BTreeSet, HashMap};
use util::uuid::uuid;

/// A join with the store it lets see the name.
#[derive(Debug, PartialEq, Clone)]
pub struct NameStore {
    pub join: NameStoreJoinRow,
    pub store: Store,
}

pub struct InsertNameStoreJoin {
    pub id: String,
    pub name_id: String,
    pub store_id: String,
    /// The name's own when left out.
    pub name_is_customer: Option<bool>,
    pub name_is_supplier: Option<bool>,
}

/// `None` keeps the saved value. A join's store and name never change.
#[derive(Default)]
pub struct UpdateNameStoreJoin {
    pub id: String,
    pub name_is_customer: Option<bool>,
    pub name_is_supplier: Option<bool>,
}

/// The stores that see `name_id`, exactly: joins to stores left out are removed.
pub struct SetNameVisibility {
    pub name_id: String,
    pub store_ids: Vec<String>,
}

#[derive(Debug, PartialEq)]
pub enum SaveNameStoreJoinError {
    JoinAlreadyExists,
    /// Also a patient's or a system name's join, which aren't edited here.
    JoinDoesNotExist,
    /// Patients aren't found here either.
    NameDoesNotExist,
    /// A system name, which the server relies on.
    NameProtected,
    StoresDoNotExist(Vec<String>),
    Rule(UpsertNameStoreJoinError),
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for SaveNameStoreJoinError {
    fn from(error: RepositoryError) -> Self {
        SaveNameStoreJoinError::DatabaseError(error)
    }
}

/// The stores that see the name, by store code. Empty for a patient or a name not saved.
pub fn name_stores(ctx: &ServiceContext, name_id: &str) -> Result<Vec<NameStore>, RepositoryError> {
    let Some(name) = NameRowRepository::new(&ctx.connection).find_one_by_id(name_id)? else {
        return Ok(Vec::new());
    };
    if name.r#type == NameRowType::Patient {
        return Ok(Vec::new());
    }
    joins_of(&ctx.connection, name_id)
}

fn joins_of(
    connection: &StorageConnection,
    name_id: &str,
) -> Result<Vec<NameStore>, RepositoryError> {
    let joins: Vec<NameStoreJoinRow> = NameStoreJoinRepository::new(connection)
        .query_by_filter(
            NameStoreJoinFilter::new().name_id(EqualFilter::equal_to(name_id.to_string())),
        )?
        .into_iter()
        .map(|join| join.name_store_join)
        .collect();
    let mut stores = stores_by_id(
        connection,
        joins.iter().map(|join| join.store_id.clone()).collect(),
    )?;
    let mut name_stores: Vec<NameStore> = joins
        .into_iter()
        .filter_map(|join| {
            stores
                .remove(&join.store_id)
                .map(|store| NameStore { join, store })
        })
        .collect();
    name_stores.sort_by(|a, b| {
        (a.store.store_row.code.to_lowercase(), &a.join.id)
            .cmp(&(b.store.store_row.code.to_lowercase(), &b.join.id))
    });
    Ok(name_stores)
}

fn stores_by_id(
    connection: &StorageConnection,
    ids: Vec<String>,
) -> Result<HashMap<String, Store>, RepositoryError> {
    Ok(StoreRepository::new(connection)
        .query_by_filter(StoreFilter::new().id(EqualFilter::equal_any(ids)))?
        .into_iter()
        .map(|store| (store.store_row.id.clone(), store))
        .collect())
}

/// The name a join may be saved for: neither a patient nor a system name.
fn editable_name(
    connection: &StorageConnection,
    name_id: &str,
) -> Result<NameRow, SaveNameStoreJoinError> {
    let name = NameRowRepository::new(connection)
        .find_one_by_id(name_id)?
        .filter(|name| name.r#type != NameRowType::Patient)
        .ok_or(SaveNameStoreJoinError::NameDoesNotExist)?;
    if name.is_system_name() {
        return Err(SaveNameStoreJoinError::NameProtected);
    }
    Ok(name)
}

fn save(
    connection: &StorageConnection,
    saved: Option<&NameStoreJoinRow>,
    row: &NameStoreJoinRow,
) -> Result<(), SaveNameStoreJoinError> {
    if let Some(error) = name_store_join_errors(connection, saved, row)?
        .into_iter()
        .next()
    {
        return Err(SaveNameStoreJoinError::Rule(error));
    }
    upsert_name_store_join_unchecked(connection, row)?;
    Ok(())
}

fn with_store(
    connection: &StorageConnection,
    join: NameStoreJoinRow,
) -> Result<NameStore, SaveNameStoreJoinError> {
    let store = stores_by_id(connection, vec![join.store_id.clone()])?
        .remove(&join.store_id)
        .ok_or_else(|| SaveNameStoreJoinError::StoresDoNotExist(vec![join.store_id.clone()]))?;
    Ok(NameStore { join, store })
}

pub fn insert_name_store_join(
    ctx: &ServiceContext,
    input: InsertNameStoreJoin,
) -> Result<NameStore, SaveNameStoreJoinError> {
    ctx.connection
        .transaction_sync(|connection| {
            if NameStoreJoinRepository::new(connection)
                .find_one_by_id(&input.id)?
                .is_some()
            {
                return Err(SaveNameStoreJoinError::JoinAlreadyExists);
            }
            let name = editable_name(connection, &input.name_id)?;
            if stores_by_id(connection, vec![input.store_id.clone()])?.is_empty() {
                return Err(SaveNameStoreJoinError::StoresDoNotExist(vec![
                    input.store_id,
                ]));
            }
            let row = NameStoreJoinRow {
                id: input.id,
                store_id: input.store_id,
                name_is_customer: input.name_is_customer.unwrap_or(name.is_customer),
                name_is_supplier: input.name_is_supplier.unwrap_or(name.is_supplier),
                visible: true,
                name_id: name.id,
            };
            save(connection, None, &row)?;
            with_store(connection, row)
        })
        .map_err(|error| error.to_inner_error())
}

pub fn update_name_store_join(
    ctx: &ServiceContext,
    input: UpdateNameStoreJoin,
) -> Result<NameStore, SaveNameStoreJoinError> {
    ctx.connection
        .transaction_sync(|connection| {
            let saved = saved_join(connection, &input.id)?;
            let row = NameStoreJoinRow {
                name_is_customer: input.name_is_customer.unwrap_or(saved.name_is_customer),
                name_is_supplier: input.name_is_supplier.unwrap_or(saved.name_is_supplier),
                ..saved.clone()
            };
            save(connection, Some(&saved), &row)?;
            with_store(connection, row)
        })
        .map_err(|error| error.to_inner_error())
}

pub fn delete_name_store_join(
    ctx: &ServiceContext,
    id: &str,
) -> Result<String, SaveNameStoreJoinError> {
    ctx.connection
        .transaction_sync(|connection| {
            let saved = saved_join(connection, id)?;
            delete_join(connection, &saved.id)?;
            Ok(saved.id)
        })
        .map_err(|error| error.to_inner_error())
}

/// A saved join whose name is neither a patient nor a system name.
fn saved_join(
    connection: &StorageConnection,
    id: &str,
) -> Result<NameStoreJoinRow, SaveNameStoreJoinError> {
    let saved = NameStoreJoinRepository::new(connection)
        .find_one_by_id(id)?
        .ok_or(SaveNameStoreJoinError::JoinDoesNotExist)?;
    match editable_name(connection, &saved.name_id) {
        Ok(_) => Ok(saved),
        Err(SaveNameStoreJoinError::DatabaseError(error)) => {
            Err(SaveNameStoreJoinError::DatabaseError(error))
        }
        Err(_) => Err(SaveNameStoreJoinError::JoinDoesNotExist),
    }
}

/// Adds and removes joins so exactly `store_ids` see the name. A join kept keeps its flags; one
/// added takes the name's. Returns the stores that see the name after.
pub fn set_name_visibility(
    ctx: &ServiceContext,
    input: SetNameVisibility,
) -> Result<Vec<NameStore>, SaveNameStoreJoinError> {
    ctx.connection
        .transaction_sync(|connection| {
            let name = editable_name(connection, &input.name_id)?;
            let wanted: BTreeSet<String> = input.store_ids.into_iter().collect();
            let found = stores_by_id(connection, wanted.iter().cloned().collect())?;
            let missing: Vec<String> = wanted
                .iter()
                .filter(|id| !found.contains_key(*id))
                .cloned()
                .collect();
            if !missing.is_empty() {
                return Err(SaveNameStoreJoinError::StoresDoNotExist(missing));
            }

            let saved = NameStoreJoinRepository::new(connection).query_by_filter(
                NameStoreJoinFilter::new().name_id(EqualFilter::equal_to(name.id.clone())),
            )?;
            let mut seen = BTreeSet::new();
            for join in saved.into_iter().map(|join| join.name_store_join) {
                // A second join to the same store is removed too.
                if !wanted.contains(&join.store_id) || !seen.insert(join.store_id.clone()) {
                    delete_join(connection, &join.id)?;
                }
            }
            for store_id in wanted.difference(&seen) {
                let row = NameStoreJoinRow {
                    id: uuid(),
                    store_id: store_id.clone(),
                    name_is_customer: name.is_customer,
                    name_is_supplier: name.is_supplier,
                    visible: true,
                    name_id: name.id.clone(),
                };
                save(connection, None, &row)?;
            }
            Ok(joins_of(connection, &name.id)?)
        })
        .map_err(|error| error.to_inner_error())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::central_records::{
        name::{InsertName, delete_name, insert_name},
        test_helpers::{changelog_mark, context, logged_since},
    };
    use repository::{
        ChangelogTableName, RowActionType,
        mock::{MockDataInserts, mock_store_a, mock_store_b, mock_store_c},
    };

    fn clinic(ctx: &ServiceContext) {
        insert_name(
            ctx,
            InsertName {
                id: "clinic".to_string(),
                code: "CL1".to_string(),
                name: "Clinic".to_string(),
                r#type: NameRowType::Facility,
                is_customer: true,
                is_supplier: false,
                is_manufacturer: false,
                is_donor: false,
                on_hold: false,
                supplying_store_id: None,
                currency_id: None,
                phone: None,
                charge_code: None,
                comment: None,
                country: None,
                address1: None,
                address2: None,
                email: None,
                website: None,
                custom_data_string: None,
                hsh_code: None,
                hsh_name: None,
                margin: None,
                freight_factor: None,
            },
        )
        .unwrap();
    }

    fn store_ids(name_stores: &[NameStore]) -> Vec<String> {
        let mut ids: Vec<String> = name_stores
            .iter()
            .map(|name_store| name_store.store.store_row.id.clone())
            .collect();
        ids.sort();
        ids
    }

    #[actix_rt::test]
    async fn visibility_is_set_to_the_list_given_and_logged_for_sync() {
        let ctx = context(
            "central_records_name_visibility",
            MockDataInserts::none().names().stores(),
        )
        .await;
        clinic(&ctx);
        let (a, b, c) = (mock_store_a().id, mock_store_b().id, mock_store_c().id);

        let mark = changelog_mark(&ctx.connection);
        let seen = set_name_visibility(
            &ctx,
            SetNameVisibility {
                name_id: "clinic".to_string(),
                store_ids: vec![a.clone(), b.clone(), a.clone()],
            },
        )
        .unwrap();
        assert_eq!(store_ids(&seen), vec![a.clone(), b.clone()]);
        // A new join takes the name's flags.
        assert!(
            seen.iter()
                .all(|seen| seen.join.name_is_customer && !seen.join.name_is_supplier)
        );
        let logged = logged_since(&ctx.connection, mark);
        assert_eq!(logged.len(), 2);
        assert!(logged.iter().all(|(table, _, action)| {
            *table == ChangelogTableName::NameStoreJoin && *action == RowActionType::Upsert
        }));

        // Kept joins keep their id and flags; one left out is deleted.
        let kept = seen
            .iter()
            .find(|seen| seen.store.store_row.id == b)
            .unwrap()
            .join
            .clone();
        update_name_store_join(
            &ctx,
            UpdateNameStoreJoin {
                id: kept.id.clone(),
                name_is_supplier: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
        let mark = changelog_mark(&ctx.connection);
        let seen = set_name_visibility(
            &ctx,
            SetNameVisibility {
                name_id: "clinic".to_string(),
                store_ids: vec![b.clone(), c.clone()],
            },
        )
        .unwrap();
        assert_eq!(store_ids(&seen), vec![b.clone(), c.clone()]);
        let kept_after = seen
            .iter()
            .find(|seen| seen.store.store_row.id == b)
            .unwrap();
        assert_eq!(kept_after.join.id, kept.id);
        assert!(kept_after.join.name_is_supplier);
        let actions: Vec<RowActionType> = logged_since(&ctx.connection, mark)
            .into_iter()
            .map(|(_, _, action)| action)
            .collect();
        assert_eq!(actions, [RowActionType::Delete, RowActionType::Upsert]);
        assert_eq!(name_stores(&ctx, "clinic").unwrap(), seen);
    }

    #[actix_rt::test]
    async fn joins_are_added_changed_and_removed_one_at_a_time() {
        let ctx = context(
            "central_records_name_store_join_single",
            MockDataInserts::none().names().stores(),
        )
        .await;
        clinic(&ctx);
        let insert = |id: &str, store_id: &str| InsertNameStoreJoin {
            id: id.to_string(),
            name_id: "clinic".to_string(),
            store_id: store_id.to_string(),
            name_is_customer: None,
            name_is_supplier: Some(true),
        };

        let added = insert_name_store_join(&ctx, insert("join", &mock_store_a().id)).unwrap();
        assert!(added.join.name_is_customer);
        assert!(added.join.name_is_supplier);
        assert_eq!(added.store.store_row.id, mock_store_a().id);

        let mark = changelog_mark(&ctx.connection);
        for (input, error) in [
            (
                insert("join", &mock_store_b().id),
                SaveNameStoreJoinError::JoinAlreadyExists,
            ),
            (
                insert("other", &mock_store_a().id),
                SaveNameStoreJoinError::Rule(UpsertNameStoreJoinError::DuplicateJoin {
                    other_id: "join".to_string(),
                }),
            ),
            (
                insert("other", "nowhere"),
                SaveNameStoreJoinError::StoresDoNotExist(vec!["nowhere".to_string()]),
            ),
            (
                InsertNameStoreJoin {
                    name_id: "missing".to_string(),
                    ..insert("other", &mock_store_b().id)
                },
                SaveNameStoreJoinError::NameDoesNotExist,
            ),
        ] {
            assert_eq!(insert_name_store_join(&ctx, input), Err(error));
        }
        assert_eq!(logged_since(&ctx.connection, mark), []);

        assert_eq!(delete_name_store_join(&ctx, "join"), Ok("join".to_string()));
        assert_eq!(
            delete_name_store_join(&ctx, "join"),
            Err(SaveNameStoreJoinError::JoinDoesNotExist)
        );

        // A deleted name is given to no more stores.
        delete_name(&ctx, "clinic").unwrap();
        assert_eq!(
            insert_name_store_join(&ctx, insert("other", &mock_store_b().id)),
            Err(SaveNameStoreJoinError::Rule(
                UpsertNameStoreJoinError::NameDeleted
            ))
        );
    }
}
