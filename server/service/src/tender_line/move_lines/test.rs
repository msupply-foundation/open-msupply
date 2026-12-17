use repository::{
    ActivityLogType, TenderStatus,
    mock::{mock_item_a, mock_item_b},
};
use serde_json::json;

use crate::{
    tender::test_util::LineQuantity,
    tender_line::{
        MoveTenderLinesError, MoveTenderLinesInput,
        test_util::{TestSetup, json, setup},
    },
};

fn move_to(ids: &[&str], line_number: i64) -> MoveTenderLinesInput {
    MoveTenderLinesInput {
        tender_id: "tender".to_string(),
        ids: ids.iter().map(|id| id.to_string()).collect(),
        line_number,
    }
}

fn order(test: &TestSetup) -> Vec<String> {
    let numbers = test.numbers();
    // The numbers run from 1 with no gaps.
    assert_eq!(
        numbers
            .iter()
            .map(|(_, number)| *number)
            .collect::<Vec<_>>(),
        (1..=numbers.len() as i64).collect::<Vec<_>>()
    );
    numbers.into_iter().map(|(id, _)| id).collect()
}

/// Seven lines, l1 to l7, in order.
fn seed_seven(test: &TestSetup) {
    let item_a = mock_item_a().id;
    let item_b = mock_item_b().id;
    test.seed_lines(&[
        ("l1", &item_a, LineQuantity::None),
        ("l2", &item_b, LineQuantity::None),
        ("l3", &item_a, LineQuantity::None),
        ("l4", &item_a, LineQuantity::None),
        ("l5", &item_a, LineQuantity::None),
        ("l6", &item_a, LineQuantity::None),
        ("l7", &item_a, LineQuantity::None),
    ]);
}

#[actix_rt::test]
async fn move_tender_lines_renumbers_every_line() {
    let test = setup(
        "move_tender_lines_renumbers_every_line",
        TenderStatus::Planning,
    )
    .await;
    let service = &test.service_provider.tender_line_service;
    seed_seven(&test);
    let moved = |input| {
        service
            .move_tender_lines(&test.context, &test.store_id, input)
            .unwrap()
            .into_iter()
            .map(|line| line.id)
            .collect::<Vec<_>>()
    };

    // covers: OMS-REG-PRCM-ITM-06.1
    assert_eq!(
        moved(move_to(&["l6"], 2)),
        ["l1", "l6", "l2", "l3", "l4", "l5", "l7"]
    );
    assert_eq!(order(&test), ["l1", "l6", "l2", "l3", "l4", "l5", "l7"]);
    // Down the list too.
    moved(move_to(&["l1"], 7));
    assert_eq!(order(&test), ["l6", "l2", "l3", "l4", "l5", "l7", "l1"]);

    // covers: OMS-REG-PRCM-ITM-06.3
    // Given in any order, the moved lines keep the order they had.
    moved(move_to(&["l5", "l2", "l1"], 2));
    assert_eq!(order(&test), ["l6", "l2", "l5", "l1", "l3", "l4", "l7"]);

    // covers: OMS-REG-PRCM-ITM-06.5
    // 2 lines of 7 go to line 6 at most.
    assert_eq!(
        service.move_tender_lines(&test.context, &test.store_id, move_to(&["l6", "l2"], 7)),
        Err(MoveTenderLinesError::LineNumberOutOfRange { max: 6 })
    );
    assert_eq!(
        service.move_tender_lines(&test.context, &test.store_id, move_to(&["l6"], 0)),
        Err(MoveTenderLinesError::LineNumberOutOfRange { max: 7 })
    );
    assert_eq!(order(&test), ["l6", "l2", "l5", "l1", "l3", "l4", "l7"]);
    moved(move_to(&["l6", "l2"], 6));
    assert_eq!(order(&test), ["l5", "l1", "l3", "l4", "l7", "l6", "l2"]);

    assert_eq!(
        service.move_tender_lines(&test.context, &test.store_id, move_to(&["l1", "nope"], 1)),
        Err(MoveTenderLinesError::TenderLineDoesNotExist(
            "nope".to_string()
        ))
    );
}

#[actix_rt::test]
async fn move_tender_lines_once_confirmed() {
    let test = setup("move_tender_lines_once_confirmed", TenderStatus::Planning).await;
    let service = &test.service_provider.tender_line_service;
    seed_seven(&test);

    // covers: OMS-REG-PRCM-ITM-06.6
    for status in [
        TenderStatus::Confirmed,
        TenderStatus::Advertised,
        TenderStatus::Finalised,
    ] {
        test.set_status(status);
        assert_eq!(
            service.move_tender_lines(&test.context, &test.store_id, move_to(&["l3"], 1)),
            Err(MoveTenderLinesError::TenderNotInPlanning),
            "{status:?}"
        );
    }
    assert_eq!(order(&test), ["l1", "l2", "l3", "l4", "l5", "l6", "l7"]);
}

#[actix_rt::test]
async fn move_tender_lines_logs_each_moved_line() {
    let test = setup(
        "move_tender_lines_logs_each_moved_line",
        TenderStatus::Planning,
    )
    .await;
    let service = &test.service_provider.tender_line_service;
    seed_seven(&test);

    service
        .move_tender_lines(&test.context, &test.store_id, move_to(&["l6", "l2"], 1))
        .unwrap();
    // A move that changes no number isn't logged.
    service
        .move_tender_lines(&test.context, &test.store_id, move_to(&["l2"], 1))
        .unwrap();

    // covers: OMS-REG-PRCM-ITM-06.9
    let logs = test.logs(ActivityLogType::TenderLinesMoved);
    assert_eq!(logs.len(), 1);
    assert_eq!(logs[0].record_id.as_deref(), Some("tender"));
    assert_eq!(
        json(&logs[0].changed_from),
        json!({ "lines": [
            { "item-code": mock_item_b().code, "line-number": 2 },
            { "item-code": mock_item_a().code, "line-number": 6 },
        ]})
    );
    assert_eq!(
        json(&logs[0].changed_to),
        json!({ "lines": [
            { "item-code": mock_item_b().code, "line-number": 1 },
            { "item-code": mock_item_a().code, "line-number": 2 },
        ]})
    );
}
