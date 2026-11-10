use repository::{
    ActivityLogType, TenderStatus,
    mock::{mock_item_a, mock_item_b},
};
use serde_json::json;

use crate::{
    NullableUpdate,
    tender::test_util::LineQuantity,
    tender_line::{
        TenderLineQuantityError, TenderLineQuantityInput, TenderLinesFilter, UpdateTenderLineError,
        UpdateTenderLineInput,
        test_util::{json, packs, setup, total_only},
    },
};

fn quantity(id: &str, quantity: TenderLineQuantityInput) -> UpdateTenderLineInput {
    UpdateTenderLineInput {
        id: id.to_string(),
        quantity: Some(quantity),
        ..Default::default()
    }
}

fn set<T>(value: T) -> Option<NullableUpdate<T>> {
    Some(NullableUpdate { value: Some(value) })
}

#[actix_rt::test]
async fn update_tender_line_quantity_states() {
    let test = setup("update_tender_line_quantity_states", TenderStatus::Planning).await;
    let service = &test.service_provider.tender_line_service;
    test.seed_lines(&[("line", &mock_item_a().id, LineQuantity::None)]);
    let saved = |input| {
        let line = service
            .update_tender_line(&test.context, &test.store_id, input)
            .unwrap();
        assert_eq!(test.line("line").as_ref(), Some(&line));
        (line.pack_size, line.number_of_packs, line.total_quantity)
    };
    let is_incomplete = || {
        service
            .get_tender_lines(
                &test.context,
                &test.store_id,
                "tender",
                TenderLinesFilter::default(),
            )
            .unwrap()[0]
            .is_incomplete
    };

    // The total of a fractional pack size is saved without binary noise, and so is the log.
    assert_eq!(saved(quantity("line", packs(0.1, 7.0))).2, Some(0.7));
    assert_eq!(
        json(&test.logs(ActivityLogType::TenderLineChanged)[0].changed_to)["total-quantity"],
        json!(0.7)
    );

    // covers: OMS-REG-PRCM-ITM-03.1
    assert_eq!(
        saved(quantity(
            "line",
            TenderLineQuantityInput {
                total_quantity: Some(30.0),
                ..packs(10.0, 3.0)
            }
        )),
        (Some(10.0), Some(3), Some(30.0))
    );
    assert!(!is_incomplete());
    // covers: OMS-REG-PRCM-ITM-03.7
    assert_eq!(
        saved(quantity("line", packs(0.5, 7.0))),
        (Some(0.5), Some(7), Some(3.5))
    );
    // covers: OMS-REG-PRCM-ITM-03.2
    // covers: OMS-REG-PRCM-ITM-01.7
    assert_eq!(
        saved(quantity("line", total_only(120.0))),
        (None, None, Some(120.0))
    );
    assert!(!is_incomplete());
    // covers: OMS-REG-PRCM-ITM-03.20
    assert_eq!(
        saved(quantity(
            "line",
            TenderLineQuantityInput {
                pack_size: Some(10.0),
                ..Default::default()
            }
        )),
        (Some(10.0), None, None)
    );
    assert!(is_incomplete());
    // covers: OMS-REG-PRCM-ITM-03.19
    assert_eq!(
        saved(quantity("line", TenderLineQuantityInput::default())),
        (None, None, None)
    );
    assert!(is_incomplete());
}

#[actix_rt::test]
async fn update_tender_line_quantity_rejections() {
    let test = setup(
        "update_tender_line_quantity_rejections",
        TenderStatus::Planning,
    )
    .await;
    let service = &test.service_provider.tender_line_service;
    test.seed_lines(&[(
        "line",
        &mock_item_a().id,
        LineQuantity::Packs {
            pack_size: 10.0,
            number_of_packs: 2,
        },
    )]);
    let rejected = |input| {
        service
            .update_tender_line(&test.context, &test.store_id, quantity("line", input))
            .unwrap_err()
    };
    use TenderLineQuantityError as Problem;
    use UpdateTenderLineError::InvalidQuantity;

    // covers: OMS-REG-PRCM-ITM-03.8
    assert_eq!(
        rejected(packs(10.0, 1.5)),
        InvalidQuantity(Problem::NumberOfPacksNotWhole)
    );
    // covers: OMS-REG-PRCM-ITM-03.9
    assert_eq!(
        rejected(packs(0.0, 1.0)),
        InvalidQuantity(Problem::PackSizeNotPositive)
    );
    assert_eq!(
        rejected(packs(10.0, -2.0)),
        InvalidQuantity(Problem::NumberOfPacksNotPositive)
    );
    assert_eq!(
        rejected(total_only(0.0)),
        InvalidQuantity(Problem::TotalQuantityNotPositive)
    );
    // covers: OMS-REG-PRCM-ITM-03.15
    assert_eq!(
        rejected(TenderLineQuantityInput {
            number_of_packs: Some(3.0),
            ..total_only(30.0)
        }),
        InvalidQuantity(Problem::NumberOfPacksWithoutPackSize)
    );
    // covers: OMS-REG-PRCM-ITM-03.7
    assert_eq!(
        rejected(TenderLineQuantityInput {
            total_quantity: Some(25.0),
            ..packs(10.0, 2.0)
        }),
        InvalidQuantity(Problem::TotalQuantityDoesNotMatchPacks)
    );
    // Nothing was saved.
    let line = test.line("line").unwrap();
    assert_eq!(
        (line.pack_size, line.number_of_packs, line.total_quantity),
        (Some(10.0), Some(2), Some(20.0))
    );
    assert!(test.logs(ActivityLogType::TenderLineChanged).is_empty());
}

