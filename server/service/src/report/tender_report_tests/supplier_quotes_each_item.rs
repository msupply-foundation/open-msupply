use serde_json::{Value, json};

use super::{Fixture, SUPPLIER_QUOTES_EACH_ITEM, arguments, table_rows};

/// A quote as `tenderEvaluationLines` returns it, with the figures in the store's currency the
/// server works out
pub(super) fn evaluation_quote(
    id: &str,
    supplier: &str,
    unit_cost: Option<f64>,
    overrides: Value,
) -> Value {
    let mut quote = json!({
        "id": id, "supplierName": supplier, "evaluationOutcome": "NOT_EVALUATED",
        "isPreferred": false, "rank": null, "isLowest": false, "evaluatorComment": null,
        "manufacturer": "Maker Ltd", "brandName": null,
        "offeredPackSize": 100.0, "offeredNumberOfPacks": 20.0, "offeredQuantity": 2000.0,
        "pricePerPack": unit_cost.map(|c| c * 100.0), "currencyCode": "NZD", "rate": 1.0,
        "pricePerPackInStoreCurrency": unit_cost.map(|c| c * 100.0),
        "unitCost": unit_cost, "priceAdjustmentPercent": 0.0, "adjustedUnitCost": unit_cost,
        "totalInStoreCurrency": unit_cost.map(|c| c * 2000.0),
        "manufacturerLeadTimeWeeks": 6, "deliveryTimeWeeks": 3, "shelfLife": "24 months"
    });
    if let (Value::Object(quote), Value::Object(overrides)) = (&mut quote, overrides) {
        quote.extend(overrides);
    }
    quote
}

/// The tender, its rates and its home currency, as the Evaluate reports' queries return them
pub(super) fn evaluation_data(lines: Value, confirmed: Option<&str>) -> Value {
    json!({
        "tender": { "id": "tender_a", "number": 42, "description": "Essential medicines 2027",
                    "responseDeadlineDatetime": "2027-01-05T04:00:00+00:00" },
        "tenderExchangeRates": {
            "exchangeRatesConfirmedDatetime": confirmed,
            "nodes": [
                { "rate": 1.6667, "rateDate": "2027-01-10", "quoteCount": 1, "currency": { "code": "USD" } },
                { "rate": 2.1, "rateDate": "2027-01-09", "quoteCount": 0, "currency": { "code": "EUR" } }
            ]
        },
        "tenderEvaluationLines": { "lines": lines },
        "currencies": { "nodes": [{ "code": "NZD" }] }
    })
}

pub(super) const CONFIRMED: Option<&str> = Some("2027-01-12T03:00:00+00:00");

/// Lines out of line order: line 1 with a quote of every kind, line 2 with none
fn lines() -> Value {
    json!([
        { "id": "line_2", "lineNumber": 2, "item": { "code": "ORS", "name": "ORS" },
          "itemName": "Oral rehydration salts", "totalQuantity": 3000.0, "quotes": [] },
        { "id": "line_1", "lineNumber": 1, "item": { "code": "AMX500", "name": "Amoxicillin" },
          "itemName": "Amoxicillin 500mg capsules", "totalQuantity": 2000.0, "quotes": [
            evaluation_quote("q_1a", "Alpha Medical", Some(0.08), json!({})),
            evaluation_quote("q_1z", "Zeta Pharma", Some(0.05), json!({
                "currencyCode": "USD", "pricePerPack": 3.0, "rate": 1.6667,
                // The adjustment doesn't move it: this report is before any
                "priceAdjustmentPercent": -50.0, "adjustedUnitCost": 0.025
            })),
            evaluation_quote("q_1b", "Beta Supplies", Some(0.04), json!({ "evaluationOutcome": "DISQUALIFIED" })),
            evaluation_quote("q_1c", "Cardinal", Some(0.06), json!({}))
        ] }
    ])
}

const LINE_COLUMNS: usize = 4;

/// The report's table as printed, without the four columns holding the row's tender line, which
/// are hidden on the printed page and are there for the Excel export
fn printed_rows(html: &str) -> Vec<Vec<String>> {
    table_rows(html, "lines")
        .into_iter()
        .map(|row| row[LINE_COLUMNS..].to_vec())
        .collect()
}

fn first_cells(rows: &[Vec<String>]) -> Vec<&str> {
    rows[1..].iter().map(|row| row[0].as_str()).collect()
}

#[actix_rt::test]
async fn supplier_quotes_each_item_lists_quotes_from_the_cheapest_unit_cost() {
    // covers: OMS-REG-PRCM-EVL-10.5
    let fixture = Fixture::new("supplier_quotes_each_item_from_the_cheapest").await;

    let html = fixture.html(
        SUPPLIER_QUOTES_EACH_ITEM,
        evaluation_data(lines(), CONFIRMED),
        arguments(),
    );
    let rows = printed_rows(&html);

    // Each line in line-number order, its quotes from the cheapest unit cost before any price
    // adjustment
    assert_eq!(
        first_cells(&rows),
        vec![
            "Line 1",
            "Beta Supplies",
            "Zeta Pharma",
            "Cardinal",
            "Alpha Medical",
            "Line 2"
        ]
    );
    assert_eq!(
        rows[1][..4],
        [
            "Line 1",
            "AMX500",
            "Amoxicillin 500mg capsules",
            "Requested total: 2,000"
        ]
    );
    assert_eq!(
        rows[0],
        vec![
            "Supplier",
            "Manufacturer",
            "Pack size",
            "Packs",
            "Quantity",
            "Price per pack",
            "Currency",
            "Price per pack (NZD)",
            "Unit cost (NZD)",
            "Total (NZD)",
            "Lead + delivery (weeks)",
            "Shelf life",
            "Cheapest as quoted"
        ]
    );
    // The price as quoted, in its currency, and in the store's
    assert_eq!(
        rows[3][..12],
        [
            "Zeta Pharma",
            "Maker Ltd",
            "100",
            "20",
            "2,000",
            "3.00",
            "USD",
            "5.00",
            "0.05",
            "100.00",
            "6 + 3",
            "24 months"
        ]
    );
    assert!(html.contains("Supplier quotes for each item: Essential medicines 2027"));
}

