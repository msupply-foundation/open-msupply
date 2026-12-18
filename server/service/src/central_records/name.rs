//! Customers, suppliers, manufacturers and donors: every name but a patient. System names (`invad`,
//! `build`, `repack`) are neither listed nor saved, as the import does.
//!
//! A store's name is a name too. Its code, name and type are the store's, so they are changed with
//! the store (`central_records::store`); its other fields are edited here.

use crate::{
    ListError, ListResult, NullableUpdate, get_pagination_or_default, i64_to_u32,
    name::upsert::{
        DeleteNameError as DeleteNameRuleError, UpsertNameError, delete_name as delete_name_row,
        name_errors, upsert_name_unchecked,
    },
    nullable_update,
    service_provider::ServiceContext,
};
use repository::{
    CurrencyRowRepository, EqualFilter, NameRow, NameRowFilter, NameRowRepository, NameRowSort,
    NameRowType, NameStoreJoinRepository, NameUser, PaginationOption, RepositoryError,
    StorageConnection, StoreFilter, StoreRepository, StoreRowRepository,
};
use std::collections::HashMap;

/// A name with what the screens show beside it.
#[derive(Debug, PartialEq, Clone)]
pub struct CentralName {
    pub name: NameRow,
    /// The store this is the name of, if it's a store's.
    pub store_id: Option<String>,
    /// How many stores see the name.
    pub store_count: u32,
}

/// Filters the list. Patients and system names are never listed.
#[derive(Default, Clone)]
pub struct CentralNameFilter {
    /// Code or name contains.
    pub search: Option<String>,
    pub is_customer: Option<bool>,
    pub is_supplier: Option<bool>,
    pub is_manufacturer: Option<bool>,
    pub is_donor: Option<bool>,
    pub is_store: Option<bool>,
    pub is_deleted: Option<bool>,
}

pub struct InsertName {
    pub id: String,
    pub code: String,
    pub name: String,
    /// Any but `Patient`, and not `Store`: a store's name is added with its store.
    pub r#type: NameRowType,
    pub is_customer: bool,
    pub is_supplier: bool,
    pub is_manufacturer: bool,
    pub is_donor: bool,
    pub on_hold: bool,
    pub supplying_store_id: Option<String>,
    pub currency_id: Option<String>,
    pub phone: Option<String>,
    pub charge_code: Option<String>,
    pub comment: Option<String>,
    pub country: Option<String>,
    pub address1: Option<String>,
    pub address2: Option<String>,
    pub email: Option<String>,
    pub website: Option<String>,
    pub custom_data_string: Option<String>,
    pub hsh_code: Option<String>,
    pub hsh_name: Option<String>,
    pub margin: Option<f64>,
    pub freight_factor: Option<f64>,
}

/// `None` keeps the saved value.
#[derive(Default)]
pub struct UpdateName {
    pub id: String,
    /// A store's name takes its code, name and type from the store.
    pub code: Option<String>,
    pub name: Option<String>,
    pub r#type: Option<NameRowType>,
    pub is_customer: Option<bool>,
    pub is_supplier: Option<bool>,
    pub is_manufacturer: Option<bool>,
    pub is_donor: Option<bool>,
    pub on_hold: Option<bool>,
    pub supplying_store_id: Option<NullableUpdate<String>>,
    pub currency_id: Option<NullableUpdate<String>>,
    pub phone: Option<NullableUpdate<String>>,
    pub charge_code: Option<NullableUpdate<String>>,
    pub comment: Option<NullableUpdate<String>>,
    pub country: Option<NullableUpdate<String>>,
    pub address1: Option<NullableUpdate<String>>,
    pub address2: Option<NullableUpdate<String>>,
    pub email: Option<NullableUpdate<String>>,
    pub website: Option<NullableUpdate<String>>,
    pub custom_data_string: Option<NullableUpdate<String>>,
    pub hsh_code: Option<NullableUpdate<String>>,
    pub hsh_name: Option<NullableUpdate<String>>,
    pub margin: Option<NullableUpdate<f64>>,
    pub freight_factor: Option<NullableUpdate<f64>>,
}

