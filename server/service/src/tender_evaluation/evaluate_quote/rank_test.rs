//! Ranking quotes and adjusting their price through [`super::evaluate_tender_quote`]
//! (spec/procurement/evaluation/rules.md, "Ranking quotes" and "Adjusted price").

use repository::{
    ActivityLogType, StorageConnection, TenderQuoteEvaluationOutcome, TenderQuoteRow,
    TenderQuoteRowRepository, TenderSourcingType, TenderStatus, mock::MockDataInserts,
    test_db::setup_all,
};
use serde_json::{Value, json};

use super::{EvaluateTenderQuoteError as Error, EvaluateTenderQuoteInput};
use crate::{
    NullableUpdate,
    service_provider::{ServiceContext, ServiceProvider},
    tender::test_util::tender_logs,
    tender_evaluation::{
        read::EvaluationLine,
        write_test_data::{
            LINE_1, QUOTES, a_minute_ago, in_an_hour, line_row, part_id, quote_row, ranks,
            seed_priced_tender, store_a_context, tender,
        },
    },
};

use TenderQuoteEvaluationOutcome::{Acceptable, Disqualified, NotEvaluated};

const TENDER: &str = "ranked";

fn q(name: &str) -> String {
    part_id(TENDER, name)
}

fn input(quote: &str) -> EvaluateTenderQuoteInput {
    EvaluateTenderQuoteInput {
        tender_id: TENDER.to_string(),
        id: q(quote),
        ..Default::default()
    }
}

fn outcome(quote: &str, outcome: TenderQuoteEvaluationOutcome) -> EvaluateTenderQuoteInput {
    EvaluateTenderQuoteInput {
        evaluation_outcome: Some(outcome),
        ..input(quote)
    }
}

fn rank(quote: &str, rank: i32) -> EvaluateTenderQuoteInput {
    EvaluateTenderQuoteInput {
        rank: Some(rank),
        ..input(quote)
    }
}

fn adjustment(quote: &str, percent: f64) -> EvaluateTenderQuoteInput {
    EvaluateTenderQuoteInput {
        price_adjustment_percent: Some(percent),
        ..input(quote)
    }
}

fn evaluate(
    context: &ServiceContext,
    input: EvaluateTenderQuoteInput,
) -> Result<EvaluationLine, Error> {
    super::evaluate_tender_quote(context, &context.store_id, input, util::date_now())
}

fn parse(text: &Option<String>) -> Value {
    text.as_deref()
        .map(|text| serde_json::from_str(text).unwrap())
        .unwrap_or(Value::Null)
}

fn quote_entries(connection: &StorageConnection) -> Vec<(Value, Value)> {
    tender_logs(connection, TENDER, ActivityLogType::TenderQuoteEvaluated)
        .iter()
        .map(|entry| (parse(&entry.changed_from), parse(&entry.changed_to)))
        .collect()
}

fn line_entries(connection: &StorageConnection) -> Vec<(Value, Value)> {
    tender_logs(
        connection,
        TENDER,
        ActivityLogType::TenderLineEvaluationChanged,
    )
    .iter()
    .map(|entry| (parse(&entry.changed_from), parse(&entry.changed_to)))
    .collect()
}

/// The line's quotes' ranks as the returned line holds them, in [`QUOTES`] order.
fn returned_ranks(line: &EvaluationLine) -> [Option<i32>; 4] {
    QUOTES.map(|quote| {
        line.quotes
            .iter()
            .find(|returned| returned.quote.id == q(quote))
            .unwrap()
            .quote
            .rank
    })
}

/// The ranks of a line's acceptable quotes run 1 to n, no gaps and no two the same, and a
/// quote that isn't acceptable has none.
fn assert_ranks_whole(connection: &StorageConnection) {
    let mut acceptable_ranks = Vec::new();
    for quote in QUOTES {
        let row = quote_row(connection, &q(quote));
        if row.evaluation_outcome == Acceptable {
            acceptable_ranks.push(row.rank.expect("an acceptable quote has a rank"));
        } else {
            assert_eq!(row.rank, None, "{quote} isn't acceptable, so has no rank");
        }
    }
    acceptable_ranks.sort();
    let expected: Vec<i32> = (1..=acceptable_ranks.len() as i32).collect();
    assert_eq!(acceptable_ranks, expected);
}

