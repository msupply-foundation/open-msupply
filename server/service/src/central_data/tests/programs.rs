//! Programs on the master list sheet, and the sheets that set a program up: name tags, names with
//! tags, period schedules, periods, program settings and order types.
use super::super::ImportSummary;
use super::*;
use repository::{
    NameTagJoinRepository, NameTagJoinRow, NameTagRow, NameTagRowRepository, PeriodRow,
    PeriodRowRepository, PeriodScheduleRow, PeriodScheduleRowRepository,
    ProgramRequisitionOrderTypeRow, ProgramRequisitionOrderTypeRowRepository,
    ProgramRequisitionSettingsRow, ProgramRequisitionSettingsRowRepository, ProgramRow,
    ProgramRowRepository, VaccineCourseRow, VaccineCourseRowRepository,
};

/// A cell per value; `""` is blank.
fn row(values: &[&str]) -> Vec<Value> {
    values
        .iter()
        .map(|value| match *value {
            "" => Value::Empty,
            value => Value::Text(value.to_string()),
        })
        .collect()
}

fn sheet(name: &str, headers: &[&str], rows: &[&[&str]]) -> SheetData {
    sheet_data(name, headers, rows.iter().map(|cells| row(cells)).collect())
}

async fn import(
    service_provider: &ServiceProvider,
    dir: &TempDir,
    sheets: Vec<SheetData>,
) -> ImportSummary {
    let ctx = service_provider.basic_context().unwrap();
    let path = write_file(dir.path(), sheet::write(sheets).unwrap());
    CentralDataService
        .import(&ctx, &path, &no_sessions(), today())
        .unwrap()
}

/// The export's headings, then its rows, as an import reads them. Excel's true and false read
/// back as `true` and `false`.
fn export(
    service_provider: &ServiceProvider,
    table: CentralDataTable,
    contains: Option<&str>,
) -> Vec<Vec<String>> {
    let ctx = service_provider.basic_context().unwrap();
    let dir = TempDir::new().unwrap();
    let filter = ExportFilter {
        contains: contains.map(str::to_string),
        is_active: None,
    };
    let bytes = CentralDataService
        .export(&ctx, &[ExportTable { table, filter }])
        .unwrap();
    let path = write_file(dir.path(), bytes);
    let Ok(sheets) = sheet::read(&path, MAX_IMPORT_ROWS) else {
        panic!("an export reads back");
    };
    let mut rows = vec![sheets[0].headers.clone()];
    rows.extend(sheets[0].rows.iter().map(|row| row.cells.clone()));
    rows
}

/// An unedited export of `table` imports with no errors and no changes.
async fn assert_round_trip(service_provider: &ServiceProvider, table: CentralDataTable) {
    let ctx = service_provider.basic_context().unwrap();
    let dir = TempDir::new().unwrap();
    let all = ExportTable {
        table,
        filter: ExportFilter::default(),
    };
    let path = write_file(dir.path(), CentralDataService.export(&ctx, &[all]).unwrap());
    let summary = CentralDataService
        .import(&ctx, &path, &no_sessions(), today())
        .unwrap();
    assert_eq!(summary.errors, vec![]);
    assert_eq!(summary.changes, vec![]);
}

fn program(connection: &StorageConnection, id: &str) -> Option<ProgramRow> {
    ProgramRowRepository::new(connection)
        .find_many_by_id(&[id.to_string()])
        .unwrap()
        .pop()
}

fn program_named(connection: &StorageConnection, name: &str) -> Option<ProgramRow> {
    ProgramRowRepository::new(connection)
        .find_all_including_deleted()
        .unwrap()
        .into_iter()
        .find(|program| program.name == name)
}

fn context_name(connection: &StorageConnection, id: &str) -> Option<String> {
    ContextRowRepository::new(connection)
        .find_one_by_id(id)
        .unwrap()
        .map(|context| context.name)
}

fn is_deleted(connection: &StorageConnection, id: &str) -> bool {
    program(connection, id).unwrap().deleted_datetime.is_some()
}

fn date(y: i32, m: u32, d: u32) -> NaiveDate {
    NaiveDate::from_ymd_opt(y, m, d).unwrap()
}

fn settings(connection: &StorageConnection) -> Vec<ProgramRequisitionSettingsRow> {
    ProgramRequisitionSettingsRowRepository::new(connection)
        .find_all()
        .unwrap()
}

fn order_types(connection: &StorageConnection) -> Vec<ProgramRequisitionOrderTypeRow> {
    let mut order_types = ProgramRequisitionOrderTypeRowRepository::new(connection)
        .find_all()
        .unwrap();
    order_types.sort_by(|a, b| a.name.cmp(&b.name));
    order_types
}

fn joins(connection: &StorageConnection) -> Vec<(String, String)> {
    let mut joins: Vec<_> = NameTagJoinRepository::new(connection)
        .find_all()
        .unwrap()
        .into_iter()
        .map(|join| (join.name_tag_id, join.name_id))
        .collect();
    joins.sort();
    joins
}

fn normal() -> ProgramRequisitionOrderTypeRow {
    ProgramRequisitionOrderTypeRow {
        id: "normal".to_string(),
        program_requisition_settings_id: "malaria_district".to_string(),
        name: "Normal".to_string(),
        threshold_mos: 2.0,
        max_mos: 4.0,
        max_order_per_period: 1,
        is_emergency: false,
        max_items_in_emergency_order: 0,
    }
}

/// The Malaria program, with settings and a Normal order type for names tagged District, which
/// the clinic is, on the Monthly schedule with one period, January 2026; Essential medicines,
/// which isn't a program; a deleted name; and a patient.
async fn program_setup(name: &str) -> (StorageConnection, ServiceProvider, TempDir) {
    let (_, connection, connection_manager, _) = setup_all(name, MockDataInserts::none()).await;
    let master_lists = MasterListRowRepository::new(&connection);
    for (id, name) in [("malaria", "Malaria"), ("eml", "Essential medicines")] {
        master_lists
            .upsert_one(&MasterListRow {
                id: id.to_string(),
                name: name.to_string(),
                is_active: true,
                ..Default::default()
            })
            .unwrap();
    }
    ContextRowRepository::new(&connection)
        .upsert_one(&ContextRow {
            id: "malaria".to_string(),
            name: "Malaria".to_string(),
        })
        .unwrap();
    ProgramRowRepository::new(&connection)
        .upsert_one(&ProgramRow {
            id: "malaria".to_string(),
            master_list_id: Some("malaria".to_string()),
            name: "Malaria".to_string(),
            context_id: "malaria".to_string(),
            is_immunisation: false,
            elmis_code: Some("MAL".to_string()),
            deleted_datetime: None,
        })
        .unwrap();
    let names = NameRowRepository::new(&connection);
    for name in [
        NameRow {
            id: "clinic".to_string(),
            code: "CL1".to_string(),
            name: "Central clinic".to_string(),
            r#type: NameRowType::Facility,
            ..Default::default()
        },
        NameRow {
            id: "closed".to_string(),
            code: "CL2".to_string(),
            name: "Closed clinic".to_string(),
            r#type: NameRowType::Facility,
            deleted_datetime: date(2025, 1, 1).and_hms_opt(0, 0, 0),
            ..Default::default()
        },
        NameRow {
            id: "patient".to_string(),
            code: "P001".to_string(),
            name: "Moreau, Anna".to_string(),
            r#type: NameRowType::Patient,
            ..Default::default()
        },
    ] {
        names.upsert_one(&name).unwrap();
    }
    NameTagRowRepository::new(&connection)
        .upsert_one(&NameTagRow {
            id: "district".to_string(),
            name: "District".to_string(),
        })
        .unwrap();
    NameTagJoinRepository::new(&connection)
        .upsert_one(&NameTagJoinRow {
            id: "clinic_district".to_string(),
            name_tag_id: "district".to_string(),
            name_id: "clinic".to_string(),
        })
        .unwrap();
    PeriodScheduleRowRepository::new(&connection)
        .upsert_one(&PeriodScheduleRow {
            id: "monthly".to_string(),
            name: "Monthly".to_string(),
        })
        .unwrap();
    PeriodRowRepository::new(&connection)
        .upsert_one(&PeriodRow {
            id: "jan".to_string(),
            period_schedule_id: "monthly".to_string(),
            name: "Jan 2026".to_string(),
            start_date: date(2026, 1, 1),
            end_date: date(2026, 1, 31),
        })
        .unwrap();
    ProgramRequisitionSettingsRowRepository::new(&connection)
        .upsert_one(&ProgramRequisitionSettingsRow {
            id: "malaria_district".to_string(),
            name_tag_id: "district".to_string(),
            program_id: "malaria".to_string(),
            period_schedule_id: "monthly".to_string(),
        })
        .unwrap();
    ProgramRequisitionOrderTypeRowRepository::new(&connection)
        .upsert_one(&normal())
        .unwrap();
    (
        connection,
        ServiceProvider::new(connection_manager),
        TempDir::new().unwrap(),
    )
}

