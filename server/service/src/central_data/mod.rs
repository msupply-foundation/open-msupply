use crate::{
    service_provider::ServiceContext, session_store::SessionStore,
    sync::maintenance_mode::is_server_admin,
};
use cells::{Row, RowError};
use chrono::NaiveDate;
use repository::{Pagination, RepositoryError, StorageConnection, StoreRepository, StoreRow};
use std::{
    any::Any,
    cell::RefCell,
    collections::{HashMap, HashSet},
    path::Path,
    rc::Rc,
    sync::{Arc, PoisonError, RwLock},
};
use umya_spreadsheet::helper::coordinate::string_from_column_index;
use util::date_now;

pub mod cells;
mod currency;
pub mod delete;
mod item;
mod item_store_join;
mod location_type;
pub mod lookup;
mod master_list;
mod master_list_line;
mod master_list_name_join;
mod master_list_refs;
mod name;
mod name_refs;
mod name_store_join;
mod name_tag;
mod name_tag_join;
mod only_one;
mod period;
mod period_schedule;
mod program_refs;
mod program_requisition_order_type;
mod program_requisition_settings;
pub mod sheet;
mod store;
mod unit;
mod user;
mod user_permission;
mod user_refs;
mod user_store_join;

#[cfg(test)]
mod tests;

/// shortcut: one cap for the whole file; raise it if a catalogue needs more.
pub const MAX_IMPORT_ROWS: usize = 100_000;

/// Rows listed in a summary; its counts include every row.
pub const MAX_ROWS_LISTED: usize = 100;

/// Added by the errors file and ignored on import, so a fixed errors file imports as it is.
pub const ERROR_COLUMN: &str = "error";

/// The errors file's sheet for errors with no data row to go on, such as a heading's. Ignored on
/// import, as `ERROR_COLUMN` is.
pub const ERRORS_SHEET: &str = "errors";

/// One variant per table, added with the table.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum CentralDataTable {
    Unit,
    LocationType,
    Currency,
    Name,
    Store,
    User,
    Item,
    MasterList,
    MasterListLine,
    MasterListNameJoin,
    NameStoreJoin,
    ItemStoreJoin,
    UserStoreJoin,
    UserPermission,
    NameTag,
    NameTagJoin,
    PeriodSchedule,
    Period,
    ProgramRequisitionSettings,
    ProgramRequisitionOrderType,
}

/// Empty exports every record.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct ExportFilter {
    /// Any letter case; each table picks the fields it searches.
    pub contains: Option<String>,
    /// Ignored by a table with no active flag.
    pub is_active: Option<bool>,
}

impl ExportFilter {
    /// `is_active` is `None` for a table with no active flag. Filters in memory, so for small
    /// tables only; a big join table filters and counts in SQL with the repository filters.
    pub(crate) fn matches(&self, search: &[&str], is_active: Option<bool>) -> bool {
        let text_matches = match self.contains.as_deref().map(str::trim) {
            None | Some("") => true,
            Some(text) => {
                let text = text.to_lowercase();
                search
                    .iter()
                    .any(|field| field.to_lowercase().contains(&text))
            }
        };
        let flag_matches = match (self.is_active, is_active) {
            (Some(wanted), Some(flag)) => wanted == flag,
            _ => true,
        };
        text_matches && flag_matches
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct ExportTable {
    pub table: CentralDataTable,
    pub filter: ExportFilter,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct RecordCount {
    pub matching: u32,
    pub total: u32,
}

impl RecordCount {
    /// For a table small enough to filter in memory.
    pub fn in_memory<R>(rows: &[R], matches: impl Fn(&R) -> bool) -> Self {
        RecordCount {
            matching: rows.iter().filter(|row| matches(row)).count() as u32,
            total: rows.len() as u32,
        }
    }
}

#[derive(Debug, PartialEq)]
pub struct ExportCount {
    pub table: CentralDataTable,
    pub count: RecordCount,
}

impl CentralDataTable {
    pub fn server_admin_only(self) -> bool {
        matches!(
            self,
            CentralDataTable::User
                | CentralDataTable::UserStoreJoin
                | CentralDataTable::UserPermission
        )
    }

    pub fn sheet_name(&self) -> &'static str {
        match self {
            CentralDataTable::Unit => "unit",
            CentralDataTable::LocationType => "location_type",
            CentralDataTable::Currency => "currency",
            CentralDataTable::Name => "name",
            CentralDataTable::Store => "store",
            CentralDataTable::User => "user",
            CentralDataTable::Item => "item",
            CentralDataTable::MasterList => "master_list",
            CentralDataTable::MasterListLine => "master_list_line",
            CentralDataTable::MasterListNameJoin => "master_list_name_join",
            CentralDataTable::NameStoreJoin => "name_store_join",
            CentralDataTable::ItemStoreJoin => "item_store_join",
            CentralDataTable::UserStoreJoin => "user_store_join",
            CentralDataTable::UserPermission => "user_permission",
            CentralDataTable::NameTag => "name_tag",
            CentralDataTable::NameTagJoin => "name_tag_join",
            CentralDataTable::PeriodSchedule => "period_schedule",
            CentralDataTable::Period => "period",
            CentralDataTable::ProgramRequisitionSettings => "program_requisition_settings",
            CentralDataTable::ProgramRequisitionOrderType => "program_requisition_order_type",
        }
    }
}

/// In import order, so a sheet can refer to rows an earlier sheet adds.
static TABLES: &[&(dyn ImportTable + Sync)] = &[
    &unit::UnitTable,
    &location_type::LocationTypeTable,
    &currency::CurrencyTable,
    &name::NameTable,
    &store::StoreTable,
    &user::UserTable,
    &item::ItemTable,
    &master_list::MasterListTable,
    &master_list_line::MasterListLineTable,
    &master_list_name_join::MasterListNameJoinTable,
    &name_store_join::NameStoreJoinTable,
    &item_store_join::ItemStoreJoinTable,
    &user_store_join::UserStoreJoinTable,
    &user_permission::UserPermissionTable,
    &name_tag::NameTagTable,
    &name_tag_join::NameTagJoinTable,
    &period_schedule::PeriodScheduleTable,
    &period::PeriodTable,
    &program_requisition_settings::ProgramRequisitionSettingsTable,
    &program_requisition_order_type::ProgramRequisitionOrderTypeTable,
];

pub(crate) trait ImportTable {
    fn table(&self) -> CentralDataTable;
    /// Read on import, in export order.
    fn columns(&self) -> &'static [&'static str];
    /// Formatted as Text in an export, so leading zeros survive, in typed rows too.
    fn text_columns(&self) -> &'static [&'static str];
    /// Exported after `columns` for reference; ignored on import.
    fn export_only_columns(&self) -> &'static [&'static str] {
        &[]
    }
    fn has_column(&self, header: &str) -> bool {
        self.columns().contains(&header) || self.export_only_columns().contains(&header)
    }
    /// One value per column: `columns` then `export_only_columns`.
    fn export(
        &self,
        connection: &StorageConnection,
        filter: &ExportFilter,
    ) -> Result<Vec<Vec<sheet::Value>>, RepositoryError>;
    fn count(
        &self,
        connection: &StorageConnection,
        filter: &ExportFilter,
    ) -> Result<RecordCount, RepositoryError>;
    /// Slow work done before the import's transaction, so the transaction stays short, such as
    /// hashing passwords. Run only by an import that commits; its result reaches `start_sheet`.
    fn prepare(
        &self,
        _connection: &StorageConnection,
        _sheet: &sheet::Sheet,
    ) -> Result<Option<Box<dyn Any>>, RepositoryError> {
        Ok(None)
    }
    /// Starts the sheet, inside the import's transaction. A table its rows refer to but can't
    /// change, such as the item sheet's units, is read here once, so rows don't each query it.
    fn start_sheet(
        &self,
        connection: &StorageConnection,
        start: SheetStart,
    ) -> Result<Box<dyn SheetImport>, RepositoryError>;
}

