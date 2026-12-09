use repository::{
    ActivityLogType, TenderLineRow, TenderLineRowRepository, TenderRowRepository, TenderStatus,
    mock::{mock_item_a, mock_item_b, mock_store_b},
};
use serde_json::json;

use crate::{
    tender::test_util::{LineQuantity, tender_line_row, tender_logs, tender_row},
    tender_line::{
        DeleteTenderLineError,
        test_util::{json, setup},
    },
};

fn line(id: &str, number: i64) -> (String, i64) {
    (id.to_string(), number)
}

#[actix_rt::test]
async fn delete_tender_lines_renumbers_the_rest() {
    let test = setup(
        "delete_tender_lines_renumbers_the_rest",
        TenderStatus::Planning,
    )
    .await;
    let service = &test.service_provider.tender_line_service;
    let item = mock_item_a().id;
    test.seed_lines(&[
        ("l1", &item, LineQuantity::None),
        ("l2", &item, LineQuantity::None),
        ("l3", &item, LineQuantity::None),
        ("l4", &item, LineQuantity::None),
        ("l5", &item, LineQuantity::None),
        ("l6", &item, LineQuantity::None),
    ]);

    // covers: OMS-REG-PRCM-ITM-05.1
    // covers: OMS-REG-PRCM-ITM-05.2
    assert_eq!(
        service.delete_tender_line(&test.context, &test.store_id, "l2"),
        Ok("l2".to_string())
    );
    assert!(test.line("l2").is_none());
    assert_eq!(
        test.numbers(),
        [
            line("l1", 1),
            line("l3", 2),
            line("l4", 3),
            line("l5", 4),
            line("l6", 5)
        ]
    );

    // covers: OMS-REG-PRCM-ITM-05.4
    let results = service.delete_tender_lines(
        &test.context,
        &test.store_id,
        vec!["l1".to_string(), "l5".to_string(), "missing".to_string()],
    );
    assert_eq!(
        results
            .into_iter()
            .map(|result| (result.input, result.result))
            .collect::<Vec<_>>(),
        [
            ("l1".to_string(), Ok("l1".to_string())),
            ("l5".to_string(), Ok("l5".to_string())),
            (
                "missing".to_string(),
                Err(DeleteTenderLineError::TenderLineDoesNotExist)
            ),
        ]
    );
    assert_eq!(
        test.numbers(),
        [line("l3", 1), line("l4", 2), line("l6", 3)]
    );

    // Deleting the last line leaves the others as they are.
    service
        .delete_tender_line(&test.context, &test.store_id, "l6")
        .unwrap();
    assert_eq!(test.numbers(), [line("l3", 1), line("l4", 2)]);

    // A line of another store's tender.
    assert_eq!(
        service.delete_tender_line(&test.context, &mock_store_b().id, "l3"),
        Err(DeleteTenderLineError::TenderLineDoesNotExist)
    );
}

#[actix_rt::test]
async fn delete_tender_line_once_confirmed() {
    let test = setup("delete_tender_line_once_confirmed", TenderStatus::Planning).await;
    let service = &test.service_provider.tender_line_service;
    test.seed_lines(&[("line", &mock_item_a().id, LineQuantity::None)]);

    // covers: OMS-REG-PRCM-ITM-05.6
    for status in [
        TenderStatus::Confirmed,
        TenderStatus::Evaluation,
        TenderStatus::Finalised,
    ] {
        test.set_status(status);
        assert_eq!(
            service.delete_tender_line(&test.context, &test.store_id, "line"),
            Err(DeleteTenderLineError::TenderNotInPlanning),
            "{status:?}"
        );
    }
    assert!(test.line("line").is_some());
    assert!(test.logs(ActivityLogType::TenderLineDeleted).is_empty());
}

#[actix_rt::test]
async fn delete_tender_lines_all_refused() {
    let test = setup("delete_tender_lines_all_refused", TenderStatus::Planning).await;
    let service = &test.service_provider.tender_line_service;
    let item = mock_item_a().id;
    test.seed_lines(&[
        ("l1", &item, LineQuantity::None),
        ("l2", &item, LineQuantity::None),
        ("l3", &item, LineQuantity::None),
    ]);
    test.set_status(TenderStatus::Confirmed);

    // covers: OMS-REG-PRCM-ITM-05.6
    // Every line refused: none is deleted, and the numbers stay as they were.
    let results = service.delete_tender_lines(
        &test.context,
        &test.store_id,
        ["l1", "l2", "l3"].map(String::from).to_vec(),
    );
    assert!(
        results
            .iter()
            .all(|result| result.result == Err(DeleteTenderLineError::TenderNotInPlanning))
    );
    assert_eq!(
        test.numbers(),
        [line("l1", 1), line("l2", 2), line("l3", 3)]
    );
    assert!(test.logs(ActivityLogType::TenderLineDeleted).is_empty());
}