const LIST: &[&str] = &[
    "id",
    "name",
    "is_active",
    "is_default_price_list",
    "is_program",
    "is_immunisation",
    "elmis_code",
];

// covers: OMS-REG-CDIO-01.225

#[actix_rt::test]
async fn a_master_list_row_makes_a_program_and_renaming_it_renames_the_program() {
    let (connection, service_provider, dir) = program_setup("central_data_program_add").await;
    let summary = import(
        &service_provider,
        &dir,
        vec![sheet(
            "master_list",
            LIST,
            &[
                &["", "Immunisation", "TRUE", "FALSE", "TRUE", "TRUE", "EPI"],
                // Blank program cells keep the saved values.
                &["malaria", "Malaria control", "", "", "", "", "MAL"],
            ],
        )],
    )
    .await;
    assert_eq!(summary.errors, vec![]);
    assert_eq!(
        (summary.tables[0].inserted, summary.tables[0].updated),
        (1, 1)
    );

    let added = program_named(&connection, "Immunisation").unwrap();
    assert_eq!(added.master_list_id.as_deref(), Some(added.id.as_str()));
    assert_eq!(added.context_id, added.id);
    assert!(added.is_immunisation);
    assert_eq!(added.elmis_code.as_deref(), Some("EPI"));
    assert_eq!(added.deleted_datetime, None);
    assert_eq!(
        context_name(&connection, &added.id).as_deref(),
        Some("Immunisation")
    );
    let renamed = program(&connection, "malaria").unwrap();
    assert_eq!(
        (renamed.name.as_str(), renamed.elmis_code.as_deref()),
        ("Malaria control", Some("MAL"))
    );
    assert_eq!(
        context_name(&connection, "malaria").as_deref(),
        Some("Malaria control")
    );

    let exported = export(&service_provider, CentralDataTable::MasterList, None);
    let at = |column: &str| exported[0].iter().position(|c| c == column).unwrap();
    let program_cells = |name: &str| {
        let row = exported.iter().find(|row| row[at("name")] == name).unwrap();
        [
            row[at("is_program")].to_lowercase(),
            row[at("is_immunisation")].to_lowercase(),
            row[at("elmis_code")].clone(),
        ]
    };
    assert_eq!(program_cells("Malaria control"), ["true", "false", "MAL"]);
    assert_eq!(program_cells("Immunisation"), ["true", "true", "EPI"]);
    assert_eq!(program_cells("Essential medicines"), ["false", "false", ""]);
    assert_round_trip(&service_provider, CentralDataTable::MasterList).await;
}

// covers: OMS-REG-CDIO-01.226

#[actix_rt::test]
async fn deactivating_a_program_list_deletes_its_program_and_keeps_its_settings() {
    let (connection, service_provider, dir) =
        program_setup("central_data_program_deactivate").await;
    let set = |cells: &[&str]| sheet("master_list", &["id", "is_active", "is_program"], &[cells]);
    let course = VaccineCourseRow {
        id: "malaria_vaccine".to_string(),
        name: "Malaria vaccine".to_string(),
        program_id: "malaria".to_string(),
        ..Default::default()
    };
    let courses = VaccineCourseRowRepository::new(&connection);
    courses.upsert_one(&course).unwrap();
    let course_kept = || courses.find_one_by_id("malaria_vaccine").unwrap() == Some(course.clone());

    let summary = import(
        &service_provider,
        &dir,
        vec![set(&["malaria", "FALSE", ""])],
    )
    .await;
    assert_eq!(summary.errors, vec![]);
    assert_eq!(summary.tables[0].deleted, 1);
    // The preview says the list is a program, so the delete doesn't read as just a list's.
    assert_eq!(summary.changes[0].record, "Malaria (program)");
    assert!(is_deleted(&connection, "malaria"));
    // Stores no longer see its settings, but they're kept.
    assert_eq!(settings(&connection).len(), 1);
    assert_eq!(order_types(&connection), vec![normal()]);
    assert!(course_kept());
    // Still a program, so an unedited export round-trips and active again brings it back.
    assert_round_trip(&service_provider, CentralDataTable::MasterList).await;

    let summary = import(&service_provider, &dir, vec![set(&["malaria", "TRUE", ""])]).await;
    assert_eq!(summary.errors, vec![]);
    assert!(!is_deleted(&connection, "malaria"));

    // Not a program, then a program again.
    let summary = import(
        &service_provider,
        &dir,
        vec![set(&["malaria", "", "FALSE"])],
    )
    .await;
    assert_eq!(summary.errors, vec![]);
    assert_eq!(summary.tables[0].updated, 1);
    assert_eq!(summary.changes[0].record, "Malaria (program)");
    assert!(is_deleted(&connection, "malaria"));
    assert_eq!(settings(&connection).len(), 1);
    assert!(course_kept());
    assert_round_trip(&service_provider, CentralDataTable::MasterList).await;

    // Made inactive, then active, it stays not a program.
    let is_program_cell = || {
        let exported = export(&service_provider, CentralDataTable::MasterList, None);
        let at = |column: &str| exported[0].iter().position(|c| c == column).unwrap();
        let malaria = exported
            .iter()
            .find(|row| row[at("id")] == "malaria")
            .unwrap();
        malaria[at("is_program")].to_lowercase()
    };
    for is_active in ["FALSE", "TRUE"] {
        let summary = import(
            &service_provider,
            &dir,
            vec![set(&["malaria", is_active, ""])],
        )
        .await;
        assert_eq!(summary.errors, vec![]);
        assert_eq!(is_program_cell(), "false");
        assert!(is_deleted(&connection, "malaria"));
    }

    let summary = import(&service_provider, &dir, vec![set(&["malaria", "", "TRUE"])]).await;
    assert_eq!(summary.errors, vec![]);
    let restored = program(&connection, "malaria").unwrap();
    assert_eq!(restored.deleted_datetime, None);
    // Its cells were cleared while it wasn't a program.
    assert_eq!(restored.elmis_code, None);
    assert!(course_kept());

    // Made inactive first, then not a program while inactive: still plain once active again.
    for cells in [
        ["malaria", "FALSE", ""],
        ["malaria", "", "FALSE"],
        ["malaria", "TRUE", ""],
    ] {
        let summary = import(&service_provider, &dir, vec![set(&cells)]).await;
        assert_eq!(summary.errors, vec![]);
    }
    assert_eq!(is_program_cell(), "false");
    assert!(is_deleted(&connection, "malaria"));
}

