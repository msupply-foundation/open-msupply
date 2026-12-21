//! Stores, each with its name: a store's code and name are its name row's too, kept the same.
//! A store is never deleted, as remote sites can't apply it: it's disabled.
//!
//! Moving a store to another site goes through `store_errors`, whose rules are the ones
//! `site::assign_stores` holds: the site exists, and the user saving isn't left with no store on
//! this server to log in to (`store::locks_out`).

use crate::{
    NullableUpdate,
    name::upsert::{UpsertNameError, name_errors, upsert_name_unchecked},
    nullable_update,
    service_provider::ServiceContext,
    store::{UpsertStoreError, store_errors, upsert_store_unchecked},
};
use chrono::Utc;
use repository::{
    EqualFilter, NameRow, NameRowRepository, NameRowType, Pagination, RepositoryError,
    SiteRowRepository, Sort, StorageConnection, Store, StoreFilter, StoreMode, StoreRepository,
    StoreRow, StoreRowRepository, StoreSortField,
};
use std::collections::HashMap;
use util::uuid::uuid;

/// A store with what the screens show beside it.
#[derive(Debug, PartialEq, Clone)]
pub struct CentralStore {
    pub store: StoreRow,
    pub name: NameRow,
    pub site_name: Option<String>,
    /// The store `name.supplying_store_id` names, if it's saved.
    pub supplying_store: Option<Store>,
}

pub struct InsertStore {
    pub id: String,
    /// The store's name row; a new id when left out.
    pub name_id: Option<String>,
    pub code: String,
    pub name: String,
    pub site_id: i32,
    pub store_mode: StoreMode,
    pub supplying_store_id: Option<String>,
}

/// `None` keeps the saved value.
#[derive(Default)]
pub struct UpdateStore {
    pub id: String,
    pub code: Option<String>,
    pub name: Option<String>,
    pub site_id: Option<i32>,
    pub store_mode: Option<StoreMode>,
    pub is_disabled: Option<bool>,
    pub supplying_store_id: Option<NullableUpdate<String>>,
}

