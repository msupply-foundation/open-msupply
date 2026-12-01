use repository::{
    ActivityLogType, StorageConnection, TenderQuoteEvaluationOutcome, TenderSourcingType,
    TenderStatus,
    mock::{MockDataInserts, mock_store_b},
    test_db::setup_all,
};
use serde_json::{Value, json};

use super::{EvaluateTenderQuoteError as Error, EvaluateTenderQuoteInput};
use crate::{
    NullableUpdate,
    service_provider::{ServiceContext, ServiceProvider},
    tender::{common::is_high_risk_tender_log, test_util::tender_logs},
    tender_evaluation::{
        read::EvaluationLine,
        write_test_data::{
            LINE_1, QUOTES, a_minute_ago, in_an_hour, part_id, quote_row, seed_judged_tender,
            store_a_context, tender,
        },
    },
};

use TenderQuoteEvaluationOutcome::{Acceptable, Disqualified, NotEvaluated};

const TENDER: &str = "judged";

fn q(name: &str) -> String {
    part_id(TENDER, name)
}

fn outcome(quote: &str, outcome: TenderQuoteEvaluationOutcome) -> EvaluateTenderQuoteInput {
    EvaluateTenderQuoteInput {
        tender_id: TENDER.to_string(),
        id: q(quote),
        evaluation_outcome: Some(outcome),
        ..Default::default()
    }
}

fn preferred(quote: &str, is_preferred: bool) -> EvaluateTenderQuoteInput {
    EvaluateTenderQuoteInput {
        tender_id: TENDER.to_string(),
        id: q(quote),
        is_preferred: Some(is_preferred),
        ..Default::default()
    }
}

fn comment(quote: &str, text: Option<&str>) -> EvaluateTenderQuoteInput {
    EvaluateTenderQuoteInput {
        tender_id: TENDER.to_string(),
        id: q(quote),
        evaluator_comment: Some(NullableUpdate {
            value: text.map(str::to_string),
        }),
        ..Default::default()
    }
}

fn evaluate(
    context: &ServiceContext,
    input: EvaluateTenderQuoteInput,
) -> Result<EvaluationLine, Error> {
    super::evaluate_tender_quote(context, &context.store_id, input, util::date_now())
}

/// Each quote's outcome and preferred mark, in [`QUOTES`] order.
fn marks(connection: &StorageConnection) -> Vec<(TenderQuoteEvaluationOutcome, bool)> {
    QUOTES
        .iter()
        .map(|quote| {
            let row = quote_row(connection, &q(quote));
            (row.evaluation_outcome, row.is_preferred)
        })
        .collect()
}

fn parse(text: &Option<String>) -> Value {
    text.as_deref()
        .map(|text| serde_json::from_str(text).unwrap())
        .unwrap_or(Value::Null)
}

