use repository::{
    ActivityLogType, TenderStatus,
    mock::{mock_item_a, mock_item_b},
};
use serde_json::json;

use crate::{
    tender::test_util::LineQuantity,
    tender_line::{
        InsertTenderLineError, InsertTenderLineInput, TenderLineQuantityError,
        TenderLineQuantityInput,
        test_util::{HIDDEN_ITEM, json, new_line, packs, setup, total_only},
    },
};

#[actix_rt::test]
async fn insert_tender_line_adds_a_line_with_its_details() {
    let test = setup(
        "insert_tender_line_adds_a_line_with_its_details",
        TenderStatus::Planning,
    )
    .await;
    let service = &test.service_provider.tender_line_service;
    test.seed_lines(&[
        ("first", &mock_item_b().id, LineQuantity::None),
        ("second", &mock_item_b().id, LineQuantity::None),
    ]);

    // covers: OMS-REG-PRCM-ITM-02.1
    // covers: OMS-REG-PRCM-ITM-02.2
    // covers: OMS-REG-PRCM-ITM-02.3
    // covers: OMS-REG-PRCM-ITM-04.1
    // covers: OMS-REG-PRCM-ITM-04.2
    // covers: OMS-REG-PRCM-ITM-04.3
    let line = service
        .insert_tender_line(
            &test.context,
            &test.store_id,
            InsertTenderLineInput {
                quantity: packs(10.0, 3.0),
                supply_conditions: Some("Shelf life of 12 months on arrival".to_string()),
                internal_comment: Some("Ask the warehouse first".to_string()),
                estimated_price_per_unit: Some(1.25),
                ..new_line("added", &mock_item_a().id)
            },
        )
        .unwrap();
    assert_eq!(line.item_id, mock_item_a().id);
    assert_eq!(line.tender_id, "tender");
    assert_eq!(line.line_number, 3);
    assert_eq!(
        (line.pack_size, line.number_of_packs, line.total_quantity),
        (Some(10.0), Some(3), Some(30.0))
    );
    assert_eq!(
        line.supply_conditions.as_deref(),
        Some("Shelf life of 12 months on arrival")
    );
    assert_eq!(
        line.internal_comment.as_deref(),
        Some("Ask the warehouse first")
    );
    assert_eq!(line.estimated_price_per_unit, Some(1.25));
    assert_eq!(test.line("added"), Some(line));

    // covers: OMS-REG-PRCM-ITM-02.4
    let again = service
        .insert_tender_line(
            &test.context,
            &test.store_id,
            InsertTenderLineInput {
                quantity: total_only(40.0),
                ..new_line("again", &mock_item_a().id)
            },
        )
        .unwrap();
    assert_eq!(again.item_id, mock_item_a().id);
    assert_eq!(again.line_number, 4);

    // A new line with nothing entered has no quantity, notes or estimated price.
    let bare = service
        .insert_tender_line(
            &test.context,
            &test.store_id,
            InsertTenderLineInput {
                supply_conditions: Some("  ".to_string()),
                ..new_line("bare", &mock_item_b().id)
            },
        )
        .unwrap();
    assert_eq!(
        (
            bare.pack_size,
            bare.number_of_packs,
            bare.total_quantity,
            bare.supply_conditions,
            bare.internal_comment,
            bare.estimated_price_per_unit
        ),
        (None, None, None, None, None, None)
    );
}

#[actix_rt::test]
async fn insert_tender_line_rejections() {
    let test = setup("insert_tender_line_rejections", TenderStatus::Planning).await;
    let service = &test.service_provider.tender_line_service;

    // covers: OMS-REG-PRCM-ITM-02.5
    assert_eq!(
        service.insert_tender_line(
            &test.context,
            &test.store_id,
            new_line("hidden", HIDDEN_ITEM)
        ),
        Err(InsertTenderLineError::ItemNotVisibleInStore)
    );
    assert_eq!(
        service.insert_tender_line(
            &test.context,
            &test.store_id,
            new_line("missing", "no_such_item")
        ),
        Err(InsertTenderLineError::ItemDoesNotExist)
    );
    // Each quantity the rules reject is rejected on adding a line too.
    assert_eq!(
        service.insert_tender_line(
            &test.context,
            &test.store_id,
            InsertTenderLineInput {
                quantity: TenderLineQuantityInput {
                    pack_size: None,
                    number_of_packs: Some(2.0),
                    total_quantity: None,
                },
                ..new_line("packs_alone", &mock_item_a().id)
            }
        ),
        Err(InsertTenderLineError::InvalidQuantity(
            TenderLineQuantityError::NumberOfPacksWithoutPackSize
        ))
    );
    assert_eq!(test.numbers(), Vec::<(String, i64)>::new());

    // covers: OMS-REG-PRCM-ITM-02.6
    for status in [
        TenderStatus::Confirmed,
        TenderStatus::Advertised,
        TenderStatus::Finalised,
    ] {
        test.set_status(status);
        assert_eq!(
            service.insert_tender_line(
                &test.context,
                &test.store_id,
                new_line("late", &mock_item_a().id)
            ),
            Err(InsertTenderLineError::TenderNotInPlanning),
            "{status:?}"
        );
    }
    assert!(test.line("late").is_none());
}

#[actix_rt::test]
async fn insert_tender_line_logs_the_line() {
    let test = setup("insert_tender_line_logs_the_line", TenderStatus::Planning).await;
    let service = &test.service_provider.tender_line_service;
    test.seed_lines(&[("first", &mock_item_b().id, LineQuantity::None)]);

    service
        .insert_tender_line(
            &test.context,
            &test.store_id,
            InsertTenderLineInput {
                quantity: packs(10.0, 3.0),
                ..new_line("added", &mock_item_a().id)
            },
        )
        .unwrap();

    // covers: OMS-REG-PRCM-ITM-02.11
    let logs = test.logs(ActivityLogType::TenderLineAdded);
    assert_eq!(logs.len(), 1);
    assert_eq!(logs[0].record_id.as_deref(), Some("tender"));
    assert_eq!(logs[0].changed_from, None);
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
async fn insert_tender_line_rejects_a_negative_estimated_price() {
    let test = setup(
        "insert_tender_line_rejects_a_negative_estimated_price",
        TenderStatus::Planning,
    )
    .await;
    let service = &test.service_provider.tender_line_service;

    // covers: OMS-REG-PRCM-ITM-04.9
    assert_eq!(
        service.insert_tender_line(
            &test.context,
            &test.store_id,
            InsertTenderLineInput {
                quantity: packs(10.0, 3.0),
                supply_conditions: Some("Cold chain".to_string()),
                estimated_price_per_unit: Some(-1.0),
                ..new_line("negative", &mock_item_a().id)
            }
        ),
        Err(InsertTenderLineError::NegativeEstimatedPrice)
    );
    // The line isn't added.
    assert!(test.line("negative").is_none());
    assert_eq!(test.numbers(), Vec::<(String, i64)>::new());
    assert!(test.logs(ActivityLogType::TenderLineAdded).is_empty());

    // Zero is a price.
    let free = service
        .insert_tender_line(
            &test.context,
            &test.store_id,
            InsertTenderLineInput {
                estimated_price_per_unit: Some(0.0),
                ..new_line("free", &mock_item_a().id)
            },
        )
        .unwrap();
    assert_eq!(free.estimated_price_per_unit, Some(0.0));
    assert_eq!(free.line_number, 1);
}
