//! Ranks the server moves after a change elsewhere: a new exchange rate, through the real rate
//! update, and the two seams sourcing calls when a quote's cost changes or a quote is deleted.

use chrono::FixedOffset;
use repository::{
    ActivityLogType, StorageConnection, TenderQuoteEvaluationOutcome, TenderQuoteRow,
    TenderQuoteRowRepository, TenderSourcingType, TenderStatus,
    mock::{MockDataInserts, currency_b},
    test_db::setup_all,
};

use super::{rerank_line_after_cost_change, take_quote_out_of_ranks};
use crate::{
    service_provider::{ServiceContext, ServiceProvider},
    tender::test_util::{tender_logs, tender_quote_row},
    tender_evaluation::{
        EvaluateTenderQuoteInput,
        evaluate_quote::evaluate_tender_quote,
        write_test_data::{
            LINE_1, LINE_2, QUOTES, a_minute_ago, line_row, part_id, priced_eur_rate_date,
            quote_row, ranks, seed_priced_tender, store_a_context,
        },
    },
    tender_exchange_rate::{
        TenderExchangeRateChange, TenderExchangeRateService, TenderExchangeRateServiceTrait,
        UpdateTenderExchangeRatesInput,
    },
};

use TenderQuoteEvaluationOutcome::Acceptable;

const TENDER: &str = "reranked";

fn q(name: &str) -> String {
    part_id(TENDER, name)
}

fn evaluate(context: &ServiceContext, input: EvaluateTenderQuoteInput) {
    evaluate_tender_quote(context, &context.store_id, input, util::date_now()).unwrap();
}

fn acceptable(context: &ServiceContext, quote: &str) {
    evaluate(
        context,
        EvaluateTenderQuoteInput {
            tender_id: TENDER.to_string(),
            id: q(quote),
            evaluation_outcome: Some(Acceptable),
            ..Default::default()
        },
    );
}

fn rank(context: &ServiceContext, quote: &str, rank: i32) {
    evaluate(
        context,
        EvaluateTenderQuoteInput {
            tender_id: TENDER.to_string(),
            id: q(quote),
            rank: Some(rank),
            ..Default::default()
        },
    );
}

fn change_eur_rate(context: &ServiceContext, rate: f64) {
    TenderExchangeRateService
        .update_tender_exchange_rates(
            context,
            &context.store_id,
            UpdateTenderExchangeRatesInput {
                tender_id: TENDER.to_string(),
                rates: vec![TenderExchangeRateChange {
                    currency_id: currency_b().id,
                    rate,
                    rate_date: priced_eur_rate_date(),
                }],
            },
            &FixedOffset::east_opt(0).unwrap(),
        )
        .unwrap();
}

/// Line 2's two quotes, copies of name_b's (EUR, 0.1 a unit) and name_c's (home, 0.2) on line 1.
const LINE_2_QUOTES: [&str; 2] = ["quote_b_line_2", "quote_c_line_2"];

fn seed_line_2_quotes(connection: &StorageConnection) {
    for (quote, copy_of, supplier) in [
        (LINE_2_QUOTES[0], "quote_b", "supplier_b"),
        (LINE_2_QUOTES[1], "quote_c", "supplier_c"),
    ] {
        let original = quote_row(connection, &q(copy_of));
        TenderQuoteRowRepository::new(connection)
            .upsert_one(&TenderQuoteRow {
                price_per_pack: original.price_per_pack,
                currency_id: original.currency_id,
                ..tender_quote_row(&q(quote), &q(supplier), &q(LINE_2))
            })
            .unwrap();
    }
}

fn line_2_ranks(connection: &StorageConnection) -> [Option<i32>; 2] {
    LINE_2_QUOTES.map(|quote| quote_row(connection, &q(quote)).rank)
}

async fn setup(db_name: &str) -> (StorageConnection, ServiceProvider) {
    let (_, connection, connection_manager, _) = setup_all(db_name, MockDataInserts::all()).await;
    seed_priced_tender(
        &connection,
        TENDER,
        TenderStatus::Evaluation,
        TenderSourcingType::Competitive,
        a_minute_ago(),
    );
    (connection, ServiceProvider::new(connection_manager))
}

