use super::{
    CentralDataTable, Change, ExportFilter, ImportTable, RecordCount, RowFailure, RowOutcome,
    SheetImport, SheetStart, add_error,
    cells::{Row, RowError, collect},
    delete::{DELETE_COLUMN, already_deleted_by, check_delete, is_delete},
    fail_if_any, field_changes,
    lookup::{KeyPart, SavedCode, find_by_id_or_composite_key, find_saved, key_conflict},
    program_refs::{
        NAME_TAG_ID, NAME_TAG_NAME, PROGRAM_ID, PROGRAM_NAME, find_name_tag, find_program,
        name_tag_part, program_part, protected_error,
    },
    program_requisition_settings::References,
    sheet::Value,
    sorted_by,
};
use crate::program::upsert_order_type::{
    OrderTypeNumber, UpsertOrderTypeError, delete_order_type, find_order_types, order_type_errors,
    same_order_type_name, upsert_order_type_unchecked,
};
use repository::{
    ProgramRequisitionOrderTypeRow, ProgramRequisitionOrderTypeRowRepository,
    ProgramRequisitionSettingsRow, ProgramRequisitionSettingsRowRepository, RepositoryError,
    StorageConnection,
};
use std::collections::HashMap;
use util::{constants::MISSING_PROGRAM, uuid::uuid};

const ID: &str = "id";
const NAME: &str = "name";
const THRESHOLD_MOS: &str = "threshold_mos";
const MAX_MOS: &str = "max_mos";
const MAX_ORDER_PER_PERIOD: &str = "max_order_per_period";
const IS_EMERGENCY: &str = "is_emergency";
const MAX_ITEMS_IN_EMERGENCY_ORDER: &str = "max_items_in_emergency_order";
const COLUMNS: &[&str] = &[
    ID,
    PROGRAM_NAME,
    PROGRAM_ID,
    NAME_TAG_NAME,
    NAME_TAG_ID,
    NAME,
    THRESHOLD_MOS,
    MAX_MOS,
    MAX_ORDER_PER_PERIOD,
    IS_EMERGENCY,
    MAX_ITEMS_IN_EMERGENCY_ORDER,
    DELETE_COLUMN,
];

/// The orders a program setting's stores can place. A row finds its setting by program and tag;
/// matched by `id`, else by that setting and its name together, which never change.
pub(super) struct ProgramRequisitionOrderTypeTable;

impl ImportTable for ProgramRequisitionOrderTypeTable {
    fn table(&self) -> CentralDataTable {
        CentralDataTable::ProgramRequisitionOrderType
    }

    fn columns(&self) -> &'static [&'static str] {
        COLUMNS
    }

    fn text_columns(&self) -> &'static [&'static str] {
        &[
            ID,
            PROGRAM_NAME,
            PROGRAM_ID,
            NAME_TAG_NAME,
            NAME_TAG_ID,
            NAME,
            DELETE_COLUMN,
        ]
    }

    fn export(
        &self,
        connection: &StorageConnection,
        filter: &ExportFilter,
    ) -> Result<Vec<Vec<Value>>, RepositoryError> {
        let references = References::read(connection)?;
        let settings = settings_by_id(connection)?;
        let rows = exportable(connection, &references, &settings)?
            .into_iter()
            .filter(|(order_type, settings)| matches(filter, &references, settings, order_type))
            .map(|(order_type, settings)| {
                let order = (
                    references
                        .programs
                        .key_or_id(&settings.program_id)
                        .to_lowercase(),
                    references
                        .tags
                        .key_or_id(&settings.name_tag_id)
                        .to_lowercase(),
                    order_type.name.clone(),
                    order_type.id.clone(),
                );
                (order, cells(&order_type, Some(settings), &references))
            })
            .collect();
        Ok(sorted_by(rows))
    }

    fn count(
        &self,
        connection: &StorageConnection,
        filter: &ExportFilter,
    ) -> Result<RecordCount, RepositoryError> {
        let references = References::read(connection)?;
        let settings = settings_by_id(connection)?;
        let order_types = exportable(connection, &references, &settings)?;
        Ok(RecordCount::in_memory(
            &order_types,
            |(order_type, settings)| matches(filter, &references, settings, order_type),
        ))
    }

    fn start_sheet(
        &self,
        connection: &StorageConnection,
        _start: SheetStart,
    ) -> Result<Box<dyn SheetImport>, RepositoryError> {
        // Runs after the program settings sheet, so its new records are found.
        Ok(Box::new(ProgramRequisitionOrderTypeSheet {
            references: References::read(connection)?,
            settings: settings_by_id(connection)?,
        }))
    }
}

