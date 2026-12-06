use std::{collections::BTreeSet, io::Cursor};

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
const MANUFACTURER: &str = "quote_template_manufacturer";
const LOWER_CASE_MANUFACTURER: &str = "quote_template_lower_case_manufacturer";
const TENDER_NOTES: &str = "Staff only: budget is tight";
const SUPPLIER_NOTES: &str = "Staff only: slow to reply";
const INTERNAL_COMMENT: &str = "Staff only: check stock first";

/// The MVP template's headings in row 10, columns A to T, with the CIF Incoterm
/// (spec/procurement/sourcing/ui-surface.md, "The template's columns").
const MVP_HEADINGS: [&str; 20] = [
    "Line#",
    "Internal Line ID",
    "Item Code#",
    "Item Name",
    "Product Specifications",
    "Requested Number of Packs",
    "Requested Pack Size",
    "Requested Total Qty",
    "Conditions",
    "Units",
    "Offered Number of Packs",
    "Offered Pack Size",
    "Offered price per pack [CIF - Cost, Insurance and Freight]",
    "Currency",
    "Product expiry",
    "Delivery Time",
    "Manufacturer",
    "Method of delivery",
    "Supplier Identifier [Inventory item code / name]",
    "Comments",
];

/// A planning tender in store A with an Incoterm, notes, two invited suppliers and three lines,
/// one with an internal comment. The lines are inserted out of line-number order. Two
/// manufacturers are added to the ones the mock data has, one named in lower case.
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
    for (id, code, name) in [
        (MANUFACTURER, "GSK", "GlaxoSmithKline"),
        (LOWER_CASE_MANUFACTURER, "ACME", "acme labs"),
    ] {
        names
            .upsert_one(&NameRow {
                id: id.to_string(),
                code: code.to_string(),
                name: name.to_string(),
                r#type: NameRowType::Facility,
                is_manufacturer: true,
                ..Default::default()
            })
            .unwrap();
    }
    // An inactive currency isn't one the list offers.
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
    let tender = repo.find_one_by_id_any_store(TENDER).unwrap().unwrap();
    let at_status = tender_at_status(TENDER, tender.tender_number, status);
    repo.upsert_one(&TenderRow {
        status,
        confirmed_datetime: at_status.confirmed_datetime,
        finalised_datetime: at_status.finalised_datetime,
        ..tender
    })
    .unwrap();
}