// covers: OMS-REG-CDIO-01.226, .227

#[actix_rt::test]
async fn whether_a_list_is_a_program_changes_whether_or_not_its_active() {
    let (connection, service_provider, dir) = program_setup("central_data_program_columns").await;
    MasterListRowRepository::new(&connection)
        .upsert_one(&MasterListRow {
            id: "old".to_string(),
            name: "Old list".to_string(),
            is_active: false,
            ..Default::default()
        })
        .unwrap();
    let headers = &[
        "id",
        "is_active",
        "is_program",
        "is_immunisation",
        "elmis_code",
    ];
    let rows: &[&[&str]] = &[
        // Not a program and deleted in one row: a plain master list, deleted.
        &["malaria", "FALSE", "FALSE", "", ""],
        // A deleted list made a program: its program is deleted with it.
        &["old", "", "TRUE", "", ""],
    ];
    let summary = import(
        &service_provider,
        &dir,
        vec![sheet(
            "master_list",
            headers,
            &[rows, &[&["eml", "", "", "TRUE", "EML"]]].concat(),
        )],
    )
    .await;
    assert_eq!(
        row_errors(&summary),
        vec![
            (
                4,
                Some("is_immunisation"),
                "Essential medicines isn't a program, so it can't be an immunisation program"
            ),
            (
                4,
                Some("elmis_code"),
                "Essential medicines isn't a program, so it can't have an eLMIS code"
            ),
        ]
    );

    let summary = import(
        &service_provider,
        &dir,
        vec![sheet("master_list", headers, rows)],
    )
    .await;
    assert_eq!(summary.errors, vec![]);
    assert!(is_deleted(&connection, "malaria"));
    assert!(is_deleted(&connection, "old"));
    let exported = export(&service_provider, CentralDataTable::MasterList, None);
    let at = |column: &str| exported[0].iter().position(|c| c == column).unwrap();
    let is_program = |id: &str| {
        let row = exported.iter().find(|row| row[at("id")] == id).unwrap();
        row[at("is_program")].to_lowercase()
    };
    assert_eq!(
        (is_program("malaria"), is_program("old")),
        ("false".into(), "true".into())
    );
    assert_round_trip(&service_provider, CentralDataTable::MasterList).await;

    // Active again: Malaria stays a plain master list, and the old list's program comes back.
    let summary = import(
        &service_provider,
        &dir,
        vec![sheet(
            "master_list",
            &["id", "is_active"],
            &[&["malaria", "TRUE"], &["old", "TRUE"]],
        )],
    )
    .await;
    assert_eq!(summary.errors, vec![]);
    assert!(is_deleted(&connection, "malaria"));
    assert!(!is_deleted(&connection, "old"));
}

// covers: OMS-REG-CDIO-01.226

#[actix_rt::test]
async fn a_list_legacy_msupply_made_not_a_program_stays_plain_once_import_deactivates_it() {
    let (connection, service_provider, dir) =
        program_setup("central_data_program_unprogrammed_by_sync").await;
    // As sync from legacy mSupply leaves a list made not a program: deleted, still linked.
    ProgramRowRepository::new(&connection)
        .mark_deleted("malaria")
        .unwrap();
    let is_program = || {
        let exported = export(&service_provider, CentralDataTable::MasterList, None);
        let at = |column: &str| exported[0].iter().position(|c| c == column).unwrap();
        let row = exported
            .iter()
            .find(|row| row[at("id")] == "malaria")
            .unwrap();
        row[at("is_program")].to_lowercase()
    };
    assert_eq!(is_program(), "false");
    assert_eq!(
        program(&connection, "malaria").unwrap().master_list_id,
        Some("malaria".to_string())
    );

    for is_active in ["FALSE", "TRUE"] {
        let summary = import(
            &service_provider,
            &dir,
            vec![sheet(
                "master_list",
                &["id", "is_active"],
                &[&["malaria", is_active]],
            )],
        )
        .await;
        assert_eq!(summary.errors, vec![]);
        assert_eq!(is_program(), "false");
        // Unlinked by the first row, so the inactive list can't be read as a program.
        assert_eq!(
            program(&connection, "malaria").unwrap().master_list_id,
            None
        );
    }
    assert!(is_deleted(&connection, "malaria"));
}

// covers: OMS-REG-CDIO-01.228, .229

#[actix_rt::test]
async fn name_tag_rows_find_by_name_in_any_case_and_rename_by_id() {
    let (connection, service_provider, dir) = program_setup("central_data_name_tag").await;
    NameTagRowRepository::new(&connection)
        .upsert_one(&NameTagRow {
            id: "province".to_string(),
            name: "province".to_string(),
        })
        .unwrap();
    assert_eq!(
        export(&service_provider, CentralDataTable::NameTag, None),
        vec![
            vec!["id", "name", "delete"],
            vec!["district", "District", ""],
            vec!["province", "province", ""],
        ]
    );
    assert_eq!(
        export(&service_provider, CentralDataTable::NameTag, Some("PROV")).len(),
        2
    );
    assert_round_trip(&service_provider, CentralDataTable::NameTag).await;

    let summary = import(
        &service_provider,
        &dir,
        vec![sheet(
            "name_tag",
            &["id", "name"],
            &[
                // Found by name: the saved name keeps its letter case.
                &["", "DISTRICT"],
                &["province", "Province"],
                &["", "Region"],
                &["", "region"],
            ],
        )],
    )
    .await;
    assert_eq!(summary.errors, vec![]);
    assert_eq!(
        (
            summary.tables[0].inserted,
            summary.tables[0].updated,
            summary.tables[0].unchanged
        ),
        (1, 1, 2)
    );
    let tags = NameTagRowRepository::new(&connection).find_all().unwrap();
    let mut names: Vec<_> = tags.iter().map(|tag| tag.name.as_str()).collect();
    names.sort();
    assert_eq!(names, vec!["District", "Province", "Region"]);

    let summary = import(
        &service_provider,
        &dir,
        vec![sheet(
            "name_tag",
            &["id", "name"],
            &[&["province", "district"]],
        )],
    )
    .await;
    assert_eq!(
        row_errors(&summary),
        vec![(
            2,
            Some("name"),
            "Name tag district is already named district. Give this name tag another name"
        )]
    );
}

// covers: OMS-REG-CDIO-01.230

