use chrono::{NaiveDate, NaiveDateTime};
use repository::{
    TenderRow, TenderStatus,
    mock::{
        mock_item_a, mock_item_b, mock_item_c, mock_item_d, mock_name_a, mock_name_b, mock_name_c,
        mock_store_b,
    },
};
use serde_json::{Value, json};

use super::{COMPETITION_TRENDS, Fixture, merged, seed_tender, table_rows};
use crate::tender::test_util::tender_at_status;

const TENDER: &str = "trends_tender";

/// Midnight UTC on the first of the month: the same date in Pacific/Auckland, where the reports
/// are printed
fn first_of(year: i32, month: u32) -> NaiveDateTime {
    NaiveDate::from_ymd_opt(year, month, 1)
        .unwrap()
        .and_hms_opt(0, 0, 0)
        .unwrap()
}

/// A tender of store A at `status`, advertised on the first of the month
fn tender(id: &str, number: i64, status: TenderStatus, advertised: NaiveDateTime) -> TenderRow {
    let mut row = tender_at_status(id, number, status);
    row.advertised_datetime = Some(advertised);
    if row.responses_received_datetime.is_some() {
        row.responses_received_datetime = Some(advertised + chrono::Duration::days(14));
    }
    row
}

/// This tender, advertised on 1 October 2026, has items A, B and C: A quoted by two suppliers
/// (one of them twice), B by none and C by one. Six earlier tenders of the store reached
/// Responses Received and had its items. Four other tenders don't count: one only advertised,
/// one of another store, one with none of its items and one advertised after it.
fn seed(fixture: &Fixture) {
    let connection = fixture.connection();
    let (a, b, c) = (mock_name_a().id, mock_name_b().id, mock_name_c().id);
    let (item_a, item_b, item_c, item_d) = (
        mock_item_a().id,
        mock_item_b().id,
        mock_item_c().id,
        mock_item_d().id,
    );
    let suppliers = [a.clone(), b.clone(), c.clone()];

    seed_tender(
        &connection,
        tender(TENDER, 50, TenderStatus::Evaluation, first_of(2026, 10)),
        &[
            ("this_line_1", 1, item_a.clone()),
            ("this_line_2", 2, item_b.clone()),
            ("this_line_3", 3, item_c.clone()),
        ],
        &suppliers,
        &[
            (a.clone(), "this_line_1"),
            (a.clone(), "this_line_1"),
            (b.clone(), "this_line_1"),
            (c.clone(), "this_line_3"),
        ],
    );

    // Each earlier tender: its number, status, month advertised, items and quotes
    let earlier: [(i64, TenderStatus, u32, Vec<&String>, Vec<(&String, usize)>); 6] = [
        (
            44,
            TenderStatus::ResponsesReceived,
            6,
            vec![&item_a, &item_b],
            vec![(&a, 0), (&c, 0)],
        ),
        (
            43,
            TenderStatus::Evaluation,
            5,
            vec![&item_a],
            vec![(&a, 0)],
        ),
        (
            42,
            TenderStatus::Finalised,
            4,
            vec![&item_b],
            vec![(&a, 0), (&b, 0), (&c, 0)],
        ),
        (
            41,
            TenderStatus::NegotiationAndAward,
            3,
            vec![&item_a],
            vec![(&b, 0), (&c, 0)],
        ),
        (
            40,
            TenderStatus::ResponsesReceived,
            2,
            vec![&item_a],
            vec![],
        ),
        (39, TenderStatus::Finalised, 1, vec![&item_c], vec![(&a, 0)]),
    ];
    for (number, status, month, items, quotes) in earlier {
        let id = format!("earlier_{number}");
        let line_ids: Vec<String> = (0..items.len())
            .map(|index| format!("{id}_line_{index}"))
            .collect();
        seed_tender(
            &connection,
            tender(&id, number, status, first_of(2026, month)),
            &items
                .iter()
                .enumerate()
                .map(|(index, item)| (line_ids[index].as_str(), index as i64 + 1, (*item).clone()))
                .collect::<Vec<_>>(),
            &suppliers,
            &quotes
                .iter()
                .map(|(name, line)| ((*name).clone(), line_ids[*line].as_str()))
                .collect::<Vec<_>>(),
        );
    }

    // Not earlier tenders of this one, though each had item A quoted
    let mut other_store = tender(
        "other_store",
        45,
        TenderStatus::Finalised,
        first_of(2026, 7),
    );
    other_store.store_id = mock_store_b().id;
    for (row, item) in [
        (
            tender(
                "only_advertised",
                46,
                TenderStatus::Advertised,
                first_of(2026, 8),
            ),
            &item_a,
        ),
        (other_store, &item_a),
        (
            tender(
                "other_items",
                47,
                TenderStatus::Finalised,
                first_of(2026, 9),
            ),
            &item_d,
        ),
        (
            tender(
                "later",
                51,
                TenderStatus::ResponsesReceived,
                first_of(2026, 11),
            ),
            &item_a,
        ),
    ] {
        let line_id = format!("{}_line", row.id);
        seed_tender(
            &connection,
            row,
            &[(line_id.as_str(), 1, item.clone())],
            &[a.clone()],
            &[(a.clone(), line_id.as_str())],
        );
    }
}

