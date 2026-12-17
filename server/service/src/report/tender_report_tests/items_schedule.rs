use serde_json::{Value, json};
use umya_spreadsheet::reader::xlsx;

use super::{Fixture, ITEMS_SCHEDULE, TENDER_STATUSES, arguments, table_rows};
use crate::report::report_service::PrintFormat;

/// A tender's lines as the schedule's query returns them, out of line order. Each line also
/// carries its internal comment and estimated price, which the schedule must leave out even if
/// they were asked for.
fn schedule_data(status: &str) -> Value {
    json!({
        "tender": {
            "id": "tender_a",
            "number": 42,
            "description": "Essential medicines 2027",
            "incoterm": "CIF",
            "status": status
        },
        "tenderLines": { "nodes": [
            {
                "lineNumber": 3, "itemCode": "PCM500", "itemName": "Paracetamol 500mg tablets",
                "unitName": "tablet", "productSpecifications": null,
                "packSize": null, "numberOfPacks": null, "totalQuantity": 25000.0,
                "supplyConditions": null,
                "internalComment": "Check the budget line first", "estimatedPricePerUnit": 0.0123
            },
            {
                "lineNumber": 1, "itemCode": "AMX500", "itemName": "Amoxicillin 500mg capsules",
                "unitName": "capsule", "productSpecifications": "Blister packed, 10 x 10",
                "packSize": 100.0, "numberOfPacks": 20, "totalQuantity": 2000.0,
                "supplyConditions": "At least 24 months shelf life on delivery",
                "internalComment": "Last supplier was late", "estimatedPricePerUnit": 0.0567
            },
            {
                "lineNumber": 2, "itemCode": "ORS", "itemName": "Oral rehydration salts",
                "unitName": "sachet", "productSpecifications": null,
                "packSize": 1000.0, "numberOfPacks": 3, "totalQuantity": 3000.0,
                "supplyConditions": "Cold chain not needed",
                "internalComment": null, "estimatedPricePerUnit": null
            }
        ] }
    })
}

fn print(fixture: &Fixture, status: &str) -> String {
    fixture.html(ITEMS_SCHEDULE, schedule_data(status), arguments())
}

fn rows(html: &str) -> Vec<Vec<String>> {
    table_rows(html, "lines")
}

#[actix_rt::test]
async fn tender_items_schedule_heading_names_the_tender_and_incoterm() {
    // covers: OMS-REG-PRCM-ITM-09.2
    let fixture = Fixture::new("tender_items_schedule_heading_names_the_tender").await;

    let html = print(&fixture, "CONFIRMED");

    assert_eq!(
        table_rows(&html, "heading"),
        vec![
            vec!["Tender", "42 · Essential medicines 2027"],
            vec!["Incoterm", "CIF"],
        ]
    );
    assert!(html.contains("Tender Items Schedule"));
}

#[actix_rt::test]
async fn tender_items_schedule_lists_every_line_in_line_order() {
    // covers: OMS-REG-PRCM-ITM-09.3
    let fixture = Fixture::new("tender_items_schedule_lists_every_line_in_order").await;

    let rows = rows(&print(&fixture, "PLANNING"));

    let line_numbers: Vec<&str> = rows[1..].iter().map(|row| row[0].as_str()).collect();
    assert_eq!(line_numbers, vec!["1", "2", "3"]);
}

#[actix_rt::test]
async fn tender_items_schedule_rows_have_the_schedule_columns() {
    // covers: OMS-REG-PRCM-ITM-09.4
    let fixture = Fixture::new("tender_items_schedule_rows_have_the_columns").await;

    let rows = rows(&print(&fixture, "PLANNING"));

    assert_eq!(
        rows[0],
        vec![
            "Line",
            "Code",
            "Item",
            "Specifications",
            "Pack size",
            "Packs",
            "Total units",
            "Unit",
            "Supply conditions"
        ]
    );
    assert_eq!(
        rows[1],
        vec![
            "1",
            "AMX500",
            "Amoxicillin 500mg capsules",
            "Blister packed, 10 x 10",
            "100",
            "20",
            "2,000",
            "capsule",
            "At least 24 months shelf life on delivery"
        ]
    );
    // A line asking for a total only has no pack size or packs
    assert_eq!(
        rows[3],
        vec![
            "3",
            "PCM500",
            "Paracetamol 500mg tablets",
            "",
            "",
            "",
            "25,000",
            "tablet",
            ""
        ]
    );
}