#[actix_rt::test]
async fn deleting_a_name_tag_takes_it_off_its_names_unless_a_programs_settings_use_it() {
    let (connection, service_provider, dir) = program_setup("central_data_name_tag_delete").await;
    let delete = |name: &str| sheet("name_tag", &["name", "delete"], &[&[name, "DELETE"]]);
    let summary = import(&service_provider, &dir, vec![delete("District")]).await;
    assert_eq!(
        row_errors(&summary),
        vec![(
            2,
            Some("delete"),
            "Malaria's settings use District, so it can't be deleted. Delete the program_requisition_settings row first, in an earlier import"
        )]
    );

    // A list made not a program keeps settings no sheet finds, so they go with the tag.
    let summary = import(
        &service_provider,
        &dir,
        vec![
            sheet(
                "master_list",
                &["id", "is_program"],
                &[&["malaria", "FALSE"]],
            ),
            delete("district"),
        ],
    )
    .await;
    assert_eq!(summary.errors, vec![]);
    let deleted: Vec<_> = summary
        .tables
        .iter()
        .map(|table| (table.table, table.deleted))
        .collect();
    assert_eq!(
        deleted,
        vec![
            (CentralDataTable::MasterList, 0),
            (CentralDataTable::NameTag, 1)
        ]
    );
    assert_eq!(
        NameTagRowRepository::new(&connection).find_all().unwrap(),
        vec![]
    );
    assert_eq!(joins(&connection), vec![]);
    assert_eq!(settings(&connection), vec![]);
    assert_eq!(order_types(&connection), vec![]);
}

const JOIN: &[&str] = &[
    "id",
    "name_tag_name",
    "name_tag_id",
    "name_code",
    "name_type",
    "name_id",
    "delete",
];

// covers: OMS-REG-CDIO-01.229, .232, .236

#[actix_rt::test]
async fn a_name_added_earlier_in_the_file_is_taken_and_a_tag_needs_a_name() {
    let (_connection, service_provider, dir) =
        program_setup("central_data_names_taken_in_file").await;
    let summary = import(
        &service_provider,
        &dir,
        vec![
            sheet(
                "name_tag",
                &["id", "name"],
                &[&["ward", "Ward"], &["ward_2", "WARD"]],
            ),
            sheet(
                "name_tag_join",
                &["name_tag_name", "name_code"],
                &[&["District", ""]],
            ),
            sheet(
                "period_schedule",
                &["id", "name"],
                &[&["weekly", "Weekly"], &["weekly_2", "Weekly"]],
            ),
        ],
    )
    .await;
    assert_eq!(
        row_errors(&summary),
        vec![
            (
                3,
                Some("name"),
                "Name tag ward is already named WARD. Give this name tag another name"
            ),
            (
                2,
                Some("name_code"),
                "name_code is required for a new name with a tag"
            ),
            (
                3,
                Some("name"),
                "Period schedule weekly is already named Weekly. Give this period schedule another name"
            ),
        ]
    );
}

// covers: OMS-REG-CDIO-01.231, .232

#[actix_rt::test]
async fn names_with_tags_export_and_import_by_tag_and_name() {
    let (connection, service_provider, dir) = program_setup("central_data_name_tag_join").await;
    for (id, name_id) in [
        ("patient_district", "patient"),
        ("closed_district", "closed"),
    ] {
        NameTagJoinRepository::new(&connection)
            .upsert_one(&NameTagJoinRow {
                id: id.to_string(),
                name_tag_id: "district".to_string(),
                name_id: name_id.to_string(),
            })
            .unwrap();
    }
    // A patient's is left out; a deleted name's is kept.
    assert_eq!(
        export(&service_provider, CentralDataTable::NameTagJoin, None),
        vec![
            [JOIN, &["name_name"]].concat(),
            vec![
                "clinic_district",
                "District",
                "district",
                "CL1",
                "FACILITY",
                "clinic",
                "",
                "Central clinic"
            ],
            vec![
                "closed_district",
                "District",
                "district",
                "CL2",
                "FACILITY",
                "closed",
                "",
                "Closed clinic"
            ],
        ]
    );
    assert_eq!(
        export(
            &service_provider,
            CentralDataTable::NameTagJoin,
            Some("cl2")
        )
        .len(),
        2
    );
    assert_round_trip(&service_provider, CentralDataTable::NameTagJoin).await;

    let summary = import(
        &service_provider,
        &dir,
        vec![
            sheet("name_tag", &["name"], &[&["Region"]]),
            sheet(
                "name_tag_join",
                &["name_tag_name", "name_code", "delete"],
                &[
                    // A tag the file adds.
                    &["Region", "CL1", ""],
                    // Saved: left as it is.
                    &["district", "CL1", ""],
                    &["District", "CL2", "DELETE"],
                    &["", "CL1", ""],
                ],
            ),
        ],
    )
    .await;
    assert_eq!(
        row_errors(&summary),
        vec![(
            5,
            Some("name_tag_name"),
            "name_tag_name is required for a new name with a tag"
        )]
    );
    let summary = import(
        &service_provider,
        &dir,
        vec![
            sheet("name_tag", &["name"], &[&["Region"]]),
            sheet(
                "name_tag_join",
                &["name_tag_name", "name_code", "delete"],
                &[
                    &["Region", "CL1", ""],
                    &["district", "CL1", ""],
                    &["District", "CL2", "DELETE"],
                ],
            ),
        ],
    )
    .await;
    assert_eq!(summary.errors, vec![]);
    let changes = &summary.tables[1];
    assert_eq!(
        (changes.inserted, changes.unchanged, changes.deleted),
        (1, 1, 1)
    );
    assert_eq!(
        summary.changes[1].record,
        "Central clinic (CL1) with Region"
    );
    let region = NameTagRowRepository::new(&connection)
        .find_by_trimmed_name_any_case("Region")
        .unwrap()
        .remove(0);
    let mut expected = vec![
        ("district".to_string(), "clinic".to_string()),
        ("district".to_string(), "patient".to_string()),
        (region.id, "clinic".to_string()),
    ];
    expected.sort();
    assert_eq!(joins(&connection), expected);
}

// covers: OMS-REG-CDIO-01.233, .234, .235

#[actix_rt::test]
async fn a_name_with_a_tag_must_be_a_live_name_and_keep_its_key() {
    let (_connection, service_provider, dir) =
        program_setup("central_data_name_tag_join_errors").await;
    let summary = import(
        &service_provider,
        &dir,
        vec![
            sheet(
                "name",
                &[
                    "code",
                    "type",
                    "name",
                    "is_customer",
                    "is_supplier",
                    "is_manufacturer",
                    "is_donor",
                    "on_hold",
                ],
                &[&[
                    "CL3",
                    "FACILITY",
                    "New clinic",
                    "TRUE",
                    "FALSE",
                    "FALSE",
                    "FALSE",
                    "FALSE",
                ]],
            ),
            sheet(
                "name_tag_join",
                &JOIN[..6],
                &[
                    &["clinic_district", "District", "", "CL2", "", ""],
                    &["new_id", "District", "", "CL1", "", ""],
                    &["", "District", "", "CL2", "", ""],
                    &["", "District", "", "", "", "patient"],
                    // A name the file adds.
                    &["", "District", "", "CL3", "", ""],
                ],
            ),
        ],
    )
    .await;
    assert_eq!(
        row_errors(&summary),
        vec![
            (
                2,
                Some("name_code"),
                "name_code and id conflict: Central clinic (CL1) with District has name_code CL1 and id clinic_district, but this row has name_code CL2 and id clinic_district"
            ),
            (
                3,
                Some("id"),
                "Central clinic (CL1) with District already exists (id clinic_district)"
            ),
            (
                4,
                Some("name_code"),
                "Closed clinic (CL2) is deleted, so it can't be given a tag"
            ),
            (
                5,
                Some("name_id"),
                "Moreau, Anna (P001) is a patient, so import doesn't change which tags are given to a patient"
            ),
        ]
    );
}

