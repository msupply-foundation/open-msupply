use std::io::Cursor;

use chrono::{Duration, NaiveDate, SubsecRound, Utc};
use repository::{
    ActivityLogType, CurrencyRow, CurrencyRowRepository, EqualFilter, NameRow, NameRowRepository,
    StorageConnection, TenderAdvertisingRoute, TenderDocumentFilter, TenderDocumentPurpose,
    TenderDocumentRepository, TenderDocumentRow, TenderDocumentRowRepository,
    TenderDocumentVersionRowRepository, TenderExchangeRateRowRepository, TenderLineRowRepository,
    TenderQuoteEvaluationOutcome, TenderQuoteFilter, TenderQuoteRepository, TenderQuoteRow,
    TenderQuoteRowRepository, TenderRow, TenderRowRepository, TenderStatus, TenderSupplierAddedBy,
    TenderSupplierRow, TenderSupplierRowRepository,
    mock::{
        MockDataInserts, currency_a, currency_b, mock_item_a, mock_item_b, mock_name_a,
        mock_name_b, mock_store_a, mock_user_account_a,
    },
    test_db::setup_all,
};
use serde_json::{Value, json};
use umya_spreadsheet::Spreadsheet;
use util::uuid::uuid;

use super::*;
use crate::{
    service_provider::{ServiceContext, ServiceProvider},
    tender::{
        common::is_high_risk_tender_log,
        test_util::{
            LineQuantity, tender_at_status, tender_line_row, tender_logs, tender_supplier_row,
        },
    },
    tender_document::StoredTenderDocumentFile,
    tender_quote::quote_template::layout::{
        FIRST_LINE_ROW, HEADING_ROW, QUOTE_SHEET_NAME, QuoteTemplateColumn,
    },
};

use QuoteTemplateColumn::*;

const TENDER: &str = "load_tender";
const OTHER_TENDER: &str = "load_other_tender";
const SUPPLIER_A: &str = "load_supplier_a";
const SUPPLIER_B: &str = "load_supplier_b";
const OTHER_SUPPLIER: &str = "load_other_supplier";
const LINE_1: &str = "load_line_1";
const LINE_2: &str = "load_line_2";
const OTHER_LINE: &str = "load_other_line";
/// The template rows of the tender's lines.
const LINE_1_ROW: u32 = FIRST_LINE_ROW;
const LINE_2_ROW: u32 = FIRST_LINE_ROW + 1;

/// Open mSupply's currencies besides the mock ones (USD home, EUR active with no date): NZD
/// is active, with a date; AUD isn't active.
fn nzd() -> CurrencyRow {
    CurrencyRow {
        id: "load_currency_nzd".to_string(),
        code: "NZD".to_string(),
        rate: 0.6,
        is_home_currency: false,
        date_updated: NaiveDate::from_ymd_opt(2026, 3, 15),
        is_active: true,
    }
}

fn inactive_aud() -> CurrencyRow {
    CurrencyRow {
        id: "load_currency_aud".to_string(),
        code: "AUD".to_string(),
        rate: 0.65,
        is_home_currency: false,
        date_updated: NaiveDate::from_ymd_opt(2026, 2, 1),
        is_active: false,
    }
}

fn seed_currencies(connection: &StorageConnection) {
    let currencies = CurrencyRowRepository::new(connection);
    currencies.upsert_one(&nzd()).unwrap();
    currencies.upsert_one(&inactive_aud()).unwrap();
}

struct Fixture {
    connection: StorageConnection,
    service_provider: ServiceProvider,
}

/// A tender in store A at `status` with two lines and suppliers A and B invited, and another
/// advertised tender with a line and a supplier. Open mSupply has EUR and NZD active besides the
/// home currency, and AUD inactive.
async fn setup(db_name: &str, status: TenderStatus) -> Fixture {
    let (_, connection, connection_manager, _) = setup_all(db_name, MockDataInserts::all()).await;
    seed_currencies(&connection);
    let tenders = TenderRowRepository::new(&connection);
    tenders
        .upsert_one(&tender_at_status(TENDER, 1, status))
        .unwrap();
    tenders
        .upsert_one(&tender_at_status(OTHER_TENDER, 2, TenderStatus::Advertised))
        .unwrap();
    let lines = TenderLineRowRepository::new(&connection);
    let packs = LineQuantity::Packs {
        pack_size: 10.0,
        number_of_packs: 5,
    };
    for (id, tender, number, item) in [
        (LINE_1, TENDER, 1, mock_item_a().id),
        (LINE_2, TENDER, 2, mock_item_b().id),
        (OTHER_LINE, OTHER_TENDER, 1, mock_item_a().id),
    ] {
        lines
            .upsert_one(&tender_line_row(id, tender, number, &item, packs))
            .unwrap();
    }
    let suppliers = TenderSupplierRowRepository::new(&connection);
    for (id, tender, name) in [
        (SUPPLIER_A, TENDER, mock_name_a().id),
        (SUPPLIER_B, TENDER, mock_name_b().id),
        (OTHER_SUPPLIER, OTHER_TENDER, mock_name_a().id),
    ] {
        suppliers
            .upsert_one(&tender_supplier_row(
                id,
                tender,
                &name,
                TenderSupplierAddedBy::User,
                None,
            ))
            .unwrap();
    }
    Fixture {
        connection,
        service_provider: ServiceProvider::new(connection_manager),
    }
}

fn today() -> NaiveDate {
    Utc::now().date_naive()
}

impl Fixture {
    fn context(&self) -> ServiceContext {
        self.service_provider
            .context(mock_store_a().id, mock_user_account_a().id)
            .unwrap()
    }

    /// The tender's generic quote template, as the service produces it.
    fn generic_template(&self) -> Spreadsheet {
        let file = self
            .service_provider
            .tender_quote_service
            .generate_generic_quote_template(&self.context(), &mock_store_a().id, TENDER)
            .unwrap();
        umya_spreadsheet::reader::xlsx::read_reader(Cursor::new(file.bytes), true).unwrap()
    }

    /// The supplier's quote template, as the service produces it.
    fn template(&self, tender_supplier_id: &str) -> Spreadsheet {
        let file = self
            .service_provider
            .tender_quote_service
            .generate_quote_template(&self.context(), &mock_store_a().id, tender_supplier_id)
            .unwrap();
        umya_spreadsheet::reader::xlsx::read_reader(Cursor::new(file.bytes), true).unwrap()
    }

    fn prepare(
        &self,
        tender_supplier_id: &str,
        bytes: Vec<u8>,
    ) -> Result<PreparedTenderQuotesLoad, LoadTenderQuotesError> {
        self.service_provider
            .tender_quote_service
            .prepare_tender_quotes_load(
                &self.context(),
                &mock_store_a().id,
                &file(tender_supplier_id, bytes),
            )
    }

    /// Loads the file as the route does: checked, then stored, then loaded straight after.
    fn load(
        &self,
        tender_supplier_id: &str,
        bytes: Vec<u8>,
        reason: Option<&str>,
    ) -> Result<LoadedTenderQuotes, LoadTenderQuotesError> {
        self.load_named(tender_supplier_id, "returned.xlsx", bytes, reason)
    }

    fn load_named(
        &self,
        tender_supplier_id: &str,
        file_name: &str,
        bytes: Vec<u8>,
        reason: Option<&str>,
    ) -> Result<LoadedTenderQuotes, LoadTenderQuotesError> {
        let file = TenderQuotesFile {
            file_name: file_name.to_string(),
            ..file(tender_supplier_id, bytes)
        };
        // A file the check refuses is loaded as if checked against the supplier as it is, so
        // the load gives the refusal.
        let prepared = self
            .service_provider
            .tender_quote_service
            .prepare_tender_quotes_load(&self.context(), &mock_store_a().id, &file)
            .unwrap_or_else(|_| PreparedTenderQuotesLoad {
                check: TenderQuotesFileCheck {
                    file_name: file.file_name.clone(),
                    quotes: Vec::new(),
                    refused_rows: Vec::new(),
                    new_manufacturers: Vec::new(),
                    ambiguous_manufacturers: Vec::new(),
                    replaced_quote_count: 0,
                    quotes_loaded_datetime: TenderSupplierRowRepository::new(&self.connection)
                        .find_one_by_id_any_store(tender_supplier_id)
                        .unwrap()
                        .and_then(|supplier| supplier.quotes_loaded_datetime),
                },
                document_id: uuid(),
            });
        self.load_checked(file, prepared, reason)
    }