#[actix_rt::test]
async fn update_tender_line_by_status() {
    let test = setup("update_tender_line_by_status", TenderStatus::Planning).await;
    let service = &test.service_provider.tender_line_service;
    test.seed_lines(&[("line", &mock_item_a().id, LineQuantity::None)]);
    let update = |input| service.update_tender_line(&test.context, &test.store_id, input);

    // covers: OMS-REG-PRCM-ITM-04.1
    // covers: OMS-REG-PRCM-ITM-04.2
    // covers: OMS-REG-PRCM-ITM-04.3
    let line = update(UpdateTenderLineInput {
        id: "line".to_string(),
        supply_conditions: set("Cold chain".to_string()),
        internal_comment: set("Check the budget".to_string()),
        estimated_price_per_unit: set(0.75),
        ..Default::default()
    })
    .unwrap();
    assert_eq!(line.supply_conditions.as_deref(), Some("Cold chain"));
    assert_eq!(line.internal_comment.as_deref(), Some("Check the budget"));
    assert_eq!(line.estimated_price_per_unit, Some(0.75));
    let listed = service
        .get_tender_lines(
            &test.context,
            &test.store_id,
            "tender",
            TenderLinesFilter::default(),
        )
        .unwrap();
    assert_eq!(listed[0].line, line);

    for status in [
        TenderStatus::Confirmed,
        TenderStatus::Advertised,
        TenderStatus::ResponsesReceived,
        TenderStatus::Evaluation,
        TenderStatus::NegotiationAndAward,
    ] {
        test.set_status(status);
        // covers: OMS-REG-PRCM-ITM-03.10
        assert_eq!(
            update(quantity("line", total_only(10.0))),
            Err(UpdateTenderLineError::TenderNotInPlanning),
            "{status:?}"
        );
        // A quantity that couldn't be saved anyway is rejected by the status first.
        assert_eq!(
            update(quantity("line", packs(10.0, 2.5))),
            Err(UpdateTenderLineError::TenderNotInPlanning),
            "{status:?}"
        );
        // covers: OMS-REG-PRCM-ITM-04.4
        assert_eq!(
            update(UpdateTenderLineInput {
                id: "line".to_string(),
                supply_conditions: set("Changed".to_string()),
                ..Default::default()
            }),
            Err(UpdateTenderLineError::TenderNotInPlanning),
            "{status:?}"
        );
        // covers: OMS-REG-PRCM-ITM-04.8
        assert_eq!(
            update(UpdateTenderLineInput {
                id: "line".to_string(),
                estimated_price_per_unit: set(2.0),
                ..Default::default()
            }),
            Err(UpdateTenderLineError::TenderNotInPlanning),
            "{status:?}"
        );
        // covers: OMS-REG-PRCM-ITM-04.5
        let comment = format!("Comment at {status:?}");
        let line = update(UpdateTenderLineInput {
            id: "line".to_string(),
            internal_comment: set(comment.clone()),
            // Unchanged values sent with it are accepted.
            supply_conditions: set("Cold chain".to_string()),
            ..Default::default()
        })
        .unwrap();
        assert_eq!(line.internal_comment, Some(comment));
    }
    let line = test.line("line").unwrap();
    assert_eq!(line.supply_conditions.as_deref(), Some("Cold chain"));
    assert_eq!(line.estimated_price_per_unit, Some(0.75));
    assert_eq!(line.total_quantity, None);

    // covers: OMS-REG-PRCM-ITM-04.6
    test.set_status(TenderStatus::Finalised);
    assert_eq!(
        update(UpdateTenderLineInput {
            id: "line".to_string(),
            internal_comment: set("Too late".to_string()),
            ..Default::default()
        }),
        Err(UpdateTenderLineError::TenderIsFinalised)
    );
    assert_eq!(
        update(quantity("line", packs(10.0, 2.5))),
        Err(UpdateTenderLineError::TenderIsFinalised)
    );
    assert_eq!(
        update(UpdateTenderLineInput {
            id: "missing".to_string(),
            ..Default::default()
        }),
        Err(UpdateTenderLineError::TenderLineDoesNotExist)
    );
}

