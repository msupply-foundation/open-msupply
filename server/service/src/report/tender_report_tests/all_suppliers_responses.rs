use serde_json::{Value, json};

use super::{ALL_SUPPLIERS_RESPONSES, Fixture, arguments, table_rows};

/// An invited supplier as `tenderSuppliers` returns it
fn invited(id: &str, name_id: &str, name: &str, overrides: Value) -> Value {
    let mut supplier = json!({
        "id": id, "supplier": { "id": name_id, "name": name },
        "dateSent": "2026-12-01", "dateResponded": "2026-12-20",
        "supplierReference": format!("{name_id}-response"), "validUntilDate": "2027-06-30",
        "counts": { "linesBid": 0, "quotes": 0 }
    });
    if let (Value::Object(supplier), Value::Object(overrides)) = (&mut supplier, overrides) {
        supplier.extend(overrides);
    }
    supplier
}

/// A quote as `tenderQuotes` returns it
fn quote(
    id: &str,
    supplier_id: &str,
    line_number: i64,
    item_code: &str,
    overrides: Value,
) -> Value {
    let mut quote = json!({
        "id": id, "tenderSupplierId": supplier_id, "lineNumber": line_number,
        "itemCode": item_code, "itemName": format!("{item_code} item"),
        "supplierReference": format!("{id}-ref"),
        "offeredNumberOfPacks": 20.0, "offeredPackSize": 100.0, "pricePerPack": 4.5,
        "currencyCode": "USD", "shelfLife": "24 months",
        "manufacturer": "MAKER LTD.", "manufacturerName": "Maker Ltd",
        "deliveryTime": "12 weeks", "deliveryMethod": "SEA", "supplierComment": null
    });
    if let (Value::Object(quote), Value::Object(overrides)) = (&mut quote, overrides) {
        quote.extend(overrides);
    }
    quote
}

/// Three invited suppliers: Zeta with three quotes out of line order, Bio Farma with none, and
/// Alpha with one
fn responses_data() -> Value {
    json!({
        "tender": { "id": "tender_a", "number": 42, "description": "Essential medicines 2027",
                    "responseDeadlineDatetime": "2027-01-05T04:00:00+00:00" },
        "tenderSuppliers": { "nodes": [
            invited("ts_zeta", "zeta", "Zeta Pharma", json!({ "counts": { "linesBid": 2, "quotes": 3 } })),
            invited("ts_bio", "bio", "Bio Farma", json!({
                "dateResponded": null, "supplierReference": null, "validUntilDate": null
            })),
            invited("ts_alpha", "alpha", "Alpha Medical", json!({ "counts": { "linesBid": 1, "quotes": 1 } }))
        ] },
        "tenderQuotes": { "nodes": [
            quote("q_z3", "ts_zeta", 3, "PCM500", json!({
                "manufacturer": "Unlisted Labs", "manufacturerName": "Unlisted Labs",
                "deliveryMethod": "Courier"
            })),
            quote("q_z1", "ts_zeta", 1, "AMX500", json!({ "currencyCode": "EUR" })),
            quote("q_z2", "ts_zeta", 2, "ORS", json!({ "deliveryMethod": "ROAD" })),
            quote("q_a1", "ts_alpha", 1, "AMX500", json!({
                "pricePerPack": 0.0125, "deliveryTime": "2 weeks, stock on hand",
                "deliveryMethod": "AIR", "supplierComment": "Price held for 90 days"
            }))
        ] },
        "names": { "nodes": [{ "id": "first", "name": "First Name Ltd" }] }
    })
}

/// The seven hidden columns hold each row's supplier and its response, for the Excel export
const SUPPLIER_COLUMNS: usize = 7;

fn printed_rows(html: &str) -> Vec<Vec<String>> {
    table_rows(html, "lines")
        .into_iter()
        .map(|row| row[SUPPLIER_COLUMNS..].to_vec())
        .collect()
}

fn first_cells(rows: &[Vec<String>]) -> Vec<&str> {
    rows[1..].iter().map(|row| row[0].as_str()).collect()
}