#[actix_rt::test]
async fn outcomes_and_the_preferred_mark() {
    let (_, connection, connection_manager, _) = setup_all(
        "evaluate_quote_outcomes_and_preferred",
        MockDataInserts::all(),
    )
    .await;
    seed_judged_tender(
        &connection,
        TENDER,
        TenderStatus::Evaluation,
        TenderSourcingType::Competitive,
        a_minute_ago(),
    );
    let service_provider = ServiceProvider::new(connection_manager);
    let context = store_a_context(&service_provider);
    let [a1, a2, b, c] = QUOTES;

    // covers: OMS-REG-PRCM-EVL-04.1
    evaluate(&context, outcome(a1, Acceptable)).unwrap();
    // covers: OMS-REG-PRCM-EVL-04.2
    evaluate(&context, outcome(a2, Disqualified)).unwrap();
    assert_eq!(
        marks(&connection),
        vec![
            (Acceptable, false),
            (Disqualified, false),
            (NotEvaluated, false),
            (NotEvaluated, false)
        ]
    );

    // Preferring a quote not yet evaluated marks it acceptable too.
    // covers: OMS-REG-PRCM-EVL-04.4
    // covers: OMS-REG-PRCM-01.14
    let line = evaluate(&context, preferred(b, true)).unwrap();
    assert_eq!(quote_row(&connection, &q(b)).evaluation_outcome, Acceptable);
    assert!(quote_row(&connection, &q(b)).is_preferred);
    // The line comes back with the mark on it.
    assert_eq!(line.line.id, q(LINE_1));
    assert_eq!(line.preferred_quote().unwrap().quote.id, q(b));

    // Preferring another takes the mark from the first, which stays acceptable.
    // covers: OMS-REG-PRCM-EVL-04.6
    // covers: OMS-REG-PRCM-EVL-04.7
    // covers: OMS-REG-PRCM-01.15
    let line = evaluate(&context, preferred(a1, true)).unwrap();
    assert_eq!(
        marks(&connection),
        vec![
            (Acceptable, true),
            (Disqualified, false),
            (Acceptable, false),
            (NotEvaluated, false)
        ]
    );
    // The returned line holds the mark the server moved as well as the one changed.
    let returned: Vec<_> = line
        .quotes
        .iter()
        .filter(|quote| quote.quote.is_preferred)
        .map(|quote| quote.quote.id.clone())
        .collect();
    assert_eq!(returned, vec![q(a1)]);
    // Preferring a disqualified quote makes it the line's one preferred quote, acceptable.
    evaluate(&context, preferred(a2, true)).unwrap();
    assert_eq!(
        marks(&connection),
        vec![
            (Acceptable, false),
            (Acceptable, true),
            (Acceptable, false),
            (NotEvaluated, false)
        ]
    );

    // Removing the mark leaves the quote acceptable.
    // covers: OMS-REG-PRCM-EVL-04.8
    evaluate(&context, preferred(a2, false)).unwrap();
    assert_eq!(marks(&connection)[1], (Acceptable, false));

    // Disqualifying the preferred quote takes its mark.
    // covers: OMS-REG-PRCM-EVL-04.9
    evaluate(&context, preferred(c, true)).unwrap();
    evaluate(&context, outcome(c, Disqualified)).unwrap();
    assert_eq!(marks(&connection)[3], (Disqualified, false));

    // Setting the preferred quote back to not evaluated takes its mark.
    // covers: OMS-REG-PRCM-EVL-04.10
    evaluate(&context, preferred(b, true)).unwrap();
    evaluate(&context, outcome(b, NotEvaluated)).unwrap();
    assert_eq!(marks(&connection)[2], (NotEvaluated, false));

    // Acceptable and disqualified quotes go back to not evaluated.
    // covers: OMS-REG-PRCM-EVL-04.3
    evaluate(&context, outcome(a1, NotEvaluated)).unwrap();
    evaluate(&context, outcome(c, NotEvaluated)).unwrap();
    assert_eq!(marks(&connection)[0], (NotEvaluated, false));
    assert_eq!(marks(&connection)[3], (NotEvaluated, false));

    // Never more than one preferred quote on the line, and never one that isn't acceptable.
    for quote in QUOTES {
        evaluate(&context, preferred(quote, true)).unwrap();
        let marks = marks(&connection);
        assert_eq!(marks.iter().filter(|(_, preferred)| *preferred).count(), 1);
        assert!(
            marks
                .iter()
                .all(|(outcome, preferred)| !preferred || *outcome == Acceptable)
        );
    }

    // Preferred with another outcome in one change contradicts itself.
    assert_eq!(
        evaluate(
            &context,
            EvaluateTenderQuoteInput {
                is_preferred: Some(true),
                ..outcome(a1, Disqualified)
            }
        ),
        Err(Error::PreferredMustBeAcceptable)
    );
    // Preferred and acceptable together is what preferring does.
    evaluate(
        &context,
        EvaluateTenderQuoteInput {
            is_preferred: Some(true),
            ..outcome(a1, Acceptable)
        },
    )
    .unwrap();
    assert_eq!(marks(&connection)[0], (Acceptable, true));
}

