use crate::{
    ListError, ListResult, NullableUpdate, get_pagination_or_default, i64_to_u32,
    item::upsert::{UpsertItemError, item_errors, upsert_item_unchecked},
    nullable_update,
    service_provider::ServiceContext,
};
use repository::{
    EqualFilter, Item, ItemFilter, ItemRepository, ItemRow, ItemRowRepository, ItemSort, ItemType,
    LocationTypeRowRepository, PaginationOption, RepositoryError, StorageConnection, StringFilter,
    UnitRowRepository, VENCategory,
};

/// Every field the import's item sheet sets. A new item is active.
#[derive(Clone)]
pub struct InsertItem {
    pub id: String,
    pub code: String,
    pub name: String,
    pub unit_id: Option<String>,
    pub r#type: ItemType,
    pub default_pack_size: f64,
    pub ven_category: VENCategory,
    pub strength: Option<String>,
    pub is_vaccine: bool,
    pub vaccine_doses: i32,
    pub volume_per_pack: f64,
    pub restricted_location_type_id: Option<String>,
    pub universal_code: Option<String>,
}

/// `None` keeps the saved value. There's no `type`: stock, history and orders are kept by an
/// item's type, so it's set once, when the item is added.
#[derive(Default)]
pub struct UpdateItem {
    pub id: String,
    pub code: Option<String>,
    pub name: Option<String>,
    pub unit_id: Option<NullableUpdate<String>>,
    pub default_pack_size: Option<f64>,
    pub ven_category: Option<VENCategory>,
    pub strength: Option<NullableUpdate<String>>,
    pub is_vaccine: Option<bool>,
    pub vaccine_doses: Option<i32>,
    pub volume_per_pack: Option<f64>,
    pub restricted_location_type_id: Option<NullableUpdate<String>>,
    pub universal_code: Option<NullableUpdate<String>>,
    /// An item is never deleted, as stock and history refer to it: it's made inactive.
    pub is_active: Option<bool>,
}