// covers: OMS-REG-CDIO-01.236, .237, .238

#[actix_rt::test]
async fn schedules_and_periods_export_and_import() {
    let (connection, service_provider, dir) = program_setup("central_data_periods").await;
    assert_eq!(
        export(&service_provider, CentralDataTable::Period, None),
        vec![
            vec![
                "id",
                "period_schedule_name",
                "period_schedule_id",
                "name",
                "start_date",
                "end_date"
            ],
            vec![
                "jan",
                "Monthly",
                "monthly",
                "Jan 2026",
                "2026-01-01",
                "2026-01-31"
            ],
        ]
    );
    assert_eq!(
        export(&service_provider, CentralDataTable::Period, Some("monthly")).len(),
        2
    );
    assert_round_trip(&service_provider, CentralDataTable::PeriodSchedule).await;
    assert_round_trip(&service_provider, CentralDataTable::Period).await;

    let schedules = || {
        sheet(
            "period_schedule",
            &["id", "name"],
            &[&["monthly", "Monthly orders"], &["", "Quarterly"]],
        )
    };
    let headers = &[
        "id",
        "period_schedule_name",
        "name",
        "start_date",
        "end_date",
    ];
    let q1 = ["", "Quarterly", "Q1 2026", "2026-01-01", "2026-03-31"];
    let jan = ["", "Monthly orders", "Jan 2026", "", "2026-01-30"];
    let summary = import(
        &service_provider,
        &dir,
        vec![
            schedules(),
            sheet(
                "period",
                headers,
                &[
                    &q1,
                    &jan,
                    &["", "Monthly orders", "Feb 2026", "", ""],
                    &["jan", "Monthly orders", "January", "", ""],
                ],
            ),
        ],
    )
    .await;
    assert_eq!(
        row_errors(&summary),
        vec![
            (
                4,
                Some("start_date"),
                "start_date is required for a new period"
            ),
            (4, Some("end_date"), "end_date is required for a new period"),
            (
                5,
                Some("name"),
                "name and id conflict: Jan 2026 in Monthly orders has name Jan 2026 and id jan, but this row has name January and id jan"
            ),
        ]
    );

    let summary = import(
        &service_provider,
        &dir,
        vec![schedules(), sheet("period", headers, &[&q1, &jan])],
    )
    .await;
    assert_eq!(summary.errors, vec![]);
    assert_eq!(
        (summary.tables[1].inserted, summary.tables[1].updated),
        (1, 1)
    );
    assert_eq!(
        summary.changes[3].fields,
        vec![FieldChange {
            column: "end_date",
            from: "2026-01-31".to_string(),
            to: "2026-01-30".to_string(),
        }]
    );
    let schedule = PeriodScheduleRowRepository::new(&connection)
        .find_one_by_id("monthly")
        .unwrap()
        .unwrap();
    assert_eq!(schedule.name, "Monthly orders");
    let mut periods = PeriodRowRepository::new(&connection).find_all().unwrap();
    periods.sort_by(|a, b| a.name.cmp(&b.name));
    assert_eq!(
        periods
            .iter()
            .map(|period| (period.name.as_str(), period.start_date, period.end_date))
            .collect::<Vec<_>>(),
        vec![
            ("Jan 2026", date(2026, 1, 1), date(2026, 1, 30)),
            ("Q1 2026", date(2026, 1, 1), date(2026, 3, 31)),
        ]
    );

    let summary = import(
        &service_provider,
        &dir,
        vec![sheet(
            "period_schedule",
            &["id", "name"],
            &[&["", "Monthly orders"], &["other", "Quarterly"]],
        )],
    )
    .await;
    assert_eq!(
        row_errors(&summary)
            .into_iter()
            .map(|(row, column, _)| (row, column))
            .collect::<Vec<_>>(),
        // The first row finds its schedule by name; the second names another.
        vec![(3, Some("name"))]
    );
}

// covers: OMS-REG-CDIO-01.239

#[actix_rt::test]
async fn periods_of_a_schedule_are_in_order_and_dont_overlap() {
    let (connection, service_provider, dir) = program_setup("central_data_period_dates").await;
    let summary = import(
        &service_provider,
        &dir,
        vec![sheet(
            "period",
            &["period_schedule_name", "name", "start_date", "end_date"],
            &[
                &["Monthly", "Backwards", "2026-03-31", "2026-03-01"],
                &["Monthly", "Late Jan", "2026-01-31", "2026-02-15"],
                // A whole number is no date.
                &["Monthly", "Soon", "20260201", "2026-02-15"],
                &["Monthly", "Feb 2026", "2026-02-01", "2026-02-28"],
                &["Monthly", "Mid Feb", "2026-02-15", "2026-03-15"],
            ],
        )],
    )
    .await;
    assert_eq!(
        row_errors(&summary),
        vec![
            (
                2,
                Some("end_date"),
                "end_date 2026-03-01 is before start_date 2026-03-31"
            ),
            (
                3,
                Some("start_date"),
                "Late Jan in Monthly overlaps Jan 2026, from 2026-01-01 to 2026-01-31. Periods of a schedule can't overlap"
            ),
            (
                4,
                Some("start_date"),
                "\"20260201\" must be a date, as YYYY-MM-DD"
            ),
            (
                6,
                Some("start_date"),
                "Mid Feb in Monthly overlaps Feb 2026, from 2026-02-01 to 2026-02-28. Periods of a schedule can't overlap"
            ),
        ]
    );

    // A saved period that overlaps stays editable while its dates stay as they are.
    PeriodRowRepository::new(&connection)
        .upsert_one(&PeriodRow {
            id: "overlap".to_string(),
            period_schedule_id: "monthly".to_string(),
            name: "Overlap".to_string(),
            start_date: date(2026, 1, 15),
            end_date: date(2026, 2, 15),
        })
        .unwrap();
    assert_round_trip(&service_provider, CentralDataTable::Period).await;
}

const SETTINGS: &[&str] = &[
    "id",
    "program_name",
    "program_id",
    "name_tag_name",
    "name_tag_id",
    "period_schedule_name",
    "period_schedule_id",
    "delete",
];

const ORDER_TYPE: &[&str] = &[
    "id",
    "program_name",
    "program_id",
    "name_tag_name",
    "name_tag_id",
    "name",
    "threshold_mos",
    "max_mos",
    "max_order_per_period",
    "is_emergency",
    "max_items_in_emergency_order",
    "delete",
];

// covers: OMS-REG-CDIO-01.240, .244

