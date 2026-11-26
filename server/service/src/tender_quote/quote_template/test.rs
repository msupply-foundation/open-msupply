use std::io::Cursor;

use chrono::NaiveDate;
use repository::{
    CurrencyRow, CurrencyRowRepository, Incoterm, ItemRow, ItemRowRepository, ItemType, NameRow,
    NameRowRepository, NameRowType, StorageConnection, TenderLineRowRepository, TenderMethod,
    TenderRow, TenderRowRepository, TenderStatus, TenderSupplierAddedBy,
    TenderSupplierRowRepository, UnitRow, UnitRowRepository,
    mock::{MockDataInserts, mock_store_a, mock_store_b, mock_user_account_a},
    test_db::setup_all,
};
use strum::IntoEnumIterator;
use umya_spreadsheet::{EnumTrait, Spreadsheet, Worksheet};

use super::layout::*;
use crate::{
    service_provider::ServiceProvider,
    tender::test_util::{LineQuantity, tender_at_status, tender_line_row, tender_supplier_row},
    tender_quote::{GenerateQuoteTemplateError, QuoteTemplateFile},
};

const TENDER: &str = "quote_template_tender";
const SUPPLIER_ONE: &str = "quote_template_supplier_one";
const SUPPLIER_TWO: &str = "quote_template_supplier_two";
const TENDER_NOTES: &str = "Staff only: budget is tight";
const SUPPLIER_NOTES: &str = "Staff only: slow to reply";
const INTERNAL_COMMENT: &str = "Staff only: check stock first";

/// A planning tender in store A with an Incoterm, notes, two invited suppliers and three lines,
/// one with an internal comment. The lines are inserted out of line-number order.
fn seed(connection: &StorageConnection) {
    UnitRowRepository::new(connection)
        .upsert_one(&UnitRow {
            id: "quote_template_unit".to_string(),
            name: "Tablet".to_string(),
            is_active: true,
            ..Default::default()
        })
        .unwrap();
    let items = ItemRowRepository::new(connection);
    for (id, code, name) in [
        ("quote_template_item_1", "AMOX500", "Amoxicillin 500mg"),
        ("quote_template_item_2", "PARA500", "Paracetamol 500mg"),
        ("quote_template_item_3", "ORS", "Oral rehydration salts"),
    ] {
        items
            .upsert_one(&ItemRow {
                id: id.to_string(),
                code: code.to_string(),
                name: name.to_string(),
                unit_id: Some("quote_template_unit".to_string()),
                r#type: ItemType::Stock,
                is_active: true,
                ..Default::default()
            })
            .unwrap();
    }
    let names = NameRowRepository::new(connection);
    for (id, code, name) in [
        ("quote_template_name_one", "PHX", "Pharmax Ltd"),
        ("quote_template_name_two", "MEDS", "Meds Direct"),
    ] {
        names
            .upsert_one(&NameRow {
                id: id.to_string(),
                code: code.to_string(),
                name: name.to_string(),
                r#type: NameRowType::Facility,
                is_supplier: true,
                ..Default::default()
            })
            .unwrap();
    }
    // An inactive currency isn't one the lists offer.
    CurrencyRowRepository::new(connection)
        .upsert_one(&CurrencyRow {
            id: "quote_template_old_currency".to_string(),
            code: "ZWD".to_string(),
            rate: 1.0,
            is_active: false,
            ..Default::default()
        })
        .unwrap();

    TenderRowRepository::new(connection)
        .upsert_one(&TenderRow {
            description: Some("Antibiotics 2027".to_string()),
            incoterm: Some(Incoterm::Cif),
            notes: Some(TENDER_NOTES.to_string()),
            response_deadline_datetime: NaiveDate::from_ymd_opt(2027, 3, 31)
                .unwrap()
                .and_hms_opt(17, 0, 0),
            ..tender_at_status(TENDER, 42, TenderStatus::Planning)
        })
        .unwrap();
    let suppliers = TenderSupplierRowRepository::new(connection);
    for (id, name_id) in [
        (SUPPLIER_ONE, "quote_template_name_one"),
        (SUPPLIER_TWO, "quote_template_name_two"),
    ] {
        suppliers
            .upsert_one(&repository::TenderSupplierRow {
                notes: Some(SUPPLIER_NOTES.to_string()),
                ..tender_supplier_row(id, TENDER, name_id, TenderSupplierAddedBy::User, None)
            })
            .unwrap();
    }
    let lines = TenderLineRowRepository::new(connection);
    for (id, number, item_id, quantity, supply_conditions, internal_comment) in [
        (
            "quote_template_line_3",
            3,
            "quote_template_item_3",
            LineQuantity::TotalOnly {
                total_quantity: 5000.0,
            },
            None,
            None,
        ),
        (
            "quote_template_line_1",
            1,
            "quote_template_item_1",
            LineQuantity::Packs {
                pack_size: 100.0,
                number_of_packs: 20,
            },
            Some("Blister packs only"),
            Some(INTERNAL_COMMENT),
        ),
        (
            "quote_template_line_2",
            2,
            "quote_template_item_2",
            LineQuantity::PackSizeOnly { pack_size: 1000.0 },
            None,
            None,
        ),
    ] {
        lines
            .upsert_one(&repository::TenderLineRow {
                supply_conditions: supply_conditions.map(str::to_string),
                internal_comment: internal_comment.map(str::to_string),
                ..tender_line_row(id, TENDER, number, item_id, quantity)
            })
            .unwrap();
    }
}