async fn setup(
    db_name: &str,
    sourcing_type: TenderSourcingType,
) -> (StorageConnection, ServiceProvider) {
    let (_, connection, connection_manager, _) = setup_all(db_name, MockDataInserts::all()).await;
    seed_priced_tender(
        &connection,
        TENDER,
        TenderStatus::Evaluation,
        sourcing_type,
        a_minute_ago(),
    );
    (connection, ServiceProvider::new(connection_manager))
}

fn all_acceptable(context: &ServiceContext) {
    for quote in QUOTES {
        evaluate(context, outcome(quote, Acceptable)).unwrap();
    }
}

#[actix_rt::test]
async fn acceptable_quotes_are_ranked_by_cost() {
    let (connection, service_provider) =
        setup("rank_quotes_by_cost", TenderSourcingType::Competitive).await;
    let context = store_a_context(&service_provider);
    let [a1, a2, b, c] = QUOTES;

    // Nothing is acceptable yet: nothing has a rank.
    assert_eq!(ranks(&connection, TENDER), [None; 4]);

    // covers: OMS-REG-PRCM-01.16
    evaluate(&context, outcome(a1, Acceptable)).unwrap();
    evaluate(&context, outcome(a2, Disqualified)).unwrap();
    assert_eq!(ranks(&connection, TENDER), [Some(1), None, None, None]);
    assert_ranks_whole(&connection);

    // name_b's quote, the cheapest, takes rank 1 as it becomes acceptable.
    // covers: OMS-REG-PRCM-EVL-05.1
    let line = evaluate(&context, outcome(b, Acceptable)).unwrap();
    assert_eq!(ranks(&connection, TENDER), [Some(2), None, Some(1), None]);
    // The returned line holds the rank the server moved, as well as the one given.
    assert_eq!(returned_ranks(&line), [Some(2), None, Some(1), None]);

    // At equal costs, name_a's quotes before name_c's, and name_a's own by manufacturer.
    // covers: OMS-REG-PRCM-EVL-05.2
    // covers: OMS-REG-PRCM-EVL-05.25
    evaluate(&context, outcome(c, Acceptable)).unwrap();
    evaluate(&context, outcome(a2, Acceptable)).unwrap();
    assert_eq!(
        ranks(&connection, TENDER),
        [Some(2), Some(3), Some(1), Some(4)]
    );
    // covers: OMS-REG-PRCM-EVL-05.3
    assert_ranks_whole(&connection);

    // A quote that stops being acceptable loses its rank; each one after it moves up.
    // covers: OMS-REG-PRCM-EVL-05.4
    evaluate(&context, outcome(a1, Disqualified)).unwrap();
    assert_eq!(
        ranks(&connection, TENDER),
        [None, Some(2), Some(1), Some(3)]
    );
    evaluate(&context, outcome(a2, NotEvaluated)).unwrap();
    assert_eq!(ranks(&connection, TENDER), [None, None, Some(1), Some(2)]);
    assert_ranks_whole(&connection);

    // covers: OMS-REG-PRCM-01.16
    // A rank written by hand into a quote that isn't acceptable is taken away by the next
    // change to the line's ranks.
    TenderQuoteRowRepository::new(&connection)
        .upsert_one(&TenderQuoteRow {
            rank: Some(7),
            ..quote_row(&connection, &q(a1))
        })
        .unwrap();
    evaluate(&context, outcome(a2, Acceptable)).unwrap();
    assert_ranks_whole(&connection);
    assert_eq!(
        ranks(&connection, TENDER),
        [None, Some(2), Some(1), Some(3)]
    );
}

fn preferred(quote: &str, on: bool) -> EvaluateTenderQuoteInput {
    EvaluateTenderQuoteInput {
        is_preferred: Some(on),
        ..input(quote)
    }
}