#[actix_rt::test]
async fn delete_tender_line_logs_its_values() {
    let test = setup("delete_tender_line_logs_its_values", TenderStatus::Planning).await;
    let service = &test.service_provider.tender_line_service;
    test.seed_lines(&[
        ("first", &mock_item_b().id, LineQuantity::None),
        (
            "line",
            &mock_item_a().id,
            LineQuantity::Packs {
                pack_size: 10.0,
                number_of_packs: 3,
            },
        ),
    ]);
    let repository = TenderLineRowRepository::new(&test.connection);
    repository
        .upsert_one(&TenderLineRow {
            supply_conditions: Some("Cold chain".to_string()),
            internal_comment: Some("Check the budget".to_string()),
            estimated_price_per_unit: Some(1.5),
            ..test.line("line").unwrap()
        })
        .unwrap();

    service
        .delete_tender_line(&test.context, &test.store_id, "line")
        .unwrap();

    // covers: OMS-REG-PRCM-ITM-05.9
    let logs = test.logs(ActivityLogType::TenderLineDeleted);
    assert_eq!(logs.len(), 1);
    assert_eq!(logs[0].record_id.as_deref(), Some("tender"));
    assert_eq!(
        json(&logs[0].changed_from),
        json!({
            "line-number": 2,
            "item-code": mock_item_a().code,
            "item-name": mock_item_a().name,
            "pack-size": 10.0,
            "number-of-packs": 3,
            "total-quantity": 30.0,
            "supply-conditions": "Cold chain",
            "internal-comment": "Check the budget",
            "estimated-price-per-unit": 1.5,
        })
    );
    assert_eq!(
        json(&logs[0].changed_to),
        json!({
            "line-number": 2,
            "item-code": mock_item_a().code,
            "item-name": mock_item_a().name,
        })
    );
}

#[actix_rt::test]
async fn delete_tender_lines_together() {
    let test = setup("delete_tender_lines_together", TenderStatus::Planning).await;
    let service = &test.service_provider.tender_line_service;
    let item = mock_item_a().id;
    let ids: Vec<String> = (1..=8).map(|number| format!("l{number}")).collect();
    test.seed_lines(
        &ids.iter()
            .map(|id| (id.as_str(), item.as_str(), LineQuantity::None))
            .collect::<Vec<_>>(),
    );
    // A confirmed tender's line, which can't be deleted.
    TenderRowRepository::new(&test.connection)
        .upsert_one(&tender_row("confirmed", 2, TenderStatus::Confirmed))
        .unwrap();
    TenderLineRowRepository::new(&test.connection)
        .upsert_one(&tender_line_row(
            "kept",
            "confirmed",
            1,
            &item,
            LineQuantity::None,
        ))
        .unwrap();

    // covers: OMS-REG-PRCM-ITM-05.4
    // covers: OMS-REG-PRCM-ITM-05.6
    let results = service.delete_tender_lines(
        &test.context,
        &test.store_id,
        ["l7", "l2", "kept", "l2", "l4", "missing", "kept"]
            .map(String::from)
            .to_vec(),
    );
    assert_eq!(
        results
            .into_iter()
            .map(|result| (result.input, result.result))
            .collect::<Vec<_>>(),
        [
            ("l7".to_string(), Ok("l7".to_string())),
            ("l2".to_string(), Ok("l2".to_string())),
            (
                "kept".to_string(),
                Err(DeleteTenderLineError::TenderNotInPlanning)
            ),
            // Given twice, so already deleted the second time.
            (
                "l2".to_string(),
                Err(DeleteTenderLineError::TenderLineDoesNotExist)
            ),
            ("l4".to_string(), Ok("l4".to_string())),
            (
                "missing".to_string(),
                Err(DeleteTenderLineError::TenderLineDoesNotExist)
            ),
            // A line that can't be deleted is refused the same way each time it's named.
            (
                "kept".to_string(),
                Err(DeleteTenderLineError::TenderNotInPlanning)
            ),
        ]
    );
    assert!(test.line("kept").is_some());

    // covers: OMS-REG-PRCM-ITM-05.2
    assert_eq!(
        test.numbers(),
        [
            line("l1", 1),
            line("l3", 2),
            line("l5", 3),
            line("l6", 4),
            line("l8", 5)
        ]
    );

    // covers: OMS-REG-PRCM-ITM-05.9
    // Each entry holds the number its line had before any of them was deleted.
    let mut logged: Vec<_> = test
        .logs(ActivityLogType::TenderLineDeleted)
        .iter()
        .map(|log| json(&log.changed_to)["line-number"].as_i64().unwrap())
        .collect();
    logged.sort();
    assert_eq!(logged, [2, 4, 7]);
}