#[derive(Debug, PartialEq)]
pub enum SaveStoreError {
    StoreAlreadyExists,
    StoreDoesNotExist,
    /// The id given for a new store's name is already a name's.
    NameAlreadyExists,
    SupplyingStoreDoesNotExist,
    /// A store doesn't supply itself.
    SuppliesItself,
    /// The first rule the store breaks, in the order `store_errors` checks them.
    Rule(UpsertStoreError),
    /// The first rule the store's name breaks, in the order `name_errors` checks them.
    NameRule(UpsertNameError),
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for SaveStoreError {
    fn from(error: RepositoryError) -> Self {
        SaveStoreError::DatabaseError(error)
    }
}

/// Every store, disabled ones too, by code.
pub fn stores(ctx: &ServiceContext) -> Result<Vec<CentralStore>, RepositoryError> {
    let stores = StoreRepository::new(&ctx.connection).query(
        Pagination::all(),
        None,
        Some(Sort {
            key: StoreSortField::Code,
            desc: Some(false),
        }),
    )?;
    describe(&ctx.connection, stores)
}

pub fn store(ctx: &ServiceContext, id: &str) -> Result<Option<CentralStore>, RepositoryError> {
    find(&ctx.connection, id)
}

fn find(connection: &StorageConnection, id: &str) -> Result<Option<CentralStore>, RepositoryError> {
    let stores = StoreRepository::new(connection)
        .query_by_filter(StoreFilter::new().id(EqualFilter::equal_to(id.to_string())))?;
    Ok(describe(connection, stores)?.pop())
}

/// Each store with its site's name and its supplying store, in two queries for the lot.
fn describe(
    connection: &StorageConnection,
    stores: Vec<Store>,
) -> Result<Vec<CentralStore>, RepositoryError> {
    let mut site_ids: Vec<i32> = stores.iter().map(|store| store.store_row.site_id).collect();
    site_ids.sort();
    site_ids.dedup();
    let sites: HashMap<i32, String> = SiteRowRepository::new(connection)
        .find_many_by_id(&site_ids)?
        .into_iter()
        .map(|site| (site.id, site.name))
        .collect();
    let supplying_ids: Vec<String> = stores
        .iter()
        .filter_map(|store| store.name_row.supplying_store_id.clone())
        .collect();
    let supplying: HashMap<String, Store> = StoreRepository::new(connection)
        .query_by_filter(StoreFilter::new().id(EqualFilter::equal_any(supplying_ids)))?
        .into_iter()
        .map(|store| (store.store_row.id.clone(), store))
        .collect();
    Ok(stores
        .into_iter()
        .map(
            |Store {
                 store_row,
                 name_row,
             }| CentralStore {
                site_name: sites.get(&store_row.site_id).cloned(),
                supplying_store: name_row
                    .supplying_store_id
                    .as_ref()
                    .and_then(|id| supplying.get(id))
                    .cloned(),
                store: store_row,
                name: name_row,
            },
        )
        .collect())
}

/// Adds the store's name, of type `STORE`, and the store, which sees its own name.
pub fn insert_store(
    ctx: &ServiceContext,
    input: InsertStore,
) -> Result<CentralStore, SaveStoreError> {
    ctx.connection
        .transaction_sync(|connection| {
            if StoreRowRepository::new(connection)
                .find_one_by_id(&input.id)?
                .is_some()
            {
                return Err(SaveStoreError::StoreAlreadyExists);
            }
            let InsertStore {
                id,
                name_id,
                code,
                name,
                site_id,
                store_mode,
                supplying_store_id,
            } = input;
            let name_id = name_id.unwrap_or_else(uuid);
            if NameRowRepository::new(connection)
                .find_one_by_id(&name_id)?
                .is_some()
            {
                return Err(SaveStoreError::NameAlreadyExists);
            }
            // As the store a standalone central server makes at setup.
            let name = NameRow {
                id: name_id.clone(),
                code: code.clone(),
                name,
                r#type: NameRowType::Store,
                supplying_store_id,
                ..Default::default()
            };
            let store = StoreRow {
                id,
                code,
                site_id,
                store_mode,
                created_date: Some(Utc::now().naive_utc().date()),
                is_disabled: false,
                name_id,
            };
            save(ctx, connection, None, store, name)
        })
        .map_err(|error| error.to_inner_error())
}

pub fn update_store(
    ctx: &ServiceContext,
    input: UpdateStore,
) -> Result<CentralStore, SaveStoreError> {
    ctx.connection
        .transaction_sync(|connection| {
            let Some(saved) = find(connection, &input.id)? else {
                return Err(SaveStoreError::StoreDoesNotExist);
            };
            let UpdateStore {
                id: _,
                code,
                name,
                site_id,
                store_mode,
                is_disabled,
                supplying_store_id,
            } = input;
            let store = StoreRow {
                code: code.clone().unwrap_or_else(|| saved.store.code.clone()),
                site_id: site_id.unwrap_or(saved.store.site_id),
                store_mode: store_mode.unwrap_or_else(|| saved.store.store_mode.clone()),
                is_disabled: is_disabled.unwrap_or(saved.store.is_disabled),
                ..saved.store.clone()
            };
            let name = NameRow {
                code: code.unwrap_or_else(|| saved.name.code.clone()),
                name: name.unwrap_or_else(|| saved.name.name.clone()),
                supplying_store_id: nullable_update(
                    &supplying_store_id,
                    saved.name.supplying_store_id.clone(),
                ),
                ..saved.name.clone()
            };
            save(ctx, connection, Some(&saved), store, name)
        })
        .map_err(|error| error.to_inner_error())
}

/// Checks the store and its name, then saves whichever changed: the name first, as the store
/// refers to it.
fn save(
    ctx: &ServiceContext,
    connection: &StorageConnection,
    saved: Option<&CentralStore>,
    store: StoreRow,
    name: NameRow,
) -> Result<CentralStore, SaveStoreError> {
    let saved_supplier = saved.and_then(|saved| saved.name.supplying_store_id.as_deref());
    if let Some(supplier) = name
        .supplying_store_id
        .as_deref()
        .filter(|supplier| Some(*supplier) != saved_supplier)
    {
        if supplier == store.id {
            return Err(SaveStoreError::SuppliesItself);
        }
        if StoreRowRepository::new(connection)
            .find_one_by_id(supplier)?
            .is_none()
        {
            return Err(SaveStoreError::SupplyingStoreDoesNotExist);
        }
    }
    let saved_store = saved.map(|saved| &saved.store);
    let saved_name = saved.map(|saved| &saved.name);
    if let Some(error) = store_errors(connection, &ctx.user_id, saved_store, &store)?
        .into_iter()
        .next()
    {
        return Err(SaveStoreError::Rule(error));
    }
    let name_changes = saved_name != Some(&name);
    if name_changes
        && let Some(error) = name_errors(connection, saved_name, &name)?
            .into_iter()
            .next()
    {
        return Err(SaveStoreError::NameRule(error));
    }
    if name_changes {
        upsert_name_unchecked(connection, saved_name, &name)?;
    }
    if saved_store != Some(&store) {
        upsert_store_unchecked(connection, saved_store, &store)?;
    }
    find(connection, &store.id)?.ok_or(SaveStoreError::DatabaseError(RepositoryError::NotFound))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        central_records::test_helpers::{changelog_mark, logged_since},
        service_provider::ServiceProvider,
    };
    use repository::{
        ChangelogTableName, KeyType, KeyValueStoreRepository, RowActionType, SiteRow,
        UserAccountRow, UserAccountRowRepository, UserStoreJoinRow, UserStoreJoinRowRepository,
        mock::MockDataInserts, test_db::setup_all,
    };