struct ProgramRequisitionOrderTypeSheet {
    references: References,
    /// Read once: unchanged while this sheet runs.
    settings: HashMap<String, ProgramRequisitionSettingsRow>,
}

impl SheetImport for ProgramRequisitionOrderTypeSheet {
    fn import_row(
        &mut self,
        connection: &StorageConnection,
        row: &Row,
    ) -> Result<RowOutcome, RowFailure> {
        let references = &self.references;
        let mut errors = Vec::new();
        let delete = collect(&mut errors, is_delete(row));
        let threshold_mos = collect(&mut errors, row.number(THRESHOLD_MOS));
        let max_mos = collect(&mut errors, row.number(MAX_MOS));
        let max_order_per_period = collect(&mut errors, row.int(MAX_ORDER_PER_PERIOD));
        let is_emergency = collect(&mut errors, row.bool(IS_EMERGENCY));
        let max_items = collect(&mut errors, row.int(MAX_ITEMS_IN_EMERGENCY_ORDER));
        // For a `DELETE` row too, so a missing reference stops the import.
        let program_id = find_program(&references.programs, row)?;
        let tag_id = find_name_tag(&references.tags, row)?;
        let mut references_found = program_id.is_ok() && tag_id.is_ok();
        let program_id = collect(&mut errors, program_id).flatten();
        let tag_id = collect(&mut errors, tag_id).flatten();
        let id = row.text(ID);
        let name = row.text(NAME);
        let repo = ProgramRequisitionOrderTypeRowRepository::new(connection);
        let by_id = match &id {
            Some(id) => repo.find_one_by_id(id)?,
            None => None,
        };
        // The program setting the program and tag give.
        let settings_id = match (&program_id, &tag_id) {
            (Some(program_id), Some(tag_id)) => {
                let saved_settings_id = by_id
                    .as_ref()
                    .map(|saved| saved.program_requisition_settings_id.as_str());
                match self.find_settings(program_id, tag_id, saved_settings_id) {
                    Ok(found) => Some(found),
                    Err(message) => {
                        references_found = false;
                        errors.push(
                            row.error(row.reference_column(NAME_TAG_NAME, NAME_TAG_ID), message),
                        );
                        None
                    }
                }
            }
            _ => None,
        };
        let existing = find_saved(
            references_found,
            id.as_deref(),
            &mut errors,
            || {
                let by_key = || match (&settings_id, &name) {
                    (Some(settings_id), Some(name)) => {
                        find_order_types(connection, settings_id, name)
                    }
                    _ => Ok(Vec::new()),
                };
                find_by_id_or_composite_key(
                    row,
                    id.as_deref(),
                    by_key,
                    |order_type| &order_type.id,
                    |_| Ok(by_id.clone()),
                    |saved, found, id| {
                        // Always found, as a foreign key ties an order type to its setting.
                        let saved_settings =
                            self.settings.get(&saved.program_requisition_settings_id);
                        let saved_program = saved_settings.map_or("", |s| s.program_id.as_str());
                        let saved_tag = saved_settings.map_or("", |s| s.name_tag_id.as_str());
                        let parts = [
                            program_part(
                                &references.programs,
                                program_id.as_deref(),
                                saved_program,
                            ),
                            name_tag_part(&references.tags, tag_id.as_deref(), saved_tag),
                            KeyPart {
                                changed: name
                                    .as_deref()
                                    .is_some_and(|name| !same_order_type_name(name, &saved.name)),
                                code_column: NAME,
                                id_column: NAME,
                                saved_id: &saved.name,
                                saved_code: SavedCode::Known(&saved.name),
                            },
                        ];
                        key_conflict(row, found, &saved.id, id, &parts, || {
                            Ok((self.record(saved), ()))
                        })
                    },
                )
            },
            |_| Ok(by_id.clone()),
        )?;
        let saved = existing.as_ref();
        let saved_program = saved
            .and_then(|saved| self.settings.get(&saved.program_requisition_settings_id))
            .map(|settings| settings.program_id.as_str());
        if saved_program == Some(MISSING_PROGRAM) {
            errors.push(protected_error(row));
            return Err(RowFailure::Invalid(errors));
        }

        if delete {
            fail_if_any(&mut errors)?;
            let Some(saved) = existing else {
                return already_deleted_by(
                    row,
                    settings_id.as_ref().zip(name.as_ref()),
                    |(settings_id, name)| {
                        format!("{name} in {}", self.settings_record(settings_id))
                    },
                );
            };
            check_delete(
                row,
                COLUMNS,
                &[NAME_TAG_NAME, NAME],
                cells(
                    &saved,
                    self.settings.get(&saved.program_requisition_settings_id),
                    references,
                ),
                Vec::new(),
            )?;
            delete_order_type(connection, &saved.id)?;
            return Ok(RowOutcome {
                record: self.record(&saved),
                record_id: saved.id,
                change: Change::Deleted,
                fields: Vec::new(),
            });
        }

        let settings_id =
            settings_id.or(saved.map(|saved| saved.program_requisition_settings_id.clone()));
        let name = saved.map(|saved| saved.name.clone()).or(name);
        let threshold_mos = threshold_mos.or(saved.map(|saved| saved.threshold_mos));
        let max_mos = max_mos.or(saved.map(|saved| saved.max_mos));
        let max_order_per_period =
            max_order_per_period.or(saved.map(|saved| saved.max_order_per_period));
        let is_emergency = is_emergency.or(saved.map(|saved| saved.is_emergency));
        if references_found {
            row.require_for_new(
                &mut errors,
                "order type",
                &[
                    (PROGRAM_NAME, program_id.is_none() && saved.is_none()),
                    (NAME_TAG_NAME, tag_id.is_none() && saved.is_none()),
                    (NAME, name.is_none()),
                    (THRESHOLD_MOS, threshold_mos.is_none()),
                    (MAX_MOS, max_mos.is_none()),
                    (MAX_ORDER_PER_PERIOD, max_order_per_period.is_none()),
                    (IS_EMERGENCY, is_emergency.is_none()),
                ],
            );
        }
        fail_if_any(&mut errors)?;
        let order_type = ProgramRequisitionOrderTypeRow {
            id: saved
                .map(|saved| saved.id.clone())
                .or(id)
                .unwrap_or_else(uuid),
            program_requisition_settings_id: settings_id.unwrap_or_default(),
            name: name.unwrap_or_default(),
            threshold_mos: threshold_mos.unwrap_or_default(),
            max_mos: max_mos.unwrap_or_default(),
            max_order_per_period: max_order_per_period.unwrap_or_default(),
            is_emergency: is_emergency.unwrap_or_default(),
            max_items_in_emergency_order: row.optional(
                MAX_ITEMS_IN_EMERGENCY_ORDER,
                max_items,
                saved.map(|saved| saved.max_items_in_emergency_order),
            ),
        };

        let change = Change::between_upserts(saved, &order_type);
        if change != Change::Unchanged {
            for error in order_type_errors(connection, saved, &order_type)? {
                add_error(&mut errors, self.upsert_failure(row, &order_type, error));
            }
        }
        fail_if_any(&mut errors)?;
        if change != Change::Unchanged {
            upsert_order_type_unchecked(connection, &order_type)?;
        }
        let settings = self
            .settings
            .get(&order_type.program_requisition_settings_id);
        Ok(RowOutcome {
            fields: existing
                .map(|saved| {
                    field_changes(
                        COLUMNS,
                        cells(&saved, settings, references),
                        cells(&order_type, settings, references),
                    )
                })
                .unwrap_or_default(),
            record: self.record(&order_type),
            record_id: order_type.id,
            change,
        })
    }
}