#[derive(Debug, PartialEq)]
pub enum SaveItemError {
    ItemAlreadyExists,
    ItemDoesNotExist,
    UnitDoesNotExist,
    LocationTypeDoesNotExist,
    /// The first rule the item breaks, in the order `item_errors` checks them.
    Rule(UpsertItemError),
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for SaveItemError {
    fn from(error: RepositoryError) -> Self {
        SaveItemError::DatabaseError(error)
    }
}

/// What the item list is narrowed to. Inactive items are listed unless `is_active` says not.
#[derive(Default, Clone)]
pub struct ItemListFilter {
    /// Part of the code or the name, in any letter case.
    pub code_or_name: Option<String>,
    pub r#type: Option<ItemType>,
    pub is_active: Option<bool>,
}

/// A page of every item, inactive ones too, not narrowed to what a store sees. Sorted by `sort`,
/// else by code.
pub fn items(
    ctx: &ServiceContext,
    pagination: Option<PaginationOption>,
    filter: ItemListFilter,
    sort: Option<ItemSort>,
) -> Result<ListResult<Item>, ListError> {
    let pagination = get_pagination_or_default(pagination)?;
    let repo = ItemRepository::new(&ctx.connection);
    let filter = Some(item_filter(filter));
    let sort = sort.or(Some(ItemSort {
        key: repository::ItemSortField::Code,
        desc: Some(false),
    }));
    // No store: the filter's store-visibility parts are left unset, so none applies.
    Ok(ListResult {
        rows: repo.query(pagination, filter.clone(), sort, None)?,
        count: i64_to_u32(repo.count(String::new(), filter)?),
    })
}

/// The item with `id`, active or not.
pub fn item(ctx: &ServiceContext, id: &str) -> Result<Option<Item>, RepositoryError> {
    ItemRepository::new(&ctx.connection).query_one(
        None,
        ItemFilter::new().id(EqualFilter::equal_to(id.to_string())),
    )
}

/// How many items, active or not, have the unit.
pub fn item_count_for_unit(ctx: &ServiceContext, unit_id: &str) -> Result<u32, RepositoryError> {
    Ok(i64_to_u32(
        ItemRowRepository::new(&ctx.connection).count_by_unit_id(unit_id)?,
    ))
}

fn item_filter(
    ItemListFilter {
        code_or_name,
        r#type,
        is_active,
    }: ItemListFilter,
) -> ItemFilter {
    let mut filter = ItemFilter::new();
    if let Some(text) = code_or_name.as_deref().map(str::trim)
        && !text.is_empty()
    {
        filter = filter.code_or_name(StringFilter::like(text));
    }
    if let Some(r#type) = r#type {
        filter = filter.r#type(r#type.equal_to());
    }
    if let Some(is_active) = is_active {
        filter = filter.is_active(is_active);
    }
    filter
}

pub fn insert_item(ctx: &ServiceContext, input: InsertItem) -> Result<ItemRow, SaveItemError> {
    ctx.connection
        .transaction_sync(|connection| {
            if ItemRowRepository::new(connection).check_exists_by_id(&input.id)? {
                return Err(SaveItemError::ItemAlreadyExists);
            }
            let InsertItem {
                id,
                code,
                name,
                unit_id,
                r#type,
                default_pack_size,
                ven_category,
                strength,
                is_vaccine,
                vaccine_doses,
                volume_per_pack,
                restricted_location_type_id,
                universal_code,
            } = input;
            let item = ItemRow {
                id,
                name,
                code,
                unit_id,
                strength,
                ven_category,
                default_pack_size,
                r#type,
                // Fields only legacy mSupply has: none for an item added here.
                legacy_record: String::new(),
                is_active: true,
                is_vaccine,
                vaccine_doses,
                restricted_location_type_id,
                volume_per_pack,
                universal_code,
                custom_fields: None,
            };
            save(connection, None, item)
        })
        .map_err(|error| error.to_inner_error())
}

pub fn update_item(ctx: &ServiceContext, input: UpdateItem) -> Result<ItemRow, SaveItemError> {
    ctx.connection
        .transaction_sync(|connection| {
            // Without its legacy record, which the save keeps as it is.
            let Some(saved) = ItemRowRepository::new(connection)
                .find_one_by_id_without_legacy_record(&input.id)?
            else {
                return Err(SaveItemError::ItemDoesNotExist);
            };
            let UpdateItem {
                id: _,
                code,
                name,
                unit_id,
                default_pack_size,
                ven_category,
                strength,
                is_vaccine,
                vaccine_doses,
                volume_per_pack,
                restricted_location_type_id,
                universal_code,
                is_active,
            } = input;
            let item = ItemRow {
                id: saved.id.clone(),
                name: name.unwrap_or_else(|| saved.name.clone()),
                code: code.unwrap_or_else(|| saved.code.clone()),
                unit_id: nullable_update(&unit_id, saved.unit_id.clone()),
                strength: nullable_update(&strength, saved.strength.clone()),
                ven_category: ven_category.unwrap_or_else(|| saved.ven_category.clone()),
                default_pack_size: default_pack_size.unwrap_or(saved.default_pack_size),
                r#type: saved.r#type.clone(),
                legacy_record: String::new(),
                is_active: is_active.unwrap_or(saved.is_active),
                is_vaccine: is_vaccine.unwrap_or(saved.is_vaccine),
                vaccine_doses: vaccine_doses.unwrap_or(saved.vaccine_doses),
                restricted_location_type_id: nullable_update(
                    &restricted_location_type_id,
                    saved.restricted_location_type_id.clone(),
                ),
                volume_per_pack: volume_per_pack.unwrap_or(saved.volume_per_pack),
                universal_code: nullable_update(&universal_code, saved.universal_code.clone()),
                custom_fields: saved.custom_fields.clone(),
            };
            save(connection, Some(&saved), item)
        })
        .map_err(|error| error.to_inner_error())
}

/// The unit and location type are found here, as the import finds them in their sheets; only one
/// the save changes, so a saved item stays editable.
fn save(
    connection: &StorageConnection,
    saved: Option<&ItemRow>,
    item: ItemRow,
) -> Result<ItemRow, SaveItemError> {
    if let Some(unit_id) = &item.unit_id
        && saved.is_none_or(|saved| saved.unit_id != item.unit_id)
        && UnitRowRepository::new(connection)
            .find_one_by_id(unit_id)?
            .is_none()
    {
        return Err(SaveItemError::UnitDoesNotExist);
    }
    if let Some(location_type_id) = &item.restricted_location_type_id
        && saved.is_none_or(|saved| {
            saved.restricted_location_type_id != item.restricted_location_type_id
        })
        && LocationTypeRowRepository::new(connection)
            .find_one_by_id(location_type_id)?
            .is_none()
    {
        return Err(SaveItemError::LocationTypeDoesNotExist);
    }
    if let Some(error) = item_errors(connection, saved, &item)?.into_iter().next() {
        return Err(SaveItemError::Rule(error));
    }
    upsert_item_unchecked(connection, saved, &item)?;
    Ok(item)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::central_records::test_helpers::{changelog_mark, context, logged_since};
    use repository::{
        ChangelogTableName, ItemSortField, RowActionType, UnitRow, mock::MockDataInserts,
    };

    fn paracetamol() -> InsertItem {
        InsertItem {
            id: "para".to_string(),
            code: "PARA".to_string(),
            name: "Paracetamol".to_string(),
            unit_id: None,
            r#type: ItemType::Stock,
            default_pack_size: 10.0,
            ven_category: VENCategory::E,
            strength: Some("500mg".to_string()),
            is_vaccine: false,
            vaccine_doses: 0,
            volume_per_pack: 0.5,
            restricted_location_type_id: None,
            universal_code: None,
        }
    }

    #[actix_rt::test]
    async fn a_new_item_is_saved_active_and_logged_for_sync() {
        let ctx = context("central_records_item_insert", MockDataInserts::none()).await;
        UnitRowRepository::new(&ctx.connection)
            .upsert_one(&UnitRow {
                id: "tab".to_string(),
                name: "Tablet".to_string(),
                is_active: true,
                ..Default::default()
            })
            .unwrap();
        let mark = changelog_mark(&ctx.connection);

        let item = insert_item(
            &ctx,
            InsertItem {
                unit_id: Some("tab".to_string()),
                ..paracetamol()
            },
        )
        .unwrap();

        assert!(item.is_active);
        assert_eq!(item_count_for_unit(&ctx, "tab"), Ok(1));
        assert_eq!(
            ItemRowRepository::new(&ctx.connection)
                .find_one_by_id("para")
                .unwrap(),
            Some(item)
        );
        assert_eq!(
            logged_since(&ctx.connection, mark),
            [(
                ChangelogTableName::Item,
                "para".to_string(),
                RowActionType::Upsert
            )]
        );
        assert_eq!(
            insert_item(&ctx, paracetamol()),
            Err(SaveItemError::ItemAlreadyExists)
        );
    }

    #[actix_rt::test]
    async fn an_update_changes_only_what_it_is_given_and_keeps_the_legacy_record() {
        let ctx = context("central_records_item_update", MockDataInserts::none()).await;
        insert_item(&ctx, paracetamol()).unwrap();
        // As a central server that once had legacy mSupply behind it can have.
        let repo = ItemRowRepository::new(&ctx.connection);
        let legacy = ItemRow {
            legacy_record: r#"{"margin":0.3}"#.to_string(),
            ..repo.find_one_by_id("para").unwrap().unwrap()
        };
        repo.upsert_one(&legacy).unwrap();

        let renamed = update_item(
            &ctx,
            UpdateItem {
                id: "para".to_string(),
                name: Some("Paracetamol 500mg".to_string()),
                strength: Some(NullableUpdate { value: None }),
                is_active: Some(false),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(renamed.name, "Paracetamol 500mg");
        assert_eq!(renamed.code, "PARA");
        assert_eq!(renamed.strength, None);
        assert_eq!(renamed.default_pack_size, 10.0);
        assert_eq!(renamed.ven_category, VENCategory::E);
        assert!(!renamed.is_active);
        assert_eq!(
            repo.find_one_by_id("para").unwrap().unwrap().legacy_record,
            legacy.legacy_record
        );

        assert_eq!(
            update_item(
                &ctx,
                UpdateItem {
                    id: "missing".to_string(),
                    ..Default::default()
                }
            ),
            Err(SaveItemError::ItemDoesNotExist)
        );
    }

    #[actix_rt::test]
    async fn the_import_rules_apply_and_a_refused_save_changes_nothing() {
        let ctx = context("central_records_item_rules", MockDataInserts::none()).await;
        insert_item(&ctx, paracetamol()).unwrap();
        let mark = changelog_mark(&ctx.connection);

        let refused = [
            (
                InsertItem {
                    id: "b".to_string(),
                    ..paracetamol()
                },
                SaveItemError::Rule(UpsertItemError::DuplicateCode {
                    other_id: "para".to_string(),
                }),
            ),
            (
                InsertItem {
                    id: "b".to_string(),
                    code: " ".to_string(),
                    ..paracetamol()
                },
                SaveItemError::Rule(UpsertItemError::CodeRequired),
            ),
            (
                InsertItem {
                    id: "b".to_string(),
                    code: "B".to_string(),
                    default_pack_size: 0.0,
                    ..paracetamol()
                },
                SaveItemError::Rule(UpsertItemError::DefaultPackSizeBelowOne),
            ),
            (
                InsertItem {
                    id: "b".to_string(),
                    code: "B".to_string(),
                    vaccine_doses: 2,
                    ..paracetamol()
                },
                SaveItemError::Rule(UpsertItemError::DosesOnNonVaccine),
            ),
            (
                InsertItem {
                    id: "b".to_string(),
                    code: "B".to_string(),
                    unit_id: Some("missing".to_string()),
                    ..paracetamol()
                },
                SaveItemError::UnitDoesNotExist,
            ),
            (
                InsertItem {
                    id: "b".to_string(),
                    code: "B".to_string(),
                    restricted_location_type_id: Some("missing".to_string()),
                    ..paracetamol()
                },
                SaveItemError::LocationTypeDoesNotExist,
            ),
        ];
        for (input, error) in refused {
            assert_eq!(insert_item(&ctx, input), Err(error));
        }
        assert_eq!(
            update_item(
                &ctx,
                UpdateItem {
                    id: "para".to_string(),
                    name: Some("".to_string()),
                    ..Default::default()
                }
            ),
            Err(SaveItemError::Rule(UpsertItemError::NameRequired))
        );
        assert_eq!(logged_since(&ctx.connection, mark), []);
        assert_eq!(
            items(&ctx, None, ItemListFilter::default(), None)
                .unwrap()
                .count,
            1
        );
    }

    #[actix_rt::test]
    async fn items_are_paged_filtered_and_sorted_inactive_ones_too() {
        let ctx = context("central_records_item_list", MockDataInserts::none()).await;
        for (id, code, name, r#type) in [
            ("a", "C", "Amoxicillin", ItemType::Stock),
            ("b", "A", "Bandage", ItemType::NonStock),
            ("c", "B", "Consultation", ItemType::Service),
        ] {
            insert_item(
                &ctx,
                InsertItem {
                    id: id.to_string(),
                    code: code.to_string(),
                    name: name.to_string(),
                    r#type,
                    ..paracetamol()
                },
            )
            .unwrap();
        }
        update_item(
            &ctx,
            UpdateItem {
                id: "c".to_string(),
                is_active: Some(false),
                ..Default::default()
            },
        )
        .unwrap();
        let ids = |filter: ItemListFilter, sort: Option<ItemSort>| -> Vec<String> {
            items(&ctx, None, filter, sort)
                .unwrap()
                .rows
                .into_iter()
                .map(|item| item.item_row.id)
                .collect()
        };

        // By code unless told otherwise, inactive ones too.
        assert_eq!(ids(ItemListFilter::default(), None), ["b", "c", "a"]);
        let by_name = ItemSort {
            key: ItemSortField::Name,
            desc: Some(true),
        };
        assert_eq!(
            ids(ItemListFilter::default(), Some(by_name)),
            ["c", "b", "a"]
        );
        let filtered = |filter| ids(filter, None);
        assert_eq!(
            filtered(ItemListFilter {
                code_or_name: Some("band".to_string()),
                ..Default::default()
            }),
            ["b"]
        );
        assert_eq!(
            filtered(ItemListFilter {
                r#type: Some(ItemType::Service),
                ..Default::default()
            }),
            ["c"]
        );
        assert_eq!(
            filtered(ItemListFilter {
                is_active: Some(true),
                ..Default::default()
            }),
            ["b", "a"]
        );

        let page = items(
            &ctx,
            Some(PaginationOption {
                limit: Some(1),
                offset: Some(1),
            }),
            ItemListFilter::default(),
            None,
        )
        .unwrap();
        assert_eq!(page.count, 3);
        assert_eq!(page.rows.len(), 1);
        assert_eq!(page.rows[0].item_row.id, "c");
        assert_eq!(item(&ctx, "c").unwrap().unwrap().item_row.code, "B");
    }
}