fn set_status(connection: &StorageConnection, status: TenderStatus) {
    let repo = TenderRowRepository::new(connection);
    let tender = repo.find_one_by_id(TENDER).unwrap().unwrap();
    let at_status = tender_at_status(TENDER, tender.tender_number, status);
    repo.upsert_one(&TenderRow {
        status,
        confirmed_datetime: at_status.confirmed_datetime,
        finalised_datetime: at_status.finalised_datetime,
        ..tender
    })
    .unwrap();
}

struct Harness {
    connection: StorageConnection,
    service_provider: ServiceProvider,
}

impl Harness {
    async fn new(db_name: &str) -> Harness {
        let (_, connection, connection_manager, _) =
            setup_all(db_name, MockDataInserts::all()).await;
        seed(&connection);
        Harness {
            connection,
            service_provider: ServiceProvider::new(connection_manager),
        }
    }

    fn generate(
        &self,
        store_id: &str,
        tender_supplier_id: &str,
    ) -> Result<QuoteTemplateFile, GenerateQuoteTemplateError> {
        let context = self
            .service_provider
            .context(store_id.to_string(), mock_user_account_a().id)
            .unwrap();
        self.service_provider
            .tender_quote_service
            .generate_quote_template(&context, store_id, tender_supplier_id, None)
    }

    /// The supplier's template, read back.
    fn template(&self, tender_supplier_id: &str) -> (String, Spreadsheet) {
        let file = self
            .generate(&mock_store_a().id, tender_supplier_id)
            .unwrap();
        let book =
            umya_spreadsheet::reader::xlsx::read_reader(Cursor::new(file.bytes), true).unwrap();
        (file.file_name, book)
    }
}

fn quote_sheet(book: &Spreadsheet) -> &Worksheet {
    book.get_sheet_by_name(QUOTE_SHEET_NAME).unwrap()
}

fn lists_sheet(book: &Spreadsheet) -> &Worksheet {
    book.get_sheet_by_name(LISTS_SHEET_NAME).unwrap()
}

fn value(sheet: &Worksheet, column: u32, row: u32) -> String {
    sheet.get_value((column, row))
}

fn line_value(sheet: &Worksheet, column: QuoteTemplateColumn, row: u32) -> String {
    sheet.get_value((column.number(), row))
}

fn top_block_value(sheet: &Worksheet, row: u32) -> String {
    value(sheet, TOP_BLOCK_VALUE_COLUMN, row)
}

