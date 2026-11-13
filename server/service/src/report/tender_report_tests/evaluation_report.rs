use serde_json::{Value, json};

use super::{
    EVALUATION_REPORT, Fixture, arguments,
    supplier_quotes_each_item::{CONFIRMED, evaluation_data, evaluation_quote},
    table_rows,
};

fn judged(id: &str, supplier: &str, outcome: &str, rank: Option<i64>, overrides: Value) -> Value {
    let mut quote_overrides = json!({
        "evaluationOutcome": outcome, "rank": rank,
        "pricePerPack": 4.5, "currencyCode": "USD", "rate": 1.6667,
        "pricePerPackInStoreCurrency": 7.5, "totalInStoreCurrency": 150.0
    });
    if let (Value::Object(quote), Value::Object(overrides)) = (&mut quote_overrides, overrides) {
        quote.extend(overrides);
    }
    evaluation_quote(id, supplier, Some(0.075), quote_overrides)
}

/// Line 1 has a quote of every outcome: two acceptable ones ranked against the supplier-name
/// order, two not evaluated and two disqualified. Line 2 has none
fn lines() -> Value {
    json!([
        { "id": "line_2", "lineNumber": 2, "item": { "code": "ORS", "name": "ORS" },
          "itemName": "Oral rehydration salts", "unitName": "sachet", "packSize": 10.0,
          "numberOfPacks": 300, "totalQuantity": 3000.0, "supplyConditions": null,
          "evaluationNote": null, "quotes": [] },
        { "id": "line_1", "lineNumber": 1, "item": { "code": "AMX500", "name": "Amoxicillin" },
          "itemName": "Amoxicillin 500mg capsules", "unitName": "capsule", "packSize": 100.0,
          "numberOfPacks": 20, "totalQuantity": 2000.0, "supplyConditions": "Cold chain",
          "evaluationNote": "Prefer the local supplier", "quotes": [
            judged("q_dz", "Zulu Labs", "DISQUALIFIED", None, json!({})),
            judged("q_ny", "Yankee Pharma", "NOT_EVALUATED", None, json!({})),
            judged("q_a2", "Alpha Medical", "ACCEPTABLE", Some(2), json!({ "evaluatorComment": "Longer lead time" })),
            judged("q_dd", "Delta Supplies", "DISQUALIFIED", None, json!({})),
            judged("q_a1", "Xray Health", "ACCEPTABLE", Some(1), json!({ "isPreferred": true })),
            judged("q_nb", "Bravo Ltd", "NOT_EVALUATED", None, json!({}))
        ] }
    ])
}

/// The report's data: three invited suppliers, two of which responded
fn report_data(confirmed: Option<&str>) -> Value {
    let mut data = evaluation_data(lines(), confirmed);
    data["tenderSuppliers"] = json!({ "nodes": [
        { "id": "s1", "dateResponded": "2026-12-20", "counts": { "quotes": 3 } },
        { "id": "s2", "dateResponded": null, "counts": { "quotes": 3 } },
        { "id": "s3", "dateResponded": null, "counts": { "quotes": 0 } }
    ] });
    data
}

const LINE_COLUMNS: usize = 8;

fn printed_rows(html: &str) -> Vec<Vec<String>> {
    table_rows(html, "lines")
        .into_iter()
        .map(|row| row[LINE_COLUMNS..].to_vec())
        .collect()
}

/// The supplier of each quote row, in order
fn suppliers(rows: &[Vec<String>]) -> Vec<&str> {
    rows[1..]
        .iter()
        .filter(|row| !row[0].starts_with("Line "))
        .map(|row| row[0].as_str())
        .collect()
}

fn without_prices() -> Value {
    let mut arguments = arguments();
    arguments["includePrices"] = json!(false);
    arguments
}

#[actix_rt::test]
async fn evaluation_report_lists_quotes_with_outcome_rank_and_comment() {
    // covers: OMS-REG-PRCM-EVL-10.9
    let fixture = Fixture::new("evaluation_report_lists_outcome_rank_comment").await;

    let html = fixture.html(EVALUATION_REPORT, report_data(CONFIRMED), arguments());
    let rows = printed_rows(&html);

    assert_eq!(
        rows[0],
        vec![
            "Supplier",
            "Manufacturer",
            "Pack size × packs",
            "Quantity",
            "Shelf life",
            "Lead + delivery (weeks)",
            "Price per pack",
            "Total (NZD)",
            "Evaluation",
            "Rank",
            "Evaluator comment"
        ]
    );
    // The preferred quote is marked after its supplier; the price per pack is in the quote's
    // currency, with the store's amount in brackets
    assert_eq!(
        rows[2],
        vec![
            "Xray Health (preferred)",
            "Maker Ltd",
            "100 × 20",
            "2,000",
            "24 months",
            "6 + 3",
            "4.50 USD (7.50 NZD)",
            "150.00",
            "Acceptable",
            "1",
            ""
        ]
    );
    assert_eq!(rows[3][8..], ["Acceptable", "2", "Longer lead time"]);
    assert_eq!(rows[4][8..10], ["Not evaluated", ""]);
    assert_eq!(rows[6][8..10], ["Disqualified", ""]);

    // The heading: the tender, how many invited suppliers responded out of how many, and the
    // rates used
    assert_eq!(
        table_rows(&html, "heading"),
        vec![
            vec!["Tender", "42"],
            vec!["Quote deadline", "5 Jan 2027 17:00"],
            vec!["Suppliers responding", "2 of 3"],
            vec!["Rates to currency", "USD 1.6667 (10 Jan 2027)"],
            vec!["", "Confirmed 12 Jan 2027 16:00"],
        ]
    );
    assert!(html.contains("Evaluation report: Essential medicines 2027"));
}