    /// Sites 1 (this server's) and 2, and `anna`, who can log in to whatever store she's given.
    async fn setup(db_name: &str) -> ServiceContext {
        let (_, connection, connection_manager, _) =
            setup_all(db_name, MockDataInserts::none()).await;
        for (id, name) in [(1, "Central"), (2, "Clinic site")] {
            SiteRowRepository::new(&connection)
                .upsert(&SiteRow {
                    id,
                    code: format!("S{id}"),
                    name: name.to_string(),
                    ..Default::default()
                })
                .unwrap();
        }
        KeyValueStoreRepository::new(&connection)
            .set_i32(KeyType::SettingsSyncSiteId, Some(1))
            .unwrap();
        UserAccountRowRepository::new(&connection)
            .upsert_one(&UserAccountRow {
                id: "anna".to_string(),
                username: "anna".to_string(),
                ..Default::default()
            })
            .unwrap();
        ServiceProvider::new(connection_manager)
            .context(String::new(), "anna".to_string())
            .unwrap()
    }

    fn main_store() -> InsertStore {
        InsertStore {
            id: "main".to_string(),
            name_id: Some("main_name".to_string()),
            code: "MAIN".to_string(),
            name: "Main store".to_string(),
            site_id: 1,
            store_mode: StoreMode::Store,
            supplying_store_id: None,
        }
    }

    fn ward() -> InsertStore {
        InsertStore {
            id: "ward".to_string(),
            name_id: Some("ward_name".to_string()),
            code: "WARD".to_string(),
            name: "Ward".to_string(),
            site_id: 2,
            store_mode: StoreMode::Dispensary,
            supplying_store_id: Some("main".to_string()),
        }
    }

