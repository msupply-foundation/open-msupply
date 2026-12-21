//! The items on a master list, each at an optional price. A line is deleted outright, as the
//! import's `DELETE` does.

use super::find_master_list;
use crate::{
    ListError, ListResult, NullableUpdate, get_pagination_or_default, i64_to_u32,
    master_list::upsert_line::{
        UpsertMasterListLineError, delete_master_list_line as delete_line, master_list_line_errors,
        upsert_master_list_line_unchecked,
    },
    nullable_update,
    service_provider::ServiceContext,
};
use repository::{
    ItemRowRepository, MasterListLineRepository, MasterListLineRow, MasterListLineRowRepository,
    MasterListLineSort, PaginationOption, RepositoryError, StorageConnection, StringFilter,
    UnitRowRepository,
};
use std::collections::HashMap;
use util::constants::MISSING_PROGRAM;

/// A line with what the screen shows of its item.
#[derive(Debug, Clone, PartialEq)]
pub struct CentralMasterListLine {
    pub line: MasterListLineRow,
    pub item_code: String,
    pub item_name: String,
    /// The item's unit's name, if it has one.
    pub unit: Option<String>,
}

pub struct InsertMasterListLine {
    pub id: String,
    pub master_list_id: String,
    pub item_id: String,
    pub price_per_unit: Option<f64>,
}

/// `None` keeps the saved value. A line never moves to another list or item: it's deleted and
/// another added.
#[derive(Default)]
pub struct UpdateMasterListLine {
    pub id: String,
    pub price_per_unit: Option<NullableUpdate<f64>>,
}

#[derive(Debug, PartialEq)]
pub enum SaveMasterListLineError {
    LineAlreadyExists,
    LineDoesNotExist,
    MasterListDoesNotExist,
    ItemDoesNotExist,
    /// The first rule the line breaks, in the order `master_list_line_errors` checks them.
    Rule(UpsertMasterListLineError),
    DatabaseError(RepositoryError),
}