fn update_tender(connection: &StorageConnection, update: impl FnOnce(TenderRow) -> TenderRow) {
    let repo = TenderRowRepository::new(connection);
    let tender = repo.find_one_by_id_any_store(TENDER).unwrap().unwrap();
    repo.upsert_one(&update(tender)).unwrap();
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
            .generate_quote_template(&context, store_id, tender_supplier_id)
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

/// The value at a cell named as Excel names it, such as "E4".
fn cell(sheet: &Worksheet, coordinate: &str) -> String {
    sheet.get_value(coordinate)
}

fn value(sheet: &Worksheet, column: u32, row: u32) -> String {
    sheet.get_value((column, row))
}

fn line_value(sheet: &Worksheet, column: QuoteTemplateColumn, row: u32) -> String {
    sheet.get_value((column.number(), row))
}

/// A row's values from column A, `count` columns across.
fn row_values(sheet: &Worksheet, row: u32, count: u32) -> Vec<String> {
    (1..=count)
        .map(|column| value(sheet, column, row))
        .collect()
}

/// A list sheet's rows under its headings, `columns` across, until the first blank row.
fn list_rows(sheet: &Worksheet, columns: u32) -> Vec<Vec<String>> {
    (LIST_FIRST_ROW..)
        .map(|row| row_values(sheet, row, columns))
        .take_while(|values| !values.iter().all(String::is_empty))
        .collect()
}

/// Whether each sheet's printed page header says DRAFT, in sheet order.
fn draft_headers(book: &Spreadsheet) -> Vec<bool> {
    book.get_sheet_collection()
        .iter()
        .map(|sheet| {
            sheet
                .get_header_footer()
                .get_odd_header()
                .get_value()
                .contains(DRAFT_MARK)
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

fn fill(sheet: &Worksheet, coordinate: &str) -> String {
    sheet
        .get_style(coordinate)
        .get_background_color()
        .map(|color| color.get_argb().to_string())
        .unwrap_or_default()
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

#[actix_rt::test]
async fn tender_quote_template_is_the_chosen_suppliers() {
    let harness = Harness::new("tender_quote_template_is_the_chosen_suppliers").await;

    // covers: OMS-REG-PRCM-SRC-06.1
    for (tender_supplier_id, code, name) in [
        (SUPPLIER_ONE, "PHX", "Pharmax Ltd"),
        (SUPPLIER_TWO, "MEDS", "Meds Direct"),
    ] {
        let (_, book) = harness.template(tender_supplier_id);
        let sheet = quote_sheet(&book);
        assert_eq!(cell(sheet, "E2"), code);
        assert_eq!(cell(sheet, "E3"), name);
        assert_eq!(cell(sheet, "E4"), tender_supplier_id);
        assert_eq!(cell(sheet, "E5"), TENDER);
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
        GenerateQuoteTemplateError::TenderSupplierDoesNotExist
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
            .generate_generic_quote_template(&context, store_id, tender_id)
    };

    // covers: OMS-REG-PRCM-SRC-06.19
    // For any supplier: no code, the supplier writes their name in, and the Supplier ID says it
    // is the generic one. The tender's lines are the same as on a supplier's template.
    let file = generate(&mock_store_a().id, TENDER).unwrap();
    assert_eq!(file.file_name, "42 quote template DRAFT.xlsx");
    let book = umya_spreadsheet::reader::xlsx::read_reader(Cursor::new(file.bytes), true).unwrap();
    let sheet = quote_sheet(&book);
    assert_eq!(sheet.get_value("E2"), "");
    assert_eq!(sheet.get_value("E3"), GENERIC_SUPPLIER_NAME);
    assert_eq!(sheet.get_value("E4"), GENERIC_SUPPLIER_ID);
    assert_eq!(sheet.get_value("E5"), TENDER);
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
        GenerateQuoteTemplateError::TenderDoesNotExist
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
    let tender = repo.find_one_by_id_any_store(TENDER).unwrap().unwrap();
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
        .generate_generic_quote_template(&context, &mock_store_a().id, TENDER)
        .unwrap();
    assert_eq!(generic.file_name, "42 bid template DRAFT.xlsx");
}

#[actix_rt::test]
async fn tender_quote_template_draft_by_status() {
    let harness = Harness::new("tender_quote_template_draft_by_status").await;

    // covers: OMS-REG-PRCM-SRC-06.2
    let (_, book) = harness.template(SUPPLIER_ONE);
    assert_eq!(book.get_sheet_count(), 3);
    assert_eq!(draft_headers(&book), [true, true, true], "every sheet");
    assert!(header_prints(&book), "the DRAFT header has room to print");
    assert_eq!(
        cell(quote_sheet(&book), "A1"),
        DRAFT_BANNER,
        "the banner says why"
    );
    assert!(DRAFT_BANNER.starts_with("DRAFT"));

    // covers: OMS-REG-PRCM-SRC-06.3
    for status in TenderStatus::iter().filter(|status| *status != TenderStatus::Planning) {
        set_status(&harness.connection, status);
        let (_, book) = harness.template(SUPPLIER_ONE);
        assert_eq!(draft_headers(&book), [false, false, false], "{status:?}");
        assert_eq!(cell(quote_sheet(&book), "A1"), "", "{status:?}");
        let all_values = all_values(&book);
        assert!(
            !all_values.iter().any(|value| value.contains("DRAFT")),
            "{status:?}: {all_values:?}"
        );
    }

    // covers: OMS-REG-PRCM-SRC-06.4
    set_status(&harness.connection, TenderStatus::Planning);
    let (_, book) = harness.template(SUPPLIER_ONE);
    assert_eq!(draft_headers(&book), [true, true, true]);
    assert_eq!(cell(quote_sheet(&book), "A1"), DRAFT_BANNER);
}

#[actix_rt::test]
async fn tender_quote_template_at_finalised() {
    let harness = Harness::new("tender_quote_template_at_finalised").await;
    set_status(&harness.connection, TenderStatus::Finalised);

    // covers: OMS-REG-PRCM-SRC-06.15
    let (file_name, book) = harness.template(SUPPLIER_ONE);
    assert_eq!(file_name, "42-PHX quote template.xlsx");
    assert_eq!(cell(quote_sheet(&book), "C11"), "AMOX500");
}

#[actix_rt::test]
async fn tender_quote_template_sheets() {
    let harness = Harness::new("tender_quote_template_sheets").await;

    // covers: OMS-REG-PRCM-SRC-06.23
    let (_, book) = harness.template(SUPPLIER_ONE);
    let names: Vec<&str> = book
        .get_sheet_collection()
        .iter()
        .map(|sheet| sheet.get_name())
        .collect();
    assert_eq!(names, ["TenderItems", "ManufacturerList", "CurrencyList"]);
    let manufacturers = book.get_sheet_by_name("ManufacturerList").unwrap();
    assert_eq!(
        row_values(manufacturers, 1, 3),
        ["Manufacturer Id", "Manufacturer Code", "Manufacturer"]
    );
    let currencies = book.get_sheet_by_name("CurrencyList").unwrap();
    assert_eq!(cell(currencies, "A1"), "Currency List");
}

#[actix_rt::test]
async fn tender_quote_template_top_block() {
    let harness = Harness::new("tender_quote_template_top_block").await;

    // covers: OMS-REG-PRCM-SRC-06.24
    let (_, book) = harness.template(SUPPLIER_ONE);
    let sheet = quote_sheet(&book);
    let labels_and_values: Vec<(String, String)> = (2..=5)
        .map(|row| {
            (
                cell(sheet, &format!("D{row}")),
                cell(sheet, &format!("E{row}")),
            )
        })
        .collect();
    assert_eq!(
        labels_and_values,
        [
            ("Supplier code : ", "PHX"),
            ("Supplier Name : ", "Pharmax Ltd"),
            ("Supplier ID :", SUPPLIER_ONE),
            ("Tender ID :", TENDER),
        ]
        .map(|(label, value)| (label.to_string(), value.to_string()))
    );
    // Nothing else is above the section rows but the instructions in G2 and their link in G7:
    // no response deadline, no Incoterm, no organisation name.
    for row in 2..8 {
        for column in (1..=20).filter(|column| ![4, 5].contains(column)) {
            if (column, row) == (7, 2) || (column, row) == (7, 7) {
                continue;
            }
            assert_eq!(value(sheet, column, row), "", "column {column}, row {row}");
        }
    }

    // covers: OMS-REG-PRCM-SRC-06.27
    assert_eq!(
        cell(sheet, "G2"),
        "How to fill in your quote\n\
         1. Fill in the green columns for each line.\n\
         2. To offer more than one product for a line, copy the whole row, paste it below, and \
         change the green columns. Do not drag the row down. See the link below for help.\n\
         3. Do not change the grey columns or anything above the column headings, and do not \
         add, move or delete columns. If you do, we cannot upload your quote."
    );
    assert_eq!(
        cell(sheet, "G7"),
        "How to offer more than one product for a line"
    );
    assert_eq!(
        sheet
            .get_cell("G7")
            .unwrap()
            .get_hyperlink()
            .unwrap()
            .get_url(),
        "https://docs.msupply.foundation/health-supply-hub/supplier/faq/\
         #i-want-to-offer-more-than-one-product-for-a-particular-quote-item-how-do-i-do-that"
    );
    for coordinate in ["G2", "P6", "G7", "P7"] {
        assert_eq!(fill(sheet, coordinate), "FFFFF2CC", "{coordinate}");
    }
}

#[actix_rt::test]
async fn tender_quote_template_section_rows() {
    let harness = Harness::new("tender_quote_template_section_rows").await;

    // covers: OMS-REG-PRCM-SRC-06.23
    // covers: OMS-REG-PRCM-SRC-06.9
    let (_, book) = harness.template(SUPPLIER_ONE);
    let sheet = quote_sheet(&book);
    // The tender's columns dark grey, the supplier's dark green, each label in white bold.
    let (grey, green) = ("FF595959", "FF2E7D32");
    let sections = [
        ("A8", "J8", "Prefilled by mSupply Tender module", grey),
        ("K8", "T8", "To be completed by supplier", green),
        ("A9", "J9", "Antibiotics 2027", grey),
        ("K9", "R9", "Mandatory fields", green),
        ("S9", "T9", "Non Mandatory fields", green),
    ];
    for (first, last, label, colour) in sections {
        assert_eq!(cell(sheet, first), label);
        assert_eq!(fill(sheet, first), colour, "{first}");
        assert_eq!(fill(sheet, last), colour, "{last}");
        let font = sheet.get_style(first).get_font().unwrap();
        assert!(*font.get_bold(), "{first} bold");
        assert_eq!(font.get_color().get_argb(), "FFFFFFFF", "{first} white");
    }
    let merged: BTreeSet<String> = sheet
        .get_merge_cells()
        .iter()
        .map(|range| range.get_range())
        .collect();
    assert_eq!(
        merged,
        sections
            .iter()
            .map(|(first, last, _, _)| format!("{first}:{last}"))
            .chain(["G2:P6".to_string(), "G7:P7".to_string()])
            .collect()
    );
    // The mandatory fields are the details a quote can't be loaded without (rules.md, "A
    // quote's details"); the supplier reference and the comment aren't.
    assert_eq!(
        row_values(sheet, HEADING_ROW, 20)[10..18],
        MVP_HEADINGS[10..18]
    );
    assert_eq!(
        (cell(sheet, "S10"), cell(sheet, "T10")),
        (
            "Supplier Identifier [Inventory item code / name]".to_string(),
            "Comments".to_string()
        )
    );

    // A tender with no description is named by its number.
    update_tender(&harness.connection, |tender| TenderRow {
        description: Some("  ".to_string()),
        ..tender
    });
    let (_, book) = harness.template(SUPPLIER_ONE);
    assert_eq!(cell(quote_sheet(&book), "A9"), "Tender 42");
    update_tender(&harness.connection, |tender| TenderRow {
        description: None,
        ..tender
    });
    let (_, book) = harness.template(SUPPLIER_ONE);
    assert_eq!(cell(quote_sheet(&book), "A9"), "Tender 42");
}

#[actix_rt::test]
async fn tender_quote_template_headings() {
    let harness = Harness::new("tender_quote_template_headings").await;

    // covers: OMS-REG-PRCM-SRC-06.23
    let (_, book) = harness.template(SUPPLIER_ONE);
    let sheet = quote_sheet(&book);
    assert_eq!(row_values(sheet, HEADING_ROW, 21), {
        let mut headings = MVP_HEADINGS.map(str::to_string).to_vec();
        headings.push(String::new());
        headings
    });

    // The headings stay in view as the lines scroll.
    let pane = sheet.get_sheets_views().get_sheet_view_list()[0]
        .get_pane()
        .unwrap();
    assert_eq!(*pane.get_vertical_split(), 10.0, "rows 1 to 10 frozen");
    assert_eq!(*pane.get_horizontal_split(), 0.0, "no columns frozen");
    assert_eq!(pane.get_state().get_value_string(), "frozen");
    assert_eq!(pane.get_top_left_cell().to_string(), "A11");
    // No filter on the headings: a filtered sheet makes copying a line's row easy to get wrong.
    assert!(sheet.get_auto_filter().is_none());
}

#[actix_rt::test]
async fn tender_quote_template_lines() {
    let harness = Harness::new("tender_quote_template_lines").await;

    // covers: OMS-REG-PRCM-SRC-06.6
    let (_, book) = harness.template(SUPPLIER_ONE);
    let sheet = quote_sheet(&book);
    assert_eq!(FIRST_LINE_ROW, 11);
    // Columns A to J are the tender's; K to T are blank for the supplier.
    let blank = vec![String::new(); 10];
    let line = |values: [&str; 10]| -> Vec<String> {
        let mut row: Vec<String> = values.map(str::to_string).to_vec();
        row.extend(blank.clone());
        row
    };
    assert_eq!(
        row_values(sheet, 11, 20),
        line([
            "1",
            "quote_template_line_1",
            "AMOX500",
            "Amoxicillin 500mg",
            "",
            "20",
            "100",
            "2000",
            "Blister packs only",
            "Tablet",
        ])
    );
    assert_eq!(
        row_values(sheet, 12, 20),
        line([
            "2",
            "quote_template_line_2",
            "PARA500",
            "Paracetamol 500mg",
            "",
            "",
            "1000",
            "",
            "",
            "Tablet",
        ])
    );
    assert_eq!(
        row_values(sheet, 13, 20),
        line([
            "3",
            "quote_template_line_3",
            "ORS",
            "Oral rehydration salts",
            "",
            "",
            "",
            "5000",
            "",
            "Tablet",
        ])
    );
    // One row per line, and nothing after them.
    assert_eq!(row_values(sheet, 14, 20), vec![String::new(); 20]);

    // covers: OMS-REG-PRCM-SRC-06.28
    // The tender's columns are grey and the supplier's green, on every line.
    for row in 11..=13 {
        for (column, colour) in [
            ("A", "FFEDEDED"),
            ("J", "FFEDEDED"),
            ("K", "FFE2F0D9"),
            ("T", "FFE2F0D9"),
        ] {
            assert_eq!(
                fill(sheet, &format!("{column}{row}")),
                colour,
                "{column}{row}"
            );
        }
    }
}

#[actix_rt::test]
async fn tender_quote_template_frozen_item_details() {
    use QuoteTemplateColumn::*;
    let harness = Harness::new("tender_quote_template_frozen_item_details").await;
    // Confirming kept the line's item details; the item record changed afterwards.
    set_status(&harness.connection, TenderStatus::Confirmed);
    let lines = TenderLineRowRepository::new(&harness.connection);
    let line = lines
        .find_one_by_id_any_store("quote_template_line_1")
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
        .find_one_by_id_any_store("quote_template_line_2")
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
async fn tender_quote_template_is_not_locked() {
    let harness = Harness::new("tender_quote_template_is_not_locked").await;

    // covers: OMS-REG-PRCM-SRC-06.25
    for status in [TenderStatus::Planning, TenderStatus::Confirmed] {
        set_status(&harness.connection, status);
        let (_, book) = harness.template(SUPPLIER_ONE);
        assert!(book.get_workbook_protection().is_none(), "{status:?}");
        for sheet in book.get_sheet_collection() {
            assert!(
                sheet
                    .get_sheet_protection()
                    .is_none_or(|protection| !*protection.get_sheet()),
                "{} at {status:?}",
                sheet.get_name()
            );
        }
    }
}

#[actix_rt::test]
async fn tender_quote_template_lists() {
    let harness = Harness::new("tender_quote_template_lists").await;
    let (_, book) = harness.template(SUPPLIER_ONE);

    // covers: OMS-REG-PRCM-SRC-06.10
    let currencies: Vec<String> = list_rows(book.get_sheet_by_name("CurrencyList").unwrap(), 1)
        .into_iter()
        .map(|row| row[0].clone())
        .collect();
    let active_currencies: Vec<String> = repository::CurrencyRepository::new(&harness.connection)
        .query_by_filter(repository::CurrencyFilter::new().is_active(true))
        .unwrap()
        .into_iter()
        .map(|currency| currency.currency_row.code)
        .collect();
    assert!(!currencies.is_empty());
    assert_eq!(currencies, active_currencies);
    assert!(!currencies.contains(&"ZWD".to_string()));

    // covers: OMS-REG-PRCM-SRC-06.26
    let manufacturers = list_rows(book.get_sheet_by_name("ManufacturerList").unwrap(), 3);
    assert!(manufacturers.contains(&vec![
        MANUFACTURER.to_string(),
        "GSK".to_string(),
        "GlaxoSmithKline".to_string()
    ]));
    assert!(manufacturers.contains(&vec![
        LOWER_CASE_MANUFACTURER.to_string(),
        "ACME".to_string(),
        "acme labs".to_string()
    ]));
    let names = NameRowRepository::new(&harness.connection);
    for manufacturer in &manufacturers {
        let name = names.find_one_by_id(&manufacturer[0]).unwrap().unwrap();
        assert!(name.is_manufacturer, "{manufacturer:?}");
        assert_eq!(manufacturer[1..], [name.code, name.name]);
    }
    let listed_names: Vec<&str> = manufacturers.iter().map(|row| row[2].as_str()).collect();
    assert!(!listed_names.contains(&"Pharmax Ltd"), "not a manufacturer");
    let mut by_name = listed_names.clone();
    by_name.sort_by_key(|name| name.to_lowercase());
    assert_eq!(listed_names, by_name, "by name, ignoring case");

    // covers: OMS-REG-PRCM-SRC-06.10
    // covers: OMS-REG-PRCM-SRC-06.26
    // covers: OMS-REG-PRCM-SRC-06.22
    let validations: Vec<(String, String, String, bool)> = quote_sheet(&book)
        .get_data_validations()
        .unwrap()
        .get_data_validation_list()
        .iter()
        .map(|validation| {
            (
                validation.get_type().get_value_string().to_string(),
                validation.get_sequence_of_references().get_sqref(),
                validation.get_formula1().to_string(),
                *validation.get_show_error_message(),
            )
        })
        .collect();
    // Each list is on every row from the first line to the sheet's last, so a row the supplier
    // adds offers it too. Only the currency list refuses a value that isn't on it.
    let list = |range: &str, formula: String, refuses_others: bool| {
        (
            "list".to_string(),
            range.to_string(),
            formula,
            refuses_others,
        )
    };
    assert_eq!(
        validations,
        [
            // Currency
            list(
                "N11:N1048576",
                format!("CurrencyList!$A$2:$A${}", 1 + currencies.len()),
                true,
            ),
            // Manufacturer
            list(
                "Q11:Q1048576",
                format!("ManufacturerList!$C$2:$C${}", 1 + manufacturers.len()),
                false,
            ),
            // Method of delivery
            list("R11:R1048576", "\"Sea,Air,Road\"".to_string(), false),
        ]
    );
    let sheet = quote_sheet(&book);
    // Refusing a currency says why.
    let currency = &sheet
        .get_data_validations()
        .unwrap()
        .get_data_validation_list()[0];
    assert_eq!(currency.get_error_title(), "Currency");
    assert_eq!(
        currency.get_error_message(),
        "Choose a currency from the list."
    );
    assert_eq!(cell(sheet, "N10"), "Currency");
    assert_eq!(cell(sheet, "Q10"), "Manufacturer");
    assert_eq!(cell(sheet, "R10"), "Method of delivery");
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

    // covers: OMS-REG-PRCM-SRC-06.14
    let (_, book) = harness.template(SUPPLIER_ONE);
    assert_eq!(
        cell(quote_sheet(&book), "M10"),
        "Offered price per pack [CIF - Cost, Insurance and Freight]"
    );
    update_tender(&harness.connection, |tender| TenderRow {
        incoterm: Some(Incoterm::Exw),
        ..tender
    });
    let (_, book) = harness.template(SUPPLIER_ONE);
    assert_eq!(
        cell(quote_sheet(&book), "M10"),
        "Offered price per pack [EXW - Ex Works]"
    );
    update_tender(&harness.connection, |tender| TenderRow {
        incoterm: None,
        ..tender
    });
    let (_, book) = harness.template(SUPPLIER_ONE);
    assert_eq!(cell(quote_sheet(&book), "M10"), "Offered price per pack");
}