#[actix_rt::test]
async fn evaluation_report_heads_each_line_with_its_evaluation_note() {
    // covers: OMS-REG-PRCM-EVL-10.10
    let fixture = Fixture::new("evaluation_report_heads_line_with_note").await;

    let html = fixture.html(EVALUATION_REPORT, report_data(CONFIRMED), arguments());
    let rows = printed_rows(&html);

    assert_eq!(
        rows[1],
        vec![
            "Line 1 AMX500 Amoxicillin 500mg capsules \
             100 × 20 = 2,000 capsule \
             Supply conditions: Cold chain \
             Evaluation note: Prefer the local supplier"
        ]
    );

    // The Excel export holds the line, its note among them, beside each quote
    let sheet = fixture.excel(EVALUATION_REPORT, report_data(CONFIRMED), arguments());
    assert_eq!(
        sheet.values(["A8", "G8", "H8", "I8"]),
        vec!["Line", "Supply conditions", "Evaluation note", "Supplier"]
    );
    assert_eq!(
        sheet.values(["A10", "B10", "G10", "H10", "I10"]),
        vec![
            "1",
            "AMX500",
            "Cold chain",
            "Prefer the local supplier",
            "Xray Health (preferred)"
        ]
    );
}

#[actix_rt::test]
async fn evaluation_report_lists_by_rank_then_not_evaluated_then_disqualified() {
    // covers: OMS-REG-PRCM-EVL-10.14
    let fixture = Fixture::new("evaluation_report_order_of_quotes").await;

    let rows = printed_rows(&fixture.html(EVALUATION_REPORT, report_data(CONFIRMED), arguments()));

    assert_eq!(
        suppliers(&rows),
        vec![
            "Xray Health (preferred)",
            "Alpha Medical",
            "Bravo Ltd",
            "Yankee Pharma",
            "Delta Supplies",
            "Zulu Labs"
        ]
    );
}

#[actix_rt::test]
async fn evaluation_report_without_prices_shows_no_price_total_rank_or_rate() {
    // covers: OMS-REG-PRCM-EVL-10.11
    let fixture = Fixture::new("evaluation_report_without_prices").await;

    // The option: include prices, on by default
    let report = fixture.report(EVALUATION_REPORT);
    let schema = report
        .argument_schema
        .expect("asks whether to include prices");
    assert_eq!(
        schema.json_schema["definitions"]["EvaluationReportOptions"]["properties"]["includePrices"]
            ["default"],
        json!(true)
    );

    let html = fixture.html(EVALUATION_REPORT, report_data(CONFIRMED), without_prices());
    let rows = printed_rows(&html);

    assert_eq!(
        rows[0],
        vec![
            "Supplier",
            "Manufacturer",
            "Pack size × packs",
            "Quantity",
            "Shelf life",
            "Lead + delivery (weeks)",
            "Evaluation",
            "Evaluator comment"
        ]
    );
    // By outcome, then supplier name: the ranks no longer order them
    assert_eq!(
        suppliers(&rows),
        vec![
            "Alpha Medical",
            "Xray Health (preferred)",
            "Bravo Ltd",
            "Yankee Pharma",
            "Delta Supplies",
            "Zulu Labs"
        ]
    );
    assert_eq!(rows[3][6], "Acceptable");
    // No price, total, rate or currency anywhere in it, nor the rates' heading
    for figure in [
        "4.50",
        "7.50",
        "150.00",
        "1.6667",
        "USD",
        "NZD",
        "Rates to currency",
        "Rates not confirmed",
        "Confirmed",
    ] {
        assert!(!html.contains(figure), "{figure} is printed");
    }
    assert_eq!(table_rows(&html, "heading").len(), 3);

    // Nor in the Excel export
    let sheet = fixture.excel(EVALUATION_REPORT, report_data(CONFIRMED), without_prices());
    assert_eq!(
        sheet.values(["I6", "O6", "P6", "Q6"]),
        vec!["Supplier", "Evaluation", "Evaluator comment", ""]
    );
}

