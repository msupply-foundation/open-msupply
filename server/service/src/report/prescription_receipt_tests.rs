//! The Dispensing Receipt, rendered through the report service from the standard forms the
//! server installs (`standard_forms/generated/standard_forms.json`), with the report JSON
//! shaped like its query's result, as the print path feeds it.
//!
//! covers: OMS-REG-DIS-12.431

use repository::{ReportFilter, StringFilter, mock::MockDataInserts, test_db::setup_all};
use serde_json::{Value, json};

use crate::{
    report::report_service::PrintFormat,
    service_provider::ServiceProvider,
    standard_reports::StandardReports,
    static_files::{StaticFileCategory, StaticFileService},
};

const RECEIPT: &str = "prescription-receipt";

/// The receipt printed as HTML for the dispensing record, in English
async fn print(name: &str, invoice: Value) -> String {
    print_in(name, invoice, "en").await
}

/// The receipt printed as HTML for the dispensing record, in the user's language
async fn print_in(name: &str, invoice: Value, language: &str) -> String {
    let path = generate(name, invoice, language, PrintFormat::Html).await;
    std::fs::read_to_string(path).unwrap()
}

/// The receipt for the dispensing record exported as Excel, in English, read from its sheet
async fn excel(name: &str, invoice: Value) -> umya_spreadsheet::Spreadsheet {
    let path = generate(name, invoice, "en", PrintFormat::Excel).await;
    umya_spreadsheet::reader::xlsx::read(std::path::Path::new(&path)).unwrap()
}

/// Generates the receipt for the dispensing record in the format and the user's language, as
/// printing it does, and returns the stored file's path
async fn generate(name: &str, invoice: Value, language: &str, format: PrintFormat) -> String {
    let (_, connection, connection_manager, _) = setup_all(name, MockDataInserts::all()).await;
    StandardReports::load_reports(&connection, true).unwrap();

    let service_provider = ServiceProvider::new(connection_manager);
    let ctx = service_provider
        .context("store_a".to_string(), "".to_string())
        .unwrap();
    let localisations = service_provider
        .localisations_service
        .get_localisations(&connection)
        .unwrap();
    let report_service = &service_provider.report_service;

    let mut reports = report_service
        .query_reports(
            &ctx,
            &localisations,
            language.to_string(),
            Some(ReportFilter::new().code(StringFilter::equal_to(RECEIPT))),
            None,
        )
        .unwrap();
    assert_eq!(reports.len(), 1, "one receipt is listed");
    let report = report_service
        .resolve_report(&ctx, &reports.pop().unwrap().report_row.id)
        .unwrap();

    let base_dir = std::env::temp_dir()
        .join(format!("oms_prescription_receipt_{name}"))
        .to_string_lossy()
        .to_string();
    let file_id = report_service
        .generate_html_report(
            &base_dir,
            "test_user",
            &report,
            json!({ "invoice": invoice, "store": { "id": "store_a", "storeName": "Health centre" } }),
            None,
            Some(format),
            &localisations,
            Some(language.to_string()),
            Some("STA"),
        )
        .unwrap();
    StaticFileService::new(&base_dir)
        .unwrap()
        .find_file(
            &file_id,
            StaticFileCategory::Temporary("test_user".to_string()),
        )
        .unwrap()
        .expect("the generated file is stored")
        .path
}

/// The text of each cell of each row of the receipt's table
fn rows(html: &str) -> Vec<Vec<String>> {
    let document = scraper::Html::parse_document(html);
    let rows = scraper::Selector::parse(".container table tr").unwrap();
    let cells = scraper::Selector::parse("td").unwrap();
    document
        .select(&rows)
        .map(|row| {
            row.select(&cells)
                .map(|cell| {
                    cell.text()
                        .collect::<String>()
                        .split_whitespace()
                        .collect::<Vec<_>>()
                        .join(" ")
                })
                .collect()
        })
        .collect()
}