/// Whether every sheet is marked DRAFT, in its banner row and its page header, or none is.
fn draft_marks(book: &Spreadsheet) -> Vec<(bool, bool)> {
    book.get_sheet_collection()
        .iter()
        .map(|sheet| {
            (
                sheet.get_value((1, DRAFT_ROW)).starts_with(DRAFT_MARK),
                sheet
                    .get_header_footer()
                    .get_odd_header()
                    .get_value()
                    .contains(DRAFT_MARK),
            )
        })
        .collect()
}

/// Whether every sheet leaves room above its rows for the page header to print.
fn header_prints(book: &Spreadsheet) -> bool {
    book.get_sheet_collection().iter().all(|sheet| {
        let margins = sheet.get_page_margins();
        *margins.get_header() > 0.0 && *margins.get_top() > *margins.get_header()
    })
}

fn is_locked(sheet: &Worksheet, column: u32, row: u32) -> bool {
    // A cell with no protection of its own is locked, as Excel treats it.
    sheet
        .get_style((column, row))
        .get_protection()
        .is_none_or(|protection| *protection.get_locked())
}

#[actix_rt::test]
async fn tender_quote_template_is_the_chosen_suppliers() {
    let harness = Harness::new("tender_quote_template_is_the_chosen_suppliers").await;

    // covers: OMS-REG-PRCM-SRC-06.1
    for (tender_supplier_id, supplier) in [
        (SUPPLIER_ONE, "PHX Pharmax Ltd"),
        (SUPPLIER_TWO, "MEDS Meds Direct"),
    ] {
        let (_, book) = harness.template(tender_supplier_id);
        let sheet = quote_sheet(&book);
        assert_eq!(top_block_value(sheet, SUPPLIER_ROW), supplier);
        assert_eq!(top_block_value(sheet, SUPPLIER_ID_ROW), tender_supplier_id);
        assert_eq!(top_block_value(sheet, TENDER_ID_ROW), TENDER);
        assert_eq!(
            sheet.get_value(SUPPLIER_ID_CELL),
            tender_supplier_id,
            "the identifier loading reads back"
        );
        assert_eq!(sheet.get_value(TENDER_ID_CELL), TENDER);
    }

    // Only an invited supplier of a tender in the store has a template.
    assert_eq!(
        harness
            .generate(&mock_store_a().id, "not_invited")
            .unwrap_err(),
        GenerateQuoteTemplateError::TenderSupplierDoesNotExist
    );
    assert_eq!(
        harness
            .generate(&mock_store_b().id, SUPPLIER_ONE)
            .unwrap_err(),
        GenerateQuoteTemplateError::NotThisStoreTender
    );
}

#[actix_rt::test]
async fn tender_quote_template_generic() {
    let harness = Harness::new("tender_quote_template_generic").await;
    let context = harness
        .service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    let generate = |store_id: &str, tender_id: &str| {
        harness
            .service_provider
            .tender_quote_service
            .generate_generic_quote_template(&context, store_id, tender_id, None)
    };

    // covers: OMS-REG-PRCM-SRC-06.19
    // For any supplier: the supplier writes their name in, and the Supplier ID says it is the
    // generic one. The tender's lines are the same as on a supplier's template.
    let file = generate(&mock_store_a().id, TENDER).unwrap();
    assert_eq!(file.file_name, "42 quote template DRAFT.xlsx");
    let book = umya_spreadsheet::reader::xlsx::read_reader(Cursor::new(file.bytes), true).unwrap();
    let sheet = quote_sheet(&book);
    assert_eq!(top_block_value(sheet, SUPPLIER_ROW), GENERIC_SUPPLIER_NAME);
    assert!(!is_locked(sheet, TOP_BLOCK_VALUE_COLUMN, SUPPLIER_ROW));
    assert_eq!(sheet.get_value(SUPPLIER_ID_CELL), GENERIC_SUPPLIER_ID);
    assert!(is_locked(sheet, SUPPLIER_ID_CELL.0, SUPPLIER_ID_CELL.1));
    assert_eq!(sheet.get_value(TENDER_ID_CELL), TENDER);
    let (_, supplier_book) = harness.template(SUPPLIER_ONE);
    let supplier_sheet = quote_sheet(&supplier_book);
    for row in FIRST_LINE_ROW..FIRST_LINE_ROW + 3 {
        assert_eq!(
            line_value(sheet, QuoteTemplateColumn::LineId, row),
            line_value(supplier_sheet, QuoteTemplateColumn::LineId, row)
        );
    }

    // Only a tender in the store has one.
    assert_eq!(
        generate(&mock_store_a().id, "no_tender").unwrap_err(),
        GenerateQuoteTemplateError::TenderDoesNotExist
    );
    assert_eq!(
        generate(&mock_store_b().id, TENDER).unwrap_err(),
        GenerateQuoteTemplateError::NotThisStoreTender
    );
}