#[derive(Debug, PartialEq)]
pub enum SaveNameError {
    NameAlreadyExists,
    /// Patients aren't found here either.
    NameDoesNotExist,
    PatientType,
    /// A name of type `STORE` is added with its store.
    StoreType,
    /// The save changes the code, name or type of a store's name, which change with the store.
    NameIsStore,
    SupplyingStoreDoesNotExist,
    CurrencyDoesNotExist,
    /// The first rule the name breaks, in the order `name_errors` checks them.
    Rule(UpsertNameError),
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for SaveNameError {
    fn from(error: RepositoryError) -> Self {
        SaveNameError::DatabaseError(error)
    }
}

#[derive(Debug, PartialEq)]
pub enum DeleteNameError {
    NameDoesNotExist,
    /// A system name.
    Protected,
    /// See `NameRowRepository::used_by`; a store's name is used by its store.
    InUse(NameUser),
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for DeleteNameError {
    fn from(error: RepositoryError) -> Self {
        DeleteNameError::DatabaseError(error)
    }
}

/// Neither a patient nor a system name; deleted names included unless filtered out.
fn listed(filter: CentralNameFilter) -> NameRowFilter {
    let CentralNameFilter {
        search,
        is_customer,
        is_supplier,
        is_manufacturer,
        is_donor,
        is_store,
        is_deleted,
    } = filter;
    NameRowFilter {
        code_or_name: search
            .as_deref()
            .map(str::trim)
            .filter(|text| !text.is_empty())
            .map(repository::StringFilter::like),
        r#type: Some(EqualFilter {
            not_equal_to: Some(NameRowType::Patient),
            ..Default::default()
        }),
        is_deleted,
        is_system_name: Some(false),
        is_customer,
        is_supplier,
        is_manufacturer,
        is_donor,
        is_store,
    }
}

/// A page of names, deleted ones too, by code unless `sort` says otherwise.
pub fn names(
    ctx: &ServiceContext,
    pagination: Option<PaginationOption>,
    filter: CentralNameFilter,
    sort: Option<NameRowSort>,
) -> Result<ListResult<CentralName>, ListError> {
    let pagination = get_pagination_or_default(pagination)?;
    let repo = NameRowRepository::new(&ctx.connection);
    let filter = listed(filter);
    let rows = repo.query(pagination, filter.clone(), sort)?;
    Ok(ListResult {
        rows: describe(&ctx.connection, rows)?,
        count: i64_to_u32(repo.count_by_filter(filter)?),
    })
}

/// The name with `id`, unless it's a patient or a system name.
pub fn name(ctx: &ServiceContext, id: &str) -> Result<Option<CentralName>, RepositoryError> {
    let Some(row) = find(&ctx.connection, id)? else {
        return Ok(None);
    };
    Ok(describe(&ctx.connection, vec![row])?.pop())
}