    /// Loads the file after the check `prepared`, which may be out of date.
    fn load_checked(
        &self,
        file: TenderQuotesFile,
        prepared: PreparedTenderQuotesLoad,
        reason: Option<&str>,
    ) -> Result<LoadedTenderQuotes, LoadTenderQuotesError> {
        self.service_provider
            .tender_quote_service
            .load_tender_quotes(
                &self.context(),
                &mock_store_a().id,
                LoadTenderQuotesInput {
                    file,
                    reason: reason.map(str::to_string),
                    checked_quotes_loaded_datetime: prepared.check.quotes_loaded_datetime,
                    document_id: prepared.document_id,
                    stored_file: StoredTenderDocumentFile {
                        id: uuid(),
                        total_bytes: 4096,
                        mime_type: None,
                    },
                },
                today(),
            )
    }

    fn tender(&self, id: &str) -> TenderRow {
        TenderRowRepository::new(&self.connection)
            .find_one_by_id_any_store(id)
            .unwrap()
            .unwrap()
    }

    fn supplier(&self, id: &str) -> TenderSupplierRow {
        TenderSupplierRowRepository::new(&self.connection)
            .find_one_by_id_any_store(id)
            .unwrap()
            .unwrap()
    }

    fn set_tender(&self, row: TenderRow) {
        TenderRowRepository::new(&self.connection)
            .upsert_one(&row)
            .unwrap();
    }

    fn quotes(&self, tender_supplier_id: &str) -> Vec<TenderQuoteRow> {
        TenderQuoteRepository::new(&self.connection)
            .query_by_filter(
                TenderQuoteFilter::new()
                    .tender_supplier_id(EqualFilter::equal_to(tender_supplier_id.to_string())),
            )
            .unwrap()
    }

    /// The tender's rates as (currency id, rate, rate date), by currency id.
    fn rates(&self) -> Vec<(String, f64, NaiveDate)> {
        let mut rates: Vec<_> = TenderExchangeRateRowRepository::new(&self.connection)
            .find_many_by_tender_id(TENDER)
            .unwrap()
            .into_iter()
            .map(|rate| (rate.currency_id, rate.rate, rate.rate_date))
            .collect();
        rates.sort_by(|a, b| a.0.cmp(&b.0));
        rates
    }

    fn returned_templates(&self, tender_supplier_id: &str) -> Vec<TenderDocumentRow> {
        TenderDocumentRepository::new(&self.connection)
            .query_by_filter(
                TenderDocumentFilter::new()
                    .tender_supplier_id(EqualFilter::equal_to(tender_supplier_id.to_string()))
                    .purpose(EqualFilter::equal_to(
                        TenderDocumentPurpose::ReturnedQuoteTemplate,
                    )),
            )
            .unwrap()
    }
}

fn file(tender_supplier_id: &str, bytes: Vec<u8>) -> TenderQuotesFile {
    TenderQuotesFile {
        tender_supplier_id: tender_supplier_id.to_string(),
        file_name: "returned.xlsx".to_string(),
        bytes,
    }
}

/// Every required detail, valid, in EUR.
fn offer() -> Vec<(QuoteTemplateColumn, &'static str)> {
    vec![
        (SupplierReference, "PHX-AMOX"),
        (OfferedNumberOfPacks, "10"),
        (OfferedPackSize, "20"),
        (PricePerPack, "4.5"),
        (Currency, "EUR"),
        (ShelfLife, "24 months"),
        (DeliveryTime, "12 weeks"),
        (Manufacturer, "Maker Labs"),
        (DeliveryMethod, "Sea"),
    ]
}