#[actix_rt::test]
async fn tender_quote_template_file_name() {
    let harness = Harness::new("tender_quote_template_file_name").await;

    // covers: OMS-REG-PRCM-SRC-06.13
    let (file_name, _) = harness.template(SUPPLIER_TWO);
    assert_eq!(file_name, "42-MEDS quote template DRAFT.xlsx");
    set_status(&harness.connection, TenderStatus::Confirmed);
    let (file_name, _) = harness.template(SUPPLIER_TWO);
    assert_eq!(file_name, "42-MEDS quote template.xlsx");
}

#[actix_rt::test]
async fn tender_quote_template_file_name_on_an_rft() {
    let harness = Harness::new("tender_quote_template_file_name_on_an_rft").await;
    let repo = TenderRowRepository::new(&harness.connection);
    let tender = repo.find_one_by_id(TENDER).unwrap().unwrap();
    repo.upsert_one(&TenderRow {
        method: Some(TenderMethod::Rft),
        ..tender
    })
    .unwrap();
    let context = harness
        .service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();

    // covers: OMS-REG-PRCM-SRC-06.13
    // On an RFT a supplier's response is a bid, so both downloads are bid templates, as the
    // Source tab names them there.
    let (file_name, _) = harness.template(SUPPLIER_TWO);
    assert_eq!(file_name, "42-MEDS bid template DRAFT.xlsx");
    let generic = harness
        .service_provider
        .tender_quote_service
        .generate_generic_quote_template(&context, &mock_store_a().id, TENDER, None)
        .unwrap();
    assert_eq!(generic.file_name, "42 bid template DRAFT.xlsx");
}

#[actix_rt::test]
async fn tender_quote_template_draft_by_status() {
    let harness = Harness::new("tender_quote_template_draft_by_status").await;

    // covers: OMS-REG-PRCM-SRC-06.2
    let (_, book) = harness.template(SUPPLIER_ONE);
    assert_eq!(book.get_sheet_count(), 2);
    assert_eq!(draft_marks(&book), vec![(true, true), (true, true)]);
    assert!(header_prints(&book), "the DRAFT header has room to print");
    assert_eq!(
        value(quote_sheet(&book), 1, DRAFT_ROW),
        DRAFT_BANNER,
        "the banner says why"
    );

    // covers: OMS-REG-PRCM-SRC-06.3
    for status in TenderStatus::iter().filter(|status| *status != TenderStatus::Planning) {
        set_status(&harness.connection, status);
        let (_, book) = harness.template(SUPPLIER_ONE);
        assert_eq!(
            draft_marks(&book),
            vec![(false, false), (false, false)],
            "{status:?}"
        );
        let all_values = all_values(&book);
        assert!(
            !all_values.iter().any(|value| value.contains(DRAFT_MARK)),
            "{status:?}: {all_values:?}"
        );
    }

    // covers: OMS-REG-PRCM-SRC-06.4
    set_status(&harness.connection, TenderStatus::Planning);
    let (_, book) = harness.template(SUPPLIER_ONE);
    assert_eq!(draft_marks(&book), vec![(true, true), (true, true)]);
}

#[actix_rt::test]
async fn tender_quote_template_at_finalised() {
    let harness = Harness::new("tender_quote_template_at_finalised").await;
    set_status(&harness.connection, TenderStatus::Finalised);

    // covers: OMS-REG-PRCM-SRC-06.15
    let (file_name, book) = harness.template(SUPPLIER_ONE);
    assert_eq!(file_name, "42-PHX quote template.xlsx");
    assert_eq!(
        line_value(
            quote_sheet(&book),
            QuoteTemplateColumn::ItemCode,
            FIRST_LINE_ROW
        ),
        "AMOX500"
    );
}

