use serde_json::{Value, json};

use super::{
    Fixture, SUPPLIER_QUOTES_ADJUSTED_PRICE, arguments,
    supplier_quotes_each_item::{CONFIRMED, evaluation_data, evaluation_quote},
    table_rows,
};

/// A quote with its price adjustment and the adjusted unit cost the server works out
fn adjusted(id: &str, supplier: &str, unit_cost: f64, adjustment: f64, overrides: Value) -> Value {
    let mut quote_overrides = json!({
        "priceAdjustmentPercent": adjustment,
        "adjustedUnitCost": unit_cost * (1.0 + adjustment / 100.0)
    });
    if let (Value::Object(quote), Value::Object(overrides)) = (&mut quote_overrides, overrides) {
        quote.extend(overrides);
    }
    evaluation_quote(id, supplier, Some(unit_cost), quote_overrides)
}

/// Line 1: Alpha is cheapest as quoted, so the server marks it lowest, and Zeta is lowest once
/// adjusted, which the report marks; Beta, disqualified, would be lower still. Line 2 has one
/// quote, so no lowest
fn lines() -> Value {
    json!([
        { "id": "line_1", "lineNumber": 1, "item": { "code": "AMX500", "name": "Amoxicillin" },
          "itemName": "Amoxicillin 500mg capsules", "totalQuantity": 2000.0, "quotes": [
            adjusted("q_1a", "Alpha Medical", 0.04, 25.0, json!({ "isLowest": true })),
            adjusted("q_1z", "Zeta Pharma", 0.05, -20.0, json!({})),
            adjusted("q_1b", "Beta Supplies", 0.02, 0.0, json!({ "evaluationOutcome": "DISQUALIFIED" })),
            adjusted("q_1c", "Cardinal", 0.06, 0.0, json!({}))
        ] },
        { "id": "line_2", "lineNumber": 2, "item": { "code": "ORS", "name": "ORS" },
          "itemName": "Oral rehydration salts", "totalQuantity": 3000.0, "quotes": [
            adjusted("q_2a", "Alpha Medical", 0.1, 0.0, json!({}))
        ] }
    ])
}

const LINE_COLUMNS: usize = 4;

fn printed_rows(html: &str) -> Vec<Vec<String>> {
    table_rows(html, "lines")
        .into_iter()
        .map(|row| row[LINE_COLUMNS..].to_vec())
        .collect()
}

/// Each quote row's supplier and the cells at the columns
fn columns(rows: &[Vec<String>], at: &[usize]) -> Vec<Vec<String>> {
    rows[1..]
        .iter()
        .filter(|row| !row[0].starts_with("Line "))
        .map(|row| at.iter().map(|&i| row[i].clone()).collect())
        .collect()
}

#[actix_rt::test]
async fn supplier_quotes_adjusted_price_lists_quotes_from_the_lowest_adjusted_unit_cost() {
    // covers: OMS-REG-PRCM-EVL-10.7
    let fixture = Fixture::new("supplier_quotes_adjusted_price_from_the_lowest").await;

    let html = fixture.html(
        SUPPLIER_QUOTES_ADJUSTED_PRICE,
        evaluation_data(lines(), CONFIRMED),
        arguments(),
    );
    let rows = printed_rows(&html);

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
            "+/- %",
            "Adjusted unit cost (NZD)",
            "Above lowest",
            "Lowest"
        ]
    );
    // From the lowest adjusted unit cost, each with its unit cost, adjustment and adjusted cost;
    // the lowest quote is marked
    assert_eq!(
        columns(&rows, &[0, 8, 12, 13, 15]),
        vec![
            vec!["Beta Supplies", "0.02", "0%", "0.02", ""],
            vec!["Zeta Pharma", "0.05", "-20%", "0.04", "Lowest"],
            vec!["Alpha Medical", "0.04", "+25%", "0.05", ""],
            vec!["Cardinal", "0.06", "0%", "0.06", ""],
            vec!["Alpha Medical", "0.10", "0%", "0.10", ""],
        ]
    );
    assert!(html.contains("Supplier quotes with adjusted price: Essential medicines 2027"));
}

#[actix_rt::test]
async fn supplier_quotes_adjusted_price_shows_how_much_more_than_the_lowest() {
    // covers: OMS-REG-PRCM-EVL-10.8
    let fixture = Fixture::new("supplier_quotes_adjusted_price_more_than_lowest").await;

    let rows = printed_rows(&fixture.html(
        SUPPLIER_QUOTES_ADJUSTED_PRICE,
        evaluation_data(lines(), CONFIRMED),
        arguments(),
    ));

    // Against the lowest, 0.04: Alpha's 0.05 is 25% more and Cardinal's 0.06 50% more. The
    // lowest itself shows none, and line 2, with no lowest, none
    assert_eq!(
        columns(&rows, &[0, 14]),
        vec![
            vec!["Beta Supplies", "-50.0%"],
            vec!["Zeta Pharma", ""],
            vec!["Alpha Medical", "+25.0%"],
            vec!["Cardinal", "+50.0%"],
            vec!["Alpha Medical", ""],
        ]
    );
}

#[actix_rt::test]
async fn supplier_quotes_adjusted_price_lists_the_rates_used() {
    // covers: OMS-REG-PRCM-EVL-10.6, OMS-REG-PRCM-EVL-10.13
    let fixture = Fixture::new("supplier_quotes_adjusted_price_lists_the_rates").await;

    let heading = |confirmed| {
        table_rows(
            &fixture.html(
                SUPPLIER_QUOTES_ADJUSTED_PRICE,
                evaluation_data(lines(), confirmed),
                arguments(),
            ),
            "heading",
        )
    };

    assert_eq!(
        heading(CONFIRMED)[2..],
        vec![
            vec!["Rates to currency", "USD 1.6667 (10 Jan 2027)"],
            vec!["", "Confirmed 12 Jan 2027 16:00"],
        ]
    );
    assert_eq!(heading(None)[3], vec!["", "Rates not confirmed"]);
}