#[actix_rt::test]
async fn the_preferred_quote_is_ranked_first() {
    let (connection, service_provider) =
        setup("rank_preferred_first", TenderSourcingType::Competitive).await;
    let context = store_a_context(&service_provider);
    let [a1, a2, b, c] = QUOTES;
    all_acceptable(&context);
    assert_eq!(
        ranks(&connection, TENDER),
        [Some(2), Some(3), Some(1), Some(4)]
    );

    // name_c's quote, the dearest, goes to 1 as it is preferred; the rest follow cost.
    // covers: OMS-REG-PRCM-EVL-05.26
    let line = evaluate(&context, preferred(c, true)).unwrap();
    assert_eq!(
        ranks(&connection, TENDER),
        [Some(3), Some(4), Some(2), Some(1)]
    );
    assert_eq!(returned_ranks(&line), [Some(3), Some(4), Some(2), Some(1)]);
    assert!(!line_row(&connection, &q(LINE_1)).is_ranked_by_hand);

    // Another quote preferred takes 1, and the one that lost the mark goes back among the rest.
    evaluate(&context, preferred(a2, true)).unwrap();
    assert_eq!(
        ranks(&connection, TENDER),
        [Some(3), Some(1), Some(2), Some(4)]
    );
    assert_ranks_whole(&connection);

    // Ranked by hand, the rest keep their order behind a newly preferred quote.
    evaluate(&context, rank(a1, 2)).unwrap();
    assert_eq!(
        ranks(&connection, TENDER),
        [Some(2), Some(1), Some(3), Some(4)]
    );
    evaluate(&context, preferred(c, true)).unwrap();
    assert_eq!(
        ranks(&connection, TENDER),
        [Some(3), Some(2), Some(4), Some(1)]
    );
    assert_ranks_whole(&connection);

    // Neither the preferred quote's 1 nor another quote's way to it can be given by hand.
    // covers: OMS-REG-PRCM-EVL-05.28
    let before = ranks(&connection, TENDER);
    assert_eq!(
        evaluate(&context, rank(b, 1)),
        Err(Error::PreferredQuoteRanksFirst)
    );
    assert_eq!(
        evaluate(&context, rank(c, 3)),
        Err(Error::PreferredQuoteRanksFirst)
    );
    assert_eq!(ranks(&connection, TENDER), before);
    // Asking for the 1 it holds changes nothing.
    evaluate(&context, rank(c, 1)).unwrap();
    assert_eq!(ranks(&connection, TENDER), before);

    // A preferred quote that stops being acceptable loses its mark and rank; the rest close up.
    evaluate(&context, outcome(c, Disqualified)).unwrap();
    assert_eq!(
        ranks(&connection, TENDER),
        [Some(2), Some(1), Some(3), None]
    );
    assert!(!quote_row(&connection, &q(c)).is_preferred);
}

#[actix_rt::test]
async fn taking_the_preferred_mark_off_keeps_the_order() {
    let (connection, service_provider) =
        setup("rank_preferred_unmarked", TenderSourcingType::Competitive).await;
    let context = store_a_context(&service_provider);
    let [_, _, _, c] = QUOTES;
    all_acceptable(&context);
    evaluate(&context, preferred(c, true)).unwrap();
    let with_preferred = ranks(&connection, TENDER);
    assert_eq!(with_preferred, [Some(3), Some(4), Some(2), Some(1)]);
    assert!(line_entries(&connection).is_empty());

    // covers: OMS-REG-PRCM-EVL-05.27
    evaluate(&context, preferred(c, false)).unwrap();
    let unmarked = quote_row(&connection, &q(c));
    assert!(!unmarked.is_preferred);
    assert_eq!(unmarked.evaluation_outcome, Acceptable);
    assert_eq!(ranks(&connection, TENDER), with_preferred);
    assert!(line_row(&connection, &q(LINE_1)).is_ranked_by_hand);
    // The line's entry says its ranks are now set by hand.
    let lines = line_entries(&connection);
    assert_eq!(lines.len(), 1);

    // Without the mark it can be moved from 1 like any other quote.
    evaluate(&context, rank(c, 2)).unwrap();
    assert_eq!(
        ranks(&connection, TENDER),
        [Some(3), Some(4), Some(1), Some(2)]
    );
}