/// A saved name this module edits: neither a patient nor a system name.
fn find(connection: &StorageConnection, id: &str) -> Result<Option<NameRow>, RepositoryError> {
    Ok(NameRowRepository::new(connection)
        .find_one_by_id(id)?
        .filter(|name| name.r#type != NameRowType::Patient && !name.is_system_name()))
}

/// Each name with its store and how many stores see it, in two queries for the lot.
fn describe(
    connection: &StorageConnection,
    rows: Vec<NameRow>,
) -> Result<Vec<CentralName>, RepositoryError> {
    let ids: Vec<String> = rows.iter().map(|name| name.id.clone()).collect();
    let stores: HashMap<String, String> = StoreRepository::new(connection)
        .query_by_filter(StoreFilter::new().name_id(EqualFilter::equal_any(ids.clone())))?
        .into_iter()
        .map(|store| (store.name_row.id, store.store_row.id))
        .collect();
    let counts: HashMap<String, i64> = NameStoreJoinRepository::new(connection)
        .count_by_name_ids(&ids)?
        .into_iter()
        .collect();
    Ok(rows
        .into_iter()
        .map(|name| CentralName {
            store_id: stores.get(&name.id).cloned(),
            store_count: i64_to_u32(counts.get(&name.id).copied().unwrap_or_default()),
            name,
        })
        .collect())
}

pub fn insert_name(ctx: &ServiceContext, input: InsertName) -> Result<CentralName, SaveNameError> {
    ctx.connection
        .transaction_sync(|connection| {
            if NameRowRepository::new(connection)
                .find_one_by_id(&input.id)?
                .is_some()
            {
                return Err(SaveNameError::NameAlreadyExists);
            }
            match input.r#type {
                NameRowType::Patient => return Err(SaveNameError::PatientType),
                NameRowType::Store => return Err(SaveNameError::StoreType),
                _ => {}
            }
            let InsertName {
                id,
                code,
                name,
                r#type,
                is_customer,
                is_supplier,
                is_manufacturer,
                is_donor,
                on_hold,
                supplying_store_id,
                currency_id,
                phone,
                charge_code,
                comment,
                country,
                address1,
                address2,
                email,
                website,
                custom_data_string,
                hsh_code,
                hsh_name,
                margin,
                freight_factor,
            } = input;
            let row = NameRow {
                id,
                code,
                name,
                r#type,
                is_customer,
                is_supplier,
                is_manufacturer,
                is_donor,
                on_hold,
                supplying_store_id,
                currency_id,
                phone,
                charge_code,
                comment,
                country,
                address1,
                address2,
                email,
                website,
                custom_data_string,
                hsh_code,
                hsh_name,
                margin,
                freight_factor,
                ..Default::default()
            };
            save(connection, None, row)
        })
        .map_err(|error| error.to_inner_error())
}

pub fn update_name(ctx: &ServiceContext, input: UpdateName) -> Result<CentralName, SaveNameError> {
    ctx.connection
        .transaction_sync(|connection| {
            let Some(saved) = find(connection, &input.id)? else {
                return Err(SaveNameError::NameDoesNotExist);
            };
            let UpdateName {
                id: _,
                code,
                name,
                r#type,
                is_customer,
                is_supplier,
                is_manufacturer,
                is_donor,
                on_hold,
                supplying_store_id,
                currency_id,
                phone,
                charge_code,
                comment,
                country,
                address1,
                address2,
                email,
                website,
                custom_data_string,
                hsh_code,
                hsh_name,
                margin,
                freight_factor,
            } = input;
            let row = NameRow {
                code: code.unwrap_or_else(|| saved.code.clone()),
                name: name.unwrap_or_else(|| saved.name.clone()),
                r#type: r#type.unwrap_or_else(|| saved.r#type.clone()),
                is_customer: is_customer.unwrap_or(saved.is_customer),
                is_supplier: is_supplier.unwrap_or(saved.is_supplier),
                is_manufacturer: is_manufacturer.unwrap_or(saved.is_manufacturer),
                is_donor: is_donor.unwrap_or(saved.is_donor),
                on_hold: on_hold.unwrap_or(saved.on_hold),
                supplying_store_id: nullable_update(
                    &supplying_store_id,
                    saved.supplying_store_id.clone(),
                ),
                currency_id: nullable_update(&currency_id, saved.currency_id.clone()),
                phone: nullable_update(&phone, saved.phone.clone()),
                charge_code: nullable_update(&charge_code, saved.charge_code.clone()),
                comment: nullable_update(&comment, saved.comment.clone()),
                country: nullable_update(&country, saved.country.clone()),
                address1: nullable_update(&address1, saved.address1.clone()),
                address2: nullable_update(&address2, saved.address2.clone()),
                email: nullable_update(&email, saved.email.clone()),
                website: nullable_update(&website, saved.website.clone()),
                custom_data_string: nullable_update(
                    &custom_data_string,
                    saved.custom_data_string.clone(),
                ),
                hsh_code: nullable_update(&hsh_code, saved.hsh_code.clone()),
                hsh_name: nullable_update(&hsh_name, saved.hsh_name.clone()),
                margin: nullable_update(&margin, saved.margin),
                freight_factor: nullable_update(&freight_factor, saved.freight_factor),
                ..saved.clone()
            };
            if row.r#type == NameRowType::Patient {
                return Err(SaveNameError::PatientType);
            }
            if row.r#type == NameRowType::Store && saved.r#type != NameRowType::Store {
                return Err(SaveNameError::StoreType);
            }
            let is_store = StoreRowRepository::new(connection)
                .find_one_by_name_id(&saved.id)?
                .is_some();
            if is_store
                && (row.code != saved.code || row.name != saved.name || row.r#type != saved.r#type)
            {
                return Err(SaveNameError::NameIsStore);
            }
            save(connection, Some(&saved), row)
        })
        .map_err(|error| error.to_inner_error())
}

