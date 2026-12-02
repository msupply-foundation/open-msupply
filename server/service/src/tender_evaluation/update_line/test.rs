use chrono::FixedOffset;
use repository::{
    ActivityLogType, StorageConnection, TenderLineRowRepository, TenderQuoteEvaluationOutcome,
    TenderSourcingType, TenderStatus,
    mock::{MockDataInserts, currency_b, mock_store_b},
    test_db::setup_all,
};
use serde_json::{Value, json};

use super::{UpdateTenderLineEvaluationError as Error, UpdateTenderLineEvaluationInput};
use crate::{
    NullableUpdate,
    service_provider::{ServiceContext, ServiceProvider},
    tender::{common::is_high_risk_tender_log, test_util::tender_logs},
    tender_evaluation::{
        EvaluateTenderQuoteInput,
        evaluate_quote::evaluate_tender_quote,
        read::EvaluationLine,
        write_test_data::{
            LINE_1, LINE_2, QUOTES, a_minute_ago, in_an_hour, line_row, part_id,
            priced_eur_rate_date, ranks, seed_judged_tender, seed_priced_tender, store_a_context,
        },
    },
    tender_exchange_rate::{
        TenderExchangeRateChange, TenderExchangeRateService, TenderExchangeRateServiceTrait,
        UpdateTenderExchangeRatesInput,
    },
};

const TENDER: &str = "noted";

fn note(line: &str, text: Option<&str>) -> UpdateTenderLineEvaluationInput {
    UpdateTenderLineEvaluationInput {
        tender_id: TENDER.to_string(),
        id: part_id(TENDER, line),
        evaluation_note: Some(NullableUpdate {
            value: text.map(str::to_string),
        }),
        ..Default::default()
    }
}

fn return_to_cost_order(line: &str) -> UpdateTenderLineEvaluationInput {
    UpdateTenderLineEvaluationInput {
        tender_id: TENDER.to_string(),
        id: part_id(TENDER, line),
        return_to_cost_order: Some(true),
        ..Default::default()
    }
}

fn update(
    context: &ServiceContext,
    input: UpdateTenderLineEvaluationInput,
) -> Result<EvaluationLine, Error> {
    super::update_tender_line_evaluation(context, &context.store_id, input, util::date_now())
}

fn saved_note(connection: &StorageConnection, line: &str) -> Option<String> {
    TenderLineRowRepository::new(connection)
        .find_one_by_id_any_store(&part_id(TENDER, line))
        .unwrap()
        .unwrap()
        .evaluation_note
}

fn parse(text: &Option<String>) -> Value {
    text.as_deref()
        .map(|text| serde_json::from_str(text).unwrap())
        .unwrap_or(Value::Null)
}