    #[actix_rt::test]
    async fn a_new_store_gets_its_name_and_both_are_logged_for_sync() {
        let ctx = setup("central_records_store_insert").await;
        let mark = changelog_mark(&ctx.connection);

        let main = insert_store(&ctx, main_store()).unwrap();
        assert_eq!(main.store.code, "MAIN");
        assert_eq!(main.name.code, "MAIN");
        assert_eq!(main.name.name, "Main store");
        assert_eq!(main.name.r#type, NameRowType::Store);
        assert_eq!(main.site_name, Some("Central".to_string()));
        assert!(!main.store.is_disabled);
        assert!(main.store.created_date.is_some());

        let tables: Vec<(ChangelogTableName, RowActionType)> = logged_since(&ctx.connection, mark)
            .into_iter()
            .map(|(table, _, action)| (table, action))
            .collect();
        assert_eq!(
            tables,
            [
                (ChangelogTableName::Name, RowActionType::Upsert),
                (ChangelogTableName::Store, RowActionType::Upsert),
                // It sees its own name.
                (ChangelogTableName::NameStoreJoin, RowActionType::Upsert),
            ]
        );

        let ward = insert_store(&ctx, ward()).unwrap();
        assert_eq!(
            ward.supplying_store.map(|store| store.store_row.id),
            Some("main".to_string())
        );
        let codes: Vec<String> = stores(&ctx)
            .unwrap()
            .into_iter()
            .map(|store| store.store.code)
            .collect();
        assert_eq!(codes, ["MAIN", "WARD"]);
        assert_eq!(
            insert_store(&ctx, main_store()),
            Err(SaveStoreError::StoreAlreadyExists)
        );
    }

    #[actix_rt::test]
    async fn an_update_changes_only_what_it_is_given_and_never_deletes() {
        let ctx = setup("central_records_store_update").await;
        insert_store(&ctx, main_store()).unwrap();
        insert_store(&ctx, ward()).unwrap();

        let mark = changelog_mark(&ctx.connection);
        let renamed = update_store(
            &ctx,
            UpdateStore {
                id: "ward".to_string(),
                code: Some("W1".to_string()),
                name: Some("Ward one".to_string()),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(
            (renamed.store.code.as_str(), renamed.name.code.as_str()),
            ("W1", "W1")
        );
        assert_eq!(renamed.name.name, "Ward one");
        assert_eq!(renamed.store.store_mode, StoreMode::Dispensary);
        assert_eq!(renamed.store.site_id, 2);
        assert_eq!(renamed.name.supplying_store_id, Some("main".to_string()));
        assert_eq!(logged_since(&ctx.connection, mark).len(), 2);

        let changed = update_store(
            &ctx,
            UpdateStore {
                id: "ward".to_string(),
                is_disabled: Some(true),
                site_id: Some(1),
                supplying_store_id: Some(NullableUpdate { value: None }),
                ..Default::default()
            },
        )
        .unwrap();
        assert!(changed.store.is_disabled);
        assert_eq!(changed.store.site_id, 1);
        assert_eq!(changed.supplying_store, None);
        assert_eq!(changed.name.name, "Ward one");
        // Disabled stores are listed.
        assert_eq!(stores(&ctx).unwrap().len(), 2);
    }

    #[actix_rt::test]
    async fn rules_refuse_and_a_refused_save_changes_nothing() {
        let ctx = setup("central_records_store_rules").await;
        insert_store(&ctx, main_store()).unwrap();
        UserStoreJoinRowRepository::new(&ctx.connection)
            .upsert_one(&UserStoreJoinRow {
                id: "anna_main".to_string(),
                user_id: "anna".to_string(),
                store_id: "main".to_string(),
                is_default: true,
            })
            .unwrap();
        let mark = changelog_mark(&ctx.connection);

        for (input, error) in [
            (
                InsertStore {
                    code: " ".to_string(),
                    ..ward()
                },
                SaveStoreError::Rule(UpsertStoreError::CodeRequired),
            ),
            (
                InsertStore {
                    code: "MAIN".to_string(),
                    ..ward()
                },
                SaveStoreError::Rule(UpsertStoreError::DuplicateCode {
                    other_id: "main".to_string(),
                    other_code: "MAIN".to_string(),
                }),
            ),
            (
                InsertStore {
                    site_id: 9,
                    ..ward()
                },
                SaveStoreError::Rule(UpsertStoreError::SiteNotFound),
            ),
            (
                InsertStore {
                    name: "".to_string(),
                    ..ward()
                },
                SaveStoreError::NameRule(UpsertNameError::NameRequired),
            ),
            (
                InsertStore {
                    name_id: Some("main_name".to_string()),
                    ..ward()
                },
                SaveStoreError::NameAlreadyExists,
            ),
            (
                InsertStore {
                    supplying_store_id: Some("nowhere".to_string()),
                    ..ward()
                },
                SaveStoreError::SupplyingStoreDoesNotExist,
            ),
            (
                InsertStore {
                    supplying_store_id: Some("ward".to_string()),
                    ..ward()
                },
                SaveStoreError::SuppliesItself,
            ),
        ] {
            assert_eq!(insert_store(&ctx, input), Err(error));
        }

        // Her last store on this server: neither disabled nor moved away, as `assign_stores`
        // refuses.
        for update in [
            UpdateStore {
                id: "main".to_string(),
                is_disabled: Some(true),
                ..Default::default()
            },
            UpdateStore {
                id: "main".to_string(),
                site_id: Some(2),
                ..Default::default()
            },
        ] {
            assert_eq!(
                update_store(&ctx, update),
                Err(SaveStoreError::Rule(UpsertStoreError::LocksOutSelf))
            );
        }
        assert_eq!(
            update_store(
                &ctx,
                UpdateStore {
                    id: "missing".to_string(),
                    ..Default::default()
                }
            ),
            Err(SaveStoreError::StoreDoesNotExist)
        );
        assert_eq!(logged_since(&ctx.connection, mark), []);
        assert_eq!(stores(&ctx).unwrap().len(), 1);
    }
}