#[actix_rt::test]
async fn program_settings_and_order_types_export_and_import_unchanged() {
    let (connection, service_provider, _) =
        program_setup("central_data_program_settings_export").await;
    assert_eq!(
        export(
            &service_provider,
            CentralDataTable::ProgramRequisitionSettings,
            None
        ),
        vec![
            SETTINGS.to_vec(),
            vec![
                "malaria_district",
                "Malaria",
                "malaria",
                "District",
                "district",
                "Monthly",
                "monthly",
                ""
            ],
        ]
    );
    assert_eq!(
        export(
            &service_provider,
            CentralDataTable::ProgramRequisitionOrderType,
            None
        ),
        vec![
            ORDER_TYPE.to_vec(),
            vec![
                "normal", "Malaria", "malaria", "District", "district", "Normal", "2", "4", "1",
                "false", "0", ""
            ],
        ]
    );
    for (contains, rows) in [(Some("distr"), 2), (Some("other"), 1)] {
        assert_eq!(
            export(
                &service_provider,
                CentralDataTable::ProgramRequisitionSettings,
                contains
            )
            .len(),
            rows
        );
    }
    assert_eq!(
        export(
            &service_provider,
            CentralDataTable::ProgramRequisitionOrderType,
            Some("norm")
        )
        .len(),
        2
    );
    // An inactive list's program is deleted, but still a program: its settings are exported.
    MasterListRowRepository::new(&connection)
        .upsert_one(&MasterListRow {
            id: "malaria".to_string(),
            name: "Malaria".to_string(),
            is_active: false,
            ..Default::default()
        })
        .unwrap();
    ProgramRowRepository::new(&connection)
        .mark_deleted("malaria")
        .unwrap();
    assert_eq!(
        export(
            &service_provider,
            CentralDataTable::ProgramRequisitionSettings,
            None
        )
        .len(),
        2
    );
    assert_round_trip(
        &service_provider,
        CentralDataTable::ProgramRequisitionSettings,
    )
    .await;
    assert_round_trip(
        &service_provider,
        CentralDataTable::ProgramRequisitionOrderType,
    )
    .await;
}

// covers: OMS-REG-CDIO-01.231, .236, .237, .240, .244

#[actix_rt::test]
async fn program_sheets_export_in_order_and_search_their_names() {
    let (connection, service_provider, _) = program_setup("central_data_program_order").await;
    // A second record for each sheet, each sorting before Malaria's or District's.
    MasterListRowRepository::new(&connection)
        .upsert_one(&MasterListRow {
            id: "hiv".to_string(),
            name: "HIV".to_string(),
            is_active: true,
            ..Default::default()
        })
        .unwrap();
    ContextRowRepository::new(&connection)
        .upsert_one(&ContextRow {
            id: "hiv".to_string(),
            name: "HIV".to_string(),
        })
        .unwrap();
    ProgramRowRepository::new(&connection)
        .upsert_one(&ProgramRow {
            id: "hiv".to_string(),
            master_list_id: Some("hiv".to_string()),
            name: "HIV".to_string(),
            context_id: "hiv".to_string(),
            is_immunisation: false,
            elmis_code: None,
            deleted_datetime: None,
        })
        .unwrap();
    NameTagRowRepository::new(&connection)
        .upsert_one(&NameTagRow {
            id: "area".to_string(),
            name: "area".to_string(),
        })
        .unwrap();
    NameTagJoinRepository::new(&connection)
        .upsert_one(&NameTagJoinRow {
            id: "clinic_area".to_string(),
            name_tag_id: "area".to_string(),
            name_id: "clinic".to_string(),
        })
        .unwrap();
    PeriodScheduleRowRepository::new(&connection)
        .upsert_one(&PeriodScheduleRow {
            id: "annual".to_string(),
            name: "Annual".to_string(),
        })
        .unwrap();
    for (id, schedule, name, start, end) in [
        (
            "year",
            "annual",
            "Year 2026",
            date(2026, 1, 1),
            date(2026, 12, 31),
        ),
        (
            "dec",
            "monthly",
            "Dec 2025",
            date(2025, 12, 1),
            date(2025, 12, 31),
        ),
    ] {
        PeriodRowRepository::new(&connection)
            .upsert_one(&PeriodRow {
                id: id.to_string(),
                period_schedule_id: schedule.to_string(),
                name: name.to_string(),
                start_date: start,
                end_date: end,
            })
            .unwrap();
    }
    ProgramRequisitionSettingsRowRepository::new(&connection)
        .upsert_one(&ProgramRequisitionSettingsRow {
            id: "hiv_district".to_string(),
            name_tag_id: "district".to_string(),
            program_id: "hiv".to_string(),
            period_schedule_id: "monthly".to_string(),
        })
        .unwrap();
    for (id, settings_id, name) in [
        ("hiv_emergency", "hiv_district", "Emergency"),
        ("another", "malaria_district", "Another"),
    ] {
        ProgramRequisitionOrderTypeRowRepository::new(&connection)
            .upsert_one(&ProgramRequisitionOrderTypeRow {
                id: id.to_string(),
                program_requisition_settings_id: settings_id.to_string(),
                name: name.to_string(),
                ..normal()
            })
            .unwrap();
    }

    let ids = |table, contains| {
        export(&service_provider, table, contains)
            .into_iter()
            .skip(1)
            .map(|row| row[0].clone())
            .collect::<Vec<_>>()
    };
    // Tag names in any letter case.
    assert_eq!(
        ids(CentralDataTable::NameTagJoin, None),
        ["clinic_area", "clinic_district"]
    );
    assert_eq!(
        ids(CentralDataTable::NameTagJoin, Some("AREA")),
        ["clinic_area"]
    );
    assert_eq!(
        ids(CentralDataTable::PeriodSchedule, None),
        ["annual", "monthly"]
    );
    // By schedule name, then start date.
    assert_eq!(ids(CentralDataTable::Period, None), ["year", "dec", "jan"]);
    assert_eq!(ids(CentralDataTable::Period, Some("dec")), ["dec"]);
    assert_eq!(
        ids(CentralDataTable::ProgramRequisitionSettings, None),
        ["hiv_district", "malaria_district"]
    );
    assert_eq!(
        ids(CentralDataTable::ProgramRequisitionSettings, Some("hiv")),
        ["hiv_district"]
    );
    // By program name, tag name, then name.
    assert_eq!(
        ids(CentralDataTable::ProgramRequisitionOrderType, None),
        ["hiv_emergency", "another", "normal"]
    );
    assert_eq!(
        ids(CentralDataTable::ProgramRequisitionOrderType, Some("hiv")),
        ["hiv_emergency"]
    );
}

// covers: OMS-REG-CDIO-01.241, .243, .245, .247

