use super::{
    CentralDataTable, Change, ExportFilter, ImportTable, RecordCount, RowFailure, RowOutcome,
    SheetImport, SheetStart, add_error,
    cells::{Row, RowError, choice_cell, collect},
    delete::{DELETE_COLUMN, already_deleted_by, check_delete, is_delete},
    fail_if_any,
    lookup::{InMemory, find_by_id_or_composite_key, find_saved, key_conflict},
    name::{TYPES as NAME_TYPES, type_label},
    name_refs::{NAME_CODE, NAME_ID, NAME_NAME, NAME_TYPE, find_name, name_error, name_part},
    name_with_code,
    program_refs::{NAME_TAG_ID, NAME_TAG_NAME, find_name_tag, name_tag_part, read_name_tags},
    sheet::Value,
    sorted_by,
};
use crate::name_tag::upsert_join::{
    UpsertNameTagJoinError, delete_name_tag_join, find_name_tag_joins, name_tag_join_errors,
    upsert_name_tag_join_unchecked,
};
use repository::{
    NameRow, NameRowRepository, NameRowType, NameTagJoinRepository, NameTagJoinRow, NameTagRow,
    RepositoryError, StorageConnection,
};
use util::uuid::uuid;

const ID: &str = "id";

const COLUMNS: &[&str] = &[
    ID,
    NAME_TAG_NAME,
    NAME_TAG_ID,
    NAME_CODE,
    NAME_TYPE,
    NAME_ID,
    DELETE_COLUMN,
];

/// The tags each name has. Matched by `id`, else by its tag and name together, a pair that never
/// changes, so a saved record is never updated: it's kept or deleted. Patients' and system names'
/// records are neither exported nor imported.
pub(super) struct NameTagJoinTable;

impl ImportTable for NameTagJoinTable {
    fn table(&self) -> CentralDataTable {
        CentralDataTable::NameTagJoin
    }

    fn columns(&self) -> &'static [&'static str] {
        COLUMNS
    }

    fn text_columns(&self) -> &'static [&'static str] {
        &[
            ID,
            NAME_TAG_NAME,
            NAME_TAG_ID,
            NAME_CODE,
            NAME_ID,
            DELETE_COLUMN,
            NAME_NAME,
        ]
    }

    fn export_only_columns(&self) -> &'static [&'static str] {
        &[NAME_NAME]
    }

    fn export(
        &self,
        connection: &StorageConnection,
        filter: &ExportFilter,
    ) -> Result<Vec<Vec<Value>>, RepositoryError> {
        let tags = read_name_tags(connection)?;
        let rows = exportable(connection)?
            .into_iter()
            .filter(|(join, name)| matches(filter, &tags, join, name))
            .map(|(join, name)| {
                let tag = tags.get(&join.name_tag_id);
                let mut cells = cells(&join, tag, Some(&name));
                cells.push(name.name.clone().into());
                // Names in any letter case, so `district` comes before `Province`.
                let order = (
                    tag.map(|tag| tag.name.to_lowercase()).unwrap_or_default(),
                    name.code,
                    type_label(&name.r#type),
                    join.id,
                );
                (order, cells)
            })
            .collect();
        Ok(sorted_by(rows))
    }

    fn count(
        &self,
        connection: &StorageConnection,
        filter: &ExportFilter,
    ) -> Result<RecordCount, RepositoryError> {
        let tags = read_name_tags(connection)?;
        let joins = exportable(connection)?;
        Ok(RecordCount::in_memory(&joins, |(join, name)| {
            matches(filter, &tags, join, name)
        }))
    }

    fn start_sheet(
        &self,
        connection: &StorageConnection,
        _start: SheetStart,
    ) -> Result<Box<dyn SheetImport>, RepositoryError> {
        // Runs after the name and name tag sheets, so their new records are found.
        Ok(Box::new(NameTagJoinSheet {
            tags: read_name_tags(connection)?,
        }))
    }
}

