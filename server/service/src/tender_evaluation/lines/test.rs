use repository::{
    TenderRowRepository, TenderStatus,
    mock::{MockDataInserts, mock_name_a, mock_store_b},
    test_db::setup_all,
};

use crate::{
    service_provider::ServiceProvider,
    tender::test_util::tender_at_status,
    tender_evaluation::{
        PreferredQuoteState, TenderEvaluationLineView, TenderEvaluationLines,
        TenderEvaluationLinesInput, TenderEvaluationReadError, TenderEvaluationSummary,
        test_data::{TENDER, line, seed_evaluation_tender},
    },
};

fn line_ids(lines: &TenderEvaluationLines) -> Vec<String> {
    lines
        .lines
        .iter()
        .map(|line| line.line.id.clone())
        .collect()
}

fn ids(numbers: &[i64]) -> Vec<String> {
    numbers.iter().map(|number| line(*number)).collect()
}

#[actix_rt::test]
async fn tender_evaluation_lines_states_and_counts() {
    let (_, connection, connection_manager, _) = setup_all(
        "tender_evaluation_lines_states_and_counts",
        MockDataInserts::all(),
    )
    .await;
    seed_evaluation_tender(&connection);
    let service_provider = ServiceProvider::new(connection_manager);
    let ctx = service_provider.basic_context().unwrap();
    let service = &service_provider.tender_evaluation_service;
    let store_id = &repository::mock::mock_store_a().id;

    let result = service
        .get_tender_evaluation_lines(
            &ctx,
            store_id,
            TenderEvaluationLinesInput {
                tender_id: TENDER.to_string(),
                ..Default::default()
            },
            util::date_now(),
        )
        .unwrap();

    // covers: OMS-REG-PRCM-EVL-07.3
    // Every line, in line-number order, though saved out of it.
    assert_eq!(line_ids(&result), ids(&[1, 2, 3, 4, 5]));

    let lines = &result.lines;
    let states: Vec<PreferredQuoteState> = lines
        .iter()
        .map(|line| line.preferred_quote_state)
        .collect();
    assert_eq!(
        states,
        vec![
            // covers: OMS-REG-PRCM-EVL-07.5
            PreferredQuoteState::NoQuotesReceived,
            // covers: OMS-REG-PRCM-EVL-07.7
            PreferredQuoteState::NotEvaluated,
            // covers: OMS-REG-PRCM-EVL-07.6
            PreferredQuoteState::NoPreferredQuote,
            PreferredQuoteState::Preferred,
            PreferredQuoteState::Preferred,
        ]
    );

    // covers: OMS-REG-PRCM-EVL-07.4
    let preferred = lines[3].preferred_quote().unwrap();
    assert_eq!(preferred.quote.id, "q4a");
    assert_eq!(preferred.supplier_name, mock_name_a().name);
    assert!(lines[0].preferred_quote().is_none());
    assert!(lines[2].preferred_quote().is_none());

    // covers: OMS-REG-PRCM-EVL-07.19
    // The preferred quote's manufacturer, offered packs, pack size and quantity.
    assert_eq!(preferred.quote.manufacturer, "Preferred Labs");
    assert_eq!(preferred.quote.offered_number_of_packs, 12.0);
    assert_eq!(preferred.quote.offered_pack_size, 25.0);
    assert_eq!(preferred.figures.offered_quantity, 300.0);

    // covers: OMS-REG-PRCM-EVL-07.8
    // How many quotes are evaluated, out of how many, and whether all are.
    let counts: Vec<(u32, u32, bool)> = lines
        .iter()
        .map(|line| {
            (
                line.evaluated_count,
                line.quote_count(),
                line.is_evaluated(),
            )
        })
        .collect();
    assert_eq!(
        counts,
        vec![
            (0, 0, false),
            (0, 2, false),
            (2, 3, false),
            (3, 3, true),
            (2, 3, false),
        ]
    );
    let line_3 = &lines[2];
    assert_eq!(
        (
            line_3.acceptable_count,
            line_3.disqualified_count,
            line_3.supplier_count
        ),
        (1, 1, 3)
    );
    // Line 5's three quotes come from two suppliers.
    assert_eq!(lines[4].supplier_count, 2);

    // covers: OMS-REG-PRCM-EVL-07.9
    // covers: OMS-REG-PRCM-EVL-09.3
    // A direct-contracting tender's summary counts the lines with at least one acceptable
    // quote (lines 3, 4 and 5; line 2's quotes are not evaluated), over every line.
    assert_eq!(
        result.summary,
        TenderEvaluationSummary {
            line_count: 5,
            lines_with_no_quotes: 1,
            lines_with_quotes: 4,
            evaluated_lines: 1,
            lines_with_preferred_quote: 2,
            lines_with_acceptable_quote: 3,
        }
    );
}