#[actix_rt::test]
async fn a_file_sets_up_a_program_from_its_master_list_to_its_order_types() {
    let (connection, service_provider, dir) =
        program_setup("central_data_program_settings_add").await;
    let summary = import(
        &service_provider,
        &dir,
        vec![
            sheet(
                "master_list",
                LIST,
                &[&["", "HIV", "TRUE", "FALSE", "TRUE", "", ""]],
            ),
            sheet("name_tag", &["name"], &[&["Hospital"]]),
            sheet("period_schedule", &["name"], &[&["Quarterly"]]),
            sheet(
                "program_requisition_settings",
                SETTINGS,
                &[
                    &["", "HIV", "", "Hospital", "", "Quarterly", "", ""],
                    // Saved: a new schedule is an update.
                    &["", "Malaria", "", "District", "", "Quarterly", "", ""],
                ],
            ),
            sheet(
                "program_requisition_order_type",
                &ORDER_TYPE[..11],
                &[
                    &[
                        "",
                        "HIV",
                        "",
                        "Hospital",
                        "",
                        "Emergency",
                        "1",
                        "3",
                        "2",
                        "TRUE",
                        // Blank: 0, as legacy mSupply sync makes it.
                        "",
                    ],
                    &[
                        "", "Malaria", "", "District", "", "NORMAL", "", "6", "", "", "",
                    ],
                ],
            ),
        ],
    )
    .await;
    assert_eq!(summary.errors, vec![]);
    let counts: Vec<_> = summary
        .tables
        .iter()
        .map(|table| (table.inserted, table.updated))
        .collect();
    assert_eq!(counts, vec![(1, 0), (1, 0), (1, 0), (1, 1), (1, 1)]);
    let records: Vec<_> = summary
        .changes
        .iter()
        .skip(3)
        .map(|change| change.record.as_str())
        .collect();
    assert_eq!(
        records,
        vec![
            "HIV for Hospital",
            "Malaria for District",
            "Emergency in HIV for Hospital",
            "Normal in Malaria for District",
        ]
    );

    let hiv = program_named(&connection, "HIV").unwrap();
    let hiv_settings = settings(&connection)
        .into_iter()
        .find(|settings| settings.program_id == hiv.id)
        .unwrap();
    let emergency = order_types(&connection).remove(0);
    assert_eq!(
        emergency,
        ProgramRequisitionOrderTypeRow {
            id: emergency.id.clone(),
            program_requisition_settings_id: hiv_settings.id,
            name: "Emergency".to_string(),
            threshold_mos: 1.0,
            max_mos: 3.0,
            max_order_per_period: 2,
            is_emergency: true,
            max_items_in_emergency_order: 0,
        }
    );
    assert_eq!(
        order_types(&connection)[1],
        ProgramRequisitionOrderTypeRow {
            max_mos: 6.0,
            ..normal()
        }
    );

    // A `DELETE` row takes the setting's order types with it.
    let summary = import(
        &service_provider,
        &dir,
        vec![sheet(
            "program_requisition_settings",
            &["program_name", "name_tag_name", "delete"],
            &[&["Malaria", "District", "DELETE"]],
        )],
    )
    .await;
    assert_eq!(summary.errors, vec![]);
    assert_eq!(summary.tables[0].deleted, 1);
    assert_eq!(settings(&connection).len(), 1);
    assert_eq!(order_types(&connection).len(), 1);

    let summary = import(
        &service_provider,
        &dir,
        vec![sheet(
            "program_requisition_order_type",
            &["program_name", "name_tag_name", "name", "delete"],
            // Found by name in any letter case, so the delete check is too.
            &[&["HIV", "Hospital", "EMERGENCY", "DELETE"]],
        )],
    )
    .await;
    assert_eq!(summary.errors, vec![]);
    assert_eq!(order_types(&connection), vec![]);
}

// covers: OMS-REG-CDIO-01.242, .246

#[actix_rt::test]
async fn program_settings_and_order_types_refuse_what_isnt_a_program_or_setting() {
    let (_connection, service_provider, dir) =
        program_setup("central_data_program_settings_errors").await;
    let summary = import(
        &service_provider,
        &dir,
        vec![
            sheet(
                "program_requisition_settings",
                &SETTINGS[..7],
                &[
                    &["", "Essential medicines", "", "District", "", "Monthly", ""],
                    &["", MISSING_PROGRAM, "", "District", "", "Monthly", ""],
                    // A tag that doesn't exist: not found, before its key is checked.
                    &["malaria_district", "Malaria", "", "Hospital", "", "", ""],
                    &["", "", "", "District", "", "Monthly", ""],
                ],
            ),
            sheet(
                "program_requisition_order_type",
                &ORDER_TYPE[..11],
                &[
                    &[
                        "",
                        "Essential medicines",
                        "",
                        "District",
                        "",
                        "Normal",
                        "1",
                        "2",
                        "1",
                        "FALSE",
                        "",
                    ],
                    &[
                        "", "Malaria", "", "district", "", "Big", "-1", "2", "-1", "TRUE", "-3",
                    ],
                    &[
                        "normal", "Malaria", "", "District", "", "Usual", "", "", "", "", "",
                    ],
                ],
            ),
        ],
    )
    .await;
    assert_eq!(
        row_errors(&summary),
        vec![
            (
                2,
                Some("program_name"),
                "program_name \"Essential medicines\" not found"
            ),
            (
                3,
                Some("program_name"),
                "missing_program is protected, as the server needs it, so import can't change its settings"
            ),
            (
                4,
                Some("name_tag_name"),
                "name_tag_name \"Hospital\" not found"
            ),
            (
                5,
                Some("program_name"),
                "program_name is required for a new program setting"
            ),
            (
                2,
                Some("program_name"),
                "program_name \"Essential medicines\" not found"
            ),
            (3, Some("threshold_mos"), "threshold_mos must be at least 0"),
            (
                3,
                Some("max_order_per_period"),
                "max_order_per_period must be at least 0"
            ),
            (
                3,
                Some("max_items_in_emergency_order"),
                "max_items_in_emergency_order must be at least 0"
            ),
            (
                4,
                Some("name"),
                "name and id conflict: Normal in Malaria for District has name Normal and id normal, but this row has name Usual and id normal"
            ),
        ]
    );

    let summary = import(
        &service_provider,
        &dir,
        vec![
            sheet("name_tag", &["name"], &[&["Hospital"]]),
            sheet(
                "program_requisition_order_type",
                &ORDER_TYPE[..11],
                &[&[
                    "", "Malaria", "", "Hospital", "", "Normal", "1", "2", "1", "FALSE", "",
                ]],
            ),
        ],
    )
    .await;
    assert_eq!(
        row_errors(&summary),
        vec![(
            2,
            Some("name_tag_name"),
            "Malaria has no settings for Hospital. Add them on the program_requisition_settings sheet"
        )]
    );
}

// covers: OMS-REG-CDIO-01.245, .246

#[actix_rt::test]
async fn a_new_order_type_needs_its_numbers_and_a_name_no_other_has_in_any_case() {
    let (_connection, service_provider, dir) =
        program_setup("central_data_order_type_required").await;
    let summary = import(
        &service_provider,
        &dir,
        vec![sheet(
            "program_requisition_order_type",
            &ORDER_TYPE[..11],
            &[
                &[
                    "", "Malaria", "", "District", "", "Urgent", "", "2", "", "", "",
                ],
                // Normal's name in another letter case, with a new id.
                &[
                    "new_normal",
                    "Malaria",
                    "",
                    "District",
                    "",
                    "NORMAL",
                    "1",
                    "2",
                    "1",
                    "FALSE",
                    "",
                ],
            ],
        )],
    )
    .await;
    assert_eq!(
        row_errors(&summary),
        vec![
            (
                2,
                Some("threshold_mos"),
                "threshold_mos is required for a new order type"
            ),
            (
                2,
                Some("max_order_per_period"),
                "max_order_per_period is required for a new order type"
            ),
            (
                2,
                Some("is_emergency"),
                "is_emergency is required for a new order type"
            ),
            (
                3,
                Some("id"),
                "Normal in Malaria for District already exists (id normal)"
            ),
        ]
    );
}

