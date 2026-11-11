use repository::{
    EqualFilter, TenderLineRow, TenderLineRowRepository, TenderRowRepository, TenderStatus,
    mock::{mock_item_a, mock_item_b, mock_store_b},
};

use crate::{
    tender::test_util::{LineQuantity, tender_line_row, tender_row},
    tender_line::{
        ShownItemDetails, TenderLinesError, TenderLinesFilter,
        test_util::{HIDDEN_ITEM, TestSetup, UNIT_NAME, setup},
    },
};

fn listed(test: &TestSetup, filter: TenderLinesFilter) -> Vec<String> {
    test.service_provider
        .tender_line_service
        .get_tender_lines(&test.context, &test.store_id, "tender", filter)
        .unwrap()
        .into_iter()
        .map(|detail| detail.line.id)
        .collect()
}

fn seed(test: &TestSetup) {
    let item_a = mock_item_a().id;
    let item_b = mock_item_b().id;
    test.seed_lines(&[
        (
            "packs_a",
            &item_a,
            LineQuantity::Packs {
                pack_size: 10.0,
                number_of_packs: 2,
            },
        ),
        (
            "total_only_b",
            &item_b,
            LineQuantity::TotalOnly {
                total_quantity: 40.0,
            },
        ),
        ("no_quantity_a", &item_a, LineQuantity::None),
        (
            "pack_size_only_hidden",
            HIDDEN_ITEM,
            LineQuantity::PackSizeOnly { pack_size: 5.0 },
        ),
        (
            "packs_a_again",
            &item_a,
            LineQuantity::Packs {
                pack_size: 1.0,
                number_of_packs: 9,
            },
        ),
    ]);
}