impl ProgramRequisitionOrderTypeSheet {
    fn upsert_failure(
        &self,
        row: &Row,
        order_type: &ProgramRequisitionOrderTypeRow,
        error: UpsertOrderTypeError,
    ) -> RowError {
        match error {
            UpsertOrderTypeError::Protected => protected_error(row),
            UpsertOrderTypeError::NameRequired => row.error(NAME, "name is required"),
            // Unreachable here: `find_by_id_or_composite_key` turns a saved setting and name into
            // a match or a conflict.
            UpsertOrderTypeError::DuplicateName { other_id } => row.error(
                NAME,
                format!(
                    "{} already has an order type named {}: {other_id}",
                    self.settings_record(&order_type.program_requisition_settings_id),
                    order_type.name
                ),
            ),
            UpsertOrderTypeError::BelowZero(number) => {
                let column = match number {
                    OrderTypeNumber::ThresholdMos => THRESHOLD_MOS,
                    OrderTypeNumber::MaxMos => MAX_MOS,
                    OrderTypeNumber::MaxOrderPerPeriod => MAX_ORDER_PER_PERIOD,
                    OrderTypeNumber::MaxItemsInEmergencyOrder => MAX_ITEMS_IN_EMERGENCY_ORDER,
                };
                row.error(column, format!("{column} must be at least 0"))
            }
        }
    }

