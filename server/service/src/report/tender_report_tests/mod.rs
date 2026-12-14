//! The tender reports, rendered through the report service from the standard forms the server
//! installs (`standard_forms/generated/standard_forms.json`). The service runs no GraphQL, so
//! each test feeds the report JSON shaped like its query's result, as the print path does. A
//! report's SQL queries run on the test database, with the variables the print path gives them.

use std::collections::BTreeSet;

use repository::{
    ContextType, EqualFilter, Report, ReportFilter, ReportQueryExecutor, ReportSqlQuery,
    StorageConnection, StorageConnectionManager, StringFilter, mock::MockDataInserts,
    test_db::setup_all,
};
use serde_json::{Value, json};

use crate::{
    localisations::Localisations,
    report::report_service::{PrintFormat, ResolvedReportDefinition, ResolvedReportQuery},
    service_provider::{ServiceContext, ServiceProvider},
    standard_reports::StandardReports,
    static_files::{StaticFileCategory, StaticFileService},
};

mod all_suppliers_responses;
mod competition_trends;
mod estimated_costs;
mod evaluation_report;
mod items_schedule;
mod lines_with_supplier_quote;
mod market_competition;
mod report_list;
mod supplier_quotes_adjusted_price;
mod supplier_quotes_each_item;

const ITEMS_SCHEDULE: &str = "tender-items-schedule";
const ESTIMATED_COSTS: &str = "tender-estimated-costs";
const LINES_WITH_SUPPLIER_QUOTE: &str = "tender-lines-with-supplier-quote";
const MARKET_COMPETITION: &str = "tender-market-competition";
const COMPETITION_TRENDS: &str = "tender-competition-trends";
const ALL_SUPPLIERS_RESPONSES: &str = "tender-all-suppliers-responses";
const SUPPLIER_QUOTES_EACH_ITEM: &str = "tender-supplier-quotes-each-item";
const SUPPLIER_QUOTES_ADJUSTED_PRICE: &str = "tender-supplier-quotes-adjusted-price";
const EVALUATION_REPORT: &str = "tender-evaluation-report";

/// Every tender report's code
const TENDER_REPORTS: [&str; 9] = [
    ITEMS_SCHEDULE,
    ESTIMATED_COSTS,
    LINES_WITH_SUPPLIER_QUOTE,
    MARKET_COMPETITION,
    COMPETITION_TRENDS,
    ALL_SUPPLIERS_RESPONSES,
    SUPPLIER_QUOTES_EACH_ITEM,
    SUPPLIER_QUOTES_ADJUSTED_PRICE,
    EVALUATION_REPORT,
];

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
    connection_manager: StorageConnectionManager,
    localisations: Localisations,
    base_dir: String,
}

