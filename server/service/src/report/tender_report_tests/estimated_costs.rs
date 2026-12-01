use serde_json::{Value, json};

use super::{ESTIMATED_COSTS, Fixture, table_rows};

/// The report's data as its query returns it: `tenderEstimatedCosts` has worked out each line's
/// figures; the report lays them out.
fn costs_data() -> Value {
    json!({
        "tender": { "id": "tender_a", "number": 42, "description": "Essential medicines 2027" },
        "tenderEstimatedCosts": {
            "lines": [
                {
                    "lineNumber": 2, "item": { "code": "ORS", "name": "Oral rehydration salts" },
                    "packSize": null, "numberOfPacks": null, "totalQuantity": 2500.0,
                    "pricePerUnit": 0.2, "predictedPricePerPack": null, "predictedCost": 500.0,
                    "lastPurchase": {
                        "receivedDatetime": "2026-03-01T00:00:00+00:00",
                        "packSize": 50.0, "costPricePerPack": 10.0
                    }
                },
                {
                    "lineNumber": 1, "item": { "code": "AMX500", "name": "Amoxicillin 500mg capsules" },
                    "packSize": 100.0, "numberOfPacks": 20, "totalQuantity": 2000.0,
                    "pricePerUnit": 0.05, "predictedPricePerPack": 5.0, "predictedCost": 100.0,
                    "lastPurchase": {
                        "receivedDatetime": "2026-09-02T03:00:00+00:00",
                        "packSize": 500.0, "costPricePerPack": 25.0
                    }
                },
                {
                    "lineNumber": 3, "item": { "code": "NEW1", "name": "Never received" },
                    "packSize": 10.0, "numberOfPacks": 4, "totalQuantity": 40.0,
                    "pricePerUnit": null, "predictedPricePerPack": null, "predictedCost": null,
                    "lastPurchase": null
                }
            ],
            "linesWithoutPrice": 1,
            "months": 12,
            "totalCost": 600.0
        },
        "currencies": { "nodes": [{ "code": "NZD" }] }
    })
}

fn print(fixture: &Fixture, arguments: Value) -> String {
    fixture.html(ESTIMATED_COSTS, costs_data(), arguments)
}

#[actix_rt::test]
async fn estimated_costs_on_the_last_purchase() {
    // covers: OMS-REG-PRCM-PLN-04.2
    // covers: OMS-REG-PRCM-PLN-04.4
    // covers: OMS-REG-PRCM-PLN-04.9
    // covers: OMS-REG-PRCM-PLN-04.13
    let fixture = Fixture::new("estimated_costs_on_the_last_purchase").await;

    let html = print(
        &fixture,
        json!({ "timezone": "Pacific/Auckland", "basis": "LAST_PURCHASE", "months": 12 }),
    );
    let rows = table_rows(&html, "lines");

    assert_eq!(
        rows[0],
        vec![
            "Line",
            "Code",
            "Item name",
            "Date received",
            "Purchase pack size",
            "Purchase price per pack (NZD)",
            "Number of packs",
            "Pack size",
            "Estimated cost per pack (NZD)",
            "Total cost (NZD)"
        ]
    );
    assert_eq!(
        rows[1],
        vec![
            "1",
            "AMX500",
            "Amoxicillin 500mg capsules",
            "2 Sep 2026",
            "500",
            "25.00",
            "20",
            "100",
            "5.00",
            "100.00"
        ]
    );
    // A line asking for a total quantity: the total in place of the packs, dashes for the
    // pack size and price per pack
    assert_eq!(
        rows[2],
        vec![
            "2",
            "ORS",
            "Oral rehydration salts",
            "1 Mar 2026",
            "50",
            "10.00",
            "2,500",
            "-",
            "-",
            "500.00"
        ]
    );
    assert!(html.contains("The last purchase"));
}

#[actix_rt::test]
async fn estimated_costs_on_the_average_price_name_the_months() {
    // covers: OMS-REG-PRCM-PLN-04.5
    // covers: OMS-REG-PRCM-PLN-04.6
    let fixture = Fixture::new("estimated_costs_on_the_average_price").await;

    let mut data = costs_data();
    data["tenderEstimatedCosts"]["months"] = json!(3);
    let html = fixture.html(
        ESTIMATED_COSTS,
        data,
        json!({ "timezone": "UTC", "basis": "AVERAGE_PRICE", "months": 3 }),
    );
    let rows = table_rows(&html, "lines");

    assert!(html.contains("The average price over the last 3 months"));
    // The purchase columns are the last purchase's only
    assert_eq!(rows[0].len(), 7);
    assert!(!rows[0].contains(&"Date received".to_string()));
}