#[actix_rt::test]
async fn tender_quote_template_top_block() {
    let harness = Harness::new("tender_quote_template_top_block").await;
    let organisation_name = NameRowRepository::new(&harness.connection)
        .find_one_by_id(&mock_store_a().name_id)
        .unwrap()
        .unwrap()
        .name;

    // covers: OMS-REG-PRCM-SRC-06.5
    let (_, book) = harness.template(SUPPLIER_ONE);
    let sheet = quote_sheet(&book);
    assert_eq!(
        value(sheet, TOP_BLOCK_LABEL_COLUMN, ORGANISATION_ROW),
        organisation_name
    );
    let labels_and_values: Vec<(String, String)> = TOP_BLOCK_ROWS
        .iter()
        .map(|(row, _)| {
            (
                value(sheet, TOP_BLOCK_LABEL_COLUMN, *row),
                top_block_value(sheet, *row),
            )
        })
        .collect();
    assert_eq!(
        labels_and_values,
        [
            ("Tender", "42 Antibiotics 2027"),
            ("Supplier", "PHX Pharmax Ltd"),
            ("Respond by", "2027-03-31 17:00 (UTC+00:00)"),
            ("Incoterm", "CIF (Cost, Insurance and Freight)"),
            ("Tender ID", TENDER),
            ("Supplier ID", SUPPLIER_ONE),
        ]
        .map(|(label, value)| (label.to_string(), value.to_string()))
    );
}

#[test]
fn tender_quote_template_respond_by_in_the_users_time_zone() {
    // covers: OMS-REG-PRCM-SRC-06.18
    let deadline = NaiveDate::from_ymd_opt(2027, 3, 31)
        .unwrap()
        .and_hms_opt(17, 0, 0)
        .unwrap();
    // Auckland is on daylight time (UTC+13) until 4 April 2027, so the deadline is the next day.
    assert_eq!(
        super::respond_by(deadline, Some(chrono_tz::Pacific::Auckland)),
        "2027-04-01 06:00 (UTC+13:00)"
    );
    assert_eq!(
        super::respond_by(deadline, Some(chrono_tz::America::Los_Angeles)),
        "2027-03-31 10:00 (UTC-07:00)"
    );
    assert_eq!(
        super::respond_by(deadline, None),
        "2027-03-31 17:00 (UTC+00:00)"
    );
}

#[actix_rt::test]
async fn tender_quote_template_lines() {
    use QuoteTemplateColumn::*;
    let harness = Harness::new("tender_quote_template_lines").await;

    // covers: OMS-REG-PRCM-SRC-06.6
    let (_, book) = harness.template(SUPPLIER_ONE);
    let sheet = quote_sheet(&book);
    let headings: Vec<String> = QuoteTemplateColumn::iter()
        .take_while(|column| !column.is_supplier_column())
        .map(|column| value(sheet, column.number(), HEADING_ROW))
        .collect();
    assert_eq!(
        headings,
        [
            "Line ID",
            "Line",
            "Code",
            "Item",
            "Specifications",
            "Unit",
            "Requested pack size",
            "Requested packs",
            "Requested total",
            "Supply conditions",
        ]
    );
    let row = |row: u32| -> Vec<String> {
        QuoteTemplateColumn::iter()
            .take_while(|column| !column.is_supplier_column())
            .map(|column| line_value(sheet, column, row))
            .collect()
    };
    assert_eq!(
        row(FIRST_LINE_ROW),
        [
            "quote_template_line_1",
            "1",
            "AMOX500",
            "Amoxicillin 500mg",
            "",
            "Tablet",
            "100",
            "20",
            "2000",
            "Blister packs only"
        ]
    );
    assert_eq!(
        row(FIRST_LINE_ROW + 1),
        [
            "quote_template_line_2",
            "2",
            "PARA500",
            "Paracetamol 500mg",
            "",
            "Tablet",
            "1000",
            "",
            "",
            ""
        ]
    );
    assert_eq!(
        row(FIRST_LINE_ROW + 2),
        [
            "quote_template_line_3",
            "3",
            "ORS",
            "Oral rehydration salts",
            "",
            "Tablet",
            "",
            "",
            "5000",
            ""
        ]
    );
    // One row per line, and nothing after them.
    assert_eq!(line_value(sheet, LineId, FIRST_LINE_ROW + 3), "");
}