#[actix_rt::test]
async fn the_first_outcome_moves_the_tender_to_evaluation() {
    let (_, connection, connection_manager, _) =
        setup_all("evaluate_quote_first_outcome_moves", MockDataInserts::all()).await;
    seed_judged_tender(
        &connection,
        TENDER,
        TenderStatus::ResponsesReceived,
        TenderSourcingType::Competitive,
        a_minute_ago(),
    );
    let service_provider = ServiceProvider::new(connection_manager);
    let context = store_a_context(&service_provider);
    let [a1, a2, b, _] = QUOTES;

    // A comment isn't an outcome: the tender stays in Responses Received.
    evaluate(&context, comment(a1, Some("Check the pack"))).unwrap();
    // Setting a quote not evaluated to not evaluated records nothing either.
    evaluate(&context, outcome(a2, NotEvaluated)).unwrap();
    let unchanged = tender(&connection, TENDER);
    assert_eq!(unchanged.status, TenderStatus::ResponsesReceived);
    assert_eq!(unchanged.evaluation_datetime, None);

    // covers: OMS-REG-PRCM-02.8
    evaluate(&context, outcome(a1, Disqualified)).unwrap();
    let moved = tender(&connection, TENDER);
    assert_eq!(moved.status, TenderStatus::Evaluation);
    assert!(moved.evaluation_datetime.is_some());
    let entries = tender_logs(&connection, TENDER, ActivityLogType::TenderEvaluation);
    assert_eq!(entries.len(), 1);
    assert_eq!(
        parse(&entries[0].changed_from),
        json!({ "status": "RESPONSES_RECEIVED" })
    );
    assert_eq!(
        parse(&entries[0].changed_to),
        json!({ "status": "EVALUATION" })
    );

    // Later outcomes don't move it again.
    evaluate(&context, preferred(b, true)).unwrap();
    assert_eq!(
        tender_logs(&connection, TENDER, ActivityLogType::TenderEvaluation).len(),
        1
    );
    assert_eq!(
        tender(&connection, TENDER).evaluation_datetime,
        moved.evaluation_datetime
    );

    // Every quote back to not evaluated leaves it in Evaluation.
    // covers: OMS-REG-PRCM-EVL-04.11
    for quote in QUOTES {
        evaluate(&context, outcome(quote, NotEvaluated)).unwrap();
    }
    assert!(
        marks(&connection)
            .iter()
            .all(|mark| *mark == (NotEvaluated, false))
    );
    assert_eq!(tender(&connection, TENDER).status, TenderStatus::Evaluation);
}