    /// The setting with the program and tag. Where legacy mSupply left more than one, a row with
    /// an order type's id keeps that order type's own, `saved_settings_id`; otherwise it's
    /// ambiguous. `Err` is the message.
    fn find_settings(
        &self,
        program_id: &str,
        tag_id: &str,
        saved_settings_id: Option<&str>,
    ) -> Result<String, String> {
        let found: Vec<&str> = self
            .settings
            .values()
            .filter(|settings| settings.program_id == program_id && settings.name_tag_id == tag_id)
            .map(|settings| settings.id.as_str())
            .collect();
        let program = self.references.programs.key_or_id(program_id);
        let tag = self.references.tags.key_or_id(tag_id);
        if let Some(saved) = saved_settings_id.filter(|saved| found.contains(saved)) {
            return Ok(saved.to_string());
        }
        match found.as_slice() {
            [] => Err(format!(
                "{program} has no settings for {tag}. Add them on the program_requisition_settings sheet"
            )),
            [only] => Ok(only.to_string()),
            _ => Err(format!(
                "{program} has more than one setting for {tag}, so the order type's setting is ambiguous. Give the id of one of its order types, or delete all but one setting on the program_requisition_settings sheet"
            )),
        }
    }

    /// `Malaria for District`.
    fn settings_record(&self, settings_id: &str) -> String {
        match self.settings.get(settings_id) {
            Some(settings) => self
                .references
                .record(&settings.program_id, &settings.name_tag_id),
            None => settings_id.to_string(),
        }
    }

    /// `Emergency in Malaria for District`.
    fn record(&self, order_type: &ProgramRequisitionOrderTypeRow) -> String {
        format!(
            "{} in {}",
            order_type.name,
            self.settings_record(&order_type.program_requisition_settings_id)
        )
    }
}

fn settings_by_id(
    connection: &StorageConnection,
) -> Result<HashMap<String, ProgramRequisitionSettingsRow>, RepositoryError> {
    Ok(ProgramRequisitionSettingsRowRepository::new(connection)
        .find_all()?
        .into_iter()
        .map(|settings| (settings.id.clone(), settings))
        .collect())
}

/// Each order type with its program setting: a program's, as a row finds them, but not the
/// placeholder program's.
fn exportable<'a>(
    connection: &StorageConnection,
    references: &References,
    settings: &'a HashMap<String, ProgramRequisitionSettingsRow>,
) -> Result<
    Vec<(
        ProgramRequisitionOrderTypeRow,
        &'a ProgramRequisitionSettingsRow,
    )>,
    RepositoryError,
> {
    Ok(ProgramRequisitionOrderTypeRowRepository::new(connection)
        .find_all()?
        .into_iter()
        .filter_map(|order_type| {
            // Always found: a foreign key ties an order type to its setting.
            let settings = settings.get(&order_type.program_requisition_settings_id)?;
            let shown = settings.program_id != MISSING_PROGRAM
                && references.programs.get(&settings.program_id).is_some();
            shown.then_some((order_type, settings))
        })
        .collect())
}

/// By program name or order type name.
fn matches(
    filter: &ExportFilter,
    references: &References,
    settings: &ProgramRequisitionSettingsRow,
    order_type: &ProgramRequisitionOrderTypeRow,
) -> bool {
    filter.matches(
        &[
            references.programs.key_or_id(&settings.program_id),
            &order_type.name,
        ],
        None,
    )
}

/// One per column, as the export writes them and the preview shows them.
fn cells(
    order_type: &ProgramRequisitionOrderTypeRow,
    settings: Option<&ProgramRequisitionSettingsRow>,
    references: &References,
) -> Vec<Value> {
    let program_id = settings.map(|settings| settings.program_id.clone());
    let tag_id = settings.map(|settings| settings.name_tag_id.clone());
    vec![
        order_type.id.clone().into(),
        program_id
            .as_ref()
            .and_then(|id| references.programs.get(id))
            .map(|program| program.name.clone())
            .into(),
        program_id.clone().into(),
        tag_id
            .as_ref()
            .and_then(|id| references.tags.get(id))
            .map(|tag| tag.name.clone())
            .into(),
        tag_id.into(),
        order_type.name.clone().into(),
        Value::Number(order_type.threshold_mos),
        Value::Number(order_type.max_mos),
        order_type.max_order_per_period.into(),
        order_type.is_emergency.into(),
        order_type.max_items_in_emergency_order.into(),
        Value::Empty,
    ]
}