/// Names are looked up a row at a time, by their indexed code, as a central server can have
/// thousands.
struct NameTagJoinSheet {
    /// Read once: few, and unchanged while this sheet runs.
    tags: InMemory<NameTagRow>,
}

impl SheetImport for NameTagJoinSheet {
    fn import_row(
        &mut self,
        connection: &StorageConnection,
        row: &Row,
    ) -> Result<RowOutcome, RowFailure> {
        let mut errors = Vec::new();
        let delete = collect(&mut errors, is_delete(row));
        // For a `DELETE` row too, so a missing reference stops the import.
        let tag_id = find_name_tag(&self.tags, row)?;
        let name_type = row.choice(NAME_TYPE, NAME_TYPES);
        let name_id = find_name(connection, row, name_type.clone().ok().flatten())?;
        let references_found = tag_id.is_ok() && name_id.is_ok();
        let tag_id = collect(&mut errors, tag_id).flatten();
        let name_type = collect(&mut errors, name_type);
        let name_id = collect(&mut errors, name_id).flatten();

        let id = row.text(ID);
        let existing = find_saved(
            references_found,
            id.as_deref(),
            &mut errors,
            || {
                self.find_join(
                    connection,
                    row,
                    id.as_deref(),
                    tag_id.as_deref(),
                    name_id.as_deref(),
                )
            },
            |id| NameTagJoinRepository::new(connection).find_one_by_id(id),
        )?;
        let saved = existing.as_ref();
        // The saved join's when the row leaves it blank, so a row with only an id can't change a
        // patient's or a system name's join.
        let name_id = name_id.or(saved.map(|join| join.name_id.clone()));
        let name = match &name_id {
            Some(name_id) => NameRowRepository::new(connection).find_one_by_id(name_id)?,
            None => None,
        };
        if let Some(error) = name
            .as_ref()
            .and_then(|name| name_error(row, name, name_type.as_ref(), "which tags are given to"))
        {
            add_error(&mut errors, error);
        }
        if delete {
            fail_if_any(&mut errors)?;
            let Some(saved) = existing else {
                return already_deleted_by(
                    row,
                    tag_id.as_ref().zip(name_id.as_ref()),
                    |(tag_id, name_id)| self.record(tag_id, name.as_ref(), name_id),
                );
            };
            check_delete(
                row,
                COLUMNS,
                &[NAME_TYPE, NAME_TAG_NAME],
                cells(&saved, self.tags.get(&saved.name_tag_id), name.as_ref()),
                Vec::new(),
            )?;
            delete_name_tag_join(connection, &saved.id)?;
            return Ok(RowOutcome {
                record: self.record(&saved.name_tag_id, name.as_ref(), &saved.name_id),
                record_id: saved.id,
                change: Change::Deleted,
                fields: Vec::new(),
            });
        }
        // `find_join` makes another tag or name a conflict, so a saved join is kept as it is.
        if let Some(saved) = existing {
            fail_if_any(&mut errors)?;
            return Ok(RowOutcome {
                record: self.record(&saved.name_tag_id, name.as_ref(), &saved.name_id),
                record_id: saved.id,
                change: Change::Unchanged,
                fields: Vec::new(),
            });
        }

        if references_found {
            row.require_for_new(
                &mut errors,
                "name with a tag",
                &[
                    (NAME_TAG_NAME, tag_id.is_none()),
                    (NAME_CODE, name_id.is_none()),
                ],
            );
        }
        let new = NameTagJoinRow {
            id: id.unwrap_or_else(uuid),
            name_tag_id: tag_id.unwrap_or_default(),
            name_id: name_id.unwrap_or_default(),
        };
        for error in name_tag_join_errors(connection, None, &new)? {
            add_error(
                &mut errors,
                self.upsert_failure(row, &new, name.as_ref(), error),
            );
        }
        fail_if_any(&mut errors)?;
        upsert_name_tag_join_unchecked(connection, &new)?;
        Ok(RowOutcome {
            record: self.record(&new.name_tag_id, name.as_ref(), &new.name_id),
            record_id: new.id,
            change: Change::Inserted,
            fields: Vec::new(),
        })
    }
}