#[actix_rt::test]
async fn delete_lines_of_two_tenders_together() {
    let test = setup(
        "delete_lines_of_two_tenders_together",
        TenderStatus::Planning,
    )
    .await;
    let service = &test.service_provider.tender_line_service;
    let item = mock_item_a().id;
    test.seed_lines(&[
        ("t1", &item, LineQuantity::None),
        ("t2", &item, LineQuantity::None),
        ("t3", &item, LineQuantity::None),
        ("t4", &item, LineQuantity::None),
    ]);
    TenderRowRepository::new(&test.connection)
        .upsert_one(&tender_row("other", 2, TenderStatus::Planning))
        .unwrap();
    let repository = TenderLineRowRepository::new(&test.connection);
    for (number, id) in ["o1", "o2", "o3", "o4", "o5"].iter().enumerate() {
        repository
            .upsert_one(&tender_line_row(
                id,
                "other",
                number as i64 + 1,
                &item,
                LineQuantity::None,
            ))
            .unwrap();
    }

    // covers: OMS-REG-PRCM-ITM-05.4
    let results = service.delete_tender_lines(
        &test.context,
        &test.store_id,
        ["o1", "t2", "o4", "t1"].map(String::from).to_vec(),
    );
    assert!(results.iter().all(|result| result.result.is_ok()));

    // covers: OMS-REG-PRCM-ITM-05.2
    // Each tender is renumbered from 1.
    assert_eq!(test.numbers(), [line("t3", 1), line("t4", 2)]);
    let other_numbers: Vec<_> = crate::tender_line::common::tender_lines(&test.connection, "other")
        .unwrap()
        .into_iter()
        .map(|line| (line.id, line.line_number))
        .collect();
    assert_eq!(other_numbers, [line("o2", 1), line("o3", 2), line("o5", 3)]);

    // covers: OMS-REG-PRCM-ITM-05.9
    // Each entry is on its line's own tender, with the number the line had before the delete.
    let logged = |tender_id: &str| {
        let mut numbers: Vec<_> = tender_logs(
            &test.connection,
            tender_id,
            ActivityLogType::TenderLineDeleted,
        )
        .iter()
        .map(|log| json(&log.changed_to)["line-number"].as_i64().unwrap())
        .collect();
        numbers.sort();
        numbers
    };
    assert_eq!(logged("tender"), [1, 2]);
    assert_eq!(logged("other"), [1, 4]);
}

#[actix_rt::test]
async fn delete_every_line_of_a_long_tender() {
    let test = setup("delete_every_line_of_a_long_tender", TenderStatus::Planning).await;
    let service = &test.service_provider.tender_line_service;
    let item = mock_item_a().id;
    // More lines than one statement names ids for.
    let ids: Vec<String> = (1..=1200).map(|number| format!("l{number}")).collect();
    test.seed_lines(
        &ids.iter()
            .map(|id| (id.as_str(), item.as_str(), LineQuantity::None))
            .collect::<Vec<_>>(),
    );

    // covers: OMS-REG-PRCM-ITM-05.4
    let results = service.delete_tender_lines(&test.context, &test.store_id, ids[1..].to_vec());
    assert!(results.iter().all(|result| result.result.is_ok()));
    assert_eq!(test.numbers(), [line("l1", 1)]);
    assert_eq!(test.logs(ActivityLogType::TenderLineDeleted).len(), 1199);

    // Deleting the first of many leaves the rest numbered from 1.
    test.seed_lines(
        &ids.iter()
            .map(|id| (id.as_str(), item.as_str(), LineQuantity::None))
            .collect::<Vec<_>>(),
    );
    service
        .delete_tender_line(&test.context, &test.store_id, "l1")
        .unwrap();
    let numbers = test.numbers();
    assert_eq!(numbers.len(), 1199);
    assert_eq!(numbers[0], line("l2", 1));
    assert_eq!(numbers[1198], line("l1200", 1199));
}
