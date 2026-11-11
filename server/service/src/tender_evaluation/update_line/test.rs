use repository::{
    ActivityLogType, StorageConnection, TenderLineRowRepository, TenderSourcingType, TenderStatus,
    mock::{MockDataInserts, mock_store_b},
    test_db::setup_all,
};
use serde_json::{Value, json};

use super::{UpdateTenderLineEvaluationError as Error, UpdateTenderLineEvaluationInput};
use crate::{
    NullableUpdate,
    service_provider::{ServiceContext, ServiceProvider},
    tender::{common::is_high_risk_tender_log, test_util::tender_logs},
    tender_evaluation::{
        read::EvaluationLine,
        write_test_data::{
            LINE_1, LINE_2, a_minute_ago, in_an_hour, part_id, seed_judged_tender, store_a_context,
        },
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
    }
}

fn update(
    context: &ServiceContext,
    input: UpdateTenderLineEvaluationInput,
) -> Result<EvaluationLine, Error> {
    super::update_tender_line_evaluation(context, &context.store_id, input)
}

fn saved_note(connection: &StorageConnection, line: &str) -> Option<String> {
    TenderLineRowRepository::new(connection)
        .find_one_by_id(&part_id(TENDER, line))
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
    assert_eq!(
        update(&context, note(LINE_1, Some("Too early"))),
        Err(Error::ResponseDeadlineNotPassed {
            response_deadline: deadline
        })
    );
    assert_eq!(saved_note(&connection, LINE_1), None);

    seed(TenderStatus::NegotiationAndAward, a_minute_ago());
    update(&context, note(LINE_1, Some("Still open"))).unwrap();

    seed(TenderStatus::Finalised, a_minute_ago());
    assert_eq!(
        update(&context, note(LINE_1, Some("Too late"))),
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
        Err(Error::NotThisStoreTender)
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