impl NameTagJoinSheet {
    /// `Central clinic (CL1) with District`. `name` is the one with `name_id`, if found.
    fn record(&self, tag_id: &str, name: Option<&NameRow>, name_id: &str) -> String {
        let name = name.map_or_else(
            || name_id.to_string(),
            |name| name_with_code(&name.name, &name.code),
        );
        format!("{name} with {}", self.tags.key_or_id(tag_id))
    }

    fn upsert_failure(
        &self,
        row: &Row,
        join: &NameTagJoinRow,
        name: Option<&NameRow>,
        error: UpsertNameTagJoinError,
    ) -> RowError {
        let name_label = name.map_or_else(
            || join.name_id.clone(),
            |name| name_with_code(&name.name, &name.code),
        );
        let column = row.reference_column(NAME_CODE, NAME_ID);
        match error {
            UpsertNameTagJoinError::NameDeleted => row.error(
                column,
                format!("{name_label} is deleted, so it can't be given a tag"),
            ),
            // Unreachable here: `find_join` turns a saved tag and name into a match or a conflict.
            UpsertNameTagJoinError::DuplicateJoin { other_id } => row.error(
                column,
                format!(
                    "{name_label} already has {}, through {other_id}",
                    self.tags.key_or_id(&join.name_tag_id)
                ),
            ),
        }
    }

    /// The saved join a row changes: by id, else by its tag and name together. `Ok(None)` for a
    /// row that adds one.
    fn find_join(
        &self,
        connection: &StorageConnection,
        row: &Row,
        id: Option<&str>,
        tag_id: Option<&str>,
        name_id: Option<&str>,
    ) -> Result<Result<Option<NameTagJoinRow>, RowError>, RepositoryError> {
        let repo = NameTagJoinRepository::new(connection);
        let by_key = || match (tag_id, name_id) {
            (Some(tag_id), Some(name_id)) => find_name_tag_joins(connection, tag_id, name_id),
            _ => Ok(Vec::new()),
        };
        find_by_id_or_composite_key(
            row,
            id,
            by_key,
            |join| &join.id,
            |id| repo.find_one_by_id(id),
            |saved, found, id| {
                let parts = [
                    name_tag_part(&self.tags, tag_id, &saved.name_tag_id),
                    name_part(name_id, &saved.name_id),
                ];
                // The saved join's name, read only to describe a conflict.
                key_conflict(row, found, &saved.id, id, &parts, || {
                    let name = NameRowRepository::new(connection).find_one_by_id(&saved.name_id)?;
                    let record = self.record(&saved.name_tag_id, name.as_ref(), &saved.name_id);
                    Ok((record, name))
                })
            },
        )
    }
}

/// Every join with its name, but a patient's or a system name's.
fn exportable(
    connection: &StorageConnection,
) -> Result<Vec<(NameTagJoinRow, NameRow)>, RepositoryError> {
    let mut joins = NameTagJoinRepository::new(connection).find_all_with_names()?;
    joins.retain(|(_, name)| name.r#type != NameRowType::Patient && !name.is_system_name());
    Ok(joins)
}

/// By tag name or name code.
fn matches(
    filter: &ExportFilter,
    tags: &InMemory<NameTagRow>,
    join: &NameTagJoinRow,
    name: &NameRow,
) -> bool {
    filter.matches(&[tags.key_or_id(&join.name_tag_id), &name.code], None)
}

/// One per column. The export adds `name_name`.
fn cells(join: &NameTagJoinRow, tag: Option<&NameTagRow>, name: Option<&NameRow>) -> Vec<Value> {
    vec![
        join.id.clone().into(),
        tag.map(|tag| tag.name.clone()).into(),
        join.name_tag_id.clone().into(),
        name.map(|name| name.code.clone()).into(),
        name.map_or(Value::Empty, |name| choice_cell(NAME_TYPES, &name.r#type)),
        join.name_id.clone().into(),
        Value::Empty,
    ]
}
