use repository::{
    ActivityLogType, TenderStatus,
    mock::{mock_item_a, mock_item_b},
};
use serde_json::json;

use crate::{
    tender::test_util::LineQuantity,
    tender_line::{
        ImportTenderLineInput, ImportTenderLinesError, ImportTenderLinesInput,
        InsertTenderLineError, TenderLineQuantityError, TenderLineQuantityInput, TenderLinesFilter,
        test_util::{HIDDEN_ITEM, TestSetup, json, packs, setup},
    },
};

fn row(id: &str, item_id: &str, quantity: TenderLineQuantityInput) -> ImportTenderLineInput {
    ImportTenderLineInput {
        id: id.to_string(),
        item_id: item_id.to_string(),
        quantity,
        ..Default::default()
    }
}

fn import(rows: Vec<ImportTenderLineInput>) -> ImportTenderLinesInput {
    ImportTenderLinesInput {
        tender_id: "tender".to_string(),
        file_name: "items.csv".to_string(),
        master_list_name: None,
        lines: rows,
    }
}

/// Two existing lines, with values the import must leave alone.
fn seed_existing(test: &TestSetup) {
    test.seed_lines(&[
        (
            "existing_1",
            &mock_item_a().id,
            LineQuantity::Packs {
                pack_size: 5.0,
                number_of_packs: 2,
            },
        ),
        ("existing_2", &mock_item_b().id, LineQuantity::None),
    ]);
}

#[actix_rt::test]
async fn import_tender_lines_adds_a_line_per_row() {
    let test = setup(
        "import_tender_lines_adds_a_line_per_row",
        TenderStatus::Planning,
    )
    .await;
    let service = &test.service_provider.tender_line_service;
    seed_existing(&test);
    let existing_before = (test.line("existing_1"), test.line("existing_2"));

    // covers: OMS-REG-PRCM-ITM-07.4
    // covers: OMS-REG-PRCM-ITM-07.5
    // covers: OMS-REG-PRCM-ITM-07.6
    // covers: OMS-REG-PRCM-ITM-07.7
    // covers: OMS-REG-PRCM-ITM-07.10
    let added = service
        .import_tender_lines(
            &test.context,
            &test.store_id,
            import(vec![
                ImportTenderLineInput {
                    supply_conditions: Some("Cold chain".to_string()),
                    internal_comment: Some("From the 2025 list".to_string()),
                    ..row(
                        "row_1",
                        &mock_item_b().id,
                        TenderLineQuantityInput {
                            total_quantity: Some(30.0),
                            ..packs(10.0, 3.0)
                        },
                    )
                },
                // A file total of 25 at a pack size of 10, rounded up to 3 packs: the line's
                // total is 30.
                row("row_2", &mock_item_a().id, packs(10.0, 3.0)),
                row("row_3", &mock_item_a().id, packs(0.1, 11.0)),
            ]),
        )
        .unwrap();
    assert_eq!(
        added
            .iter()
            .map(|line| (line.id.as_str(), line.line_number))
            .collect::<Vec<_>>(),
        [("row_1", 3), ("row_2", 4), ("row_3", 5)]
    );
    assert_eq!(
        added
            .iter()
            .map(|line| (line.pack_size, line.number_of_packs, line.total_quantity))
            .collect::<Vec<_>>(),
        [
            (Some(10.0), Some(3), Some(30.0)),
            (Some(10.0), Some(3), Some(30.0)),
            (Some(0.1), Some(11), Some(0.1 * 11.0)),
        ]
    );
    assert_eq!(added[0].supply_conditions.as_deref(), Some("Cold chain"));
    assert_eq!(
        added[0].internal_comment.as_deref(),
        Some("From the 2025 list")
    );
    assert_eq!(added[1].supply_conditions, None);
    assert_eq!(
        (test.line("existing_1"), test.line("existing_2")),
        existing_before
    );

    // covers: OMS-REG-PRCM-ITM-08.13
    // The line shows the item's own name, whatever the file called it.
    let listed = service
        .get_tender_lines(
            &test.context,
            &test.store_id,
            "tender",
            TenderLinesFilter::default(),
        )
        .unwrap();
    assert_eq!(listed[3].line.id, "row_2");
    assert_eq!(listed[3].item.item_name, mock_item_a().name);
}

