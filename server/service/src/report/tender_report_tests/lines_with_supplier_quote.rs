use std::sync::{Arc, RwLock};

use repository::{
    PermissionType, UserAccountRow, UserPermissionRow,
    mock::{MockData, MockDataInserts},
    test_db::setup_all_with_data,
};
use serde_json::{Value, json};

use super::{
    COMPETITION_TRENDS, Fixture, LINES_WITH_SUPPLIER_QUOTE, MARKET_COMPETITION, arguments,
    table_rows,
};
use crate::{
    auth::{Resource, ResourceAccessRequest},
    auth_data::AuthData,
    service_provider::ServiceProvider,
    session_store::SessionStore,
};

/// A quote as `tenderQuotes` returns it
fn quote(id: &str, line_id: &str, name_id: &str, name: &str, overrides: Value) -> Value {
    let mut quote = json!({
        "id": id, "tenderLineId": line_id, "supplierNameId": name_id,
        "supplierName": name, "supplierCode": name_id.to_uppercase(),
        "supplierReference": format!("{id}-ref"),
        "offeredNumberOfPacks": 20.0, "offeredPackSize": 100.0, "pricePerPack": 4.5,
        "currencyCode": "USD", "shelfLife": "24 months", "manufacturer": "Maker Ltd",
        "brandName": null, "countryOfOrigin": "India",
        "manufacturerLeadTimeWeeks": 6, "deliveryTimeWeeks": 3, "deliveryMethod": "SEA",
        "leadTimeComment": null, "supplierComment": null
    });
    if let (Value::Object(quote), Value::Object(overrides)) = (&mut quote, overrides) {
        quote.extend(overrides);
    }
    quote
}

/// The report's data as its query returns it: lines out of line order, line 2 with no quote,
/// and quotes from two suppliers
fn quotes_data() -> Value {
    json!({
        "tender": { "id": "tender_a", "number": 42, "description": "Essential medicines 2027" },
        "tenderLines": { "nodes": [
            { "id": "line_3", "lineNumber": 3, "itemCode": "PCM500",
              "itemName": "Paracetamol 500mg tablets", "totalQuantity": 25000.0 },
            { "id": "line_1", "lineNumber": 1, "itemCode": "AMX500",
              "itemName": "Amoxicillin 500mg capsules", "totalQuantity": 2000.0 },
            { "id": "line_2", "lineNumber": 2, "itemCode": "ORS",
              "itemName": "Oral rehydration salts", "totalQuantity": 3000.0 }
        ] },
        "tenderQuotes": { "nodes": [
            quote("q_3z", "line_3", "zeta", "Zeta Pharma", json!({})),
            quote("q_1z", "line_1", "zeta", "Zeta Pharma", json!({ "currencyCode": "EUR" })),
            quote("q_1a", "line_1", "alpha", "Alpha Medical", json!({
                "pricePerPack": 0.0125, "brandName": "Amoxil", "deliveryMethod": "AIR",
                "manufacturerLeadTimeWeeks": 0, "leadTimeComment": "Stock on hand",
                "supplierComment": "Price held for 90 days"
            }))
        ] }
    })
}

/// The report's table as printed: each row's cells, without the four columns holding the row's
/// tender line, which are hidden on the printed page and are there for the Excel export
fn printed_rows(html: &str) -> Vec<Vec<String>> {
    table_rows(html, "lines")
        .into_iter()
        .map(|row| row[LINE_COLUMNS..].to_vec())
        .collect()
}

const LINE_COLUMNS: usize = 4;

fn rows(fixture: &Fixture, arguments: Value) -> Vec<Vec<String>> {
    printed_rows(&fixture.html(LINES_WITH_SUPPLIER_QUOTE, quotes_data(), arguments))
}

/// The first cell of each row below the column headings: the line's heading, or the supplier
fn first_cells(rows: &[Vec<String>]) -> Vec<&str> {
    rows[1..].iter().map(|row| row[0].as_str()).collect()
}