#[actix_rt::test]
async fn supplier_quotes_each_item_marks_the_cheapest_as_quoted() {
    // covers: OMS-REG-PRCM-EVL-10.15
    let fixture = Fixture::new("supplier_quotes_each_item_cheapest_as_quoted").await;

    let rows = printed_rows(&fixture.html(
        SUPPLIER_QUOTES_EACH_ITEM,
        evaluation_data(lines(), CONFIRMED),
        arguments(),
    ));
    let marks: Vec<(&str, &str)> = rows[2..6]
        .iter()
        .map(|row| (row[0].as_str(), row[12].as_str()))
        .collect();
    // Beta is cheaper but disqualified: Zeta, cheapest of the others, is marked
    assert_eq!(
        marks,
        vec![
            ("Beta Supplies", ""),
            ("Zeta Pharma", "Cheapest as quoted"),
            ("Cardinal", ""),
            ("Alpha Medical", "")
        ]
    );

    // A line with fewer than two quotes that aren't disqualified marks none
    let one_left = json!([
        { "id": "line_1", "lineNumber": 1, "item": { "code": "AMX500", "name": "Amoxicillin" },
          "itemName": "Amoxicillin", "totalQuantity": 10.0, "quotes": [
            evaluation_quote("q_a", "Alpha Medical", Some(0.05), json!({})),
            evaluation_quote("q_b", "Beta Supplies", Some(0.01), json!({ "evaluationOutcome": "DISQUALIFIED" }))
        ] }
    ]);
    let html = fixture.html(
        SUPPLIER_QUOTES_EACH_ITEM,
        evaluation_data(one_left, CONFIRMED),
        arguments(),
    );
    let rows = printed_rows(&html);
    assert!(rows[2..].iter().all(|row| row[12].is_empty()));
}

#[actix_rt::test]
async fn supplier_quotes_each_item_lists_the_rates_used() {
    // covers: OMS-REG-PRCM-EVL-10.6
    let fixture = Fixture::new("supplier_quotes_each_item_lists_the_rates").await;

    let html = fixture.html(
        SUPPLIER_QUOTES_EACH_ITEM,
        evaluation_data(lines(), CONFIRMED),
        arguments(),
    );
    let heading = table_rows(&html, "heading");

    // The tender's number and quote deadline, then each rate a quote is in, with its date (EUR
    // has no quote), then when the rates were confirmed
    assert_eq!(
        heading,
        vec![
            vec!["Tender", "42"],
            vec!["Quote deadline", "5 Jan 2027 17:00"],
            vec!["Rates to currency", "USD 1.6667 (10 Jan 2027)"],
            vec!["", "Confirmed 12 Jan 2027 16:00"],
        ]
    );

    // The Excel export holds them too, above the table
    let sheet = fixture.excel(
        SUPPLIER_QUOTES_EACH_ITEM,
        evaluation_data(lines(), CONFIRMED),
        arguments(),
    );
    assert_eq!(
        sheet.value("A1"),
        "Supplier quotes for each item: Essential medicines 2027"
    );
    assert_eq!(
        sheet.values(["A4", "B4", "B5"]),
        vec![
            "Rates to currency",
            "USD 1.6667 (10 Jan 2027)",
            "Confirmed 12 Jan 2027 16:00"
        ]
    );
    assert_eq!(sheet.values(["A7", "E7"]), vec!["Line", "Supplier"]);
    assert_eq!(sheet.values(["A8", "B8", "E8"]), vec!["1", "AMX500", ""]);
    assert_eq!(sheet.values(["A9", "E9"]), vec!["1", "Beta Supplies"]);
}

#[actix_rt::test]
async fn supplier_quotes_each_item_before_the_rates_are_confirmed() {
    // covers: OMS-REG-PRCM-EVL-10.13
    let fixture = Fixture::new("supplier_quotes_each_item_rates_not_confirmed").await;

    let html = fixture.html(
        SUPPLIER_QUOTES_EACH_ITEM,
        evaluation_data(lines(), None),
        arguments(),
    );

    assert_eq!(
        table_rows(&html, "heading")[3],
        vec!["", "Rates not confirmed"]
    );
}

#[actix_rt::test]
async fn supplier_quotes_each_item_line_with_no_quotes() {
    // covers: OMS-REG-PRCM-EVL-10.5
    let fixture = Fixture::new("supplier_quotes_each_item_no_quotes").await;

    let rows = printed_rows(&fixture.html(
        SUPPLIER_QUOTES_EACH_ITEM,
        evaluation_data(lines(), CONFIRMED),
        arguments(),
    ));

    let line_2 = rows.iter().position(|row| row[0] == "Line 2").unwrap();
    assert_eq!(
        rows[line_2],
        vec![
            "Line 2",
            "ORS",
            "Oral rehydration salts",
            "Requested total: 3,000",
            "No quotes received"
        ]
    );
    // Line 1's heading doesn't say it
    assert!(!rows[1].contains(&"No quotes received".to_string()));
}
