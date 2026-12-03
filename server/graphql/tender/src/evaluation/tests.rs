use chrono::{NaiveDate, Utc};
use graphql_core::test_helpers::{
    TestGraphqlSettings, run_test_gql_query, setup_graphql_test_with_data,
};
use repository::{
    StorageConnection, TenderExchangeRateRow, TenderExchangeRateRowRepository, TenderLineRow,
    TenderLineRowRepository, TenderQuoteEvaluationOutcome, TenderQuoteRow,
    TenderQuoteRowRepository, TenderRow, TenderRowRepository, TenderStatus, TenderSupplierRow,
    TenderSupplierRowRepository,
    mock::{
        MockDataInserts, currency_a, currency_b, mock_item_a, mock_item_b, mock_item_c,
        mock_name_a, mock_name_b, mock_store_a, mock_user_account_a,
    },
};
use serde_json::{Value, json};

use crate::{TenderMutations, TenderQueries};

const TENDER: &str = "evaluation_tender";

async fn setup(
    db_name: &str,
) -> (
    StorageConnection,
    TestGraphqlSettings<TenderQueries, TenderMutations>,
) {
    let (_, connection, _, settings) = setup_graphql_test_with_data(
        TenderQueries::default(),
        TenderMutations::default(),
        db_name,
        MockDataInserts::all(),
        Default::default(),
    )
    .await;
    seed(&connection);
    (connection, settings)
}

fn quote(
    id: &str,
    supplier_id: &str,
    line_id: &str,
    outcome: TenderQuoteEvaluationOutcome,
    is_preferred: bool,
) -> TenderQuoteRow {
    TenderQuoteRow {
        id: id.to_string(),
        tender_supplier_id: supplier_id.to_string(),
        tender_line_id: line_id.to_string(),
        evaluation_outcome: outcome,
        is_preferred,
        offered_number_of_packs: 10.0,
        offered_pack_size: 20.0,
        price_per_pack: 4.5,
        currency_id: currency_a().id,
        manufacturer: "Manufacturer".to_string(),
        ..Default::default()
    }
}

/// A tender in Evaluation with a rate of 2 for EUR and three lines: line 1 (item A) with no
/// quotes; line 2 (item B) with a preferred quote from name_a in the home currency (4.5 per
/// pack of 20) beside a cheaper one, not evaluated, from name_b in EUR (1 per pack of 20, so
/// 0.1 a unit); line 3 (item C) with one quote, not evaluated.
fn seed(connection: &StorageConnection) {
    TenderRowRepository::new(connection)
        .upsert_one(&TenderRow {
            id: TENDER.to_string(),
            store_id: mock_store_a().id,
            tender_number: 1,
            status: TenderStatus::Evaluation,
            created_datetime: Utc::now().naive_utc(),
            created_by: mock_user_account_a().id,
            ..Default::default()
        })
        .unwrap();
    TenderExchangeRateRowRepository::new(connection)
        .upsert_one(&TenderExchangeRateRow {
            id: "eur_rate".to_string(),
            tender_id: TENDER.to_string(),
            currency_id: currency_b().id,
            rate: 2.0,
            rate_date: NaiveDate::from_ymd_opt(2026, 11, 1).unwrap(),
        })
        .unwrap();
    for (id, name_id) in [
        ("supplier_a", mock_name_a().id),
        ("supplier_b", mock_name_b().id),
    ] {
        TenderSupplierRowRepository::new(connection)
            .upsert_one(&TenderSupplierRow {
                id: id.to_string(),
                tender_id: TENDER.to_string(),
                supplier_name_id: name_id,
                ..Default::default()
            })
            .unwrap();
    }
    for (number, item_id) in [
        (1, mock_item_a().id),
        (2, mock_item_b().id),
        (3, mock_item_c().id),
    ] {
        TenderLineRowRepository::new(connection)
            .upsert_one(&TenderLineRow {
                id: format!("line_{number}"),
                tender_id: TENDER.to_string(),
                line_number: number,
                item_id,
                pack_size: Some(20.0),
                number_of_packs: Some(10),
                total_quantity: Some(200.0),
                evaluation_note: (number == 2).then(|| "Panel prefers name_a".to_string()),
                ..Default::default()
            })
            .unwrap();
    }
    use TenderQuoteEvaluationOutcome::{Acceptable, NotEvaluated};
    for row in [
        TenderQuoteRow {
            evaluator_comment: Some("Meets specification".to_string()),
            ..quote("q2a", "supplier_a", "line_2", Acceptable, true)
        },
        TenderQuoteRow {
            price_per_pack: 1.0,
            currency_id: currency_b().id,
            ..quote("q2b", "supplier_b", "line_2", NotEvaluated, false)
        },
        quote("q3a", "supplier_a", "line_3", NotEvaluated, false),
    ] {
        TenderQuoteRowRepository::new(connection)
            .upsert_one(&row)
            .unwrap();
    }
}