#[actix_rt::test]
async fn lines_with_supplier_quote_lists_each_quote_under_its_line() {
    // covers: OMS-REG-PRCM-SRC-10.1
    let fixture = Fixture::new("lines_with_supplier_quote_lists_each_quote").await;

    let html = fixture.html(LINES_WITH_SUPPLIER_QUOTE, quotes_data(), arguments());
    let rows = printed_rows(&html);

    // Grouped by line in line-number order, each line's quotes under it
    assert_eq!(
        first_cells(&rows),
        vec![
            "Line 1",
            "Alpha Medical",
            "Zeta Pharma",
            "Line 2",
            "Line 3",
            "Zeta Pharma"
        ]
    );
    // The line's heading: its number, item code, item name and requested quantity
    assert_eq!(
        rows[1],
        vec![
            "Line 1",
            "AMX500",
            "Amoxicillin 500mg capsules",
            "Requested total: 2,000"
        ]
    );
    // The supplier and every detail of the quote, in the quote's own currency
    assert_eq!(
        rows[0],
        vec![
            "Supplier",
            "Supplier reference",
            "Offered packs",
            "Offered pack size",
            "Price per pack",
            "Currency",
            "Manufacturer",
            "Brand or trade name",
            "Country of origin",
            "Shelf life or expiry",
            "Manufacturer lead time (weeks)",
            "Delivery time (weeks)",
            "Method of delivery",
            "Lead time comment",
            "Supplier comment"
        ]
    );
    assert_eq!(
        rows[2],
        vec![
            "Alpha Medical",
            "q_1a-ref",
            "20",
            "100",
            "0.0125",
            "USD",
            "Maker Ltd",
            "Amoxil",
            "India",
            "24 months",
            "0",
            "3",
            "Air",
            "Stock on hand",
            "Price held for 90 days"
        ]
    );
    assert_eq!(rows[3][4..6], ["4.50", "EUR"]);
    assert_eq!(rows[3][12], "Sea");
    assert!(html.contains("Tender lines with supplier quotes: Essential medicines 2027"));
}

#[actix_rt::test]
async fn lines_with_supplier_quote_lists_a_line_with_no_quote() {
    // covers: OMS-REG-PRCM-SRC-10.2
    let fixture = Fixture::new("lines_with_supplier_quote_line_with_no_quote").await;

    let rows = rows(&fixture, arguments());

    // Line 2 has no quote: its heading is followed straight by line 3's
    let line_2 = rows.iter().position(|row| row[0] == "Line 2").unwrap();
    assert_eq!(
        rows[line_2],
        vec![
            "Line 2",
            "ORS",
            "Oral rehydration salts",
            "Requested total: 3,000"
        ]
    );
    assert_eq!(rows[line_2 + 1][0], "Line 3");

    // A tender with no quotes at all lists every line, with nothing under any
    let mut data = quotes_data();
    data["tenderQuotes"]["nodes"] = json!([]);
    let rows = printed_rows(&fixture.html(LINES_WITH_SUPPLIER_QUOTE, data, arguments()));
    assert_eq!(first_cells(&rows), vec!["Line 1", "Line 2", "Line 3"]);
}