#[actix_rt::test]
async fn evaluation_opens_at_the_response_deadline_and_closes_when_finalised() {
    let (_, connection, connection_manager, _) =
        setup_all("evaluate_quote_status_window", MockDataInserts::all()).await;
    let service_provider = ServiceProvider::new(connection_manager);
    let context = store_a_context(&service_provider);
    let [a1, ..] = QUOTES;
    let seed = |status, deadline| {
        seed_judged_tender(
            &connection,
            TENDER,
            status,
            TenderSourcingType::Competitive,
            deadline,
        )
    };

    // Before the deadline, every part of judging is rejected.
    // covers: OMS-REG-PRCM-EVL-04.12
    let deadline = in_an_hour();
    seed(TenderStatus::ResponsesReceived, deadline);
    for input in [
        outcome(a1, Acceptable),
        preferred(a1, true),
        comment(a1, Some("Too early")),
    ] {
        assert_eq!(
            evaluate(&context, input),
            Err(Error::ResponseDeadlineNotPassed {
                response_deadline: deadline
            })
        );
    }
    assert_eq!(marks(&connection)[0], (NotEvaluated, false));
    assert_eq!(quote_row(&connection, &q(a1)).evaluator_comment, None);

    // Once it has passed, judging succeeds.
    // covers: OMS-REG-PRCM-EVL-04.13
    seed(TenderStatus::ResponsesReceived, a_minute_ago());
    evaluate(&context, outcome(a1, Acceptable)).unwrap();
    assert_eq!(marks(&connection)[0], (Acceptable, false));

    // Evaluation stays open at Negotiation & Award.
    // covers: OMS-REG-PRCM-EVL-04.15
    seed(TenderStatus::NegotiationAndAward, a_minute_ago());
    evaluate(&context, outcome(a1, Disqualified)).unwrap();
    assert_eq!(marks(&connection)[0], (Disqualified, false));
    assert_eq!(
        tender(&connection, TENDER).status,
        TenderStatus::NegotiationAndAward
    );

    seed(TenderStatus::Finalised, a_minute_ago());
    assert_eq!(
        evaluate(&context, outcome(a1, Acceptable)),
        Err(Error::TenderIsFinalised)
    );
    seed(TenderStatus::Advertised, a_minute_ago());
    assert_eq!(
        evaluate(&context, outcome(a1, Acceptable)),
        Err(Error::EvaluationNotStarted)
    );

    // The tender must be the store's, and the quote the tender's.
    seed(TenderStatus::Evaluation, a_minute_ago());
    let other_store = service_provider
        .context(mock_store_b().id, context.user_id.clone())
        .unwrap();
    assert_eq!(
        evaluate(&other_store, outcome(a1, Acceptable)),
        Err(Error::NotThisStoreTender)
    );
    assert_eq!(
        evaluate(
            &context,
            EvaluateTenderQuoteInput {
                tender_id: "no_tender".to_string(),
                ..outcome(a1, Acceptable)
            }
        ),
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
        evaluate(
            &context,
            EvaluateTenderQuoteInput {
                id: part_id("other_tender", a1),
                ..outcome(a1, Acceptable)
            }
        ),
        Err(Error::TenderQuoteDoesNotExist)
    );
    assert_eq!(
        evaluate(&context, outcome("no_quote", Acceptable)),
        Err(Error::TenderQuoteDoesNotExist)
    );
}

#[actix_rt::test]
async fn direct_contracting_quotes_are_acceptable_or_not_evaluated() {
    let (_, connection, connection_manager, _) =
        setup_all("evaluate_quote_direct_contracting", MockDataInserts::all()).await;
    seed_judged_tender(
        &connection,
        TENDER,
        TenderStatus::Evaluation,
        TenderSourcingType::DirectContracting,
        a_minute_ago(),
    );
    let service_provider = ServiceProvider::new(connection_manager);
    let context = store_a_context(&service_provider);
    let [a1, ..] = QUOTES;

    // covers: OMS-REG-PRCM-04.5
    evaluate(&context, outcome(a1, Acceptable)).unwrap();
    assert_eq!(marks(&connection)[0], (Acceptable, false));

    // covers: OMS-REG-PRCM-04.6
    assert_eq!(
        evaluate(&context, outcome(a1, Disqualified)),
        Err(Error::OutcomeNotAllowedForDirectContracting)
    );
    // covers: OMS-REG-PRCM-04.7
    assert_eq!(
        evaluate(&context, preferred(a1, true)),
        Err(Error::OutcomeNotAllowedForDirectContracting)
    );
    assert_eq!(marks(&connection)[0], (Acceptable, false));

    // Back to not evaluated, and a comment, are allowed.
    evaluate(&context, outcome(a1, NotEvaluated)).unwrap();
    evaluate(&context, comment(a1, Some("Only supplier"))).unwrap();
    assert_eq!(marks(&connection)[0], (NotEvaluated, false));
}