async fn run(
    settings: &TestGraphqlSettings<TenderQueries, TenderMutations>,
    query: &str,
    variables: Value,
) -> Value {
    let response = run_test_gql_query(settings, query, &Some(variables), None).await;
    if let Some(errors) = response.get("errors") {
        panic!("Request failed: {errors:#}");
    }
    response["data"].clone()
}

const LINES: &str = r#"
query lines($storeId: String!, $tenderId: String!, $filter: TenderEvaluationLineFilterInput) {
    tenderEvaluationLines(storeId: $storeId, tenderId: $tenderId, filter: $filter) {
        __typename
        ... on TenderEvaluationLinesNode {
            summary { lineCount linesWithNoQuotes linesWithQuotes evaluatedLines linesWithPreferredQuote linesWithAcceptableQuote }
            lines {
                id lineNumber item { code name }
                quoteCount supplierCount evaluatedCount acceptableCount disqualifiedCount isEvaluated
                preferredQuoteState preferredIsNotCheapest
                preferredQuote { supplierName manufacturer offeredNumberOfPacks offeredPackSize offeredQuantity totalInStoreCurrency }
            }
        }
        ... on NodeError { error { __typename } }
    }
}"#;

#[actix_rt::test]
async fn graphql_tender_evaluation_lines() {
    let (_, settings) = setup("graphql_tender_evaluation_lines").await;
    let store_id = mock_store_a().id;

    let data = run(
        &settings,
        LINES,
        json!({ "storeId": store_id, "tenderId": TENDER }),
    )
    .await;
    let result = &data["tenderEvaluationLines"];
    assert_eq!(result["__typename"], "TenderEvaluationLinesNode");
    assert_eq!(
        result["summary"],
        json!({
            "lineCount": 3,
            "linesWithNoQuotes": 1,
            "linesWithQuotes": 2,
            "evaluatedLines": 0,
            "linesWithPreferredQuote": 1,
            "linesWithAcceptableQuote": 1
        })
    );
    let lines = result["lines"].as_array().unwrap();
    assert_eq!(
        lines
            .iter()
            .map(|line| line["id"].clone())
            .collect::<Vec<_>>(),
        vec!["line_1", "line_2", "line_3"]
    );
    assert_eq!(lines[0]["preferredQuoteState"], "NO_QUOTES_RECEIVED");
    assert_eq!(lines[0]["preferredQuote"], Value::Null);
    assert_eq!(lines[2]["preferredQuoteState"], "NOT_EVALUATED");
    assert_eq!(
        lines[1],
        json!({
            "id": "line_2",
            "lineNumber": 2,
            "item": { "code": mock_item_b().code, "name": mock_item_b().name },
            "quoteCount": 2,
            "supplierCount": 2,
            "evaluatedCount": 1,
            "acceptableCount": 1,
            "disqualifiedCount": 0,
            "isEvaluated": false,
            "preferredQuoteState": "PREFERRED",
            "preferredIsNotCheapest": true,
            "preferredQuote": {
                "supplierName": mock_name_a().name,
                "manufacturer": "Manufacturer",
                "offeredNumberOfPacks": 10.0,
                "offeredPackSize": 20.0,
                "offeredQuantity": 200.0,
                "totalInStoreCurrency": 45.0
            }
        })
    );

    let ids = |data: &Value| -> Vec<Value> {
        data["tenderEvaluationLines"]["lines"]
            .as_array()
            .unwrap()
            .iter()
            .map(|line| line["id"].clone())
            .collect()
    };
    for (filter, expected) in [
        (json!({ "view": "LINES_WITH_NO_QUOTES" }), vec!["line_1"]),
        (
            json!({ "view": "QUOTES_STILL_TO_EVALUATE" }),
            vec!["line_2", "line_3"],
        ),
        (json!({ "view": "NO_PREFERRED_QUOTE_YET" }), vec!["line_3"]),
        (
            json!({ "view": "CHEAPEST_QUOTE_NOT_PREFERRED" }),
            vec!["line_2"],
        ),
        (json!({ "itemCodeOrName": "Item C" }), vec!["line_3"]),
        (
            json!({ "view": "ALL_LINES", "itemCodeOrName": mock_item_a().code }),
            vec!["line_1"],
        ),
    ] {
        let data = run(
            &settings,
            LINES,
            json!({ "storeId": store_id, "tenderId": TENDER, "filter": filter }),
        )
        .await;
        assert_eq!(ids(&data), expected, "{filter}");
    }

    // Another store's tender, or none, isn't found.
    let data = run(
        &settings,
        LINES,
        json!({ "storeId": store_id, "tenderId": "no_such_tender" }),
    )
    .await;
    assert_eq!(
        data["tenderEvaluationLines"]["error"]["__typename"],
        "RecordNotFound"
    );
}