pub(crate) struct SheetStart<'a> {
    /// The user running the import.
    pub user_id: &'a str,
    /// False for a preview or an errors file, which roll back.
    pub commit: bool,
    /// What `ImportTable::prepare` returned.
    pub prepared: Option<Box<dyn Any>>,
    /// The importing user's date, for a date the server sets, such as when a currency changed.
    pub today: NaiveDate,
    /// The tables whose sheets run after this one in the file, for a reference one may add.
    pub sheets_after: Vec<CentralDataTable>,
    /// Shared by every sheet of the import.
    pub added: Rc<RefCell<Added>>,
}

/// Records an earlier sheet adds, for a later sheet that must tell them from records saved
/// before the import.
#[derive(Default)]
pub(crate) struct Added {
    /// Each sees its own name through a join `upsert_store_unchecked` makes, with an id of its own.
    pub stores: HashSet<String>,
}

/// Each row sees the writes of the rows before it.
pub(crate) trait SheetImport {
    /// Writes nothing when the row has errors.
    fn import_row(
        &mut self,
        connection: &StorageConnection,
        row: &Row,
    ) -> Result<RowOutcome, RowFailure>;

    /// Run after the sheet's last row, for a rule about the whole table rather than one row.
    /// `sheet` names the sheet, for an error no row is to blame for.
    fn finish_sheet(
        &mut self,
        _connection: &StorageConnection,
        _sheet: &str,
    ) -> Result<Vec<RowError>, RepositoryError> {
        Ok(Vec::new())
    }

    /// Run once every sheet has run, for a reference to a record a later sheet adds, such as a
    /// name's supplying store.
    fn finish_file(
        &mut self,
        _connection: &StorageConnection,
    ) -> Result<Vec<RowError>, RepositoryError> {
        Ok(Vec::new())
    }

    /// Users whose open sessions must end once the import is applied.
    fn sessions_to_end(&mut self) -> Vec<EndSessions> {
        Vec::new()
    }
}

pub(crate) struct RowOutcome {
    pub record_id: String,
    /// Shown in the preview, such as the record's name.
    pub record: String,
    pub change: Change,
    /// For an update, the columns that change.
    pub fields: Vec<FieldChange>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Change {
    Inserted,
    Updated,
    /// An update that brings back a deleted record, with what it had before, such as a user's
    /// store access. Counted as updated, and labelled so the preview shows it.
    Restored,
    Deleted,
    Unchanged,
}

impl Change {
    /// What writing `new` over `saved` does. Making an active record inactive is a delete.
    pub fn between<R: PartialEq>(
        saved: Option<&R>,
        new: &R,
        is_active: impl Fn(&R) -> bool,
    ) -> Self {
        match saved {
            Some(saved) if saved == new => Change::Unchanged,
            Some(saved) if is_active(saved) && !is_active(new) => Change::Deleted,
            Some(_) => Change::Updated,
            None => Change::Inserted,
        }
    }

