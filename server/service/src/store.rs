use repository::{
    NameRowRepository, NameRowType, NameStoreJoinRepository, NameStoreJoinRow, PaginationOption,
    RepositoryError, SiteRowRepository, StorageConnection, Store, StoreRow, StoreRowRepository,
};
use repository::{StoreFilter, StoreRepository, StoreSort};
use util::uuid::uuid;

use crate::{
    ListError, ListResult, get_pagination_or_default, i64_to_u32,
    record_key::{KeyCase, other_with_key},
    service_provider::ServiceContext,
    user_store_join::{find_user_store_join, is_last_store_on_site, this_site_id},
};

pub fn get_stores(
    ctx: &ServiceContext,
    pagination: Option<PaginationOption>,
    filter: Option<StoreFilter>,
    sort: Option<StoreSort>,
) -> Result<ListResult<Store>, ListError> {
    let pagination = get_pagination_or_default(pagination)?;
    let repository = StoreRepository::new(&ctx.connection);

    Ok(ListResult {
        rows: repository.query(pagination, filter.clone(), sort)?,
        count: i64_to_u32(repository.count(filter)?),
    })
}

pub fn get_store(
    ctx: &ServiceContext,
    filter: StoreFilter,
) -> Result<Option<Store>, RepositoryError> {
    let mut result = StoreRepository::new(&ctx.connection).query_by_filter(filter)?;

    Ok(result.pop())
}

#[derive(Debug, PartialEq)]
pub enum UpsertStoreError {
    CodeRequired,
    DuplicateCode {
        other_id: String,
        other_code: String,
    },
    /// A store's name must be a `STORE` name, so never a patient's or a system name.
    NameNotStore,
    NameDeleted,
    /// A name is at most one store's.
    NameHasStore {
        other_id: String,
        other_code: String,
    },
    SiteNotFound,
    /// The user saving disabled, or moved off this site, the last store they can log in to.
    LocksOutSelf,
}

/// Adds or updates one store, which `store_errors` has passed. `saved` is the store with `row.id`.
/// Leaves the logo as saved. A new store sees its own name, as the store a standalone central
/// server makes at setup does.
pub fn upsert_store_unchecked(
    connection: &StorageConnection,
    saved: Option<&StoreRow>,
    row: &StoreRow,
) -> Result<(), RepositoryError> {
    connection
        .transaction_sync(|connection| {
            StoreRowRepository::new(connection).upsert_one(row)?;
            if saved.is_none() {
                NameStoreJoinRepository::new(connection).upsert_one(&NameStoreJoinRow {
                    id: uuid(),
                    store_id: row.id.clone(),
                    name_id: row.name_id.clone(),
                    name_is_customer: false,
                    name_is_supplier: false,
                    visible: true,
                })?;
            }
            Ok(())
        })
        .map_err(|error| error.to_inner_error())
}

/// Every rule `row` breaks when `by` saves it. Only what the save changes is checked, so a saved
/// store that no longer passes stays editable. The caller finds its name, so a missing one isn't
/// checked here.
pub fn store_errors(
    connection: &StorageConnection,
    by: &str,
    saved: Option<&StoreRow>,
    row: &StoreRow,
) -> Result<Vec<UpsertStoreError>, RepositoryError> {
    let mut errors = Vec::new();
    if let Some(saved) = saved
        && locks_out(connection, by, saved, row)?
    {
        errors.push(UpsertStoreError::LocksOutSelf);
    }
    if row.code.trim().is_empty() {
        errors.push(UpsertStoreError::CodeRequired);
    }
    let repo = StoreRowRepository::new(connection);
    if let Some(other) = other_with_key(
        saved.map(|saved| saved.code.as_str()),
        &row.id,
        &row.code,
        KeyCase::Exact,
        |code| repo.find_by_trimmed_code(code),
        |store| &store.id,
    )? {
        errors.push(UpsertStoreError::DuplicateCode {
            other_id: other.id,
            other_code: other.code,
        });
    }
    if saved.is_none_or(|saved| saved.name_id != row.name_id)
        && let Some(name) = NameRowRepository::new(connection).find_one_by_id(&row.name_id)?
    {
        if name.r#type != NameRowType::Store {
            errors.push(UpsertStoreError::NameNotStore);
        }
        if name.deleted_datetime.is_some() {
            errors.push(UpsertStoreError::NameDeleted);
        }
        if let Some(other) = repo
            .find_one_by_name_id(&row.name_id)?
            .filter(|other| other.id != row.id)
        {
            errors.push(UpsertStoreError::NameHasStore {
                other_id: other.id,
                other_code: other.code,
            });
        }
    }
    if saved.is_none_or(|saved| saved.site_id != row.site_id)
        && SiteRowRepository::new(connection)
            .find_one_by_id(row.site_id)?
            .is_none()
    {
        errors.push(UpsertStoreError::SiteNotFound);
    }
    Ok(errors)
}