#[derive(Debug, PartialEq)]
pub enum DeleteMasterListLineError {
    LineDoesNotExist,
    /// A line on the placeholder master list, which the import doesn't change either.
    Protected,
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for SaveMasterListLineError {
    fn from(error: RepositoryError) -> Self {
        SaveMasterListLineError::DatabaseError(error)
    }
}

impl From<RepositoryError> for DeleteMasterListLineError {
    fn from(error: RepositoryError) -> Self {
        DeleteMasterListLineError::DatabaseError(error)
    }
}

/// A page of the master list's lines, those whose item code or name contains
/// `item_code_or_name` in any letter case if it's given, by item name unless `sort` says
/// otherwise. A list can hold thousands of items, so it's paged in SQL.
pub fn master_list_lines(
    ctx: &ServiceContext,
    master_list_id: &str,
    pagination: Option<PaginationOption>,
    item_code_or_name: Option<String>,
    sort: Option<MasterListLineSort>,
) -> Result<ListResult<CentralMasterListLine>, ListError> {
    let pagination = get_pagination_or_default(pagination)?;
    let text = item_code_or_name
        .map(|text| text.trim().to_string())
        .filter(|text| !text.is_empty())
        .map(|text| StringFilter::like(&text));
    let repo = MasterListLineRepository::new(&ctx.connection);
    let lines = repo.query_with_items(master_list_id, text.clone(), pagination, sort)?;
    let count = repo.count_with_items(master_list_id, text)?;

    let mut unit_ids: Vec<String> = lines
        .iter()
        .filter_map(|line| line.item_unit_id.clone())
        .collect();
    unit_ids.sort();
    unit_ids.dedup();
    let units: HashMap<String, String> = UnitRowRepository::new(&ctx.connection)
        .find_many_by_id(&unit_ids)?
        .into_iter()
        .map(|unit| (unit.id, unit.name))
        .collect();

    Ok(ListResult {
        rows: lines
            .into_iter()
            .map(|line| CentralMasterListLine {
                unit: line
                    .item_unit_id
                    .and_then(|unit_id| units.get(&unit_id).cloned()),
                line: line.line,
                item_code: line.item_code,
                item_name: line.item_name,
            })
            .collect(),
        count: i64_to_u32(count),
    })
}

pub fn insert_master_list_line(
    ctx: &ServiceContext,
    input: InsertMasterListLine,
) -> Result<CentralMasterListLine, SaveMasterListLineError> {
    ctx.connection
        .transaction_sync(|connection| {
            if MasterListLineRowRepository::new(connection)
                .find_one_by_id(&input.id)?
                .is_some()
            {
                return Err(SaveMasterListLineError::LineAlreadyExists);
            }
            if find_master_list(connection, &input.master_list_id)?.is_none() {
                return Err(SaveMasterListLineError::MasterListDoesNotExist);
            }
            let InsertMasterListLine {
                id,
                master_list_id,
                item_id,
                price_per_unit,
            } = input;
            let line = MasterListLineRow {
                id,
                master_list_id,
                price_per_unit,
                item_id,
            };
            save(connection, None, line)
        })
        .map_err(|error| error.to_inner_error())
}

pub fn update_master_list_line(
    ctx: &ServiceContext,
    input: UpdateMasterListLine,
) -> Result<CentralMasterListLine, SaveMasterListLineError> {
    ctx.connection
        .transaction_sync(|connection| {
            let Some(saved) =
                MasterListLineRowRepository::new(connection).find_one_by_id(&input.id)?
            else {
                return Err(SaveMasterListLineError::LineDoesNotExist);
            };
            let line = MasterListLineRow {
                price_per_unit: nullable_update(&input.price_per_unit, saved.price_per_unit),
                ..saved.clone()
            };
            save(connection, Some(&saved), line)
        })
        .map_err(|error| error.to_inner_error())
}

/// Takes the item off its master list, returning the line's id.
pub fn delete_master_list_line(
    ctx: &ServiceContext,
    id: &str,
) -> Result<String, DeleteMasterListLineError> {
    ctx.connection
        .transaction_sync(|connection| {
            let Some(saved) = MasterListLineRowRepository::new(connection).find_one_by_id(id)?
            else {
                return Err(DeleteMasterListLineError::LineDoesNotExist);
            };
            if saved.master_list_id == MISSING_PROGRAM {
                return Err(DeleteMasterListLineError::Protected);
            }
            delete_line(connection, &saved.id)?;
            Ok(saved.id)
        })
        .map_err(|error| error.to_inner_error())
}

fn save(
    connection: &StorageConnection,
    saved: Option<&MasterListLineRow>,
    line: MasterListLineRow,
) -> Result<CentralMasterListLine, SaveMasterListLineError> {
    let Some(item) =
        ItemRowRepository::new(connection).find_one_by_id_without_legacy_record(&line.item_id)?
    else {
        return Err(SaveMasterListLineError::ItemDoesNotExist);
    };
    if let Some(error) = master_list_line_errors(connection, saved, &line)?
        .into_iter()
        .next()
    {
        return Err(SaveMasterListLineError::Rule(error));
    }
    upsert_master_list_line_unchecked(connection, &line)?;
    let unit = match &item.unit_id {
        Some(unit_id) => UnitRowRepository::new(connection)
            .find_one_by_id(unit_id)?
            .map(|unit| unit.name),
        None => None,
    };
    Ok(CentralMasterListLine {
        line,
        item_code: item.code,
        item_name: item.name,
        unit,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::central_records::{
        master_list::{InsertMasterList, insert_master_list},
        test_helpers::{changelog_mark, context, logged_since},
    };
    use repository::{
        ChangelogTableName, ItemRow, MasterListLineSortField, RowActionType, UnitRow,
        mock::MockDataInserts,
    };

    async fn setup(db_name: &str) -> ServiceContext {
        let ctx = context(db_name, MockDataInserts::none()).await;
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
        UnitRowRepository::new(&ctx.connection)
            .upsert_one(&UnitRow {
                id: "tab".to_string(),
                name: "Tablet".to_string(),
                is_active: true,
                ..Default::default()
            })
            .unwrap();
        for (id, code, name) in [
            ("paracetamol", "PARA", "Paracetamol"),
            ("ibuprofen", "IBU", "ibuprofen"),
            ("amoxicillin", "AMOX", "Amoxicillin"),
        ] {
            ItemRowRepository::new(&ctx.connection)
                .upsert_one(&ItemRow {
                    id: id.to_string(),
                    code: code.to_string(),
                    name: name.to_string(),
                    unit_id: (id == "paracetamol").then(|| "tab".to_string()),
                    is_active: true,
                    ..Default::default()
                })
                .unwrap();
        }
        ctx
    }

    fn line(id: &str, item_id: &str) -> InsertMasterListLine {
        InsertMasterListLine {
            id: id.to_string(),
            master_list_id: "eml".to_string(),
            item_id: item_id.to_string(),
            price_per_unit: Some(2.5),
        }
    }

    #[actix_rt::test]
    async fn a_new_line_is_saved_and_logged_for_sync() {
        let ctx = setup("central_records_master_list_line_insert").await;
        let mark = changelog_mark(&ctx.connection);

        let saved = insert_master_list_line(&ctx, line("a", "paracetamol")).unwrap();

        assert_eq!(
            saved,
            CentralMasterListLine {
                line: MasterListLineRow {
                    id: "a".to_string(),
                    master_list_id: "eml".to_string(),
                    price_per_unit: Some(2.5),
                    item_id: "paracetamol".to_string(),
                },
                item_code: "PARA".to_string(),
                item_name: "Paracetamol".to_string(),
                unit: Some("Tablet".to_string()),
            }
        );
        assert_eq!(
            logged_since(&ctx.connection, mark),
            [(
                ChangelogTableName::MasterListLine,
                "a".to_string(),
                RowActionType::Upsert
            )]
        );
        assert_eq!(
            insert_master_list_line(&ctx, line("a", "ibuprofen")),
            Err(SaveMasterListLineError::LineAlreadyExists)
        );
    }

    #[actix_rt::test]
    async fn an_update_changes_only_the_price() {
        let ctx = setup("central_records_master_list_line_update").await;
        insert_master_list_line(&ctx, line("a", "paracetamol")).unwrap();

        let kept = update_master_list_line(
            &ctx,
            UpdateMasterListLine {
                id: "a".to_string(),
                price_per_unit: None,
            },
        )
        .unwrap();
        assert_eq!(kept.line.price_per_unit, Some(2.5));

        let cleared = update_master_list_line(
            &ctx,
            UpdateMasterListLine {
                id: "a".to_string(),
                price_per_unit: Some(NullableUpdate { value: None }),
            },
        )
        .unwrap();
        assert_eq!(cleared.line.price_per_unit, None);
        assert_eq!(cleared.line.item_id, "paracetamol");

        assert_eq!(
            update_master_list_line(
                &ctx,
                UpdateMasterListLine {
                    id: "missing".to_string(),
                    ..Default::default()
                }
            ),
            Err(SaveMasterListLineError::LineDoesNotExist)
        );
    }

    #[actix_rt::test]
    async fn the_import_rules_apply_and_a_refused_save_changes_nothing() {
        let ctx = setup("central_records_master_list_line_rules").await;
        insert_master_list_line(&ctx, line("a", "paracetamol")).unwrap();
        let mark = changelog_mark(&ctx.connection);

        for (input, error) in [
            (
                line("b", "paracetamol"),
                SaveMasterListLineError::Rule(UpsertMasterListLineError::DuplicateLine {
                    other_id: "a".to_string(),
                }),
            ),
            (
                InsertMasterListLine {
                    price_per_unit: Some(-1.0),
                    ..line("b", "ibuprofen")
                },
                SaveMasterListLineError::Rule(UpsertMasterListLineError::NegativePrice),
            ),
            (
                InsertMasterListLine {
                    master_list_id: "missing".to_string(),
                    ..line("b", "ibuprofen")
                },
                SaveMasterListLineError::MasterListDoesNotExist,
            ),
            (
                line("b", "missing"),
                SaveMasterListLineError::ItemDoesNotExist,
            ),
            (
                InsertMasterListLine {
                    master_list_id: MISSING_PROGRAM.to_string(),
                    ..line("b", "ibuprofen")
                },
                SaveMasterListLineError::Rule(UpsertMasterListLineError::Protected),
            ),
        ] {
            assert_eq!(insert_master_list_line(&ctx, input), Err(error));
        }
        assert_eq!(
            update_master_list_line(
                &ctx,
                UpdateMasterListLine {
                    id: "a".to_string(),
                    price_per_unit: Some(NullableUpdate { value: Some(-1.0) }),
                }
            ),
            Err(SaveMasterListLineError::Rule(
                UpsertMasterListLineError::NegativePrice
            ))
        );
        assert_eq!(logged_since(&ctx.connection, mark), []);
    }

    #[actix_rt::test]
    async fn a_deleted_line_is_gone_and_logged_for_sync() {
        let ctx = setup("central_records_master_list_line_delete").await;
        insert_master_list_line(&ctx, line("a", "paracetamol")).unwrap();
        let mark = changelog_mark(&ctx.connection);

        assert_eq!(delete_master_list_line(&ctx, "a"), Ok("a".to_string()));
        assert_eq!(
            MasterListLineRowRepository::new(&ctx.connection)
                .find_one_by_id("a")
                .unwrap(),
            None
        );
        assert_eq!(
            logged_since(&ctx.connection, mark),
            [(
                ChangelogTableName::MasterListLine,
                "a".to_string(),
                RowActionType::Delete
            )]
        );
        assert_eq!(
            delete_master_list_line(&ctx, "a"),
            Err(DeleteMasterListLineError::LineDoesNotExist)
        );
        // The same item can go back on.
        insert_master_list_line(&ctx, line("b", "paracetamol")).unwrap();
    }

    #[actix_rt::test]
    async fn lines_are_paged_filtered_and_sorted() {
        let ctx = setup("central_records_master_list_line_list").await;
        for (id, item_id) in [
            ("a", "paracetamol"),
            ("b", "ibuprofen"),
            ("c", "amoxicillin"),
        ] {
            insert_master_list_line(&ctx, line(id, item_id)).unwrap();
        }
        // Another list's line doesn't show, even when its item matches.
        insert_master_list(
            &ctx,
            InsertMasterList {
                id: "other".to_string(),
                name: "Other".to_string(),
                code: None,
                description: None,
                is_default_price_list: false,
                discount_percentage: None,
            },
        )
        .unwrap();
        insert_master_list_line(
            &ctx,
            InsertMasterListLine {
                master_list_id: "other".to_string(),
                ..line("d", "paracetamol")
            },
        )
        .unwrap();
        let item_ids = |page: Option<PaginationOption>,
                        text: Option<&str>,
                        sort: Option<MasterListLineSort>| {
            let result =
                master_list_lines(&ctx, "eml", page, text.map(str::to_string), sort).unwrap();
            (
                result.count,
                result
                    .rows
                    .into_iter()
                    .map(|line| line.line.item_id)
                    .collect::<Vec<_>>(),
            )
        };

        // By name in any letter case.
        assert_eq!(
            item_ids(None, None, None),
            expected(3, &["amoxicillin", "ibuprofen", "paracetamol"])
        );
        assert_eq!(
            item_ids(
                None,
                None,
                Some(MasterListLineSort {
                    key: MasterListLineSortField::Code,
                    desc: Some(true),
                })
            ),
            expected(3, &["paracetamol", "ibuprofen", "amoxicillin"])
        );
        assert_eq!(
            item_ids(
                Some(PaginationOption {
                    limit: Some(1),
                    offset: Some(1),
                }),
                None,
                None
            ),
            expected(3, &["ibuprofen"])
        );
        // By code or name.
        assert_eq!(
            item_ids(None, Some("para"), None),
            expected(1, &["paracetamol"])
        );
        assert_eq!(
            item_ids(None, Some("amox"), None),
            expected(1, &["amoxicillin"])
        );
        assert_eq!(item_ids(None, Some("ibu"), None).0, 1);
    }

    fn expected(count: u32, item_ids: &[&str]) -> (u32, Vec<String>) {
        (count, item_ids.iter().map(|id| id.to_string()).collect())
    }
}