#[actix_rt::test]
async fn the_evaluation_note_is_kept_and_logged() {
    let (_, connection, connection_manager, _) =
        setup_all("update_line_evaluation_note", MockDataInserts::all()).await;
    seed_judged_tender(
        &connection,
        TENDER,
        TenderStatus::Evaluation,
        TenderSourcingType::Competitive,
        a_minute_ago(),
    );
    let service_provider = ServiceProvider::new(connection_manager);
    let context = store_a_context(&service_provider);
    let entries = || {
        tender_logs(
            &connection,
            TENDER,
            ActivityLogType::TenderLineEvaluationChanged,
        )
    };

    // covers: OMS-REG-PRCM-EVL-04.17
    let line = update(&context, note(LINE_1, Some("Panel chose the 20s"))).unwrap();
    assert_eq!(
        saved_note(&connection, LINE_1).as_deref(),
        Some("Panel chose the 20s")
    );
    // The line comes back with its note and its quotes.
    assert_eq!(
        line.line.evaluation_note.as_deref(),
        Some("Panel chose the 20s")
    );
    assert_eq!(line.quotes.len(), 4);
    // Only that line's note changed.
    assert_eq!(saved_note(&connection, LINE_2), None);

    // covers: OMS-REG-PRCM-EVL-04.16
    update(&context, note(LINE_1, Some("Panel chose name_b"))).unwrap();
    let logged = entries();
    assert_eq!(logged.len(), 2);
    assert_eq!(
        parse(&logged[1].changed_from),
        json!({ "evaluation-note": "Panel chose the 20s" })
    );
    assert_eq!(
        parse(&logged[1].changed_to),
        json!({
            "line-number": 1,
            "item-code": "item_a_code",
            "item-name": "Item A (confirmed)",
            "evaluation-note": "Panel chose name_b",
        })
    );
    assert_eq!(logged[1].record_id.as_deref(), Some(TENDER));
    assert!(!is_high_risk_tender_log(&logged[1].r#type));

    // Blank text clears the note; the same note again changes and logs nothing.
    update(&context, note(LINE_1, Some(" "))).unwrap();
    assert_eq!(saved_note(&connection, LINE_1), None);
    update(&context, note(LINE_1, None)).unwrap();
    assert_eq!(entries().len(), 3);
    // A line with no quotes can have a note too.
    update(&context, note(LINE_2, Some("Nobody quoted"))).unwrap();
    assert_eq!(
        saved_note(&connection, LINE_2).as_deref(),
        Some("Nobody quoted")
    );
    // A note doesn't move a tender in Responses Received on.
    seed_judged_tender(
        &connection,
        TENDER,
        TenderStatus::ResponsesReceived,
        TenderSourcingType::Competitive,
        a_minute_ago(),
    );
    update(&context, note(LINE_1, Some("Waiting for the panel"))).unwrap();
    assert!(tender_logs(&connection, TENDER, ActivityLogType::TenderEvaluation).is_empty());
}

#[actix_rt::test]
async fn the_note_follows_the_evaluation_window() {
    let (_, connection, connection_manager, _) =
        setup_all("update_line_evaluation_window", MockDataInserts::all()).await;
    let service_provider = ServiceProvider::new(connection_manager);
    let context = store_a_context(&service_provider);
    let seed = |status, deadline| {
        seed_judged_tender(
            &connection,
            TENDER,
            status,
            TenderSourcingType::Competitive,
            deadline,
        )
    };

    let deadline = in_an_hour();
    seed(TenderStatus::ResponsesReceived, deadline);
    // covers: OMS-REG-PRCM-EVL-04.27
    assert_eq!(
        update(&context, note(LINE_1, Some("Too early"))),
        Err(Error::ResponseDeadlineNotPassed {
            response_deadline: deadline
        })
    );
    assert_eq!(saved_note(&connection, LINE_1), None);
    // covers: OMS-REG-PRCM-EVL-04.27
    assert_eq!(
        update(&context, return_to_cost_order(LINE_1)),
        Err(Error::ResponseDeadlineNotPassed {
            response_deadline: deadline
        })
    );

    seed(TenderStatus::NegotiationAndAward, a_minute_ago());
    update(&context, note(LINE_1, Some("Still open"))).unwrap();

    seed(TenderStatus::Finalised, a_minute_ago());
    assert_eq!(
        update(&context, note(LINE_1, Some("Too late"))),
        Err(Error::TenderIsFinalised)
    );
    assert_eq!(
        update(&context, return_to_cost_order(LINE_1)),
        Err(Error::TenderIsFinalised)
    );
    seed(TenderStatus::Confirmed, a_minute_ago());
    assert_eq!(
        update(&context, note(LINE_1, Some("No quotes yet"))),
        Err(Error::EvaluationNotStarted)
    );

    seed(TenderStatus::Evaluation, a_minute_ago());
    let other_store = service_provider
        .context(mock_store_b().id, context.user_id.clone())
        .unwrap();
    assert_eq!(
        update(&other_store, note(LINE_1, Some("Not mine"))),
        Err(Error::TenderDoesNotExist)
    );
    seed_judged_tender(
        &connection,
        "other_tender",
        TenderStatus::Evaluation,
        TenderSourcingType::Competitive,
        a_minute_ago(),
    );
    assert_eq!(
        update(
            &context,
            UpdateTenderLineEvaluationInput {
                id: part_id("other_tender", LINE_1),
                ..note(LINE_1, Some("Another tender's line"))
            }
        ),
        Err(Error::TenderLineDoesNotExist)
    );
}

#[actix_rt::test]
async fn returning_a_line_to_cost_order() {
    let (_, connection, connection_manager, _) =
        setup_all("update_line_return_to_cost_order", MockDataInserts::all()).await;
    seed_priced_tender(
        &connection,
        TENDER,
        TenderStatus::Evaluation,
        TenderSourcingType::Competitive,
        a_minute_ago(),
    );
    let service_provider = ServiceProvider::new(connection_manager);
    let context = store_a_context(&service_provider);
    let [a1, _, b, c] = QUOTES;
    let quote = |name: &str| EvaluateTenderQuoteInput {
        tender_id: TENDER.to_string(),
        id: part_id(TENDER, name),
        ..Default::default()
    };
    for name in QUOTES {
        evaluate_tender_quote(
            &context,
            &context.store_id,
            EvaluateTenderQuoteInput {
                evaluation_outcome: Some(TenderQuoteEvaluationOutcome::Acceptable),
                ..quote(name)
            },
            util::date_now(),
        )
        .unwrap();
    }
    let entries = || {
        tender_logs(
            &connection,
            TENDER,
            ActivityLogType::TenderLineEvaluationChanged,
        )
    };

    // A line in cost order already: returning it changes and logs nothing.
    update(&context, return_to_cost_order(LINE_1)).unwrap();
    assert!(entries().is_empty());

    // name_c's quote ranked first by hand, then name_a's first ranked last.
    for (name, rank) in [(c, 1), (a1, 4)] {
        evaluate_tender_quote(
            &context,
            &context.store_id,
            EvaluateTenderQuoteInput {
                rank: Some(rank),
                ..quote(name)
            },
            util::date_now(),
        )
        .unwrap();
    }
    assert_eq!(
        ranks(&connection, TENDER),
        [Some(4), Some(3), Some(2), Some(1)]
    );
    assert_eq!(entries().len(), 1);

    // covers: OMS-REG-PRCM-EVL-05.15
    let line = update(&context, return_to_cost_order(LINE_1)).unwrap();
    assert_eq!(
        ranks(&connection, TENDER),
        [Some(2), Some(3), Some(1), Some(4)]
    );
    assert!(!line_row(&connection, &part_id(TENDER, LINE_1)).is_ranked_by_hand);
    // The returned line holds the ranks the server moved.
    let returned_b = line
        .quotes
        .iter()
        .find(|returned| returned.quote.id == part_id(TENDER, b))
        .unwrap();
    assert_eq!(returned_b.quote.rank, Some(1));
    assert!(!line.line.is_ranked_by_hand);

    // covers: OMS-REG-PRCM-EVL-05.17
    let logged = entries();
    assert_eq!(logged.len(), 2);
    assert_eq!(
        parse(&logged[1].changed_from),
        json!({ "is-ranked-by-hand": true })
    );
    assert_eq!(
        parse(&logged[1].changed_to),
        json!({
            "line-number": 1,
            "item-code": "item_a_code",
            "item-name": "Item A (confirmed)",
            "is-ranked-by-hand": false,
        })
    );
    // Only the line's entry: the ranks it moved have none.
    // covers: OMS-REG-PRCM-EVL-05.17
    let quote_entries = tender_logs(&connection, TENDER, ActivityLogType::TenderQuoteEvaluated);
    assert_eq!(quote_entries.len(), 4 + 2);

    // From then on the line follows cost: a rate change re-ranks it again. EUR from 2 to 5 makes
    // name_b's quote the dearest.
    // covers: OMS-REG-PRCM-EVL-05.16
    TenderExchangeRateService
        .update_tender_exchange_rates(
            &context,
            &context.store_id,
            UpdateTenderExchangeRatesInput {
                tender_id: TENDER.to_string(),
                rates: vec![TenderExchangeRateChange {
                    currency_id: currency_b().id,
                    rate: 5.0,
                    rate_date: priced_eur_rate_date(),
                }],
            },
            &FixedOffset::east_opt(0).unwrap(),
        )
        .unwrap();
    assert_eq!(
        ranks(&connection, TENDER),
        [Some(1), Some(2), Some(4), Some(3)]
    );
}