#[actix_rt::test]
async fn import_tender_lines_all_or_none() {
    let test = setup("import_tender_lines_all_or_none", TenderStatus::Planning).await;
    let service = &test.service_provider.tender_line_service;
    seed_existing(&test);
    let rows = || {
        vec![
            row("row_1", &mock_item_a().id, packs(10.0, 3.0)),
            row("row_2", HIDDEN_ITEM, packs(10.0, 3.0)),
            row("row_3", &mock_item_b().id, packs(10.0, 3.0)),
        ]
    };

    // covers: OMS-REG-PRCM-ITM-07.8
    assert_eq!(
        service.import_tender_lines(&test.context, &test.store_id, import(rows())),
        Err(ImportTenderLinesError::LineRejected {
            index: 1,
            id: "row_2".to_string(),
            error: InsertTenderLineError::ItemNotVisibleInStore,
        })
    );
    // Each row's quantity is checked as a line added on its own.
    assert_eq!(
        service.import_tender_lines(
            &test.context,
            &test.store_id,
            import(vec![
                row("row_1", &mock_item_a().id, packs(10.0, 3.0)),
                row(
                    "row_2",
                    &mock_item_a().id,
                    TenderLineQuantityInput {
                        total_quantity: Some(25.0),
                        ..packs(10.0, 3.0)
                    }
                ),
            ])
        ),
        Err(ImportTenderLinesError::LineRejected {
            index: 1,
            id: "row_2".to_string(),
            error: InsertTenderLineError::InvalidQuantity(
                TenderLineQuantityError::TotalQuantityDoesNotMatchPacks
            ),
        })
    );
    assert_eq!(
        test.numbers(),
        [("existing_1".to_string(), 1), ("existing_2".to_string(), 2)]
    );
    assert!(test.logs(ActivityLogType::TenderLinesImported).is_empty());

    // covers: OMS-REG-PRCM-ITM-07.9
    for status in [TenderStatus::Confirmed, TenderStatus::Finalised] {
        test.set_status(status);
        assert_eq!(
            service.import_tender_lines(
                &test.context,
                &test.store_id,
                import(vec![row("row_1", &mock_item_a().id, packs(10.0, 3.0))])
            ),
            Err(ImportTenderLinesError::TenderNotInPlanning),
            "{status:?}"
        );
    }
    assert_eq!(test.numbers().len(), 2);
}

#[actix_rt::test]
async fn import_tender_lines_logs_one_entry() {
    let test = setup("import_tender_lines_logs_one_entry", TenderStatus::Planning).await;
    let service = &test.service_provider.tender_line_service;
    seed_existing(&test);

    service
        .import_tender_lines(
            &test.context,
            &test.store_id,
            import(vec![
                row("row_1", &mock_item_a().id, packs(10.0, 3.0)),
                row("row_2", &mock_item_b().id, packs(10.0, 3.0)),
                row("row_3", &mock_item_a().id, packs(10.0, 3.0)),
            ]),
        )
        .unwrap();

    // covers: OMS-REG-PRCM-ITM-07.11
    let logs = test.logs(ActivityLogType::TenderLinesImported);
    assert_eq!(logs.len(), 1);
    assert_eq!(logs[0].record_id.as_deref(), Some("tender"));
    assert_eq!(
        json(&logs[0].changed_to),
        json!({ "file-name": "items.csv", "number-of-lines": 3 })
    );
    // The lines added from the file aren't each logged.
    assert!(test.logs(ActivityLogType::TenderLineAdded).is_empty());
}

/// A master list's items are added without quantities, so each line is incomplete until a
/// quantity is entered. The log names the list under its own key, not as a file.
#[actix_rt::test]
async fn import_tender_lines_without_quantities() {
    let test = setup(
        "import_tender_lines_without_quantities",
        TenderStatus::Planning,
    )
    .await;
    let service = &test.service_provider.tender_line_service;
    seed_existing(&test);

    // covers: OMS-REG-PRCM-ITM-12.5
    let added = service
        .import_tender_lines(
            &test.context,
            &test.store_id,
            ImportTenderLinesInput {
                file_name: "Dental clinic standard list".to_string(),
                master_list_name: Some("Dental clinic standard list".to_string()),
                ..import(vec![
                    row(
                        "row_1",
                        &mock_item_b().id,
                        TenderLineQuantityInput::default(),
                    ),
                    row(
                        "row_2",
                        &mock_item_a().id,
                        TenderLineQuantityInput::default(),
                    ),
                ])
            },
        )
        .unwrap();
    assert_eq!(
        added
            .iter()
            .map(|line| (line.id.as_str(), line.line_number))
            .collect::<Vec<_>>(),
        [("row_1", 3), ("row_2", 4)]
    );
    assert_eq!(
        added
            .iter()
            .map(|line| (line.pack_size, line.number_of_packs, line.total_quantity))
            .collect::<Vec<_>>(),
        [(None, None, None), (None, None, None)]
    );

    // covers: OMS-REG-PRCM-ITM-12.6
    let logs = test.logs(ActivityLogType::TenderLinesImported);
    assert_eq!(logs.len(), 1);
    assert_eq!(
        json(&logs[0].changed_to),
        json!({ "master-list": "Dental clinic standard list", "number-of-lines": 2 })
    );
}