#[actix_rt::test]
async fn tender_lines_list_and_marks() {
    let test = setup("tender_lines_list_and_marks", TenderStatus::Planning).await;
    let service = &test.service_provider.tender_line_service;
    seed(&test);
    // Another tender's line, numbered among this tender's.
    TenderRowRepository::new(&test.connection)
        .upsert_one(&tender_row("other", 2, TenderStatus::Planning))
        .unwrap();
    TenderLineRowRepository::new(&test.connection)
        .upsert_one(&tender_line_row(
            "other_line",
            "other",
            1,
            &mock_item_b().id,
            LineQuantity::None,
        ))
        .unwrap();

    // covers: OMS-REG-PRCM-ITM-01.1
    // covers: OMS-REG-PRCM-ITM-01.16
    assert_eq!(
        listed(&test, TenderLinesFilter::default()),
        [
            "packs_a",
            "total_only_b",
            "no_quantity_a",
            "pack_size_only_hidden",
            "packs_a_again"
        ]
    );

    // covers: OMS-REG-PRCM-ITM-01.2
    TenderLineRowRepository::new(&test.connection)
        .upsert_one(&TenderLineRow {
            supply_conditions: Some("Cold chain".to_string()),
            internal_comment: Some("Check the budget".to_string()),
            ..test.line("pack_size_only_hidden").unwrap()
        })
        .unwrap();
    let details = service
        .get_tender_lines(
            &test.context,
            &test.store_id,
            "tender",
            TenderLinesFilter::default(),
        )
        .unwrap();
    let hidden = &details[3];
    assert_eq!(hidden.line.line_number, 4);
    assert_eq!(
        hidden.item,
        ShownItemDetails {
            item_code: "hidden".to_string(),
            item_name: "Hidden item".to_string(),
            unit_name: Some(UNIT_NAME.to_string()),
            product_specifications: None,
        }
    );
    assert_eq!(
        (
            hidden.line.pack_size,
            hidden.line.number_of_packs,
            hidden.line.total_quantity
        ),
        (Some(5.0), None, None)
    );
    assert_eq!(hidden.line.supply_conditions.as_deref(), Some("Cold chain"));
    assert_eq!(
        hidden.line.internal_comment.as_deref(),
        Some("Check the budget")
    );

    // A line with no total is incomplete; one with a total and no pack size isn't.
    // covers: OMS-REG-PRCM-ITM-01.7
    // covers: OMS-REG-PRCM-ITM-03.19
    // covers: OMS-REG-PRCM-ITM-03.20
    assert_eq!(
        details
            .iter()
            .map(|detail| detail.is_incomplete)
            .collect::<Vec<_>>(),
        [false, false, true, true, false]
    );
    assert_eq!(
        listed(
            &test,
            TenderLinesFilter {
                is_incomplete: Some(true),
                ..Default::default()
            }
        ),
        ["no_quantity_a", "pack_size_only_hidden"]
    );

    // A line whose item is on another line names the other lines. The other tender's line for
    // item B doesn't make this tender's line a duplicate.
    assert_eq!(
        details
            .iter()
            .map(|detail| detail.duplicate_line_numbers.clone())
            .collect::<Vec<_>>(),
        [vec![3, 5], vec![], vec![1, 5], vec![], vec![1, 3]]
    );
    assert_eq!(
        listed(
            &test,
            TenderLinesFilter {
                is_duplicate: Some(true),
                ..Default::default()
            }
        ),
        ["packs_a", "no_quantity_a", "packs_a_again"]
    );
    // Duplicates are found among every line, whichever are listed.
    assert_eq!(
        listed(
            &test,
            TenderLinesFilter {
                is_duplicate: Some(true),
                is_incomplete: Some(true),
                ..Default::default()
            }
        ),
        ["no_quantity_a"]
    );

    // Search by part of the item's code or name, in any letter case.
    let search = |text: &str| {
        listed(
            &test,
            TenderLinesFilter {
                code_or_name: Some(text.to_string()),
                ..Default::default()
            },
        )
    };
    assert_eq!(search("ITEM_B"), ["total_only_b"]);
    assert_eq!(search("hidden it"), ["pack_size_only_hidden"]);
    assert_eq!(
        listed(
            &test,
            TenderLinesFilter {
                id: Some(EqualFilter::equal_to("packs_a_again".to_string())),
                ..Default::default()
            }
        ),
        ["packs_a_again"]
    );

    assert_eq!(
        service.get_tender_lines(
            &test.context,
            &mock_store_b().id,
            "tender",
            TenderLinesFilter::default()
        ),
        Err(TenderLinesError::NotThisStoreTender)
    );
}

#[actix_rt::test]
async fn tender_lines_show_frozen_item_details_once_confirmed() {
    let test = setup(
        "tender_lines_show_frozen_item_details_once_confirmed",
        TenderStatus::Planning,
    )
    .await;
    let service = &test.service_provider.tender_line_service;
    test.seed_lines(&[("line", HIDDEN_ITEM, LineQuantity::None)]);
    TenderLineRowRepository::new(&test.connection)
        .upsert_one(&TenderLineRow {
            item_name: Some("Name at confirmation".to_string()),
            unit_name: Some("Box".to_string()),
            product_specifications: Some("500 mg".to_string()),
            ..test.line("line").unwrap()
        })
        .unwrap();
    let shown = || {
        service
            .get_tender_lines(
                &test.context,
                &test.store_id,
                "tender",
                TenderLinesFilter::default(),
            )
            .unwrap()[0]
            .item
            .clone()
    };

    // In Planning the line shows the item's current details.
    assert_eq!(shown().item_name, "Hidden item");
    assert_eq!(shown().unit_name.as_deref(), Some(UNIT_NAME));
    assert_eq!(shown().product_specifications, None);

    test.set_status(TenderStatus::Confirmed);
    assert_eq!(
        shown(),
        ShownItemDetails {
            item_code: "hidden".to_string(),
            item_name: "Name at confirmation".to_string(),
            unit_name: Some("Box".to_string()),
            product_specifications: Some("500 mg".to_string()),
        }
    );
}