#[actix_rt::test]
async fn lines_with_supplier_quote_for_one_supplier() {
    // covers: OMS-REG-PRCM-SRC-10.3
    let fixture = Fixture::new("lines_with_supplier_quote_for_one_supplier").await;

    // The option asks for one supplier, all of them by default
    let report = fixture.report(LINES_WITH_SUPPLIER_QUOTE);
    let schema = report.argument_schema.expect("asks for a supplier");
    assert_eq!(
        schema.json_schema["definitions"]["SupplierQuoteOptions"]["properties"]["supplierId"]["default"],
        Value::Null
    );

    let mut one = arguments();
    one["supplierId"] = json!("alpha");
    let html = fixture.html(LINES_WITH_SUPPLIER_QUOTE, quotes_data(), one);
    assert_eq!(
        first_cells(&printed_rows(&html)),
        vec!["Line 1", "Alpha Medical", "Line 2", "Line 3"]
    );
    assert!(!html.contains("Zeta Pharma"));
    assert_eq!(
        table_rows(&html, "heading")[1],
        vec!["Supplier", "Alpha Medical"]
    );

    // A chosen supplier with no quote on the tender is still named, from the name the report's
    // query reads for it
    let mut nobody = arguments();
    nobody["supplierId"] = json!("bio_farma");
    let mut data = quotes_data();
    data["names"] = json!({ "nodes": [{ "id": "bio_farma", "name": "Bio Farma" }] });
    let html = fixture.html(LINES_WITH_SUPPLIER_QUOTE, data, nobody);
    assert_eq!(
        first_cells(&printed_rows(&html)),
        vec!["Line 1", "Line 2", "Line 3"]
    );
    assert_eq!(
        table_rows(&html, "heading")[1],
        vec!["Supplier", "Bio Farma"]
    );

    // Every supplier when none is chosen
    let mut all = arguments();
    all["supplierId"] = Value::Null;
    let html = fixture.html(LINES_WITH_SUPPLIER_QUOTE, quotes_data(), all);
    assert_eq!(
        first_cells(&printed_rows(&html)),
        vec![
            "Line 1",
            "Alpha Medical",
            "Zeta Pharma",
            "Line 2",
            "Line 3",
            "Zeta Pharma"
        ]
    );
    assert_eq!(table_rows(&html, "heading")[1], vec!["Supplier", "All"]);
}

#[actix_rt::test]
async fn lines_with_supplier_quote_export_as_excel_keeps_one_meaning_for_each_column() {
    // covers: OMS-REG-PRCM-SRC-10.1, OMS-REG-PRCM-SRC-10.2
    let fixture = Fixture::new("lines_with_supplier_quote_export_as_excel").await;

    let sheet = fixture.excel(LINES_WITH_SUPPLIER_QUOTE, quotes_data(), arguments());

    assert_eq!(
        sheet.value("A1"),
        "Tender lines with supplier quotes: Essential medicines 2027"
    );
    assert_eq!(sheet.values(["A3", "B3"]), vec!["Supplier", "All"]);
    // The columns: the row's tender line, then the quote as printed
    assert_eq!(
        sheet.values(["A5", "B5", "C5", "D5", "E5", "F5", "G5", "H5", "I5", "S5"]),
        vec![
            "Line",
            "Code",
            "Item name",
            "Requested total",
            "Supplier",
            "Supplier reference",
            "Offered packs",
            "Offered pack size",
            "Price per pack",
            "Supplier comment"
        ]
    );

    let row = |n: u32| {
        ["A", "B", "C", "D", "E", "G", "H"]
            .map(|column| sheet.value(&format!("{column}{n}")))
            .to_vec()
    };
    // A line's heading row holds the line alone, in the line's columns, so a line with no quote
    // is listed (line 2); each quote's row holds its line too, so the sheet sorts and filters
    assert_eq!(
        row(6),
        vec![
            "1",
            "AMX500",
            "Amoxicillin 500mg capsules",
            "2,000",
            "",
            "",
            ""
        ]
    );
    assert_eq!(
        row(7),
        vec![
            "1",
            "AMX500",
            "Amoxicillin 500mg capsules",
            "2,000",
            "Alpha Medical",
            "20",
            "100"
        ]
    );
    assert_eq!(row(8)[4], "Zeta Pharma");
    assert_eq!(
        row(9),
        vec!["2", "ORS", "Oral rehydration salts", "3,000", "", "", ""]
    );
    assert_eq!(row(10)[..2], ["3", "PCM500"]);
    assert_eq!(row(11)[4], "Zeta Pharma");
    // Nothing of a line lands under a quote's column
    for n in 6..=11 {
        let row = row(n);
        assert!(
            ["", "20"].contains(&row[5].as_str()),
            "offered packs, row {n}"
        );
        assert!(["", "100"].contains(&row[6].as_str()), "pack size, row {n}");
    }
    assert_eq!(sheet.value("A12"), "");
}