/// The tender and its lines as the report's GraphQL query returns them
fn graphql_data() -> Value {
    json!({
        "tender": { "id": TENDER, "number": 50, "description": "Essential medicines 2027" },
        "tenderLines": { "nodes": [
            { "lineNumber": 1, "itemId": mock_item_a().id, "itemCode": "item_a_code", "itemName": "Item A" },
            { "lineNumber": 2, "itemId": mock_item_b().id, "itemCode": "item_b_code", "itemName": "Item B" },
            { "lineNumber": 3, "itemId": mock_item_c().id, "itemCode": "item_c_code", "itemName": "Item C" }
        ] }
    })
}

fn print(fixture: &Fixture, arguments: Value) -> Vec<Vec<String>> {
    let data = merged(
        graphql_data(),
        fixture.sql_data(COMPETITION_TRENDS, TENDER, &arguments),
    );
    table_rows(&fixture.html(COMPETITION_TRENDS, data, arguments), "lines")
}

fn earlier_tenders(arguments: Value) -> Value {
    let mut arguments = arguments;
    arguments["timezone"] = json!("Pacific/Auckland");
    arguments
}

#[actix_rt::test]
async fn competition_trends_counts_suppliers_on_this_and_earlier_tenders() {
    // covers: OMS-REG-PRCM-SRC-10.6
    let fixture = Fixture::new("competition_trends_counts_suppliers").await;
    seed(&fixture);

    let rows = print(&fixture, earlier_tenders(json!({ "earlierTenders": 6 })));

    // Latest first, each named by its number and the date it reached Advertised
    assert_eq!(
        rows[0],
        vec![
            "Code",
            "Item name",
            "This tender",
            "44 · 1 Jun 2026",
            "43 · 1 May 2026",
            "42 · 1 Apr 2026",
            "41 · 1 Mar 2026",
            "40 · 1 Feb 2026",
            "39 · 1 Jan 2026",
        ]
    );
    // Blank where the earlier tender didn't have the item
    assert_eq!(
        rows[1..],
        vec![
            vec!["item_a_code", "Item A", "2", "2", "1", "", "2", "0", ""],
            vec!["item_b_code", "Item B", "0", "0", "", "3", "", "", ""],
            vec!["item_c_code", "Item C", "1", "", "", "", "", "", "1"],
        ]
    );
}

#[actix_rt::test]
async fn competition_trends_shows_no_more_earlier_tenders_than_chosen() {
    // covers: OMS-REG-PRCM-SRC-10.7
    let fixture = Fixture::new("competition_trends_limits_earlier_tenders").await;
    seed(&fixture);

    let rows = print(&fixture, earlier_tenders(json!({ "earlierTenders": 2 })));
    assert_eq!(
        rows[0][2..],
        ["This tender", "44 · 1 Jun 2026", "43 · 1 May 2026"]
    );
    assert!(rows.iter().all(|row| row.len() == 5), "{rows:?}");

    // 5 when no number is given
    let rows = print(&fixture, earlier_tenders(json!({})));
    assert_eq!(
        rows[0][3..],
        [
            "44 · 1 Jun 2026",
            "43 · 1 May 2026",
            "42 · 1 Apr 2026",
            "41 · 1 Mar 2026",
            "40 · 1 Feb 2026",
        ]
    );
}

#[actix_rt::test]
async fn competition_trends_before_this_tender_is_advertised() {
    // covers: OMS-REG-PRCM-SRC-10.6
    let fixture = Fixture::new("competition_trends_before_advertised").await;
    seed(&fixture);
    // In Planning, every advertised tender is earlier, so the one advertised in November counts
    let mut planning = tender_at_status(TENDER, 50, TenderStatus::Planning);
    planning.advertised_datetime = None;
    repository::TenderRowRepository::new(&fixture.connection())
        .upsert_one(&planning)
        .unwrap();

    let rows = print(&fixture, earlier_tenders(json!({ "earlierTenders": 1 })));

    assert_eq!(rows[0][3..], ["51 · 1 Nov 2026"]);
    assert_eq!(rows[1][3..], ["1"]);
}