impl Fixture {
    async fn new(name: &str) -> Self {
        let (_, connection, connection_manager, _) = setup_all(name, MockDataInserts::all()).await;
        StandardReports::load_reports(&connection, true).unwrap();

        let service_provider = ServiceProvider::new(connection_manager.clone());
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
            connection_manager,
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

    fn connection(&self) -> StorageConnection {
        self.connection_manager.connection().unwrap()
    }

    fn resolve(&self, code: &str) -> ResolvedReportDefinition {
        let id = self.report(code).report_row.id;
        self.service_provider
            .report_service
            .resolve_report(&self.context(), &id)
            .unwrap()
    }

    /// The rows of each of the report's SQL queries, by the query's name, run on the test
    /// database for the tender in store A with the arguments, as printing runs them
    fn sql_data(&self, code: &str, tender_id: &str, arguments: &Value) -> Value {
        let queries: Vec<ReportSqlQuery> = self
            .resolve(code)
            .queries
            .into_iter()
            .filter_map(|query| match query {
                ResolvedReportQuery::SQLQuery(sql) => Some(ReportSqlQuery {
                    name: sql.name,
                    sqlite: sql.query_sqlite,
                    postgres: sql.query_postgres,
                }),
                ResolvedReportQuery::GraphQlQuery(_) => None,
            })
            .collect();
        assert!(!queries.is_empty(), "{code} has SQL queries");

        let mut variables = serde_json::Map::new();
        variables.insert("dataId".to_string(), json!(tender_id));
        if let Value::Object(arguments) = arguments {
            variables.extend(arguments.clone());
        }
        variables.insert("storeId".to_string(), json!("store_a"));
        variables.insert("now".to_string(), json!(chrono::Utc::now().to_rfc3339()));

        let results = ReportQueryExecutor::new(&self.connection_manager)
            .run(queries, &variables)
            .unwrap_or_else(|err| panic!("{code}'s SQL runs: {err:?}"));
        Value::Object(
            results
                .into_iter()
                .map(|(name, rows)| (name, Value::Array(rows)))
                .collect(),
        )
    }

    /// The report's GraphQL query
    fn graphql_query(&self, code: &str) -> String {
        self.resolve(code)
            .queries
            .into_iter()
            .find_map(|query| match query {
                ResolvedReportQuery::GraphQlQuery(gql) => Some(gql.query),
                ResolvedReportQuery::SQLQuery(_) => None,
            })
            .unwrap_or_else(|| panic!("{code} has a GraphQL query"))
    }

    /// Generates the report in the format, as printing it does, and returns the stored file's
    /// path
    fn generate(&self, code: &str, data: Value, arguments: Value, format: PrintFormat) -> String {
        self.generate_in(code, data, arguments, format, "en")
    }

    /// Generates the report in the format and the user's language, as printing it does, and
    /// returns the stored file's path
    fn generate_in(
        &self,
        code: &str,
        data: Value,
        arguments: Value,
        format: PrintFormat,
        language: &str,
    ) -> String {
        let report = self.resolve(code);
        let file_id = self
            .service_provider
            .report_service
            .generate_html_report(
                &self.base_dir,
                "test_user",
                &report,
                data,
                Some(arguments),
                Some(format),
                &self.localisations,
                Some(language.to_string()),
                Some("STA"),
            )
            .unwrap_or_else(|err| panic!("{code} generates: {err:?}"));
        StaticFileService::new(&self.base_dir)
            .unwrap()
            .find_file(
                &file_id,
                StaticFileCategory::Temporary("test_user".to_string()),
            )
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
        self.excel_in(code, data, arguments, "en")
    }

    /// The report exported as Excel in the user's language
    fn excel_in(&self, code: &str, data: Value, arguments: Value, language: &str) -> Sheet {
        let path = self.generate_in(code, data, arguments, PrintFormat::Excel, language);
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

/// The GraphQL part of a report's data merged with its SQL part, as printing merges them
fn merged(graphql: Value, sql: Value) -> Value {
    let (Value::Object(mut data), Value::Object(sql)) = (graphql, sql) else {
        panic!("both parts are objects");
    };
    data.extend(sql);
    Value::Object(data)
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

/// Seeds a tender of store A with its lines, the suppliers invited to it and their quotes.
/// `lines` are each line's id, number and item; `invited` the suppliers' name ids; `quotes`
/// the supplier's name id and the line id of each quote.
fn seed_tender(
    connection: &StorageConnection,
    tender: repository::TenderRow,
    lines: &[(&str, i64, String)],
    invited: &[String],
    quotes: &[(String, &str)],
) {
    use crate::tender::test_util::{
        LineQuantity, tender_line_row, tender_quote_row, tender_supplier_row,
    };
    use repository::{
        TenderLineRowRepository, TenderQuoteRowRepository, TenderRowRepository,
        TenderSupplierAddedBy, TenderSupplierRowRepository,
    };

    let tender_id = tender.id.clone();
    TenderRowRepository::new(connection)
        .upsert_one(&tender)
        .unwrap();
    for (line_id, number, item_id) in lines {
        TenderLineRowRepository::new(connection)
            .upsert_one(&tender_line_row(
                line_id,
                &tender_id,
                *number,
                item_id,
                LineQuantity::Packs {
                    pack_size: 10.0,
                    number_of_packs: 5,
                },
            ))
            .unwrap();
    }
    let supplier_id = |name_id: &str| format!("{tender_id}_{name_id}");
    for name_id in invited {
        TenderSupplierRowRepository::new(connection)
            .upsert_one(&tender_supplier_row(
                &supplier_id(name_id),
                &tender_id,
                name_id,
                TenderSupplierAddedBy::User,
                None,
            ))
            .unwrap();
    }
    for (index, (name_id, line_id)) in quotes.iter().enumerate() {
        TenderQuoteRowRepository::new(connection)
            .upsert_one(&tender_quote_row(
                &format!("{tender_id}_quote_{index}"),
                &supplier_id(name_id),
                line_id,
            ))
            .unwrap();
    }
}