#[actix_rt::test]
async fn ranking_a_quote_by_hand() {
    let (connection, service_provider) =
        setup("rank_quotes_by_hand", TenderSourcingType::Competitive).await;
    let context = store_a_context(&service_provider);
    let [a1, a2, b, c] = QUOTES;
    all_acceptable(&context);
    assert_eq!(
        ranks(&connection, TENDER),
        [Some(2), Some(3), Some(1), Some(4)]
    );
    assert!(!line_row(&connection, &q(LINE_1)).is_ranked_by_hand);
    let quote_entries_before = quote_entries(&connection).len();

    // name_c's quote, ranked 4th, is put first: name_b's, first, takes 4th; the rest stay.
    // covers: OMS-REG-PRCM-EVL-05.5
    // covers: OMS-REG-PRCM-EVL-05.6
    // covers: OMS-REG-PRCM-EVL-05.7
    let line = evaluate(&context, rank(c, 1)).unwrap();
    assert_eq!(
        ranks(&connection, TENDER),
        [Some(2), Some(3), Some(4), Some(1)]
    );
    assert_eq!(returned_ranks(&line), [Some(2), Some(3), Some(4), Some(1)]);
    assert!(line_row(&connection, &q(LINE_1)).is_ranked_by_hand);
    assert!(line.line.is_ranked_by_hand);

    // One entry, for the quote ranked by hand, with its old and new rank; none for the quote
    // it swapped with.
    // covers: OMS-REG-PRCM-EVL-05.18
    // covers: OMS-REG-PRCM-EVL-05.22
    // covers: OMS-REG-PRCM-EVL-04.18
    let entries = quote_entries(&connection);
    assert_eq!(entries.len(), quote_entries_before + 1);
    let (from, to) = entries.last().unwrap();
    assert_eq!(*from, json!({ "rank": 4 }));
    assert_eq!(
        *to,
        json!({
            "supplier": "name_c",
            "line-number": 1,
            "item-code": "item_a_code",
            "item-name": "Item A (confirmed)",
            "rank": 1,
        })
    );

    // The line's first rank by hand says its ranks are now set by hand.
    // covers: OMS-REG-PRCM-EVL-05.23
    let lines = line_entries(&connection);
    assert_eq!(lines.len(), 1);
    assert_eq!(lines[0].0, json!({ "is-ranked-by-hand": false }));
    assert_eq!(
        lines[0].1,
        json!({
            "line-number": 1,
            "item-code": "item_a_code",
            "item-name": "Item A (confirmed)",
            "is-ranked-by-hand": true,
        })
    );

    // A second rank by hand swaps two more and adds no line entry.
    evaluate(&context, rank(a1, 3)).unwrap();
    assert_eq!(
        ranks(&connection, TENDER),
        [Some(3), Some(2), Some(4), Some(1)]
    );
    assert_eq!(line_entries(&connection).len(), 1);
    assert_eq!(quote_entries(&connection).len(), quote_entries_before + 2);

    // The rank a quote already has changes and logs nothing.
    evaluate(&context, rank(a1, 3)).unwrap();
    assert_eq!(quote_entries(&connection).len(), quote_entries_before + 2);

    // Below 1 or above the number of acceptable quotes is rejected, and changes nothing.
    // covers: OMS-REG-PRCM-EVL-05.8
    for out_of_range in [0, -1, 5] {
        assert_eq!(
            evaluate(&context, rank(a1, out_of_range)),
            Err(Error::RankOutOfRange {
                acceptable_quote_count: 4
            })
        );
    }
    assert_eq!(
        ranks(&connection, TENDER),
        [Some(3), Some(2), Some(4), Some(1)]
    );

    // A quote that stops being acceptable on a line ranked by hand: the ranks after it close
    // up, in the evaluators' order.
    // covers: OMS-REG-PRCM-EVL-05.4
    evaluate(&context, outcome(a2, NotEvaluated)).unwrap();
    assert_eq!(
        ranks(&connection, TENDER),
        [Some(2), None, Some(3), Some(1)]
    );
    assert_ranks_whole(&connection);

    // Only an acceptable quote can be ranked: one that isn't, or won't be after the change.
    assert_eq!(
        evaluate(&context, rank(a2, 1)),
        Err(Error::RankedQuoteMustBeAcceptable)
    );
    assert_eq!(
        evaluate(
            &context,
            EvaluateTenderQuoteInput {
                rank: Some(1),
                ..outcome(b, Disqualified)
            }
        ),
        Err(Error::RankedQuoteMustBeAcceptable)
    );
    assert_eq!(quote_row(&connection, &q(b)).evaluation_outcome, Acceptable);
    assert_eq!(
        ranks(&connection, TENDER),
        [Some(2), None, Some(3), Some(1)]
    );
    // At most the number of acceptable quotes, now 3.
    assert_eq!(
        evaluate(&context, rank(c, 4)),
        Err(Error::RankOutOfRange {
            acceptable_quote_count: 3
        })
    );

    // A quote newly acceptable on a line ranked by hand is ranked last, though it costs less
    // than name_c's, ranked first.
    // covers: OMS-REG-PRCM-EVL-05.14
    evaluate(&context, outcome(a2, Acceptable)).unwrap();
    assert_eq!(
        ranks(&connection, TENDER),
        [Some(2), Some(4), Some(3), Some(1)]
    );

    // Made acceptable and ranked in one change: it is ranked, then put in place.
    evaluate(&context, outcome(a2, NotEvaluated)).unwrap();
    evaluate(
        &context,
        EvaluateTenderQuoteInput {
            rank: Some(1),
            ..outcome(a2, Acceptable)
        },
    )
    .unwrap();
    assert_eq!(
        ranks(&connection, TENDER),
        [Some(2), Some(1), Some(3), Some(4)]
    );
    assert_ranks_whole(&connection);
}