#[actix_rt::test]
async fn evaluation_report_line_with_no_quotes() {
    // covers: OMS-REG-PRCM-EVL-10.12
    let fixture = Fixture::new("evaluation_report_line_with_no_quotes").await;

    let rows = printed_rows(&fixture.html(EVALUATION_REPORT, report_data(CONFIRMED), arguments()));

    let line_2 = rows
        .iter()
        .position(|row| row[0].starts_with("Line 2"))
        .unwrap();
    assert!(
        rows[line_2][0].ends_with("No quotes received"),
        "{:?}",
        rows[line_2]
    );
    assert_eq!(rows.len(), line_2 + 1, "nothing under line 2");
    assert!(!rows[1][0].contains("No quotes received"));
}

#[actix_rt::test]
async fn evaluation_report_before_the_rates_are_confirmed() {
    // covers: OMS-REG-PRCM-EVL-10.13
    let fixture = Fixture::new("evaluation_report_rates_not_confirmed").await;

    let html = fixture.html(EVALUATION_REPORT, report_data(None), arguments());

    assert_eq!(
        table_rows(&html, "heading")[4],
        vec!["", "Rates not confirmed"]
    );
}

#[actix_rt::test]
async fn evaluation_report_of_a_direct_contracting_tender_lists_each_quote_with_its_outcome() {
    // covers: OMS-REG-PRCM-EVL-09.4
    let fixture = Fixture::new("evaluation_report_direct_contracting").await;

    // One supplier, whose quotes can only be acceptable or not evaluated
    let lines = json!([
        { "id": "line_1", "lineNumber": 1, "item": { "code": "AMX500", "name": "Amoxicillin" },
          "itemName": "Amoxicillin", "unitName": null, "packSize": null, "numberOfPacks": null,
          "totalQuantity": 2000.0, "supplyConditions": null, "evaluationNote": null, "quotes": [
            judged("q_3", "Solo Pharma", "NOT_EVALUATED", None, json!({ "manufacturer": "Third Labs" })),
            judged("q_2", "Solo Pharma", "ACCEPTABLE", Some(2), json!({ "manufacturer": "Alpha Labs" })),
            judged("q_1", "Solo Pharma", "ACCEPTABLE", Some(1), json!({ "manufacturer": "Beta Labs" }))
        ] }
    ]);
    let mut data = evaluation_data(lines, CONFIRMED);
    data["tenderSuppliers"] = json!({ "nodes": [
        { "id": "s1", "dateResponded": "2026-12-20", "counts": { "quotes": 3 } }
    ] });

    let html = fixture.html(EVALUATION_REPORT, data, arguments());
    let rows = printed_rows(&html);

    let quotes: Vec<_> = rows[2..]
        .iter()
        .map(|row| (row[1].as_str(), row[8].as_str(), row[9].as_str()))
        .collect();
    assert_eq!(
        quotes,
        vec![
            ("Beta Labs", "Acceptable", "1"),
            ("Alpha Labs", "Acceptable", "2"),
            ("Third Labs", "Not evaluated", "")
        ]
    );
    assert_eq!(
        table_rows(&html, "heading")[2],
        vec!["Suppliers responding", "1 of 1"]
    );
}

/// Every Evaluate report shows suppliers' quotes, so each reads them through a query that checks
/// "view suppliers' quotes" (`tenderQuotes` or `tenderEvaluationLines`, both `QueryTenderQuote`):
/// printing one without it is refused, as it is for Tender Lines with Supplier Quote
#[actix_rt::test]
async fn evaluate_reports_read_the_quotes_through_queries_needing_view_suppliers_quotes() {
    // covers: OMS-REG-PRCM-EVL-10.1
    let fixture = Fixture::new("evaluate_reports_need_view_suppliers_quotes").await;

    for (code, query) in [
        (super::ALL_SUPPLIERS_RESPONSES, "tenderQuotes("),
        (super::SUPPLIER_QUOTES_EACH_ITEM, "tenderEvaluationLines("),
        (
            super::SUPPLIER_QUOTES_ADJUSTED_PRICE,
            "tenderEvaluationLines(",
        ),
        (EVALUATION_REPORT, "tenderEvaluationLines("),
    ] {
        let report = fixture.report(code);
        assert_eq!(report.report_row.context, repository::ContextType::Tender);
        let graphql = fixture.graphql_query(code);
        assert!(graphql.contains(query), "{code} reads {query}");
        assert!(
            graphql.contains("tender(storeId: $storeId, id: $dataId)"),
            "{code}"
        );
    }
}