#[actix_rt::test]
async fn tender_quote_template_frozen_item_details() {
    use QuoteTemplateColumn::*;
    let harness = Harness::new("tender_quote_template_frozen_item_details").await;
    // Confirming kept the line's item details; the item record changed afterwards.
    set_status(&harness.connection, TenderStatus::Confirmed);
    let lines = TenderLineRowRepository::new(&harness.connection);
    let line = lines
        .find_one_by_id("quote_template_line_1")
        .unwrap()
        .unwrap();
    lines
        .upsert_one(&repository::TenderLineRow {
            item_name: Some("Amoxicillin 500mg capsules".to_string()),
            unit_name: Some("Capsule".to_string()),
            product_specifications: Some("BP grade, 24 months shelf life".to_string()),
            ..line
        })
        .unwrap();
    let items = ItemRowRepository::new(&harness.connection);
    let item = items
        .find_one_by_id("quote_template_item_1")
        .unwrap()
        .unwrap();
    items
        .upsert_one(&ItemRow {
            name: "Amoxicillin renamed".to_string(),
            ..item
        })
        .unwrap();
    // Line 2's item had no unit at confirmation, so the line kept none, and was given one after.
    let line = lines
        .find_one_by_id("quote_template_line_2")
        .unwrap()
        .unwrap();
    lines
        .upsert_one(&repository::TenderLineRow {
            item_name: Some("Paracetamol 500mg".to_string()),
            unit_name: None,
            product_specifications: None,
            ..line
        })
        .unwrap();
    UnitRowRepository::new(&harness.connection)
        .upsert_one(&UnitRow {
            id: "quote_template_bottle".to_string(),
            name: "Bottle".to_string(),
            is_active: true,
            ..Default::default()
        })
        .unwrap();
    let item = items
        .find_one_by_id("quote_template_item_2")
        .unwrap()
        .unwrap();
    items
        .upsert_one(&ItemRow {
            unit_id: Some("quote_template_bottle".to_string()),
            ..item
        })
        .unwrap();

    // covers: OMS-REG-PRCM-SRC-06.7
    let (_, book) = harness.template(SUPPLIER_ONE);
    let sheet = quote_sheet(&book);
    assert_eq!(
        line_value(sheet, ItemName, FIRST_LINE_ROW),
        "Amoxicillin 500mg capsules"
    );
    assert_eq!(line_value(sheet, Unit, FIRST_LINE_ROW), "Capsule");
    assert_eq!(
        line_value(sheet, Specifications, FIRST_LINE_ROW),
        "BP grade, 24 months shelf life"
    );
    // The item code is always the item's own.
    assert_eq!(line_value(sheet, ItemCode, FIRST_LINE_ROW), "AMOX500");
    // A unit the line didn't keep stays blank, though the item has one now.
    assert_eq!(
        line_value(sheet, ItemName, FIRST_LINE_ROW + 1),
        "Paracetamol 500mg"
    );
    assert_eq!(line_value(sheet, Unit, FIRST_LINE_ROW + 1), "");
    assert_eq!(line_value(sheet, Specifications, FIRST_LINE_ROW + 1), "");

    // Back in Planning, the lines show the item's current details and no specifications.
    set_status(&harness.connection, TenderStatus::Planning);
    let (_, book) = harness.template(SUPPLIER_ONE);
    let sheet = quote_sheet(&book);
    assert_eq!(
        line_value(sheet, ItemName, FIRST_LINE_ROW),
        "Amoxicillin renamed"
    );
    assert_eq!(line_value(sheet, Unit, FIRST_LINE_ROW), "Tablet");
    assert_eq!(line_value(sheet, Specifications, FIRST_LINE_ROW), "");
    assert_eq!(line_value(sheet, Unit, FIRST_LINE_ROW + 1), "Bottle");
}