const LINE: &str = r#"
query line($storeId: String!, $tenderId: String!, $tenderLineId: String!, $sort: TenderEvaluationQuoteSortInput) {
    tenderEvaluationLine(storeId: $storeId, tenderId: $tenderId, tenderLineId: $tenderLineId, sort: $sort) {
        __typename
        ... on TenderEvaluationLineDetailNode {
            position linesWithQuotes previousLineId nextLineId
            line {
                id evaluationNote packSize numberOfPacks totalQuantity
                quotes {
                    id supplierName evaluationOutcome isPreferred rank isLowest evaluatorComment
                    currencyCode rate pricePerPack pricePerPackInStoreCurrency unitCost
                    priceAdjustmentPercent adjustedUnitCost totalInQuoteCurrency totalInStoreCurrency
                    offeredQuantity documentsCount supplierDocumentsCount
                }
            }
        }
        ... on NodeError { error { __typename } }
    }
}"#;

#[actix_rt::test]
async fn graphql_tender_evaluation_line() {
    let (_, settings) = setup("graphql_tender_evaluation_line").await;
    let store_id = mock_store_a().id;

    let data = run(
        &settings,
        LINE,
        json!({ "storeId": store_id, "tenderId": TENDER, "tenderLineId": "line_2" }),
    )
    .await;
    let detail = &data["tenderEvaluationLine"];
    assert_eq!(detail["__typename"], "TenderEvaluationLineDetailNode");
    // Lines 2 and 3 have quotes; line 1 is passed over.
    assert_eq!(detail["position"], 1);
    assert_eq!(detail["linesWithQuotes"], 2);
    assert_eq!(detail["previousLineId"], Value::Null);
    assert_eq!(detail["nextLineId"], "line_3");
    assert_eq!(detail["line"]["evaluationNote"], "Panel prefers name_a");
    assert_eq!(detail["line"]["totalQuantity"], 200.0);

    // In the supplier-name order: name_a, then name_b.
    assert_eq!(
        detail["line"]["quotes"],
        json!([
            {
                "id": "q2a",
                "supplierName": mock_name_a().name,
                "evaluationOutcome": "ACCEPTABLE",
                "isPreferred": true,
                "rank": null,
                "isLowest": false,
                "evaluatorComment": "Meets specification",
                "currencyCode": currency_a().code,
                "rate": 1.0,
                "pricePerPack": 4.5,
                "pricePerPackInStoreCurrency": 4.5,
                "unitCost": 0.225,
                "priceAdjustmentPercent": 0.0,
                "adjustedUnitCost": 0.225,
                "totalInQuoteCurrency": 45.0,
                "totalInStoreCurrency": 45.0,
                "offeredQuantity": 200.0,
                "documentsCount": 0,
                "supplierDocumentsCount": 0
            },
            {
                "id": "q2b",
                "supplierName": mock_name_b().name,
                "evaluationOutcome": "NOT_EVALUATED",
                "isPreferred": false,
                "rank": null,
                "isLowest": true,
                "evaluatorComment": null,
                "currencyCode": currency_b().code,
                "rate": 2.0,
                "pricePerPack": 1.0,
                "pricePerPackInStoreCurrency": 2.0,
                "unitCost": 0.1,
                "priceAdjustmentPercent": 0.0,
                "adjustedUnitCost": 0.1,
                "totalInQuoteCurrency": 10.0,
                "totalInStoreCurrency": 20.0,
                "offeredQuantity": 200.0,
                "documentsCount": 0,
                "supplierDocumentsCount": 0
            }
        ])
    );

    // Sorted by a column.
    let sorted = run(
        &settings,
        LINE,
        json!({
            "storeId": store_id,
            "tenderId": TENDER,
            "tenderLineId": "line_2",
            "sort": { "key": "adjustedUnitCost", "desc": false }
        }),
    )
    .await;
    let quote_ids: Vec<Value> = sorted["tenderEvaluationLine"]["line"]["quotes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|quote| quote["id"].clone())
        .collect();
    assert_eq!(quote_ids, vec!["q2b", "q2a"]);

    // A line that isn't the tender's isn't found.
    let data = run(
        &settings,
        LINE,
        json!({ "storeId": store_id, "tenderId": TENDER, "tenderLineId": "no_such_line" }),
    )
    .await;
    assert_eq!(
        data["tenderEvaluationLine"]["error"]["__typename"],
        "RecordNotFound"
    );
}

const SHELF_LIFE: &str = r#"
query line($storeId: String!, $tenderId: String!, $tenderLineId: String!, $timezoneOffset: Int) {
    tenderEvaluationLine(storeId: $storeId, tenderId: $tenderId, tenderLineId: $tenderLineId, timezoneOffset: $timezoneOffset) {
        ... on TenderEvaluationLineDetailNode { line { quotes { id shelfLifeMonths } } }
    }
}"#;

#[actix_rt::test]
async fn graphql_tender_evaluation_shelf_life_counts_from_the_users_date() {
    let (connection, settings) =
        setup("graphql_tender_evaluation_shelf_life_counts_from_the_users_date").await;
    // UTC-12 and UTC+14 are always on different dates. An expiry 24 months from the date
    // in UTC-12 is 24 months off there, and less than 24 months off in UTC+14.
    let behind = Utc::now().with_timezone(&chrono::FixedOffset::west_opt(12 * 3600).unwrap());
    let expiry = behind
        .date_naive()
        .checked_add_months(chrono::Months::new(24))
        .unwrap();
    let repository = TenderQuoteRowRepository::new(&connection);
    let mut q2a = repository.find_one_by_id_any_store("q2a").unwrap().unwrap();
    q2a.shelf_life = format!("Exp {}", expiry.format("%Y-%m-%d"));
    repository.upsert_one(&q2a).unwrap();

    let months = |data: Value| {
        data["tenderEvaluationLine"]["line"]["quotes"]
            .as_array()
            .unwrap()
            .iter()
            .find(|quote| quote["id"] == "q2a")
            .unwrap()["shelfLifeMonths"]
            .clone()
    };
    let variables = |offset: i32| {
        json!({
            "storeId": mock_store_a().id,
            "tenderId": TENDER,
            "tenderLineId": "line_2",
            "timezoneOffset": offset
        })
    };
    // covers: OMS-REG-PRCM-EVL-02.13
    assert_eq!(months(run(&settings, SHELF_LIFE, variables(-12)).await), 24);
    assert_eq!(months(run(&settings, SHELF_LIFE, variables(14)).await), 23);
}