/// Printing runs the report's GraphQL query as the printing user, so it calls each resource its
/// fields check. Tender Lines with Supplier Quote reads the quotes through `tenderQuotes`, which
/// checks "view suppliers' quotes" (`QueryTenderQuote`) and refuses the whole print without it;
/// Market Competition and Competition Trends read only what "view tenders" (`QueryTender`)
/// covers, and count quotes in SQL.
#[actix_rt::test]
async fn printing_lines_with_supplier_quote_needs_view_suppliers_quotes() {
    // covers: OMS-REG-PRCM-SRC-10.8
    fn user(id: &str) -> UserAccountRow {
        UserAccountRow {
            id: id.to_string(),
            username: id.to_string(),
            ..Default::default()
        }
    }
    fn permission(user_id: &str, permission: PermissionType) -> UserPermissionRow {
        UserPermissionRow {
            id: format!("{user_id}_{permission:?}"),
            user_id: user_id.to_string(),
            store_id: Some("store_a".to_string()),
            permission,
            context_id: None,
        }
    }
    const VIEWER: &str = "tender_viewer";
    const QUOTE_VIEWER: &str = "tender_quote_viewer";

    let fixture = Fixture::new("printing_lines_with_supplier_quote_needs_view_quotes").await;
    for (code, reads_quotes) in [
        (LINES_WITH_SUPPLIER_QUOTE, true),
        (MARKET_COMPETITION, false),
        (COMPETITION_TRENDS, false),
    ] {
        let query = fixture.graphql_query(code);
        assert_eq!(query.contains("tenderQuotes("), reads_quotes, "{code}");
        assert!(
            query.contains("tender(storeId: $storeId, id: $dataId)"),
            "{code}"
        );
    }
    // The supplier's name is read by id with the name query, which needs store access only
    assert!(
        fixture
            .graphql_query(LINES_WITH_SUPPLIER_QUOTE)
            .contains("filter: { id: { equalTo: $supplierId } }")
    );

    let (_, _, connection_manager, _) = setup_all_with_data(
        "printing_lines_with_supplier_quote_needs_view_quotes_users",
        MockDataInserts::all(),
        MockData {
            user_accounts: vec![user(VIEWER), user(QUOTE_VIEWER)],
            user_permissions: [VIEWER, QUOTE_VIEWER]
                .into_iter()
                .flat_map(|id| {
                    [
                        PermissionType::StoreAccess,
                        PermissionType::Report,
                        PermissionType::TenderQuery,
                    ]
                    .map(|p| permission(id, p))
                })
                .chain([permission(QUOTE_VIEWER, PermissionType::TenderQuoteQuery)])
                .collect(),
            ..Default::default()
        },
    )
    .await;
    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider.basic_context().unwrap();
    let auth_data = AuthData {
        session_store: Arc::new(RwLock::new(SessionStore::new())),
        cookie_suffix: "test".to_string(),
        no_ssl: true,
        debug_no_access_control: false,
    };
    let validate = |user_id: &str, resource: Resource| {
        let token = auth_data.session_store.write().unwrap().create(user_id);
        service_provider
            .validation_service
            .validate(
                &context,
                &auth_data,
                &Some(token),
                &None,
                &ResourceAccessRequest {
                    resource,
                    store_id: Some("store_a".to_string()),
                    require_central_standalone: false,
                },
            )
            .is_ok()
    };

    // A user who only views tenders prints the reports that count quotes...
    assert!(validate(VIEWER, Resource::Report));
    assert!(validate(VIEWER, Resource::QueryTender));
    // ...but not the one that shows them
    assert!(!validate(VIEWER, Resource::QueryTenderQuote));
    // With "view suppliers' quotes" too, every one prints
    assert!(validate(QUOTE_VIEWER, Resource::QueryTender));
    assert!(validate(QUOTE_VIEWER, Resource::QueryTenderQuote));
}