    /// As `between`, for a table whose updates never delete: it deletes by its `delete` column.
    pub fn between_upserts<R: PartialEq>(saved: Option<&R>, new: &R) -> Self {
        Self::between(saved, new, |_| true)
    }
}

/// Every store by id, with its name's name. Stores are few, so they're read whole.
pub(crate) fn stores_with_names(
    connection: &StorageConnection,
) -> Result<HashMap<String, (StoreRow, String)>, RepositoryError> {
    Ok(StoreRepository::new(connection)
        .query(Pagination::all(), None, None)?
        .into_iter()
        .map(|store| {
            (
                store.store_row.id.clone(),
                (store.store_row, store.name_row.name),
            )
        })
        .collect())
}

/// How the preview and messages name a record whose name can repeat.
pub(crate) fn name_with_code(name: &str, code: &str) -> String {
    format!("{name} ({code})")
}

pub(crate) enum RowFailure {
    Invalid(Vec<RowError>),
    Database(RepositoryError),
}

impl From<RepositoryError> for RowFailure {
    fn from(error: RepositoryError) -> Self {
        RowFailure::Database(error)
    }
}

/// Fails the row with `errors`, if it has any.
fn fail_if_any(errors: &mut Vec<RowError>) -> Result<(), RowFailure> {
    if errors.is_empty() {
        return Ok(());
    }
    Err(RowFailure::Invalid(std::mem::take(errors)))
}

/// Adds `error` to `errors`, unless its column already has one: a row shows at most one error per
/// column, as a later check may have run against the value an earlier error left.
fn add_error(errors: &mut Vec<RowError>, error: RowError) {
    let taken = error.column.is_some() && errors.iter().any(|other| other.column == error.column);
    if !taken {
        errors.push(error);
    }
}

impl RowFailure {
    /// Adds its errors to `errors` with `add_error`.
    fn add_to(self, errors: &mut Vec<RowError>) -> Result<(), RepositoryError> {
        match self {
            RowFailure::Database(error) => Err(error),
            RowFailure::Invalid(found) => {
                for error in found {
                    add_error(errors, error);
                }
                Ok(())
            }
        }
    }

