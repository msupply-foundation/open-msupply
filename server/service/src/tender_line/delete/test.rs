use repository::{
    ActivityLogType, TenderLineRow, TenderLineRowRepository, TenderStatus,
    mock::{mock_item_a, mock_item_b, mock_store_b},
};
use serde_json::json;

use crate::{
    tender::test_util::LineQuantity,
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
