//! The tender reports, rendered through the report service from the standard forms the server
//! installs (`standard_forms/generated/standard_forms.json`). The service runs no GraphQL, so
//! each test feeds the report JSON shaped like its query's result, as the print path does.

use std::collections::BTreeSet;

use repository::{
    ContextType, EqualFilter, Report, ReportFilter, StringFilter, mock::MockDataInserts,
    test_db::setup_all,
};
use serde_json::{Value, json};

use crate::{
    localisations::Localisations,
    report::report_service::{PrintFormat, ResolvedReportDefinition},
    service_provider::{ServiceContext, ServiceProvider},
    standard_reports::StandardReports,
    static_files::{StaticFileCategory, StaticFileService},
};

mod estimated_costs;
mod items_schedule;
mod report_list;

const ITEMS_SCHEDULE: &str = "tender-items-schedule";
const ESTIMATED_COSTS: &str = "tender-estimated-costs";

const TENDER_STATUSES: [&str; 7] = [
    "PLANNING",
    "CONFIRMED",
    "ADVERTISED",
    "RESPONSES_RECEIVED",
    "EVALUATION",
    "NEGOTIATION_AND_AWARD",
    "FINALISED",
];

/// A test database with the mock data, its reports of every context, and the standard reports
/// and forms the server installs on start-up.
struct Fixture {
    service_provider: ServiceProvider,
    localisations: Localisations,
    base_dir: String,
}

impl Fixture {
    async fn new(name: &str) -> Self {
        let (_, connection, connection_manager, _) = setup_all(name, MockDataInserts::all()).await;
        StandardReports::load_reports(&connection, true).unwrap();

        let service_provider = ServiceProvider::new(connection_manager);
        let localisations = service_provider
            .localisations_service
            .get_localisations(&connection)
            .unwrap();
        let base_dir = std::env::temp_dir()
            .join(format!("oms_tender_report_{name}"))
            .to_string_lossy()
            .to_string();

        Fixture {
            service_provider,
            localisations,
            base_dir,
        }
    }

    fn context(&self) -> ServiceContext {
        self.service_provider
            .context("store_a".to_string(), "".to_string())
            .unwrap()
    }

    /// The reports the report selector lists for the context
    fn reports_for(&self, context: ContextType) -> Vec<Report> {
        self.service_provider
            .report_service
            .query_reports(
                &self.context(),
                &self.localisations,
                "en".to_string(),
                Some(ReportFilter::new().context(EqualFilter::equal_to(context))),
                None,
            )
            .unwrap()
    }

    /// The report with the code, as the selector lists it
    fn report(&self, code: &str) -> Report {
        let mut reports = self
            .service_provider
            .report_service
            .query_reports(
                &self.context(),
                &self.localisations,
                "en".to_string(),
                Some(ReportFilter::new().code(StringFilter::equal_to(code))),
                None,
            )
            .unwrap();
        assert_eq!(reports.len(), 1, "one {code} report is listed");
        reports.pop().unwrap()
    }

    fn resolve(&self, code: &str) -> ResolvedReportDefinition {
        let id = self.report(code).report_row.id;
        self.service_provider
            .report_service
            .resolve_report(&self.context(), &id)
            .unwrap()
    }

    /// Generates the report in the format, as printing it does, and returns the stored file's
    /// path
    fn generate(&self, code: &str, data: Value, arguments: Value, format: PrintFormat) -> String {
        let report = self.resolve(code);
        let file_id = self
            .service_provider
            .report_service
            .generate_html_report(
                &self.base_dir,
                &report,
                data,
                Some(arguments),
                Some(format),
                &self.localisations,
                Some("en".to_string()),
                Some("STA"),
            )
            .unwrap_or_else(|err| panic!("{code} generates: {err:?}"));
        StaticFileService::new(&self.base_dir)
            .unwrap()
            .find_file(&file_id, StaticFileCategory::Temporary)
            .unwrap()
            .expect("the generated file is stored")
            .path
    }

    /// The report printed as HTML
    fn html(&self, code: &str, data: Value, arguments: Value) -> String {
        let path = self.generate(code, data, arguments, PrintFormat::Html);
        std::fs::read_to_string(path).unwrap()
    }

    /// The report exported as Excel
    fn excel(&self, code: &str, data: Value, arguments: Value) -> Sheet {
        let path = self.generate(code, data, arguments, PrintFormat::Excel);
        Sheet(umya_spreadsheet::reader::xlsx::read(std::path::Path::new(&path)).unwrap())
    }
}

/// An exported workbook, read from its first sheet
struct Sheet(umya_spreadsheet::Spreadsheet);

impl Sheet {
    /// The cell's value, trimmed; empty for a cell with nothing in it
    fn value(&self, coordinate: &str) -> String {
        self.0
            .get_sheet(&0)
            .unwrap()
            .get_cell(coordinate)
            .map(|cell| cell.get_value().trim().to_string())
            .unwrap_or_default()
    }

    /// The values of the cells
    fn values<const N: usize>(&self, coordinates: [&str; N]) -> Vec<String> {
        coordinates.iter().map(|c| self.value(c)).collect()
    }
}

fn arguments() -> Value {
    json!({ "timezone": "Pacific/Auckland" })
}

/// The codes of the reports
fn codes(reports: &[Report]) -> BTreeSet<String> {
    reports.iter().map(|r| r.report_row.code.clone()).collect()
}

/// The text of each cell of each row of the HTML's tables, skipping the page wrapper's
fn table_rows(html: &str, table_class: &str) -> Vec<Vec<String>> {
    let document = scraper::Html::parse_document(html);
    let rows = scraper::Selector::parse(&format!("table.{table_class} tr")).unwrap();
    let cells = scraper::Selector::parse("th, td").unwrap();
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
