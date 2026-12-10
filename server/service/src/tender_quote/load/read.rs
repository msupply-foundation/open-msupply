//! Reads a returned quote template, as the Excel workbook or a CSV saved from it, into the cells
//! [`super::super::quote_template::layout`] places. A CSV saved from the quote sheet keeps its
//! rows and columns where the workbook has them, so both are read by the same layout.

use std::{collections::HashMap, io::Cursor};

use strum::IntoEnumIterator;

use crate::tender_quote::quote_template::layout::{
    HEADING_ROW, QUOTE_SHEET_NAME, QuoteTemplateColumn, SUPPLIER_ID_CELL, SUPPLIER_ID_ROW,
    TENDER_ID_CELL, TENDER_ID_ROW, TOP_BLOCK_LABEL_COLUMN, TOP_BLOCK_ROWS,
};

/// The quote sheet's cells by (column, row), both from 1, each value trimmed. A blank cell has
/// no entry.
#[derive(Debug, Default)]
pub(crate) struct QuoteSheet {
    cells: HashMap<(u32, u32), String>,
    pub last_row: u32,
}

/// What the file holds, when it can be read.
#[derive(Debug, PartialEq)]
pub(crate) enum ReadQuoteSheetError {
    /// Neither an Excel workbook nor a CSV file.
    Unreadable(String),
    /// A readable file without the template's identifier labels.
    NotAQuoteTemplate,
    /// A quote template whose identifier labels have moved, because rows or columns were added
    /// or removed above or before them.
    LayoutChanged,
}

impl QuoteSheet {
    pub fn value(&self, (column, row): (u32, u32)) -> Option<&str> {
        self.cells.get(&(column, row)).map(String::as_str)
    }

    pub fn tender_id(&self) -> Option<&str> {
        self.value(TENDER_ID_CELL)
    }

    pub fn tender_supplier_id(&self) -> Option<&str> {
        self.value(SUPPLIER_ID_CELL)
    }

    fn insert(&mut self, column: u32, row: u32, value: &str) {
        let value = value.trim();
        if value.is_empty() {
            return;
        }
        self.cells.insert((column, row), value.to_string());
        self.last_row = self.last_row.max(row);
    }

    /// A quote template labels its identifier cells, so a sheet without the labels where the
    /// template puts them isn't one, or has been changed.
    fn identifiers_in_place(&self) -> bool {
        [TENDER_ID_ROW, SUPPLIER_ID_ROW]
            .iter()
            .all(|row| self.value((TOP_BLOCK_LABEL_COLUMN, *row)) == Some(label(*row)))
    }

    /// Whether the tender ID label is anywhere on the sheet: a template whose rows or columns
    /// have been moved still has it.
    fn has_tender_id_label(&self) -> bool {
        let tender_id_label = label(TENDER_ID_ROW);
        self.cells.values().any(|value| value == tender_id_label)
    }

    /// Whether every column has the template's heading in the heading row, so each value is read
    /// as the detail its column holds. The price heading is checked up to the Incoterm it names.
    pub fn has_template_headings(&self) -> bool {
        QuoteTemplateColumn::iter().all(|column| {
            self.value((column.number(), HEADING_ROW))
                .is_some_and(|heading| match column {
                    QuoteTemplateColumn::PricePerPack => heading.starts_with(column.heading()),
                    _ => heading == column.heading(),
                })
        })
    }
}

/// A top block label as the reader sees it: trimmed, as every value is.
fn label(row: u32) -> &'static str {
    TOP_BLOCK_ROWS
        .iter()
        .find(|(label_row, _)| *label_row == row)
        .map(|(_, label)| label.trim())
        .unwrap_or_default()
}

/// The quote sheet of the file: an Excel workbook (a zip file) or, failing that, a CSV.
pub(crate) fn read_quote_sheet(bytes: &[u8]) -> Result<QuoteSheet, ReadQuoteSheetError> {
    let sheet = if bytes.starts_with(b"PK") {
        read_workbook(bytes)?
    } else {
        read_csv(bytes)?
    };
    if !sheet.identifiers_in_place() {
        return Err(if sheet.has_tender_id_label() {
            ReadQuoteSheetError::LayoutChanged
        } else {
            ReadQuoteSheetError::NotAQuoteTemplate
        });
    }
    Ok(sheet)
}

fn read_workbook(bytes: &[u8]) -> Result<QuoteSheet, ReadQuoteSheetError> {
    let book = umya_spreadsheet::reader::xlsx::read_reader(Cursor::new(bytes), true)
        .map_err(|error| ReadQuoteSheetError::Unreadable(error.to_string()))?;
    // A template renamed its quote sheet only if the supplier did; the first sheet is it then.
    let worksheet = book
        .get_sheet_by_name(QUOTE_SHEET_NAME)
        .or_else(|| book.get_sheet(&0))
        .ok_or(ReadQuoteSheetError::NotAQuoteTemplate)?;
    let number_columns: Vec<u32> = QuoteTemplateColumn::iter()
        .filter(|column| column.holds_number())
        .map(QuoteTemplateColumn::number)
        .collect();
    let mut sheet = QuoteSheet::default();
    for cell in worksheet.get_cell_collection() {
        let coordinate = cell.get_coordinate();
        let column = *coordinate.get_col_num();
        let value = match cell.get_value_number() {
            // A number column's number is read as the number itself. Its format can show it
            // with a thousands separator or a currency sign (`#,##0`, `"$"#,##0.00`), which
            // Excel applies by itself as a supplier types, and which isn't part of the number.
            Some(number) if number_columns.contains(&column) => number.to_string(),
            // Any other cell reads as shown, as a CSV saved from the workbook holds it, so a
            // shelf life entered as a date reads as the date.
            _ => cell.get_formatted_value(),
        };
        sheet.insert(column, *coordinate.get_row_num(), &value);
    }
    Ok(sheet)
}

fn read_csv(bytes: &[u8]) -> Result<QuoteSheet, ReadQuoteSheetError> {
    let text = std::str::from_utf8(bytes)
        .map_err(|_| ReadQuoteSheetError::Unreadable("Not UTF-8 text".to_string()))?;
    // Excel starts a "CSV UTF-8" file with a byte order mark.
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let mut reader = csv::ReaderBuilder::new()
        .has_headers(false)
        .flexible(true)
        .from_reader(text.as_bytes());
    let mut sheet = QuoteSheet::default();
    for (index, record) in reader.records().enumerate() {
        let record = record.map_err(|error| ReadQuoteSheetError::Unreadable(error.to_string()))?;
        let row = index as u32 + 1;
        for (column, value) in record.iter().enumerate() {
            sheet.insert(column as u32 + 1, row, value);
        }
    }
    Ok(sheet)
}