#[actix_rt::test]
async fn a_price_adjustment_changes_only_the_adjusted_unit_cost() {
    let (connection, service_provider) = setup(
        "rank_quotes_price_adjustment",
        TenderSourcingType::Competitive,
    )
    .await;
    let context = store_a_context(&service_provider);
    let [a1, a2, b, c] = QUOTES;
    all_acceptable(&context);
    let ranked_by_cost = ranks(&connection, TENDER);
    let entries_before = quote_entries(&connection).len();
    let figures = |line: &EvaluationLine, quote: &str| {
        line.quotes
            .iter()
            .find(|returned| returned.quote.id == q(quote))
            .unwrap()
            .clone()
    };

    // 10% on name_a's first quote: 1.1 times its unit cost of 0.2.
    // covers: OMS-REG-PRCM-EVL-06.2
    let line = evaluate(&context, adjustment(a1, 10.0)).unwrap();
    let adjusted = figures(&line, a1);
    assert_eq!(
        quote_row(&connection, &q(a1)).price_adjustment_percent,
        10.0
    );
    assert_eq!(adjusted.figures.unit_cost, Some(0.2));
    assert_eq!(adjusted.figures.adjusted_unit_cost, Some(0.2 * 1.1));
    // The price quoted and the totals stay as they were.
    // covers: OMS-REG-PRCM-EVL-06.5
    // covers: OMS-REG-PRCM-EVL-06.6
    assert_eq!(quote_row(&connection, &q(a1)).price_per_pack, 4.0);
    assert_eq!(adjusted.figures.price_per_pack_in_store_currency, Some(4.0));
    assert_eq!(adjusted.figures.total_in_quote_currency, 40.0);
    assert_eq!(adjusted.figures.total_in_store_currency, Some(40.0));

    // Quotes are compared on unit cost, so the line, ranked by cost, keeps its ranks.
    // covers: OMS-REG-PRCM-EVL-05.11
    assert_eq!(ranks(&connection, TENDER), ranked_by_cost);
    assert_eq!(adjusted.figures.compared_unit_cost, Some(0.2));

    // The judged quote's entry holds its adjustment.
    // covers: OMS-REG-PRCM-EVL-04.18
    let entries = quote_entries(&connection);
    assert_eq!(entries.len(), entries_before + 1);
    let (from, to) = entries.last().unwrap();
    assert_eq!(*from, json!({ "price-adjustment-percent": 0.0 }));
    assert_eq!(to["supplier"], "name_a");
    assert_eq!(to["price-adjustment-percent"], 10.0);

    // A negative adjustment makes a quote cost less than its unit cost: -60% on name_c's 0.2
    // is 0.08, the lowest on the line.
    // covers: OMS-REG-PRCM-EVL-06.3
    let line = evaluate(&context, adjustment(c, -60.0)).unwrap();
    let adjusted = figures(&line, c).figures.adjusted_unit_cost.unwrap();
    assert!((adjusted - 0.08).abs() < 1e-12);
    assert!(adjusted < figures(&line, c).figures.unit_cost.unwrap());
    // covers: OMS-REG-PRCM-EVL-05.11
    assert_eq!(ranks(&connection, TENDER), ranked_by_cost);
    // Nor is it the lowest: the quote ranked 1 by cost is.
    // covers: OMS-REG-PRCM-EVL-02.7
    let lowest: Vec<&str> = line
        .quotes
        .iter()
        .filter(|quote| quote.is_lowest)
        .map(|quote| quote.quote.id.as_str())
        .collect();
    let first_by_cost = QUOTES[ranked_by_cost.iter().position(|r| *r == Some(1)).unwrap()];
    assert_eq!(lowest, [q(first_by_cost).as_str()]);

    // -100% or less is rejected, and changes nothing.
    // covers: OMS-REG-PRCM-EVL-06.4
    for too_low in [-100.0, -100.5, -250.0, f64::NAN, f64::NEG_INFINITY] {
        assert_eq!(
            evaluate(&context, adjustment(b, too_low)),
            Err(Error::PriceAdjustmentTooLow)
        );
    }
    assert_eq!(quote_row(&connection, &q(b)).price_adjustment_percent, 0.0);
    // Just above -100% is allowed.
    evaluate(&context, adjustment(b, -99.5)).unwrap();
    assert_eq!(
        quote_row(&connection, &q(b)).price_adjustment_percent,
        -99.5
    );

    // Any outcome may carry an adjustment: one that isn't acceptable gets no rank from it.
    evaluate(&context, outcome(a2, Disqualified)).unwrap();
    evaluate(&context, adjustment(a2, 5.0)).unwrap();
    assert_eq!(quote_row(&connection, &q(a2)).price_adjustment_percent, 5.0);
    assert_eq!(quote_row(&connection, &q(a2)).rank, None);
    assert_ranks_whole(&connection);

    // On a line ranked by hand an adjustment doesn't re-rank it.
    evaluate(&context, rank(a1, 1)).unwrap();
    let by_hand = ranks(&connection, TENDER);
    evaluate(&context, adjustment(a1, 400.0)).unwrap();
    assert_eq!(ranks(&connection, TENDER), by_hand);
}