    /// As `add_to`, for a rule that also `reads` other columns: nothing when one already has an
    /// error, as the rule then ran against the value that cell left.
    fn add_rule(self, reads: &[&str], errors: &mut Vec<RowError>) -> Result<(), RepositoryError> {
        let read_failed = errors
            .iter()
            .any(|error| reads.contains(&error.column.as_deref().unwrap_or_default()));
        match self {
            RowFailure::Invalid(_) if read_failed => Ok(()),
            failure => failure.add_to(errors),
        }
    }
}

impl From<RowError> for RowFailure {
    fn from(error: RowError) -> Self {
        RowFailure::Invalid(vec![error])
    }
}

#[derive(Debug, PartialEq)]
pub struct TableChanges {
    pub table: CentralDataTable,
    pub inserted: u32,
    pub updated: u32,
    pub deleted: u32,
    pub unchanged: u32,
    /// Heading errors included.
    pub error_count: u32,
}

#[derive(Debug, PartialEq)]
pub struct FieldChange {
    pub column: &'static str,
    pub from: String,
    pub to: String,
}

/// The columns whose value differs, given each record's cells in `columns` order.
pub fn field_changes(
    columns: &[&'static str],
    old: Vec<sheet::Value>,
    new: Vec<sheet::Value>,
) -> Vec<FieldChange> {
    debug_assert_eq!((old.len(), new.len()), (columns.len(), columns.len()));
    columns
        .iter()
        .zip(old.iter().zip(&new))
        .map(|(column, (from, to))| (*column, from.display(), to.display()))
        .filter(|(_, from, to)| from != to)
        .map(|(column, from, to)| FieldChange { column, from, to })
        .collect()
}

/// An export's rows in key order, each built with its sort key beside it.
pub(crate) fn sorted_by<K: Ord>(mut rows: Vec<(K, Vec<sheet::Value>)>) -> Vec<Vec<sheet::Value>> {
    rows.sort_by(|(a, _), (b, _)| a.cmp(b));
    rows.into_iter().map(|(_, cells)| cells).collect()
}

#[derive(Debug, PartialEq)]
pub struct RowChange {
    pub sheet: String,
    pub row: u32,
    pub record: String,
    pub change: Change,
    pub fields: Vec<FieldChange>,
}

/// The server's open sessions, for an applied import to end some. `keep` is the session running
/// the import, so changing your own password by import doesn't sign you out.
pub struct OpenSessions {
    pub store: Arc<RwLock<SessionStore>>,
    pub keep: Option<String>,
}

/// A user whose open sessions `import` ends, with their password hash once it's applied.
#[derive(Debug, PartialEq)]
pub(crate) struct EndSessions {
    pub user_id: String,
    pub hashed_password: String,
}

#[derive(Debug)]
pub struct ImportSummary {
    pub tables: Vec<TableChanges>,
    /// The first `MAX_ROWS_LISTED`, in sheet order.
    pub changes: Vec<RowChange>,
    /// The first `errors_listed`: heading errors, then row errors in table order, then row order.
    pub errors: Vec<RowError>,
    /// Every row error. With any, nothing was applied.
    pub error_count: u32,
    /// Users made inactive, deleted or given a new password, whose open sessions `import` ends.
    sessions_to_end: Vec<EndSessions>,
    errors_listed: usize,
}

impl ImportSummary {
    fn new(errors_listed: usize) -> Self {
        ImportSummary {
            tables: Vec::new(),
            changes: Vec::new(),
            errors: Vec::new(),
            error_count: 0,
            sessions_to_end: Vec::new(),
            errors_listed,
        }
    }

    /// Kept until `import_sheets` sorts them and keeps the first `errors_listed`, as a sheet can
    /// find a row's error after later rows' errors.
    fn add_errors(&mut self, errors: impl IntoIterator<Item = RowError>) {
        for error in errors {
            self.error_count += 1;
            self.errors.push(error);
        }
    }

    /// A row with errors writes nothing, so a row that `finish_sheet` or `finish_file` finds an
    /// error on no longer counts as the change it was counted as.
    fn uncount(
        &mut self,
        counted: &mut HashMap<(String, u32), Change>,
        sheet_order: &HashMap<String, usize>,
        errors: &[RowError],
    ) {
        for error in errors {
            let Some(row) = error.row else {
                continue;
            };
            let (Some(change), Some(&position)) = (
                counted.remove(&(error.sheet.clone(), row)),
                sheet_order.get(&error.sheet),
            ) else {
                continue;
            };
            let table = &mut self.tables[position];
            *match change {
                Change::Inserted => &mut table.inserted,
                Change::Updated | Change::Restored => &mut table.updated,
                Change::Deleted => &mut table.deleted,
                Change::Unchanged => &mut table.unchanged,
            } -= 1;
            self.changes
                .retain(|listed| !(listed.sheet == error.sheet && listed.row == row));
        }
    }
}

#[derive(Debug)]
pub enum ImportError {
    CannotReadFile(String),
    CannotWriteFile(String),
    TooManyRows {
        row_count: usize,
    },
    /// Over `sheet::MAX_CELLS`, counting each sheet from its first used cell to its last.
    TooManyCells {
        cell_count: usize,
    },
    DatabaseError(RepositoryError),
}

#[derive(Debug)]
pub enum ExportError {
    /// Over the import cap, so the file couldn't be imported again.
    TooManyRows {
        row_count: usize,
    },
    ServerAdminOnly,
    CannotWriteFile(String),
    DatabaseError(RepositoryError),
}

pub trait CentralDataServiceTrait: Sync + Send {
    /// Refused over the import cap.
    fn export(&self, ctx: &ServiceContext, tables: &[ExportTable]) -> Result<Vec<u8>, ExportError> {
        check_server_admin_only(ctx, tables)?;
        export(&ctx.connection, tables, MAX_IMPORT_ROWS)
    }

    /// In table order.
    fn export_counts(
        &self,
        ctx: &ServiceContext,
        tables: &[ExportTable],
    ) -> Result<Vec<ExportCount>, ExportError> {
        check_server_admin_only(ctx, tables)?;
        export_counts(&ctx.connection, tables).map_err(ExportError::DatabaseError)
    }

    fn preview_import(
        &self,
        ctx: &ServiceContext,
        path: &Path,
    ) -> Result<ImportSummary, ImportError> {
        // Rolled back, so the date is never kept or shown.
        run_import(ctx, path, false, date_now())
    }

    /// Once applied, ends the open sessions of the users it made inactive, deleted or gave a new
    /// password, so they don't last until they expire. `today` is the date in the importing
    /// user's time zone, not the server's.
    fn import(
        &self,
        ctx: &ServiceContext,
        path: &Path,
        sessions: &OpenSessions,
        today: NaiveDate,
    ) -> Result<ImportSummary, ImportError> {
        let summary = run_import(ctx, path, true, today)?;
        // With errors, nothing was applied.
        if summary.error_count == 0 && !summary.sessions_to_end.is_empty() {
            // Applied by now, so a poisoned lock still ends them rather than fail the import.
            let mut store = sessions
                .store
                .write()
                .unwrap_or_else(PoisonError::into_inner);
            for end in &summary.sessions_to_end {
                store.revoke_after_account_change(
                    &end.user_id,
                    &end.hashed_password,
                    sessions.keep.as_deref(),
                );
            }
        }
        Ok(summary)
    }

    /// The upload with each row's errors in an `error` column. Writes nothing.
    fn import_errors_file(
        &self,
        ctx: &ServiceContext,
        path: &Path,
    ) -> Result<Vec<u8>, ImportError> {
        errors_file(ctx, path)
    }
}

pub struct CentralDataService;
impl CentralDataServiceTrait for CentralDataService {}

/// In table order.
fn requested(
    tables: &[ExportTable],
) -> impl Iterator<Item = (&'static (dyn ImportTable + Sync), &ExportFilter)> {
    TABLES.iter().filter_map(|table| {
        tables
            .iter()
            .find(|requested| requested.table == table.table())
            .map(|requested| (*table, &requested.filter))
    })
}

fn check_server_admin_only(
    ctx: &ServiceContext,
    tables: &[ExportTable],
) -> Result<(), ExportError> {
    if tables.iter().any(|table| table.table.server_admin_only())
        && !is_server_admin(&ctx.connection, &ctx.user_id).map_err(ExportError::DatabaseError)?
    {
        return Err(ExportError::ServerAdminOnly);
    }
    Ok(())
}

fn export_counts(
    connection: &StorageConnection,
    tables: &[ExportTable],
) -> Result<Vec<ExportCount>, RepositoryError> {
    requested(tables)
        .map(|(table, filter)| {
            Ok(ExportCount {
                table: table.table(),
                count: table.count(connection, filter)?,
            })
        })
        .collect()
}

fn export(
    connection: &StorageConnection,
    tables: &[ExportTable],
    max_rows: usize,
) -> Result<Vec<u8>, ExportError> {
    // Counted first, so a file too big to import again isn't built.
    let row_count: usize = export_counts(connection, tables)
        .map_err(ExportError::DatabaseError)?
        .iter()
        .map(|count| count.count.matching as usize)
        .sum();
    if row_count > max_rows {
        return Err(ExportError::TooManyRows { row_count });
    }

    let sheets = requested(tables)
        .map(|(table, filter)| {
            Ok(sheet::SheetData {
                name: table.table().sheet_name().to_string(),
                header_row: 1,
                first_column: 1,
                headers: [table.columns(), table.export_only_columns()]
                    .concat()
                    .into_iter()
                    .map(str::to_string)
                    .collect(),
                text_columns: table.text_columns().to_vec(),
                rows: table.export(connection, filter)?,
            })
        })
        .collect::<Result<Vec<_>, RepositoryError>>()
        .map_err(ExportError::DatabaseError)?;
    sheet::write(sheets).map_err(ExportError::CannotWriteFile)
}

enum Outcome {
    RolledBack(ImportSummary),
    Database(RepositoryError),
}

impl From<RepositoryError> for Outcome {
    fn from(error: RepositoryError) -> Self {
        Outcome::Database(error)
    }
}

fn run_import(
    ctx: &ServiceContext,
    path: &Path,
    commit: bool,
    today: NaiveDate,
) -> Result<ImportSummary, ImportError> {
    let sheets = read_file(path)?;
    let refused = refused_tables(ctx, &sheets)?;
    run_sheets(ctx, &sheets, &refused, commit, today, MAX_ROWS_LISTED)
}

fn read_file(path: &Path) -> Result<Vec<sheet::Sheet>, ImportError> {
    sheet::read(path, MAX_IMPORT_ROWS).map_err(|error| match error {
        sheet::ReadError::Unreadable(reason) => ImportError::CannotReadFile(reason),
        sheet::ReadError::TooManyRows(row_count) => ImportError::TooManyRows { row_count },
        sheet::ReadError::TooManyCells(cell_count) => ImportError::TooManyCells { cell_count },
    })
}

fn run_sheets(
    ctx: &ServiceContext,
    sheets: &[sheet::Sheet],
    refused: &[CentralDataTable],
    commit: bool,
    today: NaiveDate,
    errors_listed: usize,
) -> Result<ImportSummary, ImportError> {
    let mut prepared = HashMap::new();
    if commit {
        for table in TABLES {
            if let Some(sheet) = sheet_for(*table, sheets)
                && !refused.contains(&table.table())
                && let Some(work) = table
                    .prepare(&ctx.connection, sheet)
                    .map_err(ImportError::DatabaseError)?
            {
                prepared.insert(table.table(), work);
            }
        }
    }

    // Never an outer transaction, so a preview always rolls back.
    let result = ctx
        .connection
        .transaction_sync_etc(
            |connection| {
                let added = Rc::new(RefCell::new(Added::default()));
                let start = |table: CentralDataTable| SheetStart {
                    user_id: &ctx.user_id,
                    commit,
                    prepared: prepared.remove(&table),
                    today,
                    sheets_after: Vec::new(),
                    added: added.clone(),
                };
                let summary = import_sheets(connection, start, sheets, refused, errors_listed)?;
                if commit && summary.error_count == 0 {
                    Ok(summary)
                } else {
                    Err(Outcome::RolledBack(summary))
                }
            },
            false,
        )
        .map_err(|error| error.to_inner_error());

    match result {
        Ok(summary) | Err(Outcome::RolledBack(summary)) => Ok(summary),
        Err(Outcome::Database(error)) => Err(ImportError::DatabaseError(error)),
    }
}

/// The file's tables only a server admin may import, when the user importing isn't one.
fn refused_tables(
    ctx: &ServiceContext,
    sheets: &[sheet::Sheet],
) -> Result<Vec<CentralDataTable>, ImportError> {
    let admin_only: Vec<CentralDataTable> = TABLES
        .iter()
        .filter(|table| table.table().server_admin_only() && sheet_for(**table, sheets).is_some())
        .map(|table| table.table())
        .collect();
    if admin_only.is_empty()
        || is_server_admin(&ctx.connection, &ctx.user_id).map_err(ImportError::DatabaseError)?
    {
        return Ok(Vec::new());
    }
    Ok(admin_only)
}

fn is_errors_sheet(sheet: &sheet::Sheet) -> bool {
    sheet.name.eq_ignore_ascii_case(ERRORS_SHEET)
}

fn find_table(sheet: &sheet::Sheet) -> Option<&'static (dyn ImportTable + Sync)> {
    TABLES
        .iter()
        .find(|table| sheet.name.eq_ignore_ascii_case(table.table().sheet_name()))
        .copied()
}

/// The first sheet named after `table`.
fn sheet_for<'a>(
    table: &(dyn ImportTable + Sync),
    sheets: &'a [sheet::Sheet],
) -> Option<&'a sheet::Sheet> {
    sheets
        .iter()
        .filter(|sheet| !sheet.is_empty())
        .find(|sheet| find_table(sheet).is_some_and(|found| found.table() == table.table()))
}