#[actix_rt::test]
async fn tender_items_schedule_leaves_out_internal_comment_and_estimated_price() {
    // covers: OMS-REG-PRCM-ITM-09.5
    let fixture = Fixture::new("tender_items_schedule_leaves_out_comment_and_price").await;

    for status in TENDER_STATUSES {
        let html = print(&fixture, status);
        for team_only in [
            "Check the budget line first",
            "Last supplier was late",
            "0.0123",
            "0.0567",
        ] {
            assert!(!html.contains(team_only), "{status}: {team_only}");
        }
    }
}

#[actix_rt::test]
async fn tender_items_schedule_is_marked_draft_in_planning() {
    // covers: OMS-REG-PRCM-ITM-09.6
    let fixture = Fixture::new("tender_items_schedule_is_marked_draft").await;

    assert!(print(&fixture, "PLANNING").contains("class=\"draft\""));
    for status in &TENDER_STATUSES[1..] {
        assert!(
            !print(&fixture, status).contains("class=\"draft\""),
            "{status} is not a draft"
        );
    }
}

#[actix_rt::test]
async fn tender_items_schedule_shows_the_frozen_item_details_after_confirmation() {
    // covers: OMS-REG-PRCM-ITM-09.7
    let fixture = Fixture::new("tender_items_schedule_shows_frozen_details").await;

    // From confirmation on the line's name, unit and specifications are the ones kept at
    // confirmation; the item has been renamed since, as its own record shows
    let mut data = schedule_data("ADVERTISED");
    data["tenderLines"]["nodes"] = json!([{
        "lineNumber": 1, "itemCode": "AMX500",
        "itemName": "Amoxicillin 500mg capsules", "unitName": "capsule",
        "productSpecifications": "Blister packed, 10 x 10",
        "item": { "name": "Amoxicillin 500mg caps (new name)", "unitName": "cap" },
        "packSize": 100.0, "numberOfPacks": 20, "totalQuantity": 2000.0,
        "supplyConditions": null
    }]);

    let html = fixture.html(ITEMS_SCHEDULE, data, arguments());
    let rows = rows(&html);

    assert_eq!(rows[1][2], "Amoxicillin 500mg capsules");
    assert_eq!(rows[1][3], "Blister packed, 10 x 10");
    assert_eq!(rows[1][7], "capsule");
    assert!(!html.contains("new name"));
}

#[actix_rt::test]
async fn tender_items_schedule_exports_as_excel() {
    // covers: OMS-REG-PRCM-ITM-09.8
    let fixture = Fixture::new("tender_items_schedule_exports_as_excel").await;

    let path = fixture.generate(
        ITEMS_SCHEDULE,
        schedule_data("PLANNING"),
        arguments(),
        PrintFormat::Excel,
    );
    let book = xlsx::read(std::path::Path::new(&path)).unwrap();
    let sheet = book.get_sheet(&0).unwrap();
    let value = |coordinate: &str| {
        sheet
            .get_cell(coordinate)
            .map(|cell| cell.get_value().trim().to_string())
            .unwrap_or_default()
    };

    // The heading, then the table one row below it
    assert_eq!(value("A1"), "Tender Items Schedule");
    assert_eq!(value("E1"), "Draft");
    assert_eq!(value("B2"), "42");
    assert_eq!(value("C2"), "Essential medicines 2027");
    assert_eq!(value("B3"), "CIF");
    let header: Vec<String> = ["A5", "B5", "C5", "D5", "I5"].map(value).to_vec();
    assert_eq!(
        header,
        vec![
            "Line",
            "Code",
            "Item",
            "Specifications",
            "Supply conditions"
        ]
    );
    let line_numbers: Vec<String> = ["A6", "A7", "A8"].map(value).to_vec();
    assert_eq!(line_numbers, vec!["1", "2", "3"]);
    assert_eq!(value("B6"), "AMX500");
    assert_eq!(value("G6"), "2,000");
    // Nothing past the schedule's nine columns
    assert_eq!(value("J5"), "");
    assert_eq!(value("J6"), "");
}