#[actix_rt::test]
async fn the_evaluator_comment_is_kept() {
    let (_, connection, connection_manager, _) =
        setup_all("evaluate_quote_comment", MockDataInserts::all()).await;
    seed_judged_tender(
        &connection,
        TENDER,
        TenderStatus::Evaluation,
        TenderSourcingType::Competitive,
        a_minute_ago(),
    );
    let service_provider = ServiceProvider::new(connection_manager);
    let context = store_a_context(&service_provider);
    let [a1, ..] = QUOTES;

    // covers: OMS-REG-PRCM-EVL-04.21
    let line = evaluate(&context, comment(a1, Some("Ask for a shorter lead time"))).unwrap();
    assert_eq!(
        quote_row(&connection, &q(a1)).evaluator_comment.as_deref(),
        Some("Ask for a shorter lead time")
    );
    let returned = line.quotes.iter().find(|quote| quote.quote.id == q(a1));
    assert_eq!(
        returned.unwrap().quote.evaluator_comment.as_deref(),
        Some("Ask for a shorter lead time")
    );
    // The comment is kept through a change of outcome.
    evaluate(&context, outcome(a1, Disqualified)).unwrap();
    assert_eq!(
        quote_row(&connection, &q(a1)).evaluator_comment.as_deref(),
        Some("Ask for a shorter lead time")
    );
    // Blank text clears it.
    evaluate(&context, comment(a1, Some("  "))).unwrap();
    assert_eq!(quote_row(&connection, &q(a1)).evaluator_comment, None);
}