/// Whether `by` could log in to `saved` but not `row`, and has no other store to log in to.
pub(crate) fn locks_out(
    connection: &StorageConnection,
    by: &str,
    saved: &StoreRow,
    row: &StoreRow,
) -> Result<bool, RepositoryError> {
    let Some(site_id) = this_site_id(connection)? else {
        return Ok(false);
    };
    let offered = |store: &StoreRow| !store.is_disabled && store.site_id == site_id;
    if !offered(saved) || offered(row) {
        return Ok(false);
    }
    Ok(!find_user_store_join(connection, by, &saved.id)?.is_empty()
        && is_last_store_on_site(connection, by, &saved.id)?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_helpers::save_checked;
    use repository::{
        EqualFilter, NameRow, NameStoreJoinFilter, SiteRow, mock::MockDataInserts,
        test_db::setup_all,
    };

    fn save(connection: &StorageConnection, row: &StoreRow) -> Result<(), Vec<UpsertStoreError>> {
        let saved = StoreRowRepository::new(connection)
            .find_one_by_id(&row.id)
            .unwrap();
        save_checked(store_errors(connection, "", saved.as_ref(), row), || {
            upsert_store_unchecked(connection, saved.as_ref(), row)
        })
    }

    fn store(id: &str, code: &str, name_id: &str) -> StoreRow {
        StoreRow {
            id: id.to_string(),
            code: code.to_string(),
            site_id: 1,
            name_id: name_id.to_string(),
            ..Default::default()
        }
    }

    #[actix_rt::test]
    async fn a_new_store_sees_its_own_name_once() {
        let (_, connection, _, _) =
            setup_all("upsert_store_own_name", MockDataInserts::none()).await;
        SiteRowRepository::new(&connection)
            .upsert(&SiteRow {
                id: 1,
                ..Default::default()
            })
            .unwrap();
        NameRowRepository::new(&connection)
            .upsert_one(&NameRow {
                id: "main_name".to_string(),
                code: "MAIN".to_string(),
                name: "Main".to_string(),
                r#type: NameRowType::Store,
                ..Default::default()
            })
            .unwrap();
        let joins = || {
            NameStoreJoinRepository::new(&connection)
                .query_by_filter(NameStoreJoinFilter {
                    store_id: Some(EqualFilter::equal_to("main".to_string())),
                    ..Default::default()
                })
                .unwrap()
                .into_iter()
                .map(|join| {
                    let join = join.name_store_join;
                    (
                        join.name_id,
                        join.visible,
                        join.name_is_customer,
                        join.name_is_supplier,
                    )
                })
                .collect::<Vec<_>>()
        };

        save(&connection, &store("main", "MS", "main_name")).unwrap();
        let own = vec![("main_name".to_string(), true, false, false)];
        assert_eq!(joins(), own);

        // An update adds none.
        save(
            &connection,
            &StoreRow {
                is_disabled: true,
                ..store("main", "MS", "main_name")
            },
        )
        .unwrap();
        assert_eq!(joins(), own);
    }

    #[actix_rt::test]
    async fn a_clash_names_the_other_store_by_id_and_code() {
        let (_, connection, _, _) = setup_all("upsert_store_clash", MockDataInserts::none()).await;
        SiteRowRepository::new(&connection)
            .upsert(&SiteRow {
                id: 1,
                ..Default::default()
            })
            .unwrap();
        for (id, code) in [("main_name", "MAIN"), ("ward_name", "WARD")] {
            NameRowRepository::new(&connection)
                .upsert_one(&NameRow {
                    id: id.to_string(),
                    code: code.to_string(),
                    name: code.to_string(),
                    r#type: NameRowType::Store,
                    ..Default::default()
                })
                .unwrap();
        }
        save(&connection, &store("main", "MS", "main_name")).unwrap();

        assert_eq!(
            save(&connection, &store("ward", " MS ", "ward_name")),
            Err(vec![UpsertStoreError::DuplicateCode {
                other_id: "main".to_string(),
                other_code: "MS".to_string(),
            }])
        );
        assert_eq!(
            save(&connection, &store("ward", "W1", "main_name")),
            Err(vec![UpsertStoreError::NameHasStore {
                other_id: "main".to_string(),
                other_code: "MS".to_string(),
            }])
        );
    }
}
