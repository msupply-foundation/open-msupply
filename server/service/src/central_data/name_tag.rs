use super::{
    CentralDataTable, Change, ExportFilter, ImportTable, RecordCount, RowFailure, RowOutcome,
    SheetImport, SheetStart, add_error,
    cells::{Row, RowError, collect, keep_or_saved},
    delete::{DELETE_COLUMN, already_deleted, check_delete, is_delete},
    fail_if_any, field_changes,
    lookup::{duplicate_name_error, find_by_id_or_name},
    sheet::Value,
    sorted_by,
};
use crate::name_tag::upsert::{
    DeleteNameTagError, UpsertNameTagError, delete_name_tag, name_tag_errors,
    upsert_name_tag_unchecked,
};
use repository::{
    NameTagRow, NameTagRowRepository, ProgramRowRepository, RepositoryError, StorageConnection,
};
use util::uuid::uuid;

const ID: &str = "id";
const NAME: &str = "name";
const COLUMNS: &[&str] = &[ID, NAME, DELETE_COLUMN];

/// Matched by `id`, else `name` in any letter case; with an id, a different name renames the tag.
/// A deleted tag is taken off its names, but not while a program's settings use it.
pub(super) struct NameTagTable;

impl ImportTable for NameTagTable {
    fn table(&self) -> CentralDataTable {
        CentralDataTable::NameTag
    }

    fn columns(&self) -> &'static [&'static str] {
        COLUMNS
    }

    fn text_columns(&self) -> &'static [&'static str] {
        COLUMNS
    }

    fn export(
        &self,
        connection: &StorageConnection,
        filter: &ExportFilter,
    ) -> Result<Vec<Vec<Value>>, RepositoryError> {
        let rows = NameTagRowRepository::new(connection)
            .find_all()?
            .into_iter()
            .filter(|tag| matches(filter, tag))
            .map(|tag| ((tag.name.to_lowercase(), tag.id.clone()), cells(&tag)))
            .collect();
        Ok(sorted_by(rows))
    }

    fn count(
        &self,
        connection: &StorageConnection,
        filter: &ExportFilter,
    ) -> Result<RecordCount, RepositoryError> {
        let tags = NameTagRowRepository::new(connection).find_all()?;
        Ok(RecordCount::in_memory(&tags, |tag| matches(filter, tag)))
    }

    fn start_sheet(
        &self,
        _connection: &StorageConnection,
        _start: SheetStart,
    ) -> Result<Box<dyn SheetImport>, RepositoryError> {
        Ok(Box::new(NameTagSheet))
    }
}

struct NameTagSheet;

impl SheetImport for NameTagSheet {
    fn import_row(
        &mut self,
        connection: &StorageConnection,
        row: &Row,
    ) -> Result<RowOutcome, RowFailure> {
        let mut errors = Vec::new();
        let delete = collect(&mut errors, is_delete(row));
        let id = row.text(ID);
        let name = row.text(NAME);

        let repo = NameTagRowRepository::new(connection);
        let existing =
            match find_by_id_or_name(&repo, row, NAME, id.as_deref(), name.as_deref(), |_| true)? {
                Ok(existing) => existing,
                // Without it, the row's other checks would treat it as a new tag.
                Err(e) => {
                    errors.push(e);
                    return Err(RowFailure::Invalid(errors));
                }
            };

        if delete {
            return delete_row(connection, row, existing, errors);
        }

        let saved_name = existing.as_ref().map(|tag| tag.name.as_str());
        // Found by name, the row's name is the saved one in some letter case: it's kept. With an
        // id, a different name, case included, renames the tag.
        let name = match (&id, saved_name) {
            (None, Some(saved)) => Some(saved.to_string()),
            _ => keep_or_saved(name, saved_name),
        };
        row.require_for_new(&mut errors, "name tag", &[(NAME, name.is_none())]);

        let tag = NameTagRow {
            id: existing
                .as_ref()
                .map(|tag| tag.id.clone())
                .or(id)
                .unwrap_or_else(uuid),
            name: name.unwrap_or_default(),
        };
        let change = Change::between_upserts(existing.as_ref(), &tag);
        if change != Change::Unchanged {
            for error in name_tag_errors(connection, &tag)? {
                add_error(
                    &mut errors,
                    match error {
                        UpsertNameTagError::NameRequired => row.error(NAME, "name is required"),
                        UpsertNameTagError::DuplicateName { other_id } => {
                            duplicate_name_error(row, "name tag", &other_id, &tag.name, false)
                        }
                    },
                );
            }
        }
        fail_if_any(&mut errors)?;
        if change != Change::Unchanged {
            upsert_name_tag_unchecked(connection, &tag)?;
        }
        Ok(RowOutcome {
            fields: existing
                .map(|saved| field_changes(COLUMNS, cells(&saved), cells(&tag)))
                .unwrap_or_default(),
            record: tag.name,
            record_id: tag.id,
            change,
        })
    }
}

fn delete_row(
    connection: &StorageConnection,
    row: &Row,
    existing: Option<NameTagRow>,
    errors: Vec<RowError>,
) -> Result<RowOutcome, RowFailure> {
    // Already gone: nothing to delete, so the row changes nothing.
    let Some(saved) = existing else {
        return already_deleted(row, NAME, errors);
    };
    check_delete(row, COLUMNS, &[NAME], cells(&saved), errors)?;

    delete_name_tag(connection, &saved.id).map_err(|error| match error {
        DeleteNameTagError::InUse { program_id } => {
            let program = match ProgramRowRepository::new(connection)
                .find_many_by_id(std::slice::from_ref(&program_id))
            {
                Ok(mut programs) => programs.pop().map_or(program_id, |program| program.name),
                Err(error) => return RowFailure::Database(error),
            };
            row.error(
                DELETE_COLUMN,
                format!(
                    "{program}'s settings use {}, so it can't be deleted. Delete the program_requisition_settings row first, in an earlier import",
                    saved.name
                ),
            )
            .into()
        }
        DeleteNameTagError::DatabaseError(error) => RowFailure::Database(error),
    })?;
    Ok(RowOutcome {
        record: saved.name,
        record_id: saved.id,
        change: Change::Deleted,
        fields: Vec::new(),
    })
}

/// Tags are few, so they're filtered in memory.
fn matches(filter: &ExportFilter, tag: &NameTagRow) -> bool {
    filter.matches(&[&tag.name], None)
}

/// One per column, as the export writes them and the preview shows them.
fn cells(tag: &NameTagRow) -> Vec<Value> {
    vec![tag.id.clone().into(), tag.name.clone().into(), Value::Empty]
}