/// A dispensing record with a visit fee, listed before its medicine as the server may return
/// them: a service line has no pack size, number of packs or price, only a total
fn visit(tax_percentage: f64) -> Value {
    let tax = |amount: f64| amount * (1.0 + tax_percentage / 100.0);
    json!({
        "id": "visit",
        "invoiceNumber": 12,
        "clinician": null,
        "patient": { "firstName": "Noy", "lastName": "Phommasack" },
        "user": { "firstName": "Staff", "lastName": "Member" },
        "lines": { "nodes": [
            {
                "type": "SERVICE", "itemName": "Outpatient fee", "itemCode": "OPD",
                "numberOfPacks": 0.0, "packSize": 0.0, "prescribedQuantity": null,
                "sellPricePerPack": 0.0, "taxPercentage": tax_percentage,
                "totalBeforeTax": 10000.0, "totalAfterTax": tax(10000.0)
            },
            {
                "type": "STOCK_OUT", "itemName": "Paracetamol 500mg", "itemCode": "PARA",
                "numberOfPacks": 2.0, "packSize": 10.0, "prescribedQuantity": null,
                "sellPricePerPack": 500.0, "taxPercentage": tax_percentage,
                "totalBeforeTax": 1000.0, "totalAfterTax": tax(1000.0)
            }
        ]},
        "pricing": { "totalBeforeTax": 11000.0, "totalAfterTax": tax(11000.0) }
    })
}

#[actix_rt::test]
async fn receipt_prints_a_visit_fee_with_only_its_amount() {
    let html = print(
        "receipt_prints_a_visit_fee_with_only_its_amount",
        visit(0.0),
    )
    .await;

    assert_eq!(
        rows(&html),
        vec![
            vec!["Item name", "Price", "Quantity", "Line total"],
            vec!["Paracetamol 500mg", "50", "20", "1000"],
            // The fee comes under the medicines, with no price or quantity of 0, and the lines
            // add up to the total
            vec!["Outpatient fee", "", "", "10000"],
            vec!["", "", "Total", "11000"],
        ]
    );
}

#[actix_rt::test]
async fn receipt_with_tax_breaks_the_total_down() {
    let html = print("receipt_with_tax_breaks_the_total_down", visit(10.0)).await;

    // The lines are before tax, so a sub total and the tax come before the total
    assert_eq!(
        rows(&html),
        vec![
            vec!["Item name", "Price", "Quantity", "Line total"],
            vec!["Paracetamol 500mg", "50", "20", "1000"],
            vec!["Outpatient fee", "", "", "10000"],
            vec!["", "", "Sub total", "11000"],
            vec!["", "", "Tax", "1100"],
            vec!["", "", "Total", "12100"],
        ]
    );
}

#[actix_rt::test]
async fn receipt_without_tax_or_charges_is_the_medicines_and_the_total() {
    let mut record = visit(0.0);
    record["lines"]["nodes"].as_array_mut().unwrap().remove(0);
    record["pricing"] = json!({ "totalBeforeTax": 1000.0, "totalAfterTax": 1000.0 });
    let html = print(
        "receipt_without_tax_or_charges_is_the_medicines_and_the_total",
        record,
    )
    .await;

    assert_eq!(
        rows(&html),
        vec![
            vec!["Item name", "Price", "Quantity", "Line total"],
            vec!["Paracetamol 500mg", "50", "20", "1000"],
            vec!["", "", "Total", "1000"],
        ]
    );
}

#[actix_rt::test]
async fn receipt_in_lao() {
    let html = print_in("receipt_in_lao", visit(10.0), "lo").await;

    assert_eq!(
        rows(&html),
        vec![
            vec!["ຊື່ລາຍການ", "ລາຄາ", "ຈຳນວນ", "ຍອດລວມແຖວ"],
            vec!["Paracetamol 500mg", "50", "20", "1000"],
            vec!["Outpatient fee", "", "", "10000"],
            vec!["", "", "ຍອດລວມຍ່ອຍ", "11000"],
            vec!["", "", "ອາກອນ", "1100"],
            vec!["", "", "ຍອດລວມ", "12100"],
        ]
    );
}

#[actix_rt::test]
async fn receipt_exported_to_excel_has_the_totals_below_the_lines() {
    let workbook = excel(
        "receipt_exported_to_excel_has_the_totals_below_the_lines",
        visit(10.0),
    )
    .await;
    let sheet = workbook.get_sheet(&0).unwrap();
    let row = |row: u32| -> Vec<String> {
        (1..=4)
            .map(|column| {
                sheet
                    .get_cell((column, row))
                    .map(|cell| cell.get_value().trim().to_string())
                    .unwrap_or_default()
            })
            .collect()
    };

    // The lines are the sheet's data, so a sum of a column counts each amount once; the
    // totals come after them, below a blank row
    assert_eq!(
        (1..=7).map(row).collect::<Vec<_>>(),
        vec![
            vec!["Item name", "Price", "Quantity", "Line total"],
            vec!["Paracetamol 500mg", "50", "20", "1000"],
            vec!["Outpatient fee", "", "", "10000"],
            vec!["", "", "", ""],
            vec!["", "", "Sub total", "11000"],
            vec!["", "", "Tax", "1100"],
            vec!["", "", "Total", "12100"],
        ]
    );
}