fn import_sheets<'a>(
    connection: &StorageConnection,
    mut start: impl FnMut(CentralDataTable) -> SheetStart<'a>,
    sheets: &[sheet::Sheet],
    refused: &[CentralDataTable],
    errors_listed: usize,
) -> Result<ImportSummary, RepositoryError> {
    let mut summary = ImportSummary::new(errors_listed);

    for sheet in sheets {
        if !sheet.is_empty() && find_table(sheet).is_none() && !is_errors_sheet(sheet) {
            let names: Vec<_> = TABLES.iter().map(|t| t.table().sheet_name()).collect();
            summary.add_errors([RowError {
                sheet: sheet.name.clone(),
                row: None,
                column: None,
                message: format!(
                    "Unknown sheet. Name each sheet after the table it holds: {}",
                    names.join(", ")
                ),
            }]);
        }
    }

    // Heading errors first: the errors file has no row for them, so the preview must list them.
    let mut table_sheets = Vec::new();
    for table in TABLES {
        let Some(sheet) = sheet_for(*table, sheets) else {
            continue;
        };
        let errors_before = summary.error_count;
        let is_refused = refused.contains(&table.table());
        if is_refused {
            summary.add_errors([RowError {
                sheet: sheet.name.clone(),
                row: None,
                column: None,
                message: "Only a server admin can import this sheet".to_string(),
            }]);
        } else {
            summary.add_errors(check_headers(*table, sheet));
        }
        table_sheets.push((
            *table,
            sheet,
            summary.error_count - errors_before,
            is_refused,
        ));
    }

    let before_rows = summary.errors.len();
    // A sheet's place here is its table's place in `summary.tables`.
    let sheet_order: HashMap<String, usize> = table_sheets
        .iter()
        .enumerate()
        .map(|(position, (_, sheet, _, _))| (sheet.name.clone(), position))
        .collect();
    let running: Vec<CentralDataTable> = table_sheets
        .iter()
        .filter(|(_, _, _, is_refused)| !is_refused)
        .map(|(table, ..)| table.table())
        .collect();
    // (sheet, row) → what the row was counted as, for `uncount`.
    let mut counted: HashMap<(String, u32), Change> = HashMap::new();
    // Each sheet that ran, with its place in `summary.tables`, for `finish_file`.
    let mut finishing = Vec::new();
    for (table, sheet, heading_errors, is_refused) in table_sheets {
        let row_errors_before = summary.error_count;

        let mut changes = TableChanges {
            table: table.table(),
            inserted: 0,
            updated: 0,
            deleted: 0,
            unchanged: 0,
            error_count: 0,
        };
        // Listed with its error, but none of its rows run, so their errors can't tell the user
        // about records they can't see.
        if is_refused {
            changes.error_count = heading_errors;
            summary.tables.push(changes);
            continue;
        }
        let mut sheet_start = start(table.table());
        sheet_start.sheets_after = running
            .iter()
            .skip_while(|running| **running != table.table())
            .skip(1)
            .copied()
            .collect();
        let mut rows = table.start_sheet(connection, sheet_start)?;
        // Record id → first row that changes it.
        let mut seen: HashMap<String, u32> = HashMap::new();
        for sheet_row in &sheet.rows {
            let number = sheet_row.number;
            let row = Row {
                changed_by: Some(&seen),
                ..Row::new(sheet, sheet_row)
            };
            let outcome = match rows.import_row(connection, &row) {
                Ok(outcome) => outcome,
                Err(RowFailure::Invalid(errors)) => {
                    summary.add_errors(errors);
                    continue;
                }
                Err(RowFailure::Database(error)) => return Err(error),
            };
            // Unchanged rows may repeat; two rows changing one record can't.
            let count = match outcome.change {
                Change::Inserted => &mut changes.inserted,
                Change::Updated | Change::Restored => &mut changes.updated,
                Change::Deleted => &mut changes.deleted,
                Change::Unchanged => {
                    changes.unchanged += 1;
                    counted.insert((sheet.name.clone(), number), Change::Unchanged);
                    continue;
                }
            };
            let first = *seen.entry(outcome.record_id).or_insert(number);
            if first != number {
                summary.add_errors([RowError {
                    sheet: sheet.name.clone(),
                    row: Some(number),
                    column: None,
                    message: format!("Row {first} already changes this record"),
                }]);
                continue;
            }
            *count += 1;
            counted.insert((sheet.name.clone(), number), outcome.change);
            if summary.changes.len() < MAX_ROWS_LISTED {
                summary.changes.push(RowChange {
                    sheet: sheet.name.clone(),
                    row: number,
                    record: outcome.record,
                    change: outcome.change,
                    fields: outcome.fields,
                });
            }
        }
        let errors = rows.finish_sheet(connection, &sheet.name)?;
        summary.sessions_to_end.extend(rows.sessions_to_end());
        changes.error_count = heading_errors + (summary.error_count - row_errors_before);
        changes.error_count += errors.len() as u32;
        finishing.push((summary.tables.len(), rows));
        summary.tables.push(changes);
        summary.uncount(&mut counted, &sheet_order, &errors);
        summary.add_errors(errors);
    }
    for (position, mut rows) in finishing {
        let errors = rows.finish_file(connection)?;
        summary.tables[position].error_count += errors.len() as u32;
        summary.uncount(&mut counted, &sheet_order, &errors);
        summary.add_errors(errors);
    }
    // `finish_sheet` and `finish_file` find errors after later rows', so the row errors are put
    // back in table then row order before the list is cut. A sheet's error with no row stays
    // after its rows.
    summary.errors[before_rows..].sort_by_key(|error| {
        (
            sheet_order.get(&error.sheet).copied(),
            error.row.unwrap_or(u32::MAX),
        )
    });
    summary.errors.truncate(summary.errors_listed);
    Ok(summary)
}