#[actix_rt::test]
async fn tender_evaluation_lines_views_and_search() {
    let (_, connection, connection_manager, _) = setup_all(
        "tender_evaluation_lines_views_and_search",
        MockDataInserts::all(),
    )
    .await;
    seed_evaluation_tender(&connection);
    let service_provider = ServiceProvider::new(connection_manager);
    let ctx = service_provider.basic_context().unwrap();
    let service = &service_provider.tender_evaluation_service;
    let store_id = &repository::mock::mock_store_a().id;
    let list = |view: Option<TenderEvaluationLineView>, search: Option<&str>| {
        service
            .get_tender_evaluation_lines(
                &ctx,
                store_id,
                TenderEvaluationLinesInput {
                    tender_id: TENDER.to_string(),
                    view,
                    item_code_or_name: search.map(str::to_string),
                },
                util::date_now(),
            )
            .unwrap()
    };

    assert_eq!(
        line_ids(&list(Some(TenderEvaluationLineView::AllLines), None)),
        ids(&[1, 2, 3, 4, 5])
    );
    // covers: OMS-REG-PRCM-EVL-07.10
    assert_eq!(
        line_ids(&list(
            Some(TenderEvaluationLineView::LinesWithNoQuotes),
            None
        )),
        ids(&[1])
    );
    // covers: OMS-REG-PRCM-EVL-07.11
    assert_eq!(
        line_ids(&list(
            Some(TenderEvaluationLineView::QuotesStillToEvaluate),
            None
        )),
        ids(&[2, 3, 5])
    );
    // covers: OMS-REG-PRCM-EVL-07.12
    assert_eq!(
        line_ids(&list(
            Some(TenderEvaluationLineView::NoPreferredQuoteYet),
            None
        )),
        ids(&[2, 3])
    );
    // covers: OMS-REG-PRCM-EVL-07.13
    // Line 5's preferred quote has a cheaper quote not yet evaluated beside it. Line 4's
    // only cheaper quote is disqualified, so line 4 isn't listed.
    let cheapest_not_preferred = list(
        Some(TenderEvaluationLineView::CheapestQuoteNotPreferred),
        None,
    );
    assert_eq!(line_ids(&cheapest_not_preferred), ids(&[5]));
    assert!(cheapest_not_preferred.lines[0].preferred_is_not_cheapest);

    // covers: OMS-REG-PRCM-EVL-07.16
    // By item code, then by item name (line 4's item D is named "Item E").
    let by_code = list(None, Some("item_b_code"));
    assert_eq!(line_ids(&by_code), ids(&[2]));
    assert_eq!(line_ids(&list(None, Some("item c"))), ids(&[3]));
    assert_eq!(line_ids(&list(None, Some("Item E"))), ids(&[4]));
    // The search and the view narrow the list together.
    assert_eq!(
        line_ids(&list(
            Some(TenderEvaluationLineView::LinesWithNoQuotes),
            Some("item_b_code")
        )),
        Vec::<String>::new()
    );
    // The summary counts the whole tender whatever the search.
    assert_eq!(by_code.summary.line_count, 5);
    // A blank search lists every line.
    assert_eq!(line_ids(&list(None, Some("  "))), ids(&[1, 2, 3, 4, 5]));
}

#[actix_rt::test]
async fn tender_evaluation_lines_only_for_the_stores_tender() {
    let (_, connection, connection_manager, _) = setup_all(
        "tender_evaluation_lines_only_for_the_stores_tender",
        MockDataInserts::all(),
    )
    .await;
    TenderRowRepository::new(&connection)
        .upsert_one(&tender_at_status(
            "other_store_tender",
            2,
            TenderStatus::Evaluation,
        ))
        .unwrap();
    let service_provider = ServiceProvider::new(connection_manager);
    let ctx = service_provider.basic_context().unwrap();
    let service = &service_provider.tender_evaluation_service;

    let input = |tender_id: &str| TenderEvaluationLinesInput {
        tender_id: tender_id.to_string(),
        ..Default::default()
    };
    assert_eq!(
        service.get_tender_evaluation_lines(
            &ctx,
            &mock_store_b().id,
            input("other_store_tender"),
            util::date_now()
        ),
        Err(TenderEvaluationReadError::TenderDoesNotExist)
    );
    assert_eq!(
        service.get_tender_evaluation_lines(
            &ctx,
            &mock_store_b().id,
            input("no_such_tender"),
            util::date_now()
        ),
        Err(TenderEvaluationReadError::TenderDoesNotExist)
    );
}