#[actix_rt::test]
async fn tender_quote_template_only_supplier_columns_unlocked() {
    let harness = Harness::new("tender_quote_template_only_supplier_columns_unlocked").await;

    // covers: OMS-REG-PRCM-SRC-06.8
    let (_, book) = harness.template(SUPPLIER_ONE);
    for sheet in book.get_sheet_collection() {
        assert!(
            *sheet.get_sheet_protection().unwrap().get_sheet(),
            "{} is protected",
            sheet.get_name()
        );
    }
    let sheet = quote_sheet(&book);
    for row in FIRST_LINE_ROW..FIRST_LINE_ROW + 3 {
        for column in QuoteTemplateColumn::iter() {
            assert_eq!(
                is_locked(sheet, column.number(), row),
                !column.is_supplier_column(),
                "{column:?} on row {row}"
            );
        }
    }
    // The identifiers, the headings and the hints are locked.
    for (column, row) in [TENDER_ID_CELL, SUPPLIER_ID_CELL] {
        assert!(is_locked(sheet, column, row));
    }
    for column in QuoteTemplateColumn::iter() {
        assert!(is_locked(sheet, column.number(), HEADING_ROW));
        assert!(is_locked(sheet, column.number(), HINT_ROW));
    }
}

#[actix_rt::test]
async fn tender_quote_template_required_marks() {
    let harness = Harness::new("tender_quote_template_required_marks").await;

    // covers: OMS-REG-PRCM-SRC-06.9
    let (_, book) = harness.template(SUPPLIER_ONE);
    let sheet = quote_sheet(&book);
    let supplier_headings: Vec<(String, String)> = QuoteTemplateColumn::iter()
        .filter(|column| column.is_supplier_column())
        .map(|column| {
            (
                value(sheet, column.number(), HEADING_ROW),
                value(sheet, column.number(), HINT_ROW),
            )
        })
        .collect();
    assert_eq!(
        supplier_headings,
        [
            ("Supplier identifier", "Your own reference for this line"),
            ("Offered number of packs *", ""),
            ("Offered pack size *", ""),
            ("Price per pack (CIF) *", ""),
            ("Currency *", "Chosen from the list"),
            (
                "Product expiry / shelf life after manufacture *",
                "An expiry date for stock already made, or the shelf life after manufacture"
            ),
            ("Manufacturer *", ""),
            ("Product brand / trade name", ""),
            ("Country of origin", ""),
            (
                "Manufacturer lead time (weeks) *",
                "Order to product ready for shipment; 0 for existing stock"
            ),
            (
                "Delivery time (weeks) *",
                "After the manufacturer lead time"
            ),
            ("Delivery method *", "Chosen from the list"),
            ("Lead time comment", ""),
            ("Comments", ""),
        ]
        .map(|(heading, hint)| (heading.to_string(), hint.to_string()))
    );
    // No tender column is marked.
    for column in QuoteTemplateColumn::iter().filter(|column| !column.is_supplier_column()) {
        assert!(!value(sheet, column.number(), HEADING_ROW).ends_with(REQUIRED_MARK));
    }
}