/// So a misspelt column isn't silently dropped.
fn check_headers(table: &dyn ImportTable, sheet: &sheet::Sheet) -> Vec<RowError> {
    let header_error = |column: &str, message: String| RowError {
        sheet: sheet.name.clone(),
        row: Some(sheet.header_row),
        column: (!column.is_empty()).then(|| column.to_string()),
        message,
    };
    let mut errors = Vec::new();
    for (position, header) in sheet.headers.iter().enumerate() {
        if header == ERROR_COLUMN {
            continue;
        }
        if header.is_empty() {
            let column_used = sheet
                .rows
                .iter()
                .any(|row| row.cells.get(position).is_some_and(|cell| !cell.is_empty()));
            if column_used {
                let column = string_from_column_index(&(sheet.first_column + position as u32));
                errors.push(header_error(
                    "",
                    format!("Column {column} has values but no heading"),
                ));
            }
        } else if !table.has_column(header) {
            errors.push(header_error(
                header,
                format!(
                    "Unknown column. The {} sheet can have: {}",
                    sheet.name,
                    [table.columns(), table.export_only_columns()]
                        .concat()
                        .join(", ")
                ),
            ));
        } else if sheet.headers[..position].contains(header) {
            errors.push(header_error(
                header,
                "This column appears twice".to_string(),
            ));
        }
    }
    errors
}