#[actix_rt::test]
async fn a_new_quotes_price_adjustment_is_0() {
    let (connection, _) = setup(
        "rank_quotes_new_adjustment",
        TenderSourcingType::Competitive,
    )
    .await;
    let [a1, ..] = QUOTES;
    // A quote inserted without the column, so the column's own default fills it.
    let loaded = quote_row(&connection, &q(a1));
    connection
        .batch_execute(&format!(
            "INSERT INTO tender_quote (id, tender_supplier_id, tender_line_id, evaluation_outcome, \
             offered_number_of_packs, offered_pack_size, price_per_pack, currency_id, shelf_life, \
             manufacturer, manufacturer_lead_time_weeks, delivery_time_weeks, delivery_method) \
             VALUES ('{}', '{}', '{}', 'NOT_EVALUATED', 1, 20, 4, '{}', '12 months', 'Maker', 2, 3, 'AIR');",
            q("loaded"),
            loaded.tender_supplier_id,
            loaded.tender_line_id,
            loaded.currency_id,
        ))
        .unwrap();
    // covers: OMS-REG-PRCM-EVL-06.1
    let saved = quote_row(&connection, &q("loaded"));
    assert_eq!(saved.price_adjustment_percent, 0.0);
    assert_eq!(saved.rank, None);
}