// covers: OMS-REG-CDIO-01.248

#[actix_rt::test]
async fn an_order_type_keeps_its_own_setting_where_two_share_a_program_and_tag() {
    let (connection, service_provider, dir) =
        program_setup("central_data_order_type_shared_settings").await;
    // As legacy mSupply can leave them: a second Malaria setting for District.
    ProgramRequisitionSettingsRowRepository::new(&connection)
        .upsert_one(&ProgramRequisitionSettingsRow {
            id: "malaria_district_2".to_string(),
            name_tag_id: "district".to_string(),
            program_id: "malaria".to_string(),
            period_schedule_id: "monthly".to_string(),
        })
        .unwrap();
    let urgent = ProgramRequisitionOrderTypeRow {
        id: "urgent".to_string(),
        program_requisition_settings_id: "malaria_district_2".to_string(),
        name: "Urgent".to_string(),
        ..normal()
    };
    ProgramRequisitionOrderTypeRowRepository::new(&connection)
        .upsert_one(&urgent)
        .unwrap();

    assert_round_trip(
        &service_provider,
        CentralDataTable::ProgramRequisitionOrderType,
    )
    .await;
    let mut expected = vec![normal(), urgent];
    expected.sort_by(|a, b| a.name.cmp(&b.name));
    assert_eq!(order_types(&connection), expected);

    let summary = import(
        &service_provider,
        &dir,
        vec![sheet(
            "program_requisition_order_type",
            &ORDER_TYPE[..11],
            &[&[
                "", "Malaria", "", "District", "", "Normal", "3", "", "", "", "",
            ]],
        )],
    )
    .await;
    assert_eq!(
        row_errors(&summary),
        vec![(
            2,
            Some("name_tag_name"),
            "Malaria has more than one setting for District, so the order type's setting is ambiguous. Give the id of one of its order types, or delete all but one setting on the program_requisition_settings sheet"
        )]
    );
}

// covers: OMS-REG-CDIO-01.242

#[actix_rt::test]
async fn a_list_made_not_a_program_keeps_its_settings_but_isnt_found_or_exported() {
    let (connection, service_provider, dir) =
        program_setup("central_data_program_settings_unprogrammed").await;
    let set_program = |is_program: &str| {
        sheet(
            "master_list",
            &["id", "is_program", "elmis_code"],
            &[&["malaria", is_program, ""]],
        )
    };
    let settings_row = || {
        sheet(
            "program_requisition_settings",
            &["program_name", "name_tag_name", "period_schedule_name"],
            &[&["Malaria", "District", "Monthly"]],
        )
    };
    let summary = import(&service_provider, &dir, vec![set_program("FALSE")]).await;
    assert_eq!(summary.errors, vec![]);

    let summary = import(&service_provider, &dir, vec![settings_row()]).await;
    assert_eq!(
        row_errors(&summary),
        vec![(
            2,
            Some("program_name"),
            "program_name \"Malaria\" not found"
        )]
    );
    // Kept, but left out of the exports.
    assert_eq!(settings(&connection).len(), 1);
    assert_eq!(order_types(&connection), vec![normal()]);
    for table in [
        CentralDataTable::ProgramRequisitionSettings,
        CentralDataTable::ProgramRequisitionOrderType,
    ] {
        assert_eq!(export(&service_provider, table, None).len(), 1);
        assert_round_trip(&service_provider, table).await;
    }

    // A program again: found and exported again.
    let summary = import(
        &service_provider,
        &dir,
        vec![set_program("TRUE"), settings_row()],
    )
    .await;
    assert_eq!(summary.errors, vec![]);
    assert_eq!(summary.tables[1].unchanged, 1);
    assert_eq!(
        export(
            &service_provider,
            CentralDataTable::ProgramRequisitionOrderType,
            None
        )
        .len(),
        2
    );
}

// covers: OMS-REG-CDIO-01.238, .242, .246

#[actix_rt::test]
async fn a_rows_id_cant_change_its_records_key_nor_a_new_id_take_a_saved_one() {
    let (_connection, service_provider, dir) =
        program_setup("central_data_program_key_conflicts").await;
    let summary = import(
        &service_provider,
        &dir,
        vec![
            // What the rows below change to, so each is found and only its key is wrong.
            sheet(
                "master_list",
                LIST,
                &[&["", "HIV", "TRUE", "FALSE", "TRUE", "", ""]],
            ),
            sheet("name_tag", &["name"], &[&["Hospital"]]),
            sheet("period_schedule", &["name"], &[&["Quarterly"]]),
            sheet(
                "period",
                &[
                    "id",
                    "period_schedule_name",
                    "name",
                    "start_date",
                    "end_date",
                ],
                &[
                    &["jan", "Quarterly", "Jan 2026", "", ""],
                    &["new_jan", "Monthly", "Jan 2026", "2026-01-01", "2026-01-31"],
                ],
            ),
            sheet(
                "program_requisition_settings",
                &SETTINGS[..7],
                &[
                    &["", "HIV", "", "District", "", "Monthly", ""],
                    &["", "Malaria", "", "Hospital", "", "Monthly", ""],
                    &["malaria_district", "HIV", "", "District", "", "", ""],
                    &["malaria_district", "Malaria", "", "Hospital", "", "", ""],
                    &["new_setting", "Malaria", "", "District", "", "Monthly", ""],
                ],
            ),
            sheet(
                "program_requisition_order_type",
                &ORDER_TYPE[..11],
                &[
                    &[
                        "normal", "HIV", "", "District", "", "Normal", "", "", "", "", "",
                    ],
                    &[
                        "normal", "Malaria", "", "Hospital", "", "Normal", "", "", "", "", "",
                    ],
                    &[
                        "new_normal",
                        "Malaria",
                        "",
                        "District",
                        "",
                        "Normal",
                        "1",
                        "2",
                        "1",
                        "FALSE",
                        "",
                    ],
                ],
            ),
        ],
    )
    .await;
    assert_eq!(
        row_errors(&summary),
        vec![
            (
                2,
                Some("period_schedule_name"),
                "period_schedule_name and id conflict: Jan 2026 in Monthly has period_schedule_name Monthly and id jan, but this row has period_schedule_name Quarterly and id jan"
            ),
            (3, Some("id"), "Jan 2026 in Monthly already exists (id jan)"),
            (
                4,
                Some("program_name"),
                "program_name and id conflict: Malaria for District has program_name Malaria and id malaria_district, but this row has program_name HIV and id malaria_district"
            ),
            (
                5,
                Some("name_tag_name"),
                "name_tag_name and id conflict: Malaria for District has name_tag_name District and id malaria_district, but this row has name_tag_name Hospital and id malaria_district"
            ),
            (
                6,
                Some("id"),
                "Malaria for District already exists (id malaria_district)"
            ),
            (
                2,
                Some("program_name"),
                "program_name and id conflict: Normal in Malaria for District has program_name Malaria and id normal, but this row has program_name HIV and id normal"
            ),
            (
                3,
                Some("name_tag_name"),
                "name_tag_name and id conflict: Normal in Malaria for District has name_tag_name District and id normal, but this row has name_tag_name Hospital and id normal"
            ),
            (
                4,
                Some("id"),
                "Normal in Malaria for District already exists (id normal)"
            ),
        ]
    );
}