fn errors_file(ctx: &ServiceContext, path: &Path) -> Result<Vec<u8>, ImportError> {
    let sheets = read_file(path)?;
    let refused = refused_tables(ctx, &sheets)?;
    // Rolled back, so the date is never kept or shown.
    let summary = run_sheets(ctx, &sheets, &refused, false, date_now(), usize::MAX)?;
    // A refused sheet is left out, as the preview leaves out its rows: it can hold passwords.
    let sheets: Vec<_> = sheets
        .into_iter()
        .filter(|sheet| !find_table(sheet).is_some_and(|table| refused.contains(&table.table())))
        .collect();
    sheet::write(errors_file_sheets(&sheets, &summary.errors)).map_err(ImportError::CannotWriteFile)
}

/// Rows keep their numbers, so a message naming another row still matches. Table sheets get a
/// fresh `error` column; other sheets are copied as they are. Errors with no data row, such as a
/// heading's, go on an `ERRORS_SHEET` first in the file, which replaces an uploaded one.
fn errors_file_sheets(sheets: &[sheet::Sheet], errors: &[RowError]) -> Vec<sheet::SheetData> {
    let data_rows: HashSet<(&str, u32)> = sheets
        .iter()
        .filter(|sheet| find_table(sheet).is_some() && !sheet.is_empty())
        .flat_map(|sheet| {
            sheet
                .rows
                .iter()
                .map(|row| (sheet.name.as_str(), row.number))
        })
        .collect();
    let mut by_row: HashMap<(&str, u32), Vec<String>> = HashMap::new();
    let mut no_row = Vec::new();
    for error in errors {
        match error.row {
            Some(row) if data_rows.contains(&(error.sheet.as_str(), row)) => {
                let text = match &error.column {
                    Some(column) => format!("{column}: {}", error.message),
                    None => error.message.clone(),
                };
                by_row
                    .entry((error.sheet.as_str(), row))
                    .or_default()
                    .push(text);
            }
            _ => no_row.push(vec![
                sheet::Value::Text(error.sheet.clone()),
                error
                    .row
                    .map_or(sheet::Value::Empty, |row| sheet::Value::Number(row.into())),
                sheet::Value::from(error.column.clone()),
                sheet::Value::Text(error.message.clone()),
            ]),
        }
    }

    let errors_sheet = (!no_row.is_empty()).then(|| sheet::SheetData {
        name: ERRORS_SHEET.to_string(),
        header_row: 1,
        first_column: 1,
        headers: ["sheet", "row", "column", ERROR_COLUMN]
            .map(str::to_string)
            .to_vec(),
        text_columns: vec!["sheet", "column", ERROR_COLUMN],
        rows: no_row,
    });
    let copied = sheets
        .iter()
        .filter(|sheet| !is_errors_sheet(sheet))
        .map(|sheet| {
            let table = find_table(sheet).filter(|_| !sheet.is_empty());
            let kept: Vec<usize> = (0..sheet.headers.len())
                .filter(|&position| table.is_none() || sheet.headers[position] != ERROR_COLUMN)
                .collect();
            let cells_by_number: HashMap<u32, &Vec<String>> = sheet
                .rows
                .iter()
                .map(|row| (row.number, &row.cells))
                .collect();
            let last_row = sheet.rows.last().map_or(sheet.header_row, |row| row.number);

            let rows = (sheet.header_row + 1..=last_row)
                .map(|number| {
                    let cells = cells_by_number.get(&number);
                    let mut row: Vec<sheet::Value> = kept
                        .iter()
                        .map(|&position| {
                            let cell = cells
                                .and_then(|cells| cells.get(position))
                                .map_or("", String::as_str);
                            cell_value(table, &sheet.headers[position], cell)
                        })
                        .collect();
                    if table.is_some() {
                        row.push(
                            by_row
                                .get(&(sheet.name.as_str(), number))
                                .map_or(sheet::Value::Empty, |errors| {
                                    sheet::Value::Text(errors.join("; "))
                                }),
                        );
                    }
                    row
                })
                .collect();

            let mut headers: Vec<String> = kept
                .iter()
                .map(|&position| sheet.headers[position].clone())
                .collect();
            let mut text_columns = Vec::new();
            if let Some(table) = table {
                headers.push(ERROR_COLUMN.to_string());
                text_columns = [table.text_columns(), &[ERROR_COLUMN]].concat();
            }
            sheet::SheetData {
                name: sheet.name.clone(),
                header_row: sheet.header_row,
                first_column: sheet.first_column,
                headers,
                text_columns,
                rows,
            }
        })
        .collect::<Vec<_>>();
    errors_sheet.into_iter().chain(copied).collect()
}

/// Typed only in a table's non-text columns; otherwise text, so codes keep leading zeros and wrong
/// values stay as typed.
fn cell_value(table: Option<&(dyn ImportTable + Sync)>, header: &str, cell: &str) -> sheet::Value {
    if cell.is_empty() {
        return sheet::Value::Empty;
    }
    let typed = table
        .is_some_and(|table| table.has_column(header) && !table.text_columns().contains(&header));
    if typed {
        if cell.eq_ignore_ascii_case("true") {
            return sheet::Value::Bool(true);
        }
        if cell.eq_ignore_ascii_case("false") {
            return sheet::Value::Bool(false);
        }
        if let Ok(number) = cell.parse::<f64>()
            && number.is_finite()
        {
            return sheet::Value::Number(number);
        }
    }
    sheet::Value::Text(cell.to_string())
}

/// Tests that need no table. Kept out of `mod tests`, which the first table brings.
#[cfg(test)]
mod no_table_tests {
    use super::*;
    use sheet::{Sheet, SheetRow, Value};