#[actix_rt::test]
async fn a_rate_change_re_ranks_the_lines_that_follow_cost() {
    let (connection, service_provider) = setup("rerank_after_rate_change").await;
    let context = store_a_context(&service_provider);
    seed_line_2_quotes(&connection);
    for quote in QUOTES.iter().chain(LINE_2_QUOTES.iter()) {
        acceptable(&context, quote);
    }
    // Line 1 by cost: name_b's EUR quote first. Line 2 too, until it is ranked by hand.
    assert_eq!(
        ranks(&connection, TENDER),
        [Some(2), Some(3), Some(1), Some(4)]
    );
    assert_eq!(line_2_ranks(&connection), [Some(1), Some(2)]);
    rank(&context, LINE_2_QUOTES[1], 1);
    assert_eq!(line_2_ranks(&connection), [Some(2), Some(1)]);
    let quote_entries = || tender_logs(&connection, TENDER, ActivityLogType::TenderQuoteEvaluated);
    let entries_before = quote_entries().len();

    // EUR from 2 to 5: name_b's quote now costs 0.25 a unit, more than the others' 0.2.
    // covers: OMS-REG-PRCM-EVL-05.10
    change_eur_rate(&context, 5.0);
    assert_eq!(
        ranks(&connection, TENDER),
        [Some(1), Some(2), Some(4), Some(3)]
    );
    // Line 2, ranked by hand, keeps the evaluators' order though its EUR quote got dearer and
    // its other one is now the cheaper.
    // covers: OMS-REG-PRCM-EVL-05.13
    assert_eq!(line_2_ranks(&connection), [Some(2), Some(1)]);
    assert!(line_row(&connection, &q(LINE_2)).is_ranked_by_hand);
    assert!(!line_row(&connection, &q(LINE_1)).is_ranked_by_hand);

    // The ranks the rate moved have no entries of their own.
    // covers: OMS-REG-PRCM-EVL-05.19
    assert_eq!(quote_entries().len(), entries_before);

    // Back to 2: line 1 re-ranks again.
    change_eur_rate(&context, 2.0);
    assert_eq!(
        ranks(&connection, TENDER),
        [Some(2), Some(3), Some(1), Some(4)]
    );
    assert_eq!(line_2_ranks(&connection), [Some(2), Some(1)]);
}

#[actix_rt::test]
async fn a_change_to_a_quotes_cost_re_ranks_a_line_that_follows_cost() {
    let (connection, service_provider) = setup("rerank_after_cost_change").await;
    let context = store_a_context(&service_provider);
    for quote in QUOTES {
        acceptable(&context, quote);
    }
    let [_, a2, b, _] = QUOTES;

    // name_a's second quote's price drops to 1 per pack: 0.05 a unit, the lowest.
    let repository = TenderQuoteRowRepository::new(&connection);
    repository
        .upsert_one(&TenderQuoteRow {
            price_per_pack: 1.0,
            ..quote_row(&connection, &q(a2))
        })
        .unwrap();
    rerank_line_after_cost_change(&connection, &q(LINE_1)).unwrap();
    assert_eq!(
        ranks(&connection, TENDER),
        [Some(3), Some(1), Some(2), Some(4)]
    );

    // A line ranked by hand keeps its order.
    rank(&context, b, 4);
    let by_hand = ranks(&connection, TENDER);
    repository
        .upsert_one(&TenderQuoteRow {
            price_per_pack: 0.01,
            ..quote_row(&connection, &q(b))
        })
        .unwrap();
    rerank_line_after_cost_change(&connection, &q(LINE_1)).unwrap();
    assert_eq!(ranks(&connection, TENDER), by_hand);

    // A line that isn't there is nothing to re-rank.
    rerank_line_after_cost_change(&connection, "no_line").unwrap();
}

#[actix_rt::test]
async fn a_deleted_quote_leaves_the_ranks_and_preferred_mark() {
    let (connection, service_provider) = setup("rerank_quote_deleted").await;
    let context = store_a_context(&service_provider);
    for quote in QUOTES {
        acceptable(&context, quote);
    }
    let [a1, a2, b, c] = QUOTES;
    evaluate(
        &context,
        EvaluateTenderQuoteInput {
            tender_id: TENDER.to_string(),
            id: q(a1),
            is_preferred: Some(true),
            ..Default::default()
        },
    );
    assert_eq!(
        ranks(&connection, TENDER),
        [Some(1), Some(3), Some(2), Some(4)]
    );

    // name_a's first quote, preferred and so ranked 1st, is taken out before it is deleted:
    // those after it move up, and the line has no preferred quote.
    take_quote_out_of_ranks(&connection, &q(a1)).unwrap();
    let taken_out = quote_row(&connection, &q(a1));
    assert_eq!(taken_out.rank, None);
    assert!(!taken_out.is_preferred);
    TenderQuoteRowRepository::new(&connection)
        .delete(&q(a1))
        .unwrap();
    assert_eq!(quote_row(&connection, &q(a2)).rank, Some(2));
    assert_eq!(quote_row(&connection, &q(b)).rank, Some(1));
    assert_eq!(quote_row(&connection, &q(c)).rank, Some(3));
    assert!(
        [a2, b, c]
            .iter()
            .all(|quote| !quote_row(&connection, &q(quote)).is_preferred)
    );

    // On a line ranked by hand the evaluators' order is kept as it closes up.
    rank(&context, c, 1);
    assert_eq!(quote_row(&connection, &q(c)).rank, Some(1));
    assert_eq!(quote_row(&connection, &q(b)).rank, Some(3));
    take_quote_out_of_ranks(&connection, &q(a2)).unwrap();
    assert_eq!(quote_row(&connection, &q(c)).rank, Some(1));
    assert_eq!(quote_row(&connection, &q(b)).rank, Some(2));
    assert_eq!(quote_row(&connection, &q(a2)).rank, None);

    // A quote that isn't there is nothing to take out.
    take_quote_out_of_ranks(&connection, "no_quote").unwrap();
}