#[actix_rt::test]
async fn all_suppliers_responses_lists_each_supplier_then_its_quotes() {
    // covers: OMS-REG-PRCM-EVL-10.2
    let fixture = Fixture::new("all_suppliers_responses_lists_each_supplier").await;

    let html = fixture.html(ALL_SUPPLIERS_RESPONSES, responses_data(), arguments());
    let rows = printed_rows(&html);

    // Each supplier by name, each followed by its quotes in line-number order
    assert_eq!(
        first_cells(&rows),
        vec![
            "Alpha Medical",
            "1",
            "Bio Farma",
            "Zeta Pharma",
            "1",
            "2",
            "3"
        ]
    );
    // The supplier's response details, and how many lines and quotes it sent
    let zeta = rows.iter().find(|row| row[0] == "Zeta Pharma").unwrap();
    assert_eq!(
        zeta,
        &vec![
            "Zeta Pharma",
            "Date sent: 1 Dec 2026",
            "Date responded: 20 Dec 2026",
            "Reference: zeta-response",
            "Valid until: 30 Jun 2027",
            "2 lines, 3 quotes"
        ]
    );
    // One of each reads singular
    assert_eq!(rows[1][5], "1 line, 1 quote");
    assert_eq!(
        rows[0],
        vec![
            "Line",
            "Code",
            "Item name",
            "Supplier reference",
            "Offered packs",
            "Offered pack size",
            "Price per pack",
            "Currency",
            "Shelf life or expiry",
            "Delivery time",
            "Manufacturer",
            "Method of delivery",
            "Supplier comment"
        ]
    );
    // Every detail of the quote, in its own currency
    assert_eq!(
        rows[2],
        vec![
            "1",
            "AMX500",
            "AMX500 item",
            "q_a1-ref",
            "20",
            "100",
            "0.0125",
            "USD",
            "24 months",
            "2 weeks, stock on hand",
            "Maker Ltd",
            "Air",
            "Price held for 90 days"
        ]
    );
    assert_eq!(rows[5][6..8], ["4.50", "EUR"]);
    // Sea, Air and Road read as words, any other method as the supplier gave it; a
    // manufacturer with no link reads as the supplier wrote it
    assert_eq!(rows[5][10..12], ["Maker Ltd", "Sea"]);
    assert_eq!(rows[6][10..12], ["Maker Ltd", "Road"]);
    assert_eq!(rows[7][10..12], ["Unlisted Labs", "Courier"]);

    // The tender's number and response deadline head it
    assert_eq!(
        table_rows(&html, "heading")[..3],
        [
            vec!["Tender", "42"],
            vec!["Quote deadline", "5 Jan 2027 17:00"],
            vec!["Supplier", "All"]
        ]
    );
    assert!(
        html.contains("All suppliers&#x27; responses: Essential medicines 2027")
            || html.contains("All suppliers' responses: Essential medicines 2027")
    );

    // The Excel export holds each row's supplier and response beside the quote
    let sheet = fixture.excel(ALL_SUPPLIERS_RESPONSES, responses_data(), arguments());
    assert_eq!(
        sheet.values(["A6", "B6", "C6", "D6", "E6", "F6", "G6", "H6"]),
        vec![
            "Supplier",
            "Date sent",
            "Date responded",
            "Response reference",
            "Valid until",
            "Lines quoted",
            "Quotes",
            "Line"
        ]
    );
    assert_eq!(
        sheet.values(["A7", "B7", "F7", "G7", "H7"]),
        vec!["Alpha Medical", "1 Dec 2026", "1", "1", ""]
    );
    assert_eq!(
        sheet.values(["A8", "H8", "I8"]),
        vec!["Alpha Medical", "1", "AMX500"]
    );
}

#[actix_rt::test]
async fn all_suppliers_responses_lists_a_supplier_with_no_quotes() {
    // covers: OMS-REG-PRCM-EVL-10.3
    let fixture = Fixture::new("all_suppliers_responses_supplier_with_no_quotes").await;

    let rows = printed_rows(&fixture.html(ALL_SUPPLIERS_RESPONSES, responses_data(), arguments()));

    let bio = rows.iter().position(|row| row[0] == "Bio Farma").unwrap();
    assert_eq!(
        rows[bio],
        vec![
            "Bio Farma",
            "Date sent: 1 Dec 2026",
            "Date responded:",
            "Reference:",
            "Valid until:",
            "No quotes"
        ]
    );
    // Followed straight by the next supplier
    assert_eq!(rows[bio + 1][0], "Zeta Pharma");
}

#[actix_rt::test]
async fn all_suppliers_responses_for_one_supplier() {
    // covers: OMS-REG-PRCM-EVL-10.4
    let fixture = Fixture::new("all_suppliers_responses_for_one_supplier").await;

    // The option asks for one supplier, all of them by default
    let report = fixture.report(ALL_SUPPLIERS_RESPONSES);
    let schema = report.argument_schema.expect("asks for a supplier");
    assert_eq!(
        schema.json_schema["definitions"]["SupplierResponseOptions"]["properties"]["supplierId"]["default"],
        Value::Null
    );

    let mut one = arguments();
    one["supplierId"] = json!("zeta");
    let mut data = responses_data();
    data["names"] = json!({ "nodes": [{ "id": "zeta", "name": "Zeta Pharma" }] });
    let html = fixture.html(ALL_SUPPLIERS_RESPONSES, data, one);
    assert_eq!(
        first_cells(&printed_rows(&html)),
        vec!["Zeta Pharma", "1", "2", "3"]
    );
    assert!(!html.contains("Alpha Medical"));
    assert!(!html.contains("Bio Farma"));
    assert_eq!(
        table_rows(&html, "heading")[2],
        vec!["Supplier", "Zeta Pharma"]
    );
}