#[actix_rt::test]
async fn estimated_costs_mark_and_count_lines_with_no_price() {
    // covers: OMS-REG-PRCM-PLN-04.10
    // covers: OMS-REG-PRCM-PLN-04.11
    let fixture = Fixture::new("estimated_costs_mark_lines_with_no_price").await;

    let html = print(
        &fixture,
        json!({ "timezone": "UTC", "basis": "LAST_PURCHASE" }),
    );
    let rows = table_rows(&html, "lines");

    assert_eq!(rows[3][0], "3");
    assert_eq!(rows[3][8], "No data available");
    assert_eq!(rows[3][9], "No data available");
    assert_eq!(
        rows.last().unwrap(),
        &vec!["1 line has no price on this basis."]
    );

    // With every line priced, there is no count
    let mut data = costs_data();
    data["tenderEstimatedCosts"]["linesWithoutPrice"] = json!(0);
    let html = fixture.html(
        ESTIMATED_COSTS,
        data,
        json!({ "timezone": "UTC", "basis": "LAST_PURCHASE" }),
    );
    assert!(!html.contains("no price on this basis"));
}

#[actix_rt::test]
async fn estimated_costs_total_the_predicted_costs() {
    // covers: OMS-REG-PRCM-PLN-04.14
    let fixture = Fixture::new("estimated_costs_total_the_predicted_costs").await;

    let html = print(
        &fixture,
        json!({ "timezone": "UTC", "basis": "LAST_PURCHASE" }),
    );
    let rows = table_rows(&html, "lines");

    let total = &rows[4];
    assert_eq!(total.first().unwrap(), "Total");
    assert_eq!(total.last().unwrap(), "600.00");
}

#[actix_rt::test]
async fn estimated_costs_on_the_estimated_price() {
    // covers: OMS-REG-PRCM-PLN-04.1
    let fixture = Fixture::new("estimated_costs_on_the_estimated_price").await;

    let html = print(
        &fixture,
        json!({ "timezone": "UTC", "basis": "ESTIMATED_PRICE" }),
    );

    assert!(html.contains("The estimated price"));
    assert!(html.contains("Estimated costs"));
    assert!(html.contains("Essential medicines 2027"));
}

#[actix_rt::test]
async fn estimated_costs_export_as_excel() {
    // covers: OMS-REG-PRCM-09.3
    let fixture = Fixture::new("estimated_costs_export_as_excel").await;

    let sheet = fixture.excel(
        ESTIMATED_COSTS,
        costs_data(),
        json!({ "timezone": "UTC", "basis": "LAST_PURCHASE" }),
    );

    // The title and basis head the sheet, out of the table
    assert_eq!(
        sheet.value("A1"),
        "Estimated costs: Essential medicines 2027"
    );
    assert_eq!(sheet.values(["A2", "B2"]), vec!["Tender", "42"]);
    assert_eq!(
        sheet.values(["A3", "B3"]),
        vec!["Predicted cost based on", "The last purchase"]
    );
    assert_eq!(sheet.values(["A4", "B4"]), vec!["", ""]);
    // The table one row below, the columns as printed
    assert_eq!(
        sheet.values(["A5", "B5", "C5", "D5", "G5", "H5", "I5", "J5", "K5"]),
        vec![
            "Line",
            "Code",
            "Item name",
            "Date received",
            "Number of packs",
            "Pack size",
            "Estimated cost per pack (NZD)",
            "Total cost (NZD)",
            ""
        ]
    );
    // Only lines in the line rows, in line order, then the foot below a blank row; the exporter
    // writes figures as numbers
    assert_eq!(sheet.values(["A6", "A7", "A8"]), vec!["1", "2", "3"]);
    assert_eq!(sheet.values(["B6", "J6"]), vec!["AMX500", "100"]);
    assert_eq!(
        sheet.values(["I8", "J8"]),
        vec!["No data available", "No data available"]
    );
    assert_eq!(sheet.values(["A9", "J9"]), vec!["", ""]);
    assert_eq!(sheet.values(["A10", "J10"]), vec!["Total", "600"]);
    assert_eq!(sheet.value("A11"), "1 line has no price on this basis.");

    // The basis is one cell whatever it reads
    let mut data = costs_data();
    data["tenderEstimatedCosts"]["months"] = json!(3);
    let sheet = fixture.excel(
        ESTIMATED_COSTS,
        data,
        json!({ "timezone": "UTC", "basis": "AVERAGE_PRICE", "months": 3 }),
    );
    assert_eq!(
        sheet.value("B3"),
        "The average price over the last 3 months"
    );
    assert_eq!(
        sheet.values(["A5", "D5", "G5"]),
        vec!["Line", "Number of packs", "Total cost (NZD)"]
    );
    assert_eq!(sheet.values(["A6", "G6"]), vec!["1", "100"]);
}