#[actix_rt::test]
async fn direct_contracting_quotes_are_ranked_and_adjusted_as_competitive_ones() {
    let (connection, service_provider) = setup(
        "rank_quotes_direct_contracting",
        TenderSourcingType::DirectContracting,
    )
    .await;
    let context = store_a_context(&service_provider);
    let [a1, a2, ..] = QUOTES;

    // The supplier's two products, at equal costs: by manufacturer.
    // covers: OMS-REG-PRCM-EVL-09.7
    evaluate(&context, outcome(a1, Acceptable)).unwrap();
    evaluate(&context, outcome(a2, Acceptable)).unwrap();
    assert_eq!(ranks(&connection, TENDER), [Some(1), Some(2), None, None]);
    // An adjustment is saved, and leaves the ranks: they compare unit costs.
    evaluate(&context, adjustment(a1, 10.0)).unwrap();
    assert_eq!(
        quote_row(&connection, &q(a1)).price_adjustment_percent,
        10.0
    );
    assert_eq!(ranks(&connection, TENDER), [Some(1), Some(2), None, None]);
    // A rank by hand swaps them.
    evaluate(&context, rank(a2, 1)).unwrap();
    assert_eq!(ranks(&connection, TENDER), [Some(2), Some(1), None, None]);
    assert!(line_row(&connection, &q(LINE_1)).is_ranked_by_hand);
}

#[actix_rt::test]
async fn ranks_adjustments_and_comments_wait_for_the_response_deadline() {
    let (connection, service_provider) =
        setup("rank_quotes_deadline", TenderSourcingType::Competitive).await;
    let context = store_a_context(&service_provider);
    let [a1, a2, ..] = QUOTES;
    all_acceptable(&context);
    let before = ranks(&connection, TENDER);

    // Back to Responses Received, its deadline an hour away, with the quotes still ranked.
    let deadline = in_an_hour();
    let tender = tender(&connection, TENDER);
    repository::TenderRowRepository::new(&connection)
        .upsert_one(&repository::TenderRow {
            status: TenderStatus::ResponsesReceived,
            response_deadline_datetime: Some(deadline),
            ..tender
        })
        .unwrap();

    // covers: OMS-REG-PRCM-EVL-04.27
    for change in [
        rank(a1, 1),
        adjustment(a2, 10.0),
        EvaluateTenderQuoteInput {
            evaluator_comment: Some(NullableUpdate {
                value: Some("Too early".to_string()),
            }),
            ..input(a1)
        },
    ] {
        assert_eq!(
            evaluate(&context, change),
            Err(Error::ResponseDeadlineNotPassed {
                response_deadline: deadline
            })
        );
    }
    assert_eq!(ranks(&connection, TENDER), before);
    assert_eq!(quote_row(&connection, &q(a2)).price_adjustment_percent, 0.0);
    assert_eq!(quote_row(&connection, &q(a1)).evaluator_comment, None);
}

#[actix_rt::test]
async fn each_change_to_a_quotes_evaluation_is_logged() {
    let (connection, service_provider) = setup(
        "rank_quotes_each_change_logged",
        TenderSourcingType::Competitive,
    )
    .await;
    let context = store_a_context(&service_provider);
    let [a1, a2, b, _] = QUOTES;
    evaluate(&context, outcome(a2, Acceptable)).unwrap();

    // covers: OMS-REG-PRCM-EVL-04.18
    let changes: [(EvaluateTenderQuoteInput, &str); 5] = [
        (outcome(b, Acceptable), "evaluation-outcome"),
        (rank(a2, 1), "rank"),
        (
            EvaluateTenderQuoteInput {
                is_preferred: Some(true),
                ..input(b)
            },
            "preferred",
        ),
        (adjustment(a1, 12.5), "price-adjustment-percent"),
        (
            EvaluateTenderQuoteInput {
                evaluator_comment: Some(NullableUpdate {
                    value: Some("Cold chain checked".to_string()),
                }),
                ..input(a1)
            },
            "evaluator-comment",
        ),
    ];
    for (change, key) in changes {
        let quote_id = change.id.clone();
        let before = quote_entries(&connection).len();
        evaluate(&context, change).unwrap();
        let entries = quote_entries(&connection);
        assert_eq!(entries.len(), before + 1, "{key}");
        let (from, to) = entries.last().unwrap();
        assert!(from.get(key).is_some(), "{key} in {from}");
        assert!(to.get(key).is_some(), "{key} in {to}");
        let supplier = if quote_id == q(b) { "name_b" } else { "name_a" };
        assert_eq!(to["supplier"], supplier);
    }
}
