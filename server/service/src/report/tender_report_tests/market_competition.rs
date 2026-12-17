use repository::{
    TenderStatus,
    mock::{
        mock_item_a, mock_item_b, mock_item_c, mock_item_d, mock_name_a, mock_name_b, mock_name_c,
        mock_name_store_b,
    },
};
use serde_json::{Value, json};

use super::{Fixture, MARKET_COMPETITION, arguments, merged, seed_tender, table_rows};
use crate::tender::test_util::tender_at_status;

const TENDER: &str = "competition_tender";

/// A tender with four lines: line 1 quoted by three suppliers, one of them twice; line 2 by no
/// one; line 3 twice by one supplier; line 4 once each by two. A fourth supplier is invited and
/// quotes for nothing. Another tender's quote for the same item counts for that tender only.
fn seed(fixture: &Fixture) {
    let connection = fixture.connection();
    let (a, b, c) = (mock_name_a().id, mock_name_b().id, mock_name_c().id);
    let silent = mock_name_store_b().id;
    seed_tender(
        &connection,
        tender_at_status(TENDER, 42, TenderStatus::ResponsesReceived),
        &[
            ("mc_line_1", 1, mock_item_a().id),
            ("mc_line_2", 2, mock_item_b().id),
            ("mc_line_3", 3, mock_item_c().id),
            ("mc_line_4", 4, mock_item_d().id),
        ],
        &[a.clone(), b.clone(), c.clone(), silent],
        &[
            (a.clone(), "mc_line_1"),
            (a.clone(), "mc_line_1"),
            (b.clone(), "mc_line_1"),
            (c.clone(), "mc_line_1"),
            (b.clone(), "mc_line_3"),
            (b.clone(), "mc_line_3"),
            (a.clone(), "mc_line_4"),
            (c.clone(), "mc_line_4"),
        ],
    );
    seed_tender(
        &connection,
        tender_at_status("other_tender", 41, TenderStatus::Finalised),
        &[("other_line_1", 1, mock_item_b().id)],
        &[a.clone()],
        &[(a, "other_line_1")],
    );
}

/// The tender and its lines as the report's GraphQL query returns them, out of line order
fn graphql_data() -> Value {
    json!({
        "tender": { "id": TENDER, "number": 42, "description": "Essential medicines 2027" },
        "tenderLines": { "nodes": [
            { "id": "mc_line_3", "lineNumber": 3, "itemCode": "item_c_code", "itemName": "Item C" },
            { "id": "mc_line_1", "lineNumber": 1, "itemCode": "item_a_code", "itemName": "Item A" },
            { "id": "mc_line_4", "lineNumber": 4, "itemCode": "item_d_code", "itemName": "Item E" },
            { "id": "mc_line_2", "lineNumber": 2, "itemCode": "item_b_code", "itemName": "Item B" }
        ] }
    })
}

fn print(fixture: &Fixture) -> String {
    let data = merged(
        graphql_data(),
        fixture.sql_data(MARKET_COMPETITION, TENDER, &arguments()),
    );
    fixture.html(MARKET_COMPETITION, data, arguments())
}

#[actix_rt::test]
async fn market_competition_counts_suppliers_and_quotes_for_each_line() {
    // covers: OMS-REG-PRCM-SRC-10.4
    let fixture = Fixture::new("market_competition_counts_each_line").await;
    seed(&fixture);

    let html = print(&fixture);
    let rows = table_rows(&html, "lines");

    assert_eq!(
        rows[0],
        vec!["Line", "Code", "Item name", "Suppliers quoting", "Quotes"]
    );
    assert_eq!(
        rows[1..5],
        vec![
            vec!["1", "item_a_code", "Item A", "3", "4"],
            vec!["2", "item_b_code", "Item B", "0", "0"],
            vec!["3", "item_c_code", "Item C", "1", "2"],
            vec!["4", "item_d_code", "Item E", "2", "2"],
        ]
    );
    assert!(html.contains("Market competition: Essential medicines 2027"));
}

#[actix_rt::test]
async fn market_competition_foot_counts_lines_by_suppliers_quoting() {
    // covers: OMS-REG-PRCM-SRC-10.5
    let fixture = Fixture::new("market_competition_foot_counts_lines").await;
    seed(&fixture);

    let rows = table_rows(&print(&fixture), "lines");

    assert_eq!(
        rows.last().unwrap(),
        &vec!["No supplier: 1 line · One supplier: 1 · Two or more: 2"]
    );
}

#[actix_rt::test]
async fn market_competition_foot_counts_every_line_when_nothing_is_quoted() {
    // covers: OMS-REG-PRCM-SRC-10.5
    let fixture = Fixture::new("market_competition_foot_with_no_quotes").await;
    seed_tender(
        &fixture.connection(),
        tender_at_status(TENDER, 42, TenderStatus::Advertised),
        &[
            ("mc_line_1", 1, mock_item_a().id),
            ("mc_line_2", 2, mock_item_b().id),
        ],
        &[mock_name_a().id],
        &[],
    );
    let mut data = graphql_data();
    data["tenderLines"]["nodes"] = json!([
        { "id": "mc_line_1", "lineNumber": 1, "itemCode": "item_a_code", "itemName": "Item A" },
        { "id": "mc_line_2", "lineNumber": 2, "itemCode": "item_b_code", "itemName": "Item B" }
    ]);

    let data = merged(
        data,
        fixture.sql_data(MARKET_COMPETITION, TENDER, &arguments()),
    );
    let rows = table_rows(
        &fixture.html(MARKET_COMPETITION, data, arguments()),
        "lines",
    );

    assert_eq!(rows[1][3..], ["0", "0"]);
    assert_eq!(rows[2][3..], ["0", "0"]);
    assert_eq!(
        rows.last().unwrap(),
        &vec!["No supplier: 2 lines · One supplier: 0 · Two or more: 0"]
    );
}

#[actix_rt::test]
async fn market_competition_foot_says_lines_when_none_lack_a_supplier() {
    // covers: OMS-REG-PRCM-SRC-10.5
    let fixture = Fixture::new("market_competition_foot_with_every_line_quoted").await;
    seed_tender(
        &fixture.connection(),
        tender_at_status(TENDER, 42, TenderStatus::ResponsesReceived),
        &[("mc_line_1", 1, mock_item_a().id)],
        &[mock_name_a().id],
        &[(mock_name_a().id, "mc_line_1")],
    );
    let mut data = graphql_data();
    data["tenderLines"]["nodes"] = json!([
        { "id": "mc_line_1", "lineNumber": 1, "itemCode": "item_a_code", "itemName": "Item A" }
    ]);

    let data = merged(
        data,
        fixture.sql_data(MARKET_COMPETITION, TENDER, &arguments()),
    );
    let rows = table_rows(
        &fixture.html(MARKET_COMPETITION, data, arguments()),
        "lines",
    );

    assert_eq!(
        rows.last().unwrap(),
        &vec!["No supplier: 0 lines · One supplier: 1 · Two or more: 0"]
    );
}