#[actix_rt::test]
async fn judging_is_logged_naming_the_supplier_and_line() {
    let (_, connection, connection_manager, _) =
        setup_all("evaluate_quote_log", MockDataInserts::all()).await;
    seed_judged_tender(
        &connection,
        TENDER,
        TenderStatus::Evaluation,
        TenderSourcingType::Competitive,
        a_minute_ago(),
    );
    let service_provider = ServiceProvider::new(connection_manager);
    let context = store_a_context(&service_provider);
    let [a1, _, b, _] = QUOTES;
    let entries = || tender_logs(&connection, TENDER, ActivityLogType::TenderQuoteEvaluated);
    let names_line = json!({
        "line-number": 1,
        "item-code": "item_a_code",
        "item-name": "Item A (confirmed)",
    });

    // An outcome and a comment changed together make one entry holding each old and new value.
    // covers: OMS-REG-PRCM-EVL-04.26
    // covers: OMS-REG-PRCM-EVL-04.25
    evaluate(
        &context,
        EvaluateTenderQuoteInput {
            evaluator_comment: Some(NullableUpdate {
                value: Some("Meets the specification".to_string()),
            }),
            ..outcome(a1, Acceptable)
        },
    )
    .unwrap();
    let logged = entries();
    assert_eq!(logged.len(), 1);
    assert_eq!(
        parse(&logged[0].changed_from),
        json!({ "evaluation-outcome": "NOT_EVALUATED", "evaluator-comment": null, "rank": null })
    );
    let mut expected_to = json!({ "supplier": "name_a" });
    expected_to
        .as_object_mut()
        .unwrap()
        .extend(names_line.as_object().unwrap().clone());
    expected_to.as_object_mut().unwrap().extend(
        // Becoming acceptable ranks it, in the same entry.
        json!({ "evaluation-outcome": "ACCEPTABLE", "evaluator-comment": "Meets the specification", "rank": 1 })
            .as_object()
            .unwrap()
            .clone(),
    );
    assert_eq!(parse(&logged[0].changed_to), expected_to);
    // Every entry records the tender, the user and the store.
    assert_eq!(logged[0].record_id.as_deref(), Some(TENDER));
    assert_eq!(logged[0].user_id.as_deref(), Some(context.user_id.as_str()));
    assert_eq!(
        logged[0].store_id.as_deref(),
        Some(context.store_id.as_str())
    );

    // Preferring a quote when another was adds an entry for each of the two.
    // covers: OMS-REG-PRCM-EVL-04.19
    evaluate(&context, preferred(a1, true)).unwrap();
    let before = entries().len();
    evaluate(&context, preferred(b, true)).unwrap();
    let logged = entries();
    assert_eq!(logged.len(), before + 2);
    let switched: Vec<(Value, Value)> = logged[before..]
        .iter()
        .map(|entry| (parse(&entry.changed_from), parse(&entry.changed_to)))
        .collect();
    let for_supplier = |name: &str| {
        switched
            .iter()
            .find(|(_, to)| to["supplier"] == name)
            .cloned()
            .unwrap()
    };
    let (from, to) = for_supplier("name_b");
    assert_eq!(
        from,
        json!({ "evaluation-outcome": "NOT_EVALUATED", "preferred": false, "rank": null })
    );
    assert_eq!(to["evaluation-outcome"], "ACCEPTABLE");
    assert_eq!(to["preferred"], true);
    assert_eq!(to["line-number"], 1);
    let (from, to) = for_supplier("name_a");
    assert_eq!(from, json!({ "preferred": true }));
    assert_eq!(to["preferred"], false);
    assert_eq!(to["item-name"], "Item A (confirmed)");

    // No entry is high risk, and judging asks for no reason: none is recorded.
    // covers: OMS-REG-PRCM-EVL-04.20
    // covers: OMS-REG-PRCM-EVL-04.23
    for entry in entries() {
        assert!(!is_high_risk_tender_log(&entry.r#type));
        assert!(parse(&entry.changed_to).get("change-reason").is_none());
    }
    assert!(!is_high_risk_tender_log(&ActivityLogType::TenderEvaluation));
    assert_eq!(quote_row(&connection, &q(a1)).change_reason, None);

    // A change that changes nothing adds no entry.
    let before = entries().len();
    evaluate(&context, preferred(b, true)).unwrap();
    assert_eq!(entries().len(), before);
}

/// Two judges marking quotes on one line at the same moment. Postgres runs each write at READ
/// COMMITTED, so without the tender lock in `check_evaluation_open` both writes read the line
/// before the other commits: the line ends with two preferred quotes, and both first outcomes
/// move the tender to Evaluation. SQLite serialises writers, so the race can't happen there.
#[cfg(feature = "postgres")]
#[actix_rt::test]
async fn judging_at_the_same_moment_keeps_one_preferred_quote() {
    use std::sync::{Arc, Barrier};

    let (_, connection, connection_manager, _) = setup_all(
        "evaluate_quote_judging_at_the_same_moment",
        MockDataInserts::all(),
    )
    .await;
    seed_judged_tender(
        &connection,
        TENDER,
        TenderStatus::ResponsesReceived,
        TenderSourcingType::Competitive,
        a_minute_ago(),
    );
    let service_provider = Arc::new(ServiceProvider::new(connection_manager));
    let [_, _, b, c] = QUOTES;

    for round in 0..20 {
        let barrier = Arc::new(Barrier::new(2));
        let handles: Vec<_> = [b, c]
            .into_iter()
            .map(|quote| {
                let service_provider = service_provider.clone();
                let barrier = barrier.clone();
                std::thread::spawn(move || {
                    // Each thread has its own connection, so its own transaction.
                    let context = store_a_context(&service_provider);
                    barrier.wait();
                    evaluate(&context, preferred(quote, true))
                })
            })
            .collect();
        for handle in handles {
            handle.join().unwrap().unwrap();
        }

        // covers: OMS-REG-PRCM-01.15
        let preferred_quotes = marks(&connection)
            .iter()
            .filter(|(_, is_preferred)| *is_preferred)
            .count();
        assert_eq!(
            preferred_quotes,
            1,
            "round {round}: {:?}",
            marks(&connection)
        );

        let context = store_a_context(&service_provider);
        for quote in [b, c] {
            evaluate(&context, outcome(quote, NotEvaluated)).unwrap();
        }
    }

    // covers: OMS-REG-PRCM-02.8
    assert_eq!(
        tender_logs(&connection, TENDER, ActivityLogType::TenderEvaluation).len(),
        1
    );
}