#[actix_rt::test]
async fn tender_quote_template_lists() {
    use QuoteTemplateColumn::*;
    let harness = Harness::new("tender_quote_template_lists").await;

    // covers: OMS-REG-PRCM-SRC-06.10
    let (_, book) = harness.template(SUPPLIER_ONE);
    let lists = lists_sheet(&book);
    let list = |column: u32| -> Vec<String> {
        (LISTS_FIRST_ROW..)
            .map(|row| value(lists, column, row))
            .take_while(|value| !value.is_empty())
            .collect()
    };
    let currencies = list(CURRENCY_LIST_COLUMN);
    let active_currencies: Vec<String> = repository::CurrencyRepository::new(&harness.connection)
        .query_by_filter(repository::CurrencyFilter::new().is_active(true))
        .unwrap()
        .into_iter()
        .map(|currency| currency.currency_row.code)
        .collect();
    assert!(!currencies.is_empty());
    assert_eq!(currencies, active_currencies);
    assert!(!currencies.contains(&"ZWD".to_string()));
    assert_eq!(list(DELIVERY_METHOD_LIST_COLUMN), ["Sea", "Air", "Road"]);

    let sheet = quote_sheet(&book);
    let validations: Vec<(String, String, String)> = sheet
        .get_data_validations()
        .unwrap()
        .get_data_validation_list()
        .iter()
        .map(|validation| {
            (
                validation.get_type().get_value_string().to_string(),
                validation.get_sequence_of_references().get_sqref(),
                validation.get_formula1().to_string(),
            )
        })
        .collect();
    let last_currency_row = LISTS_FIRST_ROW + currencies.len() as u32 - 1;
    assert_eq!(
        validations,
        [
            (
                "list".to_string(),
                format!("O{FIRST_LINE_ROW}:O{}", FIRST_LINE_ROW + 2),
                format!("Lists!$A${LISTS_FIRST_ROW}:$A${last_currency_row}"),
            ),
            (
                "list".to_string(),
                format!("V{FIRST_LINE_ROW}:V{}", FIRST_LINE_ROW + 2),
                format!("Lists!$B${LISTS_FIRST_ROW}:$B${}", LISTS_FIRST_ROW + 2),
            ),
        ]
    );
    assert_eq!(Currency.number(), 15, "column O");
    assert_eq!(DeliveryMethod.number(), 22, "column V");
}

#[actix_rt::test]
async fn tender_quote_template_has_nothing_for_staff_only() {
    let harness = Harness::new("tender_quote_template_has_nothing_for_staff_only").await;

    // covers: OMS-REG-PRCM-SRC-06.11
    // covers: OMS-REG-PRCM-PLN-01.19
    for status in [TenderStatus::Planning, TenderStatus::Confirmed] {
        set_status(&harness.connection, status);
        for tender_supplier_id in [SUPPLIER_ONE, SUPPLIER_TWO] {
            let (_, book) = harness.template(tender_supplier_id);
            let values = all_values(&book);
            assert!(
                values.iter().any(|value| value == "Blister packs only"),
                "the line with the internal comment is there"
            );
            for staff_only in [TENDER_NOTES, SUPPLIER_NOTES, INTERNAL_COMMENT] {
                assert!(
                    !values.iter().any(|value| value.contains(staff_only)),
                    "{staff_only} at {status:?}"
                );
            }
        }
    }
}

#[actix_rt::test]
async fn tender_quote_template_price_heading_names_the_incoterm() {
    let harness = Harness::new("tender_quote_template_price_heading_names_the_incoterm").await;
    let price = QuoteTemplateColumn::PricePerPack.number();

    // covers: OMS-REG-PRCM-SRC-06.14
    let (_, book) = harness.template(SUPPLIER_ONE);
    assert_eq!(
        value(quote_sheet(&book), price, HEADING_ROW),
        "Price per pack (CIF) *"
    );
    let tenders = TenderRowRepository::new(&harness.connection);
    let tender = tenders.find_one_by_id(TENDER).unwrap().unwrap();
    tenders
        .upsert_one(&TenderRow {
            incoterm: Some(Incoterm::Exw),
            ..tender
        })
        .unwrap();
    let (_, book) = harness.template(SUPPLIER_ONE);
    assert_eq!(
        value(quote_sheet(&book), price, HEADING_ROW),
        "Price per pack (EXW) *"
    );
}

/// Every cell value, the page headers and the sheet names of the workbook.
fn all_values(book: &Spreadsheet) -> Vec<String> {
    book.get_sheet_collection()
        .iter()
        .flat_map(|sheet| {
            sheet
                .get_cell_collection()
                .into_iter()
                .map(|cell| cell.get_value().to_string())
                .chain([
                    sheet.get_name().to_string(),
                    sheet
                        .get_header_footer()
                        .get_odd_header()
                        .get_value()
                        .to_string(),
                ])
                .collect::<Vec<_>>()
        })
        .collect()
}