    struct Stub;
    impl ImportTable for Stub {
        fn table(&self) -> CentralDataTable {
            unreachable!()
        }
        fn columns(&self) -> &'static [&'static str] {
            &["code", "name"]
        }
        fn text_columns(&self) -> &'static [&'static str] {
            &[]
        }
        fn export_only_columns(&self) -> &'static [&'static str] {
            &["created_date"]
        }
        fn export(
            &self,
            _: &StorageConnection,
            _: &ExportFilter,
        ) -> Result<Vec<Vec<Value>>, RepositoryError> {
            unreachable!()
        }
        fn count(
            &self,
            _: &StorageConnection,
            _: &ExportFilter,
        ) -> Result<RecordCount, RepositoryError> {
            unreachable!()
        }
        fn start_sheet(
            &self,
            _: &StorageConnection,
            _: SheetStart,
        ) -> Result<Box<dyn SheetImport>, RepositoryError> {
            unreachable!()
        }
    }

    /// Headings on row 2 from column C, as in a sheet with a title row and two blank columns.
    fn sheet(headers: &[&str], rows: &[(u32, &[&str])]) -> Sheet {
        Sheet {
            name: "notes".to_string(),
            header_row: 2,
            first_column: 3,
            headers: headers.iter().map(|header| header.to_string()).collect(),
            rows: rows
                .iter()
                .map(|(number, cells)| SheetRow {
                    number: *number,
                    cells: cells.iter().map(|cell| cell.to_string()).collect(),
                })
                .collect(),
        }
    }

    // covers: OMS-REG-CDIO-01.60

    #[test]
    fn unknown_repeated_and_unheaded_columns_are_errors_on_the_heading_row() {
        let sheet = sheet(
            &["code", "nmae", "", "code", "error"],
            &[(3, &["A", "x", "stray", "B", "old"])],
        );
        let errors: Vec<_> = check_headers(&Stub, &sheet)
            .into_iter()
            .map(|error| (error.row, error.column, error.message))
            .collect();
        assert_eq!(
            errors,
            [
                (
                    Some(2),
                    Some("nmae".to_string()),
                    "Unknown column. The notes sheet can have: code, name, created_date"
                        .to_string()
                ),
                // Excel's letter: the sheet starts in column C.
                (
                    Some(2),
                    None,
                    "Column E has values but no heading".to_string()
                ),
                (
                    Some(2),
                    Some("code".to_string()),
                    "This column appears twice".to_string()
                ),
            ]
        );
    }

    // covers: OMS-REG-CDIO-01.20

    #[actix_rt::test]
    async fn an_unknown_sheet_is_an_error_with_no_row() {
        let (_, connection, _, _) = repository::test_db::setup_all(
            "an_unknown_sheet_is_an_error_with_no_row",
            repository::mock::MockDataInserts::none(),
        )
        .await;
        let notes = sheet(&["note"], &[(3, &["a"])]);
        // An unknown sheet starts no table.
        let summary =
            import_sheets(&connection, |_| unreachable!(), &[notes], &[], usize::MAX).unwrap();

        let errors: Vec<_> = summary
            .errors
            .iter()
            .map(|error| (error.sheet.as_str(), error.row))
            .collect();
        assert_eq!(errors, [("notes", None)]);
    }

    // covers: OMS-REG-CDIO-01.214

    #[test]
    fn errors_file_lists_heading_errors_on_an_errors_sheet_first() {
        let unit = Sheet {
            name: "unit".to_string(),
            ..sheet(&["name", "nmae"], &[(3, &["Box", "x"])])
        };
        // An uploaded errors sheet is replaced, not copied.
        let old_errors = Sheet {
            name: "Errors".to_string(),
            ..sheet(&["sheet"], &[(3, &["old"])])
        };
        let error = |row, column: &str, message: &str| RowError {
            sheet: "unit".to_string(),
            row,
            column: Some(column.to_string()),
            message: message.to_string(),
        };
        let sheets = errors_file_sheets(
            &[old_errors, unit],
            &[
                error(Some(2), "nmae", "Unknown column"),
                error(Some(3), "name", "too long"),
            ],
        );

        let text = |value: &Value| value.display();
        let names: Vec<_> = sheets.iter().map(|sheet| sheet.name.as_str()).collect();
        assert_eq!(names, ["errors", "unit"]);
        assert_eq!(sheets[0].headers, ["sheet", "row", "column", "error"]);
        let listed: Vec<Vec<String>> = sheets[0]
            .rows
            .iter()
            .map(|row| row.iter().map(text).collect())
            .collect();
        assert_eq!(listed, [["unit", "2", "nmae", "Unknown column"]]);
        // The heading error isn't on a data row; the row error stays in its row.
        let unit_errors: Vec<String> = sheets[1]
            .rows
            .iter()
            .map(|row| text(row.last().unwrap()))
            .collect();
        assert_eq!(unit_errors, ["name: too long"]);
    }

    #[test]
    fn errors_file_copies_a_sheet_that_is_not_a_table_as_it_is() {
        let notes = sheet(&["note", "error"], &[(3, &["a", "b"]), (5, &["c", ""])]);
        let copied = errors_file_sheets(&[notes], &[]).pop().unwrap();

        assert_eq!(copied.headers, ["note", "error"]);
        assert_eq!((copied.header_row, copied.first_column), (2, 3));
        // Rows 3 to 5, the blank row 4 included, so row numbers still match.
        let rows: Vec<Vec<&str>> = copied
            .rows
            .iter()
            .map(|row| {
                row.iter()
                    .map(|value| match value {
                        Value::Text(text) => text.as_str(),
                        Value::Empty => "",
                        _ => panic!("a non-table cell is copied as text"),
                    })
                    .collect()
            })
            .collect();
        assert_eq!(rows, [vec!["a", "b"], vec!["", ""], vec!["c", ""]]);
    }
}