#[actix_rt::test]
async fn update_tender_line_logs_the_change() {
    let test = setup("update_tender_line_logs_the_change", TenderStatus::Planning).await;
    let service = &test.service_provider.tender_line_service;
    test.seed_lines(&[
        ("first", &mock_item_b().id, LineQuantity::None),
        (
            "line",
            &mock_item_a().id,
            LineQuantity::Packs {
                pack_size: 10.0,
                number_of_packs: 2,
            },
        ),
    ]);

    service
        .update_tender_line(
            &test.context,
            &test.store_id,
            UpdateTenderLineInput {
                quantity: Some(packs(10.0, 5.0)),
                supply_conditions: set("Cold chain".to_string()),
                ..quantity("line", Default::default())
            },
        )
        .unwrap();
    // Saving the same values again changes nothing, so isn't logged.
    service
        .update_tender_line(
            &test.context,
            &test.store_id,
            quantity("line", packs(10.0, 5.0)),
        )
        .unwrap();

    // covers: OMS-REG-PRCM-ITM-03.18
    let logs = test.logs(ActivityLogType::TenderLineChanged);
    assert_eq!(logs.len(), 1);
    assert_eq!(logs[0].record_id.as_deref(), Some("tender"));
    assert_eq!(
        json(&logs[0].changed_from),
        json!({
            "number-of-packs": 2,
            "total-quantity": 20.0,
            "supply-conditions": null,
        })
    );
    assert_eq!(
        json(&logs[0].changed_to),
        json!({
            "line-number": 2,
            "item-code": mock_item_a().code,
            "item-name": mock_item_a().name,
            "number-of-packs": 5,
            "total-quantity": 50.0,
            "supply-conditions": "Cold chain",
        })
    );
}

#[actix_rt::test]
async fn update_tender_line_rejects_a_negative_estimated_price() {
    let test = setup(
        "update_tender_line_rejects_a_negative_estimated_price",
        TenderStatus::Planning,
    )
    .await;
    let service = &test.service_provider.tender_line_service;
    test.seed_lines(&[("line", &mock_item_a().id, LineQuantity::None)]);
    let update = |input| service.update_tender_line(&test.context, &test.store_id, input);
    let before = update(UpdateTenderLineInput {
        id: "line".to_string(),
        quantity: Some(packs(10.0, 2.0)),
        supply_conditions: set("Cold chain".to_string()),
        internal_comment: set("Check the budget".to_string()),
        estimated_price_per_unit: set(0.75),
    })
    .unwrap();
    let logged = test.logs(ActivityLogType::TenderLineChanged).len();

    // covers: OMS-REG-PRCM-ITM-04.9
    // The save is rejected as a whole: the quantity and notes sent with the price aren't saved.
    assert_eq!(
        update(UpdateTenderLineInput {
            id: "line".to_string(),
            quantity: Some(total_only(50.0)),
            supply_conditions: set("Changed".to_string()),
            internal_comment: set("Changed too".to_string()),
            estimated_price_per_unit: set(-1.0),
        }),
        Err(UpdateTenderLineError::NegativeEstimatedPrice)
    );
    assert_eq!(test.line("line"), Some(before.clone()));
    assert_eq!(test.logs(ActivityLogType::TenderLineChanged).len(), logged);

    // Zero is a price.
    let free = update(UpdateTenderLineInput {
        id: "line".to_string(),
        estimated_price_per_unit: set(0.0),
        ..Default::default()
    })
    .unwrap();
    assert_eq!(free.estimated_price_per_unit, Some(0.0));

    // After Planning the price can't change at all, so the status is what rejects it.
    test.set_status(TenderStatus::Confirmed);
    assert_eq!(
        update(UpdateTenderLineInput {
            id: "line".to_string(),
            estimated_price_per_unit: set(-1.0),
            ..Default::default()
        }),
        Err(UpdateTenderLineError::TenderNotInPlanning)
    );
}