/// Checks `row`'s references and rules, then saves it. A reference the save doesn't change isn't
/// checked, so a saved name stays editable.
pub(crate) fn save(
    connection: &StorageConnection,
    saved: Option<&NameRow>,
    row: NameRow,
) -> Result<CentralName, SaveNameError> {
    let changed = |value: fn(&NameRow) -> &Option<String>| {
        value(&row)
            .as_deref()
            .filter(|new| saved.is_none_or(|saved| value(saved).as_deref() != Some(*new)))
    };
    if let Some(store_id) = changed(|name| &name.supplying_store_id)
        && StoreRowRepository::new(connection)
            .find_one_by_id(store_id)?
            .is_none()
    {
        return Err(SaveNameError::SupplyingStoreDoesNotExist);
    }
    if let Some(currency_id) = changed(|name| &name.currency_id)
        && CurrencyRowRepository::new(connection)
            .find_one_by_id(currency_id)?
            .is_none()
    {
        return Err(SaveNameError::CurrencyDoesNotExist);
    }
    if let Some(error) = name_errors(connection, saved, &row)?.into_iter().next() {
        return Err(SaveNameError::Rule(error));
    }
    upsert_name_unchecked(connection, saved, &row)?;
    let saved = NameRowRepository::new(connection)
        .find_one_by_id(&row.id)?
        .ok_or(RepositoryError::NotFound)?;
    Ok(describe(connection, vec![saved])?
        .pop()
        .ok_or(RepositoryError::NotFound)?)
}