fn with(
    mut values: Vec<(QuoteTemplateColumn, &'static str)>,
    column: QuoteTemplateColumn,
    value: &'static str,
) -> Vec<(QuoteTemplateColumn, &'static str)> {
    values.retain(|(existing, _)| *existing != column);
    values.push((column, value));
    values
}

fn without(
    mut values: Vec<(QuoteTemplateColumn, &'static str)>,
    column: QuoteTemplateColumn,
) -> Vec<(QuoteTemplateColumn, &'static str)> {
    values.retain(|(existing, _)| *existing != column);
    values
}

/// Fills in the supplier's columns of the row. Numbers are entered as numbers, as Excel keeps
/// them.
fn fill(book: &mut Spreadsheet, row: u32, values: &[(QuoteTemplateColumn, &str)]) {
    let sheet = book.get_sheet_by_name_mut(QUOTE_SHEET_NAME).unwrap();
    for (column, value) in values {
        let cell = sheet.get_cell_mut((column.number(), row));
        match value.parse::<f64>() {
            Ok(number) => cell.set_value_number(number),
            Err(_) => cell.set_value_string(*value),
        };
    }
}

/// Adds a row after the tender's lines repeating `line_id`, as a supplier offering a second
/// product for the line does.
fn add_row(
    book: &mut Spreadsheet,
    row: u32,
    line_id: &str,
    values: &[(QuoteTemplateColumn, &str)],
) {
    book.get_sheet_by_name_mut(QUOTE_SHEET_NAME)
        .unwrap()
        .get_cell_mut((LineId.number(), row))
        .set_value_string(line_id);
    fill(book, row, values);
}

fn xlsx(book: &Spreadsheet) -> Vec<u8> {
    let mut bytes = Cursor::new(Vec::new());
    umya_spreadsheet::writer::xlsx::write_writer(book, &mut bytes).unwrap();
    bytes.into_inner()
}

/// The quote sheet saved as CSV, as Excel saves it: each row's shown values, in place.
fn csv(book: &Spreadsheet) -> Vec<u8> {
    let sheet = book.get_sheet_by_name(QUOTE_SHEET_NAME).unwrap();
    let (columns, rows) = sheet.get_highest_column_and_row();
    let mut writer = ::csv::WriterBuilder::new()
        .flexible(true)
        .from_writer(Vec::new());
    for row in 1..=rows {
        let record: Vec<String> = (1..=columns)
            .map(|column| sheet.get_formatted_value((column, row)))
            .collect();
        writer.write_record(&record).unwrap();
    }
    writer.into_inner().unwrap()
}

fn parse(text: &Option<String>) -> Value {
    serde_json::from_str(text.as_deref().unwrap()).unwrap()
}

#[actix_rt::test]
async fn loading_a_returned_template() {
    let fixture = setup("tender_quotes_load_first", TenderStatus::Advertised).await;
    let mut book = fixture.template(SUPPLIER_A);
    fill(&mut book, LINE_1_ROW, &offer());
    fill(
        &mut book,
        LINE_2_ROW,
        &with(with(offer(), Currency, "AUD"), DeliveryMethod, "air"),
    );
    // A second product for line 1, after the tender's lines.
    add_row(
        &mut book,
        LINE_2_ROW + 1,
        LINE_1,
        &with(with(offer(), Currency, "NZD"), PricePerPack, "3.25"),
    );

    // The dry run keeps nothing.
    let prepared = fixture.prepare(SUPPLIER_A, xlsx(&book)).unwrap();
    assert_eq!(prepared.check.quotes.len(), 3);
    assert_eq!(prepared.check.replaced_quote_count, 0);
    assert!(fixture.quotes(SUPPLIER_A).is_empty());
    assert_eq!(fixture.tender(TENDER).status, TenderStatus::Advertised);

    // A reason given with a first load replaces nothing, so it is an ordinary load.
    let loaded = fixture
        .load(SUPPLIER_A, xlsx(&book), Some("Not replacing anything"))
        .unwrap();

    // covers: OMS-REG-PRCM-SRC-07.3
    // covers: OMS-REG-PRCM-SRC-07.22
    // covers: OMS-REG-PRCM-01.12
    let quotes = fixture.quotes(SUPPLIER_A);
    assert_eq!(quotes.len(), 3);
    assert_eq!(loaded.quote_ids.len(), 3);
    let line_1: Vec<&TenderQuoteRow> = quotes
        .iter()
        .filter(|q| q.tender_line_id == LINE_1)
        .collect();
    assert_eq!(line_1.len(), 2);
    let mut prices: Vec<f64> = line_1.iter().map(|q| q.price_per_pack).collect();
    prices.sort_by(f64::total_cmp);
    assert_eq!(prices, vec![3.25, 4.5]);
    let first = quotes
        .iter()
        .find(|q| q.tender_line_id == LINE_1 && q.price_per_pack == 4.5)
        .unwrap();
    assert_eq!(first.supplier_reference.as_deref(), Some("PHX-AMOX"));
    assert_eq!(first.offered_number_of_packs, 10.0);
    assert_eq!(first.offered_pack_size, 20.0);
    assert_eq!(first.currency_id, currency_b().id);
    assert_eq!(first.shelf_life, "24 months");
    assert_eq!(first.manufacturer, "Maker Labs");
    assert_eq!(first.manufacturer_id, None);
    // covers: OMS-REG-PRCM-SRC-07.39
    assert_eq!(first.delivery_time, "12 weeks");
    assert_eq!(first.delivery_method, "SEA");
    assert_eq!(first.price_adjustment_percent, 0.0);
    // covers: OMS-REG-PRCM-SRC-07.41
    let line_2 = quotes.iter().find(|q| q.tender_line_id == LINE_2).unwrap();
    assert_eq!(line_2.delivery_method, "AIR");

    // covers: OMS-REG-PRCM-01.13
    assert!(quotes.iter().all(|q| {
        q.evaluation_outcome == TenderQuoteEvaluationOutcome::NotEvaluated
            && !q.is_preferred
            && q.rank.is_none()
    }));

    // covers: OMS-REG-PRCM-02.7
    let tender = fixture.tender(TENDER);
    assert_eq!(tender.status, TenderStatus::ResponsesReceived);
    assert!(tender.responses_received_datetime.is_some());
    assert_eq!(loaded.tender.status, TenderStatus::ResponsesReceived);
    let moved = tender_logs(
        &fixture.connection,
        TENDER,
        ActivityLogType::TenderResponsesReceived,
    );
    assert_eq!(moved.len(), 1);
    assert_eq!(
        parse(&moved[0].changed_from),
        json!({ "status": "ADVERTISED" })
    );
    assert_eq!(
        parse(&moved[0].changed_to),
        json!({ "status": "RESPONSES_RECEIVED" })
    );

    // covers: OMS-REG-PRCM-EVL-01.1
    // covers: OMS-REG-PRCM-EVL-01.2
    // covers: OMS-REG-PRCM-EVL-01.3
    // covers: OMS-REG-PRCM-EVL-01.23
    // Every active currency but the home one, with open mSupply's rate and date (the day of
    // copying for EUR, which has none), and the inactive AUD a quote is in.
    assert_eq!(
        fixture.rates(),
        vec![
            (currency_b().id, 0.9, today()),
            (
                inactive_aud().id,
                0.65,
                NaiveDate::from_ymd_opt(2026, 2, 1).unwrap()
            ),
            (nzd().id, 0.6, NaiveDate::from_ymd_opt(2026, 3, 15).unwrap()),
        ]
    );
    assert!(
        fixture
            .rates()
            .iter()
            .all(|(id, _, _)| *id != currency_a().id)
    );

    // covers: OMS-REG-PRCM-SRC-07.17
    // covers: OMS-REG-PRCM-SRC-07.19
    let supplier = fixture.supplier(SUPPLIER_A);
    assert_eq!(supplier.date_responded, Some(today()));
    assert_eq!(supplier.quotes_file_name.as_deref(), Some("returned.xlsx"));
    let loaded_at = supplier.quotes_loaded_datetime.unwrap();
    assert!((Utc::now().naive_utc() - loaded_at) < Duration::minutes(1));
    // The other invited supplier is untouched.
    assert_eq!(fixture.supplier(SUPPLIER_B).date_responded, None);

    // covers: OMS-REG-PRCM-SRC-07.20
    let templates = fixture.returned_templates(SUPPLIER_A);
    assert_eq!(templates.len(), 1);
    let versions = crate::tender_document::tender_document_versions(
        &fixture.connection,
        vec![templates[0].id.clone()],
    )
    .unwrap();
    assert_eq!(versions.len(), 1);
    assert_eq!(versions[0].file_name, "returned.xlsx");
    assert_eq!(versions[0].tender_document_id, templates[0].id);

    // covers: OMS-REG-PRCM-SRC-07.21
    let logs = tender_logs(
        &fixture.connection,
        TENDER,
        ActivityLogType::TenderQuotesLoaded,
    );
    assert_eq!(logs.len(), 1);
    assert_eq!(logs[0].changed_from, None);
    assert_eq!(
        parse(&logs[0].changed_to),
        json!({ "supplier": "name_a", "file-name": "returned.xlsx", "quote-count": 3 })
    );
    assert!(!is_high_risk_tender_log(
        &ActivityLogType::TenderQuotesLoaded
    ));
    assert!(
        tender_logs(
            &fixture.connection,
            TENDER,
            ActivityLogType::TenderQuotesReplaced
        )
        .is_empty()
    );
}

#[actix_rt::test]
async fn rows_that_cant_be_loaded_are_reported_and_left_out() {
    let fixture = setup("tender_quotes_load_rows", TenderStatus::Advertised).await;
    let mut book = fixture.template(SUPPLIER_A);
    // Line 1 loads; line 2 has no price.
    fill(&mut book, LINE_1_ROW, &offer());
    fill(&mut book, LINE_2_ROW, &without(offer(), PricePerPack));
    let row = |offset: u32| LINE_2_ROW + offset;
    add_row(&mut book, row(1), LINE_1, &with(offer(), Currency, "XYZ"));
    add_row(&mut book, row(2), "not_a_line", &offer());
    add_row(&mut book, row(3), OTHER_LINE, &offer());
    add_row(
        &mut book,
        row(4),
        LINE_1,
        &with(offer(), OfferedNumberOfPacks, "0"),
    );
    add_row(
        &mut book,
        row(5),
        LINE_2,
        &with(offer(), OfferedPackSize, "0"),
    );
    add_row(&mut book, row(6), LINE_2, &with(offer(), PricePerPack, "0"));
    add_row(
        &mut book,
        row(7),
        LINE_1,
        &with(offer(), DeliveryMethod, " Rail then road "),
    );
    // A row with only the line's identifier: nothing the supplier fills in.
    add_row(&mut book, row(8), LINE_2, &[]);
    // Line 1's identifier with line 2's number.
    add_row(&mut book, row(9), LINE_1, &with(offer(), LineNumber, "2"));

    let check = fixture.prepare(SUPPLIER_A, xlsx(&book)).unwrap().check;
    let refused = |row_number: u32| {
        check
            .refused_rows
            .iter()
            .find(|refused| refused.row_number == row_number)
            .cloned()
    };

    // covers: OMS-REG-PRCM-SRC-07.5
    assert_eq!(
        refused(LINE_2_ROW),
        Some(RefusedQuoteRow {
            row_number: LINE_2_ROW,
            line_number: Some(2),
            problems: vec![QuoteRowProblem::Missing {
                column: PricePerPack
            }],
        })
    );
    // covers: OMS-REG-PRCM-SRC-07.6
    assert_eq!(
        refused(row(1)).unwrap().problems,
        vec![QuoteRowProblem::UnknownCurrency {
            value: "XYZ".to_string()
        }]
    );
    // covers: OMS-REG-PRCM-SRC-07.7
    assert_eq!(
        refused(row(2)).unwrap().problems,
        vec![QuoteRowProblem::UnknownLine {
            value: Some("not_a_line".to_string())
        }]
    );
    // A quote's line and invited supplier are on one tender: another tender's line is refused.
    // covers: OMS-REG-PRCM-01.11
    assert_eq!(
        refused(row(3)).unwrap().problems,
        vec![QuoteRowProblem::UnknownLine {
            value: Some(OTHER_LINE.to_string())
        }]
    );
    // covers: OMS-REG-PRCM-SRC-07.23
    for (offset, column) in [
        (4, OfferedNumberOfPacks),
        (5, OfferedPackSize),
        (6, PricePerPack),
    ] {
        assert_eq!(
            refused(row(offset)).unwrap().problems,
            vec![QuoteRowProblem::NotMoreThanZero { column }]
        );
    }
    // covers: OMS-REG-PRCM-SRC-07.40
    assert_eq!(refused(row(7)), None);
    let other_method = check
        .quotes
        .iter()
        .find(|quote| quote.row_number == row(7))
        .unwrap();
    assert_eq!(other_method.delivery_method, "Rail then road");
    // covers: OMS-REG-PRCM-SRC-07.4
    assert_eq!(refused(row(8)), None);
    assert!(check.quotes.iter().all(|quote| quote.row_number != row(8)));
    // covers: OMS-REG-PRCM-SRC-07.33
    assert_eq!(
        refused(row(9)).unwrap().problems,
        vec![QuoteRowProblem::LineMismatch {
            line_id: LINE_1.to_string(),
            line_number: "2".to_string(),
        }]
    );
    assert_eq!(check.refused_rows.len(), 8);

    // The report reads as the front end shows it: the line number and each reason.
    assert_eq!(
        serde_json::to_value(refused(LINE_2_ROW).unwrap()).unwrap(),
        json!({
            "rowNumber": LINE_2_ROW,
            "lineNumber": 2,
            "problems": [{ "kind": "MISSING", "column": "PRICE_PER_PACK" }]
        })
    );

    // covers: OMS-REG-PRCM-SRC-07.8
    fixture.load(SUPPLIER_A, xlsx(&book), None).unwrap();
    let quotes = fixture.quotes(SUPPLIER_A);
    assert_eq!(quotes.len(), 2);
    assert!(quotes.iter().all(|quote| quote.tender_line_id == LINE_1));
    let logs = tender_logs(
        &fixture.connection,
        TENDER,
        ActivityLogType::TenderQuotesLoaded,
    );
    assert_eq!(parse(&logs[0].changed_to)["quote-count"], json!(2));
}

/// Sets a cell of the quote sheet as a supplier typing over it does.
fn set(book: &mut Spreadsheet, column: u32, row: u32, value: &str) {
    book.get_sheet_by_name_mut(QUOTE_SHEET_NAME)
        .unwrap()
        .get_cell_mut((column, row))
        .set_value_string(value);
}

#[actix_rt::test]
async fn rows_a_supplier_adds_or_changes() {
    let fixture = setup("tender_quotes_load_added_rows", TenderStatus::Advertised).await;
    let mut book = fixture.template(SUPPLIER_A);
    fill(&mut book, LINE_1_ROW, &offer());
    // covers: OMS-REG-PRCM-SRC-07.35
    // The supplier changes what the tender asked for: none of it is loaded.
    set(&mut book, ItemName.number(), LINE_1_ROW, "Something else");
    set(&mut book, RequestedPacks.number(), LINE_1_ROW, "999");
    // covers: OMS-REG-PRCM-SRC-07.32
    // A row the supplier adds by typing only line 2's number, after a blank row.
    let added = LINE_2_ROW + 2;
    fill(
        &mut book,
        added,
        &with(with(offer(), LineNumber, "2"), PricePerPack, "7"),
    );
    // A row with neither the line's identifier nor a line number that is one of the tender's.
    fill(&mut book, added + 1, &with(offer(), LineNumber, "9"));

    let check = fixture.prepare(SUPPLIER_A, xlsx(&book)).unwrap().check;
    let quote = |row: u32| check.quotes.iter().find(|quote| quote.row_number == row);
    assert_eq!(quote(LINE_1_ROW).unwrap().item_name, mock_item_a().name);
    assert_eq!(quote(added).unwrap().tender_line_id, LINE_2);
    assert_eq!(quote(added).unwrap().price_per_pack, 7.0);
    // covers: OMS-REG-PRCM-SRC-07.4
    assert_eq!(check.quotes.len(), 2);
    assert_eq!(
        check.refused_rows,
        vec![RefusedQuoteRow {
            row_number: added + 1,
            line_number: Some(9),
            problems: vec![QuoteRowProblem::UnknownLine {
                value: Some("9".to_string())
            }],
        }]
    );
}

#[actix_rt::test]
async fn a_template_whose_layout_changed_is_rejected() {
    let fixture = setup("tender_quotes_load_layout", TenderStatus::Advertised).await;

    // covers: OMS-REG-PRCM-SRC-07.34
    // A column inserted before Manufacturer moves every heading after it.
    let mut book = fixture.template(SUPPLIER_A);
    fill(&mut book, LINE_1_ROW, &offer());
    book.get_sheet_by_name_mut(QUOTE_SHEET_NAME)
        .unwrap()
        .insert_new_column("Q", &1);
    assert_eq!(
        fixture.prepare(SUPPLIER_A, xlsx(&book)).unwrap_err(),
        LoadTenderQuotesError::TemplateLayoutChanged
    );

    // A heading typed over.
    let mut book = fixture.template(SUPPLIER_A);
    fill(&mut book, LINE_1_ROW, &offer());
    set(&mut book, OfferedPackSize.number(), HEADING_ROW, "Pack");
    assert_eq!(
        fixture.prepare(SUPPLIER_A, xlsx(&book)).unwrap_err(),
        LoadTenderQuotesError::TemplateLayoutChanged
    );

    // A row inserted above the top block moves the identifiers.
    let mut book = fixture.template(SUPPLIER_A);
    fill(&mut book, LINE_1_ROW, &offer());
    book.get_sheet_by_name_mut(QUOTE_SHEET_NAME)
        .unwrap()
        .insert_new_row(&1, &1);
    assert_eq!(
        fixture.prepare(SUPPLIER_A, xlsx(&book)).unwrap_err(),
        LoadTenderQuotesError::TemplateLayoutChanged
    );
    assert!(fixture.quotes(SUPPLIER_A).is_empty());
}

#[actix_rt::test]
async fn manufacturers_link_to_open_msupplys() {
    let fixture = setup("tender_quotes_load_manufacturers", TenderStatus::Advertised).await;
    let manufacturer = repository::mock::mock_name_store_b();
    let mut book = fixture.template(SUPPLIER_A);
    // Store B is a manufacturer: written in other capitals and spaces, it still matches.
    fill(
        &mut book,
        LINE_1_ROW,
        &with(offer(), Manufacturer, " store  b"),
    );
    fill(
        &mut book,
        LINE_2_ROW,
        &with(offer(), Manufacturer, "New Maker"),
    );
    add_row(
        &mut book,
        LINE_2_ROW + 1,
        LINE_1,
        &with(offer(), Manufacturer, "new  maker"),
    );

    // covers: OMS-REG-PRCM-SRC-07.38: listed once, as linking reads names.
    let check = fixture.prepare(SUPPLIER_A, xlsx(&book)).unwrap().check;
    assert_eq!(check.new_manufacturers, vec!["New Maker".to_string()]);

    fixture.load(SUPPLIER_A, xlsx(&book), None).unwrap();
    let quotes = fixture.quotes(SUPPLIER_A);
    // covers: OMS-REG-PRCM-SRC-07.36
    let linked = quotes
        .iter()
        .find(|q| q.manufacturer == "store  b")
        .unwrap();
    assert_eq!(linked.manufacturer_id, Some(manufacturer.id));
    // covers: OMS-REG-PRCM-SRC-07.37
    let new = quotes
        .iter()
        .find(|q| q.manufacturer == "New Maker")
        .unwrap();
    assert_eq!(new.manufacturer_id, None);
}

#[actix_rt::test]
async fn a_manufacturer_matching_two_of_open_msupplys_is_listed_apart_from_new_ones() {
    let fixture = setup(
        "tender_quotes_load_ambiguous_manufacturers",
        TenderStatus::Advertised,
    )
    .await;
    // A second manufacturer with Store B's name, as duplicate records in real data have.
    NameRowRepository::new(&fixture.connection)
        .upsert_one(&NameRow {
            id: "load_second_store_b".to_string(),
            name: "STORE B".to_string(),
            code: "store_b_2".to_string(),
            is_manufacturer: true,
            ..Default::default()
        })
        .unwrap();
    let mut book = fixture.template(SUPPLIER_A);
    fill(
        &mut book,
        LINE_1_ROW,
        &with(offer(), Manufacturer, "Store B"),
    );
    fill(
        &mut book,
        LINE_2_ROW,
        &with(offer(), Manufacturer, "New Maker"),
    );

    // covers: OMS-REG-PRCM-SRC-07.38, .42
    let check = fixture.prepare(SUPPLIER_A, xlsx(&book)).unwrap().check;
    assert_eq!(check.new_manufacturers, vec!["New Maker".to_string()]);
    assert_eq!(check.ambiguous_manufacturers, vec!["Store B".to_string()]);

    fixture.load(SUPPLIER_A, xlsx(&book), None).unwrap();
    let quotes = fixture.quotes(SUPPLIER_A);
    let shared = quotes.iter().find(|q| q.manufacturer == "Store B").unwrap();
    assert_eq!(shared.manufacturer_id, None);
}

#[actix_rt::test]
async fn a_file_with_no_loadable_row_is_rejected() {
    let fixture = setup("tender_quotes_load_none", TenderStatus::Advertised).await;

    // covers: OMS-REG-PRCM-SRC-07.9
    let mut book = fixture.template(SUPPLIER_A);
    fill(&mut book, LINE_1_ROW, &without(offer(), Currency));
    let rejected = fixture.load(SUPPLIER_A, xlsx(&book), None);
    match rejected {
        Err(LoadTenderQuotesError::NoLoadableRows(refused)) => {
            assert_eq!(refused.len(), 1);
            assert_eq!(refused[0].row_number, LINE_1_ROW);
        }
        other => panic!("Expected NoLoadableRows, got {other:?}"),
    }
    // A template with nothing filled in has no rows to report.
    assert_eq!(
        fixture
            .load(SUPPLIER_A, xlsx(&fixture.template(SUPPLIER_A)), None)
            .unwrap_err(),
        LoadTenderQuotesError::NoLoadableRows(Vec::new())
    );

    // Nothing was kept.
    assert!(fixture.quotes(SUPPLIER_A).is_empty());
    assert_eq!(fixture.tender(TENDER).status, TenderStatus::Advertised);
    assert_eq!(fixture.supplier(SUPPLIER_A).quotes_file_name, None);
    assert!(fixture.returned_templates(SUPPLIER_A).is_empty());
    assert!(fixture.rates().is_empty());
}

#[actix_rt::test]
async fn only_this_suppliers_template_of_this_tender_loads() {
    let fixture = setup("tender_quotes_load_identity", TenderStatus::Advertised).await;

    // covers: OMS-REG-PRCM-SRC-07.10
    let mut supplier_b = fixture.template(SUPPLIER_B);
    fill(&mut supplier_b, LINE_1_ROW, &offer());
    assert_eq!(
        fixture
            .load(SUPPLIER_A, xlsx(&supplier_b), None)
            .unwrap_err(),
        LoadTenderQuotesError::TemplateOfAnotherSupplier
    );
    assert_eq!(
        fixture.prepare(SUPPLIER_A, xlsx(&supplier_b)).unwrap_err(),
        LoadTenderQuotesError::TemplateOfAnotherSupplier
    );

    // covers: OMS-REG-PRCM-SRC-07.11
    let mut other_tender = fixture.template(OTHER_SUPPLIER);
    fill(&mut other_tender, LINE_1_ROW, &offer());
    assert_eq!(
        fixture
            .load(SUPPLIER_A, xlsx(&other_tender), None)
            .unwrap_err(),
        LoadTenderQuotesError::TemplateOfAnotherTender
    );

    // covers: OMS-REG-PRCM-SRC-07.12
    let mut spreadsheet = umya_spreadsheet::new_file();
    let sheet = spreadsheet.get_sheet_mut(&0).unwrap();
    sheet.get_cell_mut((1, 1)).set_value_string("Item");
    sheet.get_cell_mut((2, 1)).set_value_string("Price");
    sheet.get_cell_mut((1, 2)).set_value_string("Amoxicillin");
    sheet.get_cell_mut((2, 2)).set_value_number(4.5);
    assert_eq!(
        fixture
            .load(SUPPLIER_A, xlsx(&spreadsheet), None)
            .unwrap_err(),
        LoadTenderQuotesError::NotAQuoteTemplate
    );
    assert_eq!(
        fixture
            .load(SUPPLIER_A, b"Item,Price\nAmoxicillin,4.5\n".to_vec(), None)
            .unwrap_err(),
        LoadTenderQuotesError::NotAQuoteTemplate
    );
    assert!(matches!(
        fixture.load(SUPPLIER_A, b"PK\x03\x04 not a workbook".to_vec(), None),
        Err(LoadTenderQuotesError::FileUnreadable(_))
    ));
    assert!(matches!(
        fixture.load(SUPPLIER_A, vec![0xff, 0xfe, 0x00, 0x01], None),
        Err(LoadTenderQuotesError::FileUnreadable(_))
    ));

    assert!(fixture.quotes(SUPPLIER_A).is_empty());
    assert_eq!(
        fixture
            .load(SUPPLIER_A, xlsx(&supplier_b), None)
            .map(|_| ()),
        Err(LoadTenderQuotesError::TemplateOfAnotherSupplier)
    );
    assert_eq!(
        fixture
            .load("not_invited", xlsx(&supplier_b), None)
            .unwrap_err(),
        LoadTenderQuotesError::TenderSupplierDoesNotExist
    );

    // covers: OMS-REG-PRCM-SRC-07.30
    // The generic template loads for whichever invited supplier it is uploaded on, and only on
    // its own tender.
    let mut generic = fixture.generic_template();
    fill(&mut generic, LINE_1_ROW, &offer());
    fixture.load(SUPPLIER_B, xlsx(&generic), None).unwrap();
    assert_eq!(fixture.quotes(SUPPLIER_B).len(), 1);
    assert_eq!(
        fixture
            .load(OTHER_SUPPLIER, xlsx(&generic), None)
            .unwrap_err(),
        LoadTenderQuotesError::TemplateOfAnotherTender
    );
}

#[actix_rt::test]
async fn loading_follows_the_tenders_status() {
    let fixture = setup("tender_quotes_load_status", TenderStatus::Planning).await;
    let filled = |supplier: &str| {
        let mut book = fixture.template(supplier);
        fill(&mut book, LINE_1_ROW, &offer());
        xlsx(&book)
    };
    let at = |status: TenderStatus| fixture.set_tender(tender_at_status(TENDER, 1, status));

    // covers: OMS-REG-PRCM-SRC-07.1
    for status in [TenderStatus::Planning, TenderStatus::Confirmed] {
        at(status);
        assert_eq!(
            fixture
                .load(SUPPLIER_A, filled(SUPPLIER_A), None)
                .unwrap_err(),
            LoadTenderQuotesError::TenderNotAdvertised
        );
        assert_eq!(
            fixture.prepare(SUPPLIER_A, filled(SUPPLIER_A)).unwrap_err(),
            LoadTenderQuotesError::TenderNotAdvertised
        );
    }
    at(TenderStatus::Finalised);
    assert_eq!(
        fixture
            .load(SUPPLIER_A, filled(SUPPLIER_A), None)
            .unwrap_err(),
        LoadTenderQuotesError::TenderIsFinalised
    );
    assert!(fixture.quotes(SUPPLIER_A).is_empty());

    // covers: OMS-REG-PRCM-SRC-07.31
    // While Advertised, quotes load only once the response deadline has passed.
    let advertised = tender_at_status(TENDER, 1, TenderStatus::Advertised);
    fixture.set_tender(TenderRow {
        response_deadline_datetime: Some(Utc::now().naive_utc() + Duration::hours(1)),
        ..advertised.clone()
    });
    assert_eq!(
        fixture
            .load(SUPPLIER_A, filled(SUPPLIER_A), None)
            .unwrap_err(),
        LoadTenderQuotesError::ResponseDeadlineNotPassed
    );
    assert_eq!(
        fixture.prepare(SUPPLIER_A, filled(SUPPLIER_A)).unwrap_err(),
        LoadTenderQuotesError::ResponseDeadlineNotPassed
    );
    assert!(fixture.quotes(SUPPLIER_A).is_empty());
    fixture.set_tender(TenderRow {
        response_deadline_datetime: Some(Utc::now().naive_utc() - Duration::hours(1)),
        ..advertised
    });

    // covers: OMS-REG-PRCM-SRC-07.16
    fixture.load(SUPPLIER_A, filled(SUPPLIER_A), None).unwrap();
    let reached = fixture.tender(TENDER).responses_received_datetime;
    fixture.load(SUPPLIER_B, filled(SUPPLIER_B), None).unwrap();
    let tender = fixture.tender(TENDER);
    assert_eq!(tender.status, TenderStatus::ResponsesReceived);
    assert_eq!(tender.responses_received_datetime, reached);
    assert_eq!(
        tender_logs(
            &fixture.connection,
            TENDER,
            ActivityLogType::TenderResponsesReceived
        )
        .len(),
        1
    );

    // covers: OMS-REG-PRCM-02.11
    let in_evaluation = tender_at_status(TENDER, 1, TenderStatus::Evaluation);
    fixture.set_tender(in_evaluation.clone());
    TenderSupplierRowRepository::new(&fixture.connection)
        .upsert_one(&tender_supplier_row(
            "load_supplier_c",
            TENDER,
            &repository::mock::mock_name_c().id,
            TenderSupplierAddedBy::User,
            None,
        ))
        .unwrap();
    fixture
        .load("load_supplier_c", filled("load_supplier_c"), None)
        .unwrap();
    let tender = fixture.tender(TENDER);
    assert_eq!(tender.status, TenderStatus::Evaluation);
    assert_eq!(
        tender.responses_received_datetime,
        in_evaluation.responses_received_datetime
    );
    assert_eq!(fixture.quotes("load_supplier_c").len(), 1);
}

#[actix_rt::test]
async fn the_date_responded_is_filled_only_when_empty_and_valid() {
    let fixture = setup("tender_quotes_load_dates", TenderStatus::Advertised).await;
    let filled = |supplier: &str| {
        let mut book = fixture.template(supplier);
        fill(&mut book, LINE_1_ROW, &offer());
        xlsx(&book)
    };
    let suppliers = TenderSupplierRowRepository::new(&fixture.connection);

    // covers: OMS-REG-PRCM-SRC-07.18
    let responded = today() - Duration::days(3);
    suppliers
        .upsert_one(&TenderSupplierRow {
            date_responded: Some(responded),
            ..fixture.supplier(SUPPLIER_A)
        })
        .unwrap();
    fixture.load(SUPPLIER_A, filled(SUPPLIER_A), None).unwrap();
    assert_eq!(fixture.supplier(SUPPLIER_A).date_responded, Some(responded));

    // Today would be on or after the valid-until date, so it is left empty.
    suppliers
        .upsert_one(&TenderSupplierRow {
            valid_until_date: Some(today()),
            ..fixture.supplier(SUPPLIER_B)
        })
        .unwrap();
    fixture.load(SUPPLIER_B, filled(SUPPLIER_B), None).unwrap();
    let supplier_b = fixture.supplier(SUPPLIER_B);
    assert_eq!(supplier_b.date_responded, None);
    assert_eq!(
        supplier_b.quotes_file_name.as_deref(),
        Some("returned.xlsx")
    );
}

#[actix_rt::test]
async fn a_csv_saved_from_the_template_loads_as_the_workbook_does() {
    let fixture = setup("tender_quotes_load_csv", TenderStatus::Advertised).await;
    let mut book = fixture.template(SUPPLIER_A);
    fill(
        &mut book,
        LINE_1_ROW,
        &with(offer(), SupplierComment, "Amoxil, 500"),
    );
    fill(&mut book, LINE_2_ROW, &without(offer(), Manufacturer));
    add_row(
        &mut book,
        LINE_2_ROW + 1,
        LINE_1,
        &with(offer(), Currency, "nzd"),
    );

    // covers: OMS-REG-PRCM-SRC-07.25
    let from_workbook = fixture.prepare(SUPPLIER_A, xlsx(&book)).unwrap().check;
    let from_csv = fixture.prepare(SUPPLIER_A, csv(&book)).unwrap().check;
    assert_eq!(from_csv, from_workbook);
    assert_eq!(from_csv.quotes.len(), 2);
    assert_eq!(
        from_csv.quotes[0].supplier_comment.as_deref(),
        Some("Amoxil, 500")
    );
    assert_eq!(from_csv.quotes[1].currency_code, "NZD");
    assert_eq!(from_csv.refused_rows.len(), 1);

    // Excel's "CSV UTF-8" starts with a byte order mark.
    let mut with_bom = "\u{feff}".as_bytes().to_vec();
    with_bom.extend(csv(&book));
    let loaded = fixture
        .load_named(SUPPLIER_A, "returned.csv", with_bom, None)
        .unwrap();
    assert_eq!(loaded.quote_ids.len(), 2);
    assert_eq!(fixture.quotes(SUPPLIER_A).len(), 2);
    assert_eq!(
        fixture.supplier(SUPPLIER_A).quotes_file_name.as_deref(),
        Some("returned.csv")
    );
}

/// Gives the cell of the row the Excel number format.
fn format_cell(book: &mut Spreadsheet, column: QuoteTemplateColumn, row: u32, format: &str) {
    book.get_sheet_by_name_mut(QUOTE_SHEET_NAME)
        .unwrap()
        .get_cell_mut((column.number(), row))
        .get_style_mut()
        .get_number_format_mut()
        .set_format_code(format);
}

#[actix_rt::test]
async fn a_workbooks_numbers_load_whatever_their_format() {
    let fixture = setup(
        "tender_quotes_load_number_formats",
        TenderStatus::Advertised,
    )
    .await;
    let mut book = fixture.template(SUPPLIER_A);
    fill(
        &mut book,
        LINE_1_ROW,
        &with(
            with(offer(), OfferedNumberOfPacks, "1000"),
            ShelfLife,
            // 1 January 2027, as Excel keeps a date.
            "46388",
        ),
    );
    // The formats Excel applies by itself when a supplier types `1,000` or `$4.50`.
    format_cell(&mut book, OfferedNumberOfPacks, LINE_1_ROW, "#,##0");
    format_cell(&mut book, OfferedPackSize, LINE_1_ROW, "#,##0.00");
    format_cell(&mut book, PricePerPack, LINE_1_ROW, "\"$\"#,##0.00");
    format_cell(&mut book, ShelfLife, LINE_1_ROW, "yyyy-mm-dd");
    let shown = |column: QuoteTemplateColumn| {
        book.get_sheet_by_name(QUOTE_SHEET_NAME)
            .unwrap()
            .get_formatted_value((column.number(), LINE_1_ROW))
    };
    // The cells show the numbers with the separator and the sign.
    assert_eq!(shown(OfferedNumberOfPacks), "1,000");
    assert!(shown(PricePerPack).starts_with('$'));

    let check = fixture.prepare(SUPPLIER_A, xlsx(&book)).unwrap().check;
    assert_eq!(check.refused_rows, vec![]);
    let quote = &check.quotes[0];
    assert_eq!(quote.offered_number_of_packs, 1000.0);
    assert_eq!(quote.offered_pack_size, 20.0);
    assert_eq!(quote.price_per_pack, 4.5);
    // A text column reads as shown, so a shelf life entered as a date reads as the date.
    assert_eq!(quote.shelf_life, "2027-01-01");
}

#[actix_rt::test]
async fn numbers_written_as_text_load_only_when_unambiguous() {
    let fixture = setup("tender_quotes_load_text_numbers", TenderStatus::Advertised).await;
    let mut book = fixture.template(SUPPLIER_A);
    // Text the number can't be read as anything else from: loaded.
    fill(
        &mut book,
        LINE_1_ROW,
        &with(
            with(offer(), OfferedNumberOfPacks, "1,000.00"),
            PricePerPack,
            "$4.50",
        ),
    );
    add_row(
        &mut book,
        LINE_2_ROW + 1,
        LINE_1,
        &with(
            with(offer(), OfferedNumberOfPacks, "1,000,000"),
            PricePerPack,
            "4.50 €",
        ),
    );
    // A comma that could be a decimal comma: refused, never read as 450 or 1000.
    fill(&mut book, LINE_2_ROW, &with(offer(), PricePerPack, "4,50"));
    add_row(
        &mut book,
        LINE_2_ROW + 2,
        LINE_2,
        &with(offer(), OfferedNumberOfPacks, "1,000"),
    );

    for bytes in [csv(&book), xlsx(&book)] {
        let check = fixture.prepare(SUPPLIER_A, bytes).unwrap().check;
        let loaded: Vec<_> = check
            .quotes
            .iter()
            .map(|quote| {
                (
                    quote.row_number,
                    quote.offered_number_of_packs,
                    quote.price_per_pack,
                )
            })
            .collect();
        assert_eq!(
            loaded,
            vec![
                (LINE_1_ROW, 1000.0, 4.5),
                (LINE_2_ROW + 1, 1_000_000.0, 4.5)
            ]
        );
        let refused: Vec<_> = check
            .refused_rows
            .iter()
            .map(|refused| (refused.row_number, refused.problems.clone()))
            .collect();
        assert_eq!(
            refused,
            vec![
                (
                    LINE_2_ROW,
                    vec![QuoteRowProblem::NotANumber {
                        column: PricePerPack,
                        value: "4,50".to_string()
                    }]
                ),
                (
                    LINE_2_ROW + 2,
                    vec![QuoteRowProblem::NotANumber {
                        column: OfferedNumberOfPacks,
                        value: "1,000".to_string()
                    }]
                ),
            ]
        );
    }
}

#[test]
fn a_number_written_as_text() {
    use super::rows::parse_number;
    for (text, number) in [
        ("4.5", 4.5),
        (" 10 ", 10.0),
        ("1,000.50", 1000.5),
        ("12,345.6", 12345.6),
        ("1,000,000", 1_000_000.0),
        ("$4.50", 4.5),
        ("4.50$", 4.5),
        ("€ 4.50", 4.5),
        ("4.50 €", 4.5),
        ("£1,234.56", 1234.56),
        ("¥1,000,000", 1_000_000.0),
    ] {
        assert_eq!(parse_number(text), Some(number), "{text}");
    }
    let refused: [(&str, &[&str]); 5] = [
        ("a decimal comma", &["4,50"]),
        (
            "a single comma is 1 with a decimal comma or 1000 with a thousands separator",
            &["1,000", "-1,000"],
        ),
        (
            "a decimal comma, with points separating thousands",
            &["1.000,50"],
        ),
        (
            "commas not separating thousands",
            &["1,00,000", "12,34.5", "1,0000.5", ",500.5"],
        ),
        (
            "a sign at both ends, a currency code, a space separating thousands, no digits",
            &["$4.50$", "USD 4.50", "1 000", "$", "four", "inf", "NaN"],
        ),
    ];
    for (why, texts) in refused {
        for text in texts {
            assert_eq!(parse_number(text), None, "{text}: {why}");
        }
    }
}

#[actix_rt::test]
async fn replacing_a_suppliers_quotes() {
    let fixture = setup("tender_quotes_load_replace", TenderStatus::Advertised).await;
    let mut first = fixture.template(SUPPLIER_A);
    fill(&mut first, LINE_1_ROW, &offer());
    fill(&mut first, LINE_2_ROW, &with(offer(), PricePerPack, "7"));
    fixture.load(SUPPLIER_A, xlsx(&first), None).unwrap();
    let replaced = fixture.quotes(SUPPLIER_A);
    assert_eq!(replaced.len(), 2);

    // A photo on one of the quotes, which goes with it.
    let photo_document = TenderDocumentRow {
        id: "load_quote_photo".to_string(),
        tender_id: TENDER.to_string(),
        tender_supplier_id: None,
        tender_quote_id: Some(replaced[0].id.clone()),
        tender_contract_id: None,
        purpose: TenderDocumentPurpose::ItemSpecific,
        hsh_file_id: None,
    };
    TenderDocumentRowRepository::new(&fixture.connection)
        .upsert_one(&photo_document)
        .unwrap();
    TenderDocumentVersionRowRepository::new(&fixture.connection)
        .upsert_one(&repository::TenderDocumentVersionRow {
            id: "load_quote_photo_v1".to_string(),
            tender_document_id: photo_document.id.clone(),
            file_name: "photo.jpg".to_string(),
            created_datetime: Utc::now().naive_utc(),
            created_by: mock_user_account_a().id,
            ..Default::default()
        })
        .unwrap();

    // A photo on the other quote, removed, so the quote shows no document.
    let removed_document = TenderDocumentRow {
        id: "load_quote_removed_photo".to_string(),
        tender_quote_id: Some(replaced[1].id.clone()),
        ..photo_document.clone()
    };
    TenderDocumentRowRepository::new(&fixture.connection)
        .upsert_one(&removed_document)
        .unwrap();
    TenderDocumentVersionRowRepository::new(&fixture.connection)
        .upsert_one(&repository::TenderDocumentVersionRow {
            id: "load_quote_removed_photo_v1".to_string(),
            tender_document_id: removed_document.id.clone(),
            file_name: "removed.jpg".to_string(),
            created_datetime: Utc::now().naive_utc(),
            removed_datetime: Some(Utc::now().naive_utc()),
            created_by: mock_user_account_a().id,
            ..Default::default()
        })
        .unwrap();

    let mut second = fixture.template(SUPPLIER_A);
    fill(&mut second, LINE_2_ROW, &with(offer(), PricePerPack, "6.5"));

    // The dry run says how many quotes the load replaces.
    assert_eq!(
        fixture
            .prepare(SUPPLIER_A, xlsx(&second))
            .unwrap()
            .check
            .replaced_quote_count,
        2
    );

    // Replacing needs a reason.
    // covers: OMS-REG-PRCM-SRC-08.9
    for reason in [None, Some("  ")] {
        assert_eq!(
            fixture.load(SUPPLIER_A, xlsx(&second), reason).unwrap_err(),
            LoadTenderQuotesError::ReplaceReasonRequired
        );
    }
    assert_eq!(fixture.quotes(SUPPLIER_A), replaced);

    // Every one of the supplier's quotes is replaced, the one on a line the new file leaves
    // out included.
    // covers: OMS-REG-PRCM-SRC-08.8
    // covers: OMS-REG-PRCM-SRC-08.12
    let reason = "The supplier sent corrected prices";
    fixture
        .load_named(SUPPLIER_A, "corrected.xlsx", xlsx(&second), Some(reason))
        .unwrap();
    let quotes = fixture.quotes(SUPPLIER_A);
    assert_eq!(quotes.len(), 1);
    assert_eq!(quotes[0].price_per_pack, 6.5);
    assert!(replaced.iter().all(|old| old.id != quotes[0].id));

    // The replaced quote's document goes with it; its version is kept, marked removed.
    assert_eq!(
        TenderDocumentRowRepository::new(&fixture.connection)
            .find_one_by_id_any_store(&photo_document.id)
            .unwrap(),
        None
    );
    let photo = TenderDocumentVersionRowRepository::new(&fixture.connection)
        .find_one_by_id_any_store("load_quote_photo_v1")
        .unwrap()
        .unwrap();
    assert!(photo.removed_datetime.is_some());

    // The second file is the next version of the supplier's one returned quote template.
    let templates = fixture.returned_templates(SUPPLIER_A);
    assert_eq!(templates.len(), 1);
    let versions = crate::tender_document::tender_document_versions(
        &fixture.connection,
        vec![templates[0].id.clone()],
    )
    .unwrap();
    assert_eq!(
        versions
            .iter()
            .map(|version| version.file_name.as_str())
            .collect::<Vec<_>>(),
        vec!["returned.xlsx", "corrected.xlsx"]
    );
    assert_eq!(
        fixture.supplier(SUPPLIER_A).quotes_file_name.as_deref(),
        Some("corrected.xlsx")
    );

    // The entry is high risk, holds the reason and the file, and every replaced quote.
    // covers: OMS-REG-PRCM-SRC-08.13
    let logs = tender_logs(
        &fixture.connection,
        TENDER,
        ActivityLogType::TenderQuotesReplaced,
    );
    assert_eq!(logs.len(), 1);
    assert!(is_high_risk_tender_log(&logs[0].r#type));
    assert_eq!(
        parse(&logs[0].changed_to),
        json!({
            "supplier": "name_a",
            "file-name": "corrected.xlsx",
            "quote-count": 1,
            "reason": reason,
        })
    );
    let old = parse(&logs[0].changed_from);
    let old_quotes = old["quotes"].as_array().unwrap();
    assert_eq!(old_quotes.len(), 2);
    let photographed = old_quotes
        .iter()
        .find(|quote| quote["id"] == json!(replaced[0].id))
        .unwrap();
    assert_eq!(photographed["document-count"], json!(1));
    // The log counts the documents as the quote showed them, without a removed one.
    let with_removed_photo = old_quotes
        .iter()
        .find(|quote| quote["id"] == json!(replaced[1].id))
        .unwrap();
    assert_eq!(with_removed_photo["document-count"], json!(0));
    let line_2 = old_quotes
        .iter()
        .find(|quote| quote["line-number"] == json!(2))
        .unwrap();
    assert_eq!(line_2["price-per-pack"], json!(7.0));
    assert_eq!(line_2["currency-code"], json!("EUR"));
    assert_eq!(line_2["evaluation-outcome"], json!("NOT_EVALUATED"));
    assert_eq!(line_2["manufacturer"], json!("Maker Labs"));
    assert_eq!(line_2["delivery-method"], json!("SEA"));
    // A replace is its own entry, not a load.
    assert_eq!(
        tender_logs(
            &fixture.connection,
            TENDER,
            ActivityLogType::TenderQuotesLoaded
        )
        .len(),
        1
    );

    // Replacing is refused while any of the supplier's quotes is acceptable or disqualified.
    // covers: OMS-REG-PRCM-SRC-08.11
    for (outcome, rank) in [
        (TenderQuoteEvaluationOutcome::Acceptable, Some(1)),
        (TenderQuoteEvaluationOutcome::Disqualified, None),
    ] {
        TenderQuoteRowRepository::new(&fixture.connection)
            .upsert_one(&TenderQuoteRow {
                evaluation_outcome: outcome,
                rank,
                ..quotes[0].clone()
            })
            .unwrap();
        assert_eq!(
            fixture
                .load(SUPPLIER_A, xlsx(&first), Some(reason))
                .unwrap_err(),
            LoadTenderQuotesError::QuotesAlreadyEvaluated,
            "{outcome:?}"
        );
        assert_eq!(
            fixture.prepare(SUPPLIER_A, xlsx(&first)).unwrap_err(),
            LoadTenderQuotesError::QuotesAlreadyEvaluated,
            "{outcome:?}"
        );
        assert_eq!(fixture.quotes(SUPPLIER_A).len(), 1);
    }

    // A finalised tender's quotes can't be replaced.
    // covers: OMS-REG-PRCM-SRC-08.14
    TenderQuoteRowRepository::new(&fixture.connection)
        .upsert_one(&quotes[0])
        .unwrap();
    fixture.set_tender(tender_at_status(TENDER, 1, TenderStatus::Finalised));
    assert_eq!(
        fixture
            .load(SUPPLIER_A, xlsx(&first), Some(reason))
            .unwrap_err(),
        LoadTenderQuotesError::TenderIsFinalised
    );
    assert_eq!(fixture.quotes(SUPPLIER_A), vec![quotes[0].clone()]);
}

#[actix_rt::test]
async fn a_later_load_adds_a_rate_for_a_new_currency() {
    let fixture = setup("tender_quotes_load_new_rate", TenderStatus::Evaluation).await;
    // Postgres keeps timestamps to the microsecond, so the value read back equals this one.
    let confirmed_at = Utc::now().naive_utc().trunc_subsecs(6);
    fixture.set_tender(TenderRow {
        exchange_rates_confirmed_datetime: Some(confirmed_at),
        ..tender_at_status(TENDER, 1, TenderStatus::Evaluation)
    });
    crate::tender_exchange_rate::seed_tender_exchange_rates(&fixture.connection, TENDER).unwrap();
    assert_eq!(fixture.rates().len(), 2);

    // A quote in a currency the tender has a rate for leaves its rates confirmed.
    let mut eur = fixture.template(SUPPLIER_A);
    fill(&mut eur, LINE_1_ROW, &offer());
    fixture.load(SUPPLIER_A, xlsx(&eur), None).unwrap();
    assert_eq!(fixture.rates().len(), 2);
    assert_eq!(
        fixture.tender(TENDER).exchange_rates_confirmed_datetime,
        Some(confirmed_at)
    );

    // covers: OMS-REG-PRCM-EVL-01.4
    // covers: OMS-REG-PRCM-EVL-01.22
    let mut aud = fixture.template(SUPPLIER_B);
    fill(&mut aud, LINE_1_ROW, &with(offer(), Currency, "AUD"));
    fixture.load(SUPPLIER_B, xlsx(&aud), None).unwrap();
    assert!(fixture.rates().contains(&(
        inactive_aud().id,
        0.65,
        NaiveDate::from_ymd_opt(2026, 2, 1).unwrap()
    )));
    let tender = fixture.tender(TENDER);
    assert_eq!(tender.exchange_rates_confirmed_datetime, None);
    // The rate's write keeps the tender where it was.
    assert_eq!(tender.status, TenderStatus::Evaluation);

    // A quote in the home currency needs no rate.
    let mut usd = fixture.template(SUPPLIER_B);
    fill(&mut usd, LINE_2_ROW, &with(offer(), Currency, "USD"));
    fixture
        .load(SUPPLIER_B, xlsx(&usd), Some("Home currency prices"))
        .unwrap();
    assert!(
        fixture
            .rates()
            .iter()
            .all(|(id, _, _)| *id != currency_a().id)
    );
}

#[actix_rt::test]
async fn a_load_is_refused_when_quotes_were_loaded_since_its_check() {
    // covers: OMS-REG-PRCM-SRC-07.29
    let fixture = setup("tender_quotes_load_since_check", TenderStatus::Advertised).await;
    let mut first = fixture.template(SUPPLIER_A);
    fill(&mut first, LINE_1_ROW, &offer());
    fill(&mut first, LINE_2_ROW, &with(offer(), PricePerPack, "7"));
    fixture.load(SUPPLIER_A, xlsx(&first), None).unwrap();

    // File A is checked against the supplier's two quotes.
    let mut file_a = fixture.template(SUPPLIER_A);
    fill(&mut file_a, LINE_1_ROW, &with(offer(), PricePerPack, "5"));
    let checked_a = fixture.prepare(SUPPLIER_A, xlsx(&file_a)).unwrap();
    assert_eq!(checked_a.check.replaced_quote_count, 2);
    let loaded_at = fixture.supplier(SUPPLIER_A).quotes_loaded_datetime;
    assert!(loaded_at.is_some());
    assert_eq!(checked_a.check.quotes_loaded_datetime, loaded_at);

    // Another load replaces them.
    let mut file_b = fixture.template(SUPPLIER_A);
    fill(&mut file_b, LINE_2_ROW, &with(offer(), PricePerPack, "6"));
    fixture
        .load_named(
            SUPPLIER_A,
            "other.xlsx",
            xlsx(&file_b),
            Some("Another user's corrections"),
        )
        .unwrap();
    let quotes = fixture.quotes(SUPPLIER_A);
    let supplier = fixture.supplier(SUPPLIER_A);
    let templates = fixture.returned_templates(SUPPLIER_A);
    let replaced_logs = tender_logs(
        &fixture.connection,
        TENDER,
        ActivityLogType::TenderQuotesReplaced,
    )
    .len();

    // Loading file A with a reason, after the check that saw the first two quotes, replaces
    // nothing and keeps nothing.
    assert_eq!(
        fixture
            .load_checked(
                file(SUPPLIER_A, xlsx(&file_a)),
                checked_a,
                Some("Corrected prices"),
            )
            .unwrap_err(),
        LoadTenderQuotesError::QuotesChangedSinceCheck
    );
    assert_eq!(fixture.quotes(SUPPLIER_A), quotes);
    assert_eq!(fixture.supplier(SUPPLIER_A), supplier);
    assert_eq!(fixture.returned_templates(SUPPLIER_A), templates);
    let versions = crate::tender_document::tender_document_versions(
        &fixture.connection,
        vec![templates[0].id.clone()],
    )
    .unwrap();
    assert_eq!(versions.len(), 2);
    assert_eq!(
        tender_logs(
            &fixture.connection,
            TENDER,
            ActivityLogType::TenderQuotesReplaced
        )
        .len(),
        replaced_logs
    );

    // Checked again, it loads.
    fixture
        .load(SUPPLIER_A, xlsx(&file_a), Some("Corrected prices"))
        .unwrap();
    assert_eq!(fixture.quotes(SUPPLIER_A)[0].price_per_pack, 5.0);
}

#[actix_rt::test]
async fn of_two_first_loads_checked_together_the_second_is_refused() {
    // covers: OMS-REG-PRCM-SRC-07.29
    let fixture = setup(
        "tender_quotes_load_two_first_loads",
        TenderStatus::Advertised,
    )
    .await;
    let mut first = fixture.template(SUPPLIER_A);
    fill(&mut first, LINE_1_ROW, &offer());
    let mut second = fixture.template(SUPPLIER_A);
    fill(&mut second, LINE_2_ROW, &with(offer(), PricePerPack, "7"));

    // Both are checked before either loads: neither sees quotes, and each names a new returned
    // quote template.
    let checked_first = fixture.prepare(SUPPLIER_A, xlsx(&first)).unwrap();
    let checked_second = fixture.prepare(SUPPLIER_A, xlsx(&second)).unwrap();
    assert_eq!(checked_first.check.quotes_loaded_datetime, None);
    assert_eq!(checked_second.check.quotes_loaded_datetime, None);
    assert_ne!(checked_first.document_id, checked_second.document_id);

    fixture
        .load_checked(file(SUPPLIER_A, xlsx(&first)), checked_first, None)
        .unwrap();
    let quotes = fixture.quotes(SUPPLIER_A);
    assert_eq!(quotes.len(), 1);

    // The second is refused before its file is recorded, though the template it names was
    // never started.
    assert_eq!(
        fixture
            .load_checked(file(SUPPLIER_A, xlsx(&second)), checked_second, None)
            .unwrap_err(),
        LoadTenderQuotesError::QuotesChangedSinceCheck
    );
    assert_eq!(fixture.quotes(SUPPLIER_A), quotes);
    assert_eq!(fixture.returned_templates(SUPPLIER_A).len(), 1);
}

#[actix_rt::test]
async fn a_tender_advertised_through_hsh_loads_no_quote_template() {
    let fixture = setup(
        "tender_quotes_load_refused_on_hsh",
        TenderStatus::ResponsesReceived,
    )
    .await;
    let mut template = fixture.template(SUPPLIER_A);
    fill(&mut template, LINE_1_ROW, &offer());
    let tenders = TenderRowRepository::new(&fixture.connection);
    let tender = tenders.find_one_by_id_any_store(TENDER).unwrap().unwrap();
    tenders
        .upsert_one(&TenderRow {
            advertising_route: Some(TenderAdvertisingRoute::Hsh),
            ..tender
        })
        .unwrap();

    // covers: OMS-REG-PRCM-HSH-05.16 — on a tender advertised through HSH, checking and loading a
    // quote template are both refused, so a supplier's quotes come only from HSH, and nothing is
    // loaded
    assert_eq!(
        fixture.prepare(SUPPLIER_A, xlsx(&template)).unwrap_err(),
        LoadTenderQuotesError::TenderAdvertisedThroughHsh
    );
    assert_eq!(
        fixture.load(SUPPLIER_A, xlsx(&template), None).unwrap_err(),
        LoadTenderQuotesError::TenderAdvertisedThroughHsh
    );
    assert!(fixture.quotes(SUPPLIER_A).is_empty());
    assert!(fixture.returned_templates(SUPPLIER_A).is_empty());
}

#[actix_rt::test]
async fn quotes_downloaded_from_hsh_are_never_replaced() {
    let fixture = setup(
        "tender_quotes_load_hsh_not_replaced",
        TenderStatus::Advertised,
    )
    .await;
    let mut first = fixture.template(SUPPLIER_A);
    fill(&mut first, LINE_1_ROW, &offer());
    fixture.load(SUPPLIER_A, xlsx(&first), None).unwrap();
    // The supplier's quote came from Health Supply Hub
    let downloaded = TenderQuoteRow {
        hsh_quote_line_id: Some("hsh_quote_line".to_string()),
        ..fixture.quotes(SUPPLIER_A)[0].clone()
    };
    TenderQuoteRowRepository::new(&fixture.connection)
        .upsert_one(&downloaded)
        .unwrap();

    // covers: OMS-REG-PRCM-HSH-05.9 — loading a quote template is refused, with or without a
    // reason, and the downloaded quote stays
    let mut second = fixture.template(SUPPLIER_A);
    fill(&mut second, LINE_1_ROW, &with(offer(), PricePerPack, "6.5"));
    assert_eq!(
        fixture.prepare(SUPPLIER_A, xlsx(&second)).unwrap_err(),
        LoadTenderQuotesError::QuotesDownloadedFromHsh
    );
    assert_eq!(
        fixture
            .load(SUPPLIER_A, xlsx(&second), Some("Corrected prices"))
            .unwrap_err(),
        LoadTenderQuotesError::QuotesDownloadedFromHsh
    );
    assert_eq!(fixture.quotes(SUPPLIER_A), vec![downloaded]);
}