/// Marks the name deleted, as the import does, so what refers to it still finds it.
pub fn delete_name(ctx: &ServiceContext, id: &str) -> Result<String, DeleteNameError> {
    ctx.connection
        .transaction_sync(|connection| {
            let saved = NameRowRepository::new(connection).find_one_by_id(id)?;
            match saved {
                None => return Err(DeleteNameError::NameDoesNotExist),
                Some(saved) if saved.r#type == NameRowType::Patient => {
                    return Err(DeleteNameError::NameDoesNotExist);
                }
                Some(_) => {}
            }
            delete_name_row(connection, id).map_err(|error| match error {
                DeleteNameRuleError::Protected => DeleteNameError::Protected,
                DeleteNameRuleError::InUse(user) => DeleteNameError::InUse(user),
                DeleteNameRuleError::DatabaseError(error) => DeleteNameError::DatabaseError(error),
            })?;
            Ok(id.to_string())
        })
        .map_err(|error| error.to_inner_error())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::central_records::test_helpers::{changelog_mark, context, logged_since};
    use repository::{
        ChangelogTableName, NameRowSortField, RowActionType, Sort,
        mock::{MockDataInserts, mock_store_a},
    };

    fn clinic(id: &str, code: &str) -> InsertName {
        InsertName {
            id: id.to_string(),
            code: code.to_string(),
            name: format!("Clinic {code}"),
            r#type: NameRowType::Facility,
            is_customer: true,
            is_supplier: false,
            is_manufacturer: false,
            is_donor: false,
            on_hold: false,
            supplying_store_id: None,
            currency_id: None,
            phone: Some("123".to_string()),
            charge_code: None,
            comment: None,
            country: Some("Tonga".to_string()),
            address1: None,
            address2: None,
            email: None,
            website: None,
            custom_data_string: None,
            hsh_code: None,
            hsh_name: None,
            margin: None,
            freight_factor: None,
        }
    }

    #[actix_rt::test]
    async fn a_new_name_is_saved_and_logged_for_sync() {
        let ctx = context(
            "central_records_name_insert",
            MockDataInserts::none().names().stores(),
        )
        .await;
        let mark = changelog_mark(&ctx.connection);

        let saved = insert_name(
            &ctx,
            InsertName {
                supplying_store_id: Some(mock_store_a().id),
                ..clinic("clinic", "CL1")
            },
        )
        .unwrap();

        assert_eq!(saved.store_id, None);
        assert_eq!(saved.store_count, 0);
        assert_eq!(saved.name.code, "CL1");
        assert_eq!(saved.name.supplying_store_id, Some(mock_store_a().id));
        assert!(saved.name.created_datetime.is_some());
        assert_eq!(name(&ctx, "clinic").unwrap(), Some(saved));
        assert_eq!(
            logged_since(&ctx.connection, mark),
            [(
                ChangelogTableName::Name,
                "clinic".to_string(),
                RowActionType::Upsert
            )]
        );
        assert_eq!(
            insert_name(&ctx, clinic("clinic", "CL2")),
            Err(SaveNameError::NameAlreadyExists)
        );
    }

    #[actix_rt::test]
    async fn an_update_changes_only_what_it_is_given() {
        let ctx = context("central_records_name_update", MockDataInserts::none()).await;
        insert_name(&ctx, clinic("clinic", "CL1")).unwrap();

        let updated = update_name(
            &ctx,
            UpdateName {
                id: "clinic".to_string(),
                is_supplier: Some(true),
                phone: Some(NullableUpdate { value: None }),
                email: Some(NullableUpdate {
                    value: Some("a@b.c".to_string()),
                }),
                ..Default::default()
            },
        )
        .unwrap()
        .name;
        assert_eq!(updated.code, "CL1");
        assert!(updated.is_customer);
        assert!(updated.is_supplier);
        assert_eq!(updated.phone, None);
        assert_eq!(updated.email, Some("a@b.c".to_string()));
        assert_eq!(updated.country, Some("Tonga".to_string()));

        assert_eq!(
            update_name(
                &ctx,
                UpdateName {
                    id: "missing".to_string(),
                    ..Default::default()
                }
            ),
            Err(SaveNameError::NameDoesNotExist)
        );
    }

    #[actix_rt::test]
    async fn rules_refuse_and_a_refused_save_changes_nothing() {
        let ctx = context(
            "central_records_name_rules",
            MockDataInserts::none().names().stores().currencies(),
        )
        .await;
        insert_name(&ctx, clinic("clinic", "CL1")).unwrap();
        let mark = changelog_mark(&ctx.connection);

        for (input, error) in [
            (
                InsertName {
                    code: " ".to_string(),
                    ..clinic("a", "")
                },
                SaveNameError::Rule(UpsertNameError::CodeRequired),
            ),
            (
                clinic("a", "CL1"),
                SaveNameError::Rule(UpsertNameError::DuplicateCode {
                    other_id: "clinic".to_string(),
                }),
            ),
            (
                InsertName {
                    r#type: NameRowType::Store,
                    ..clinic("a", "CL2")
                },
                SaveNameError::StoreType,
            ),
            (
                InsertName {
                    r#type: NameRowType::Patient,
                    ..clinic("a", "CL2")
                },
                SaveNameError::PatientType,
            ),
            (
                InsertName {
                    supplying_store_id: Some("nowhere".to_string()),
                    ..clinic("a", "CL2")
                },
                SaveNameError::SupplyingStoreDoesNotExist,
            ),
            (
                InsertName {
                    currency_id: Some("nowhere".to_string()),
                    ..clinic("a", "CL2")
                },
                SaveNameError::CurrencyDoesNotExist,
            ),
            (
                InsertName {
                    freight_factor: Some(0.0),
                    ..clinic("a", "CL2")
                },
                SaveNameError::Rule(UpsertNameError::FreightFactorBelowMinimum),
            ),
            (
                InsertName {
                    custom_data_string: Some("{".to_string()),
                    ..clinic("a", "CL2")
                },
                SaveNameError::Rule(UpsertNameError::InvalidCustomData),
            ),
            (
                clinic("a", "invad"),
                SaveNameError::Rule(UpsertNameError::Protected),
            ),
        ] {
            assert_eq!(insert_name(&ctx, input), Err(error));
        }

        // A store's name keeps the store's code, name and type, but takes the rest.
        let store_name = mock_store_a().name_id;
        assert_eq!(
            update_name(
                &ctx,
                UpdateName {
                    id: store_name.clone(),
                    code: Some("NEW".to_string()),
                    ..Default::default()
                }
            ),
            Err(SaveNameError::NameIsStore)
        );
        assert_eq!(logged_since(&ctx.connection, mark), []);
        let updated = update_name(
            &ctx,
            UpdateName {
                id: store_name.clone(),
                phone: Some(NullableUpdate {
                    value: Some("555".to_string()),
                }),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(updated.store_id, Some(mock_store_a().id));
        assert_eq!(updated.name.phone, Some("555".to_string()));
    }

    #[actix_rt::test]
    async fn a_delete_marks_the_name_deleted_unless_it_is_used() {
        let ctx = context(
            "central_records_name_delete",
            MockDataInserts::none().names().stores(),
        )
        .await;
        insert_name(&ctx, clinic("clinic", "CL1")).unwrap();
        let mark = changelog_mark(&ctx.connection);

        assert_eq!(delete_name(&ctx, "clinic"), Ok("clinic".to_string()));
        let deleted = name(&ctx, "clinic").unwrap().unwrap();
        assert!(deleted.name.deleted_datetime.is_some());
        assert_eq!(
            logged_since(&ctx.connection, mark),
            [(
                ChangelogTableName::Name,
                "clinic".to_string(),
                RowActionType::Upsert
            )]
        );

        assert_eq!(
            delete_name(&ctx, &mock_store_a().name_id),
            Err(DeleteNameError::InUse(NameUser::Store))
        );
        assert_eq!(
            delete_name(&ctx, "missing"),
            Err(DeleteNameError::NameDoesNotExist)
        );
    }

    #[actix_rt::test]
    async fn names_are_filtered_and_sorted_without_patients() {
        let ctx = context(
            "central_records_name_list",
            MockDataInserts::none().names().stores(),
        )
        .await;
        for (id, code, name, is_supplier) in [
            ("b", "ZZ2", "Alpha supplier", true),
            ("a", "ZZ1", "Beta clinic", false),
        ] {
            insert_name(
                &ctx,
                InsertName {
                    name: name.to_string(),
                    is_supplier,
                    ..clinic(id, code)
                },
            )
            .unwrap();
        }
        let ids = |filter: CentralNameFilter, sort: Option<NameRowSort>| -> Vec<String> {
            names(&ctx, None, filter, sort)
                .unwrap()
                .rows
                .into_iter()
                .map(|name| name.name.id)
                .collect()
        };
        let search = CentralNameFilter {
            search: Some("zz".to_string()),
            ..Default::default()
        };

        assert_eq!(ids(search.clone(), None), ["a", "b"]);
        assert_eq!(
            ids(
                search.clone(),
                Some(Sort {
                    key: NameRowSortField::Name,
                    desc: None
                })
            ),
            ["b", "a"]
        );
        assert_eq!(
            ids(
                CentralNameFilter {
                    is_supplier: Some(true),
                    ..search.clone()
                },
                None
            ),
            ["b"]
        );

        // Stores' names, each seen by its own store at least.
        let stores = names(
            &ctx,
            None,
            CentralNameFilter {
                is_store: Some(true),
                ..Default::default()
            },
            None,
        )
        .unwrap();
        assert!(stores.count > 0);
        assert!(stores.rows.iter().all(|name| name.store_id.is_some()));
        let not_stores = names(
            &ctx,
            None,
            CentralNameFilter {
                is_store: Some(false),
                ..Default::default()
            },
            None,
        )
        .unwrap();
        assert!(not_stores.rows.iter().all(|name| name.store_id.is_none()));
        assert!(
            not_stores
                .rows
                .iter()
                .chain(&stores.rows)
                .all(|name| name.name.r#type != NameRowType::Patient)
        );
    }
}
