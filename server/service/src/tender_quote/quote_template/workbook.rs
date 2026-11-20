//! Writes a quote template as an Excel workbook, in the layout [`super::layout`] gives.

use std::io::Cursor;

use strum::IntoEnumIterator;
use umya_spreadsheet::{
    DataValidation, DataValidationValues, DataValidations, Worksheet,
    helper::coordinate::string_from_column_index, writer::xlsx,
};

use super::{
    QuoteTemplate, QuoteTemplateLine,
    layout::{
        CURRENCY_LIST_COLUMN, CURRENCY_LIST_HEADING, DELIVERY_METHOD_LIST_COLUMN,
        DELIVERY_METHOD_LIST_HEADING, DELIVERY_METHODS, DRAFT_BANNER, DRAFT_MARK, DRAFT_ROW,
        FIRST_LINE_ROW, HEADING_ROW, HINT_ROW, INCOTERM_ROW, LISTS_FIRST_ROW, LISTS_HEADING_ROW,
        LISTS_SHEET_NAME, ORGANISATION_ROW, QUOTE_SHEET_NAME, QuoteTemplateColumn, REQUIRED_MARK,
        RESPOND_BY_ROW, SUPPLIER_ID_ROW, SUPPLIER_ROW, TENDER_ID_ROW, TENDER_ROW,
        TOP_BLOCK_LABEL_COLUMN, TOP_BLOCK_ROWS, TOP_BLOCK_VALUE_COLUMN, price_heading,
    },
};

/// The workbook's bytes.
pub(super) fn write(template: &QuoteTemplate) -> Result<Vec<u8>, String> {
    let mut book = umya_spreadsheet::new_file();
    let quote = book
        .get_sheet_mut(&0)
        .ok_or_else(|| "A new workbook has no sheet".to_string())?;
    quote.set_name(QUOTE_SHEET_NAME);
    write_quote_sheet(quote, template);

    let lists = book
        .new_sheet(LISTS_SHEET_NAME)
        .map_err(|error| error.to_string())?;
    write_lists_sheet(lists, template);

    let mut bytes = Cursor::new(Vec::new());
    xlsx::write_writer(&book, &mut bytes).map_err(|error| error.to_string())?;
    Ok(bytes.into_inner())
}

fn write_quote_sheet(sheet: &mut Worksheet, template: &QuoteTemplate) {
    set_page_margins(sheet);
    mark_draft(sheet, template.is_draft);

    sheet
        .get_cell_mut((TOP_BLOCK_LABEL_COLUMN, ORGANISATION_ROW))
        .set_value_string(&template.organisation_name);
    sheet
        .get_style_mut((TOP_BLOCK_LABEL_COLUMN, ORGANISATION_ROW))
        .get_font_mut()
        .set_bold(true);
    for (row, label) in TOP_BLOCK_ROWS {
        sheet
            .get_cell_mut((TOP_BLOCK_LABEL_COLUMN, row))
            .set_value_string(label);
        let value = match row {
            TENDER_ROW => join(
                &template.tender_number.to_string(),
                &template.tender_description,
            ),
            SUPPLIER_ROW => join(&template.supplier_code, &template.supplier_name),
            RESPOND_BY_ROW => template.respond_by.clone(),
            INCOTERM_ROW => template.incoterm.clone(),
            TENDER_ID_ROW => template.tender_id.clone(),
            SUPPLIER_ID_ROW => template.tender_supplier_id.clone(),
            _ => String::new(),
        };
        sheet
            .get_cell_mut((TOP_BLOCK_VALUE_COLUMN, row))
            .set_value_string(value);
    }
    // The generic template is for any supplier, who writes their name in.
    if template.is_generic() {
        sheet
            .get_style_mut((TOP_BLOCK_VALUE_COLUMN, SUPPLIER_ROW))
            .get_protection_mut()
            .set_locked(false);
    }

    for column in QuoteTemplateColumn::iter() {
        let number = column.number();
        let heading = match column {
            QuoteTemplateColumn::PricePerPack => price_heading(template.incoterm_code.as_deref()),
            _ => column.heading().to_string(),
        };
        let mark = if column.is_required() {
            REQUIRED_MARK
        } else {
            ""
        };
        sheet
            .get_cell_mut((number, HEADING_ROW))
            .set_value_string(format!("{heading}{mark}"));
        sheet
            .get_style_mut((number, HEADING_ROW))
            .get_font_mut()
            .set_bold(true);
        if let Some(hint) = column.hint() {
            sheet
                .get_cell_mut((number, HINT_ROW))
                .set_value_string(hint);
        }
        sheet
            .get_column_dimension_mut(&string_from_column_index(&number))
            .set_width(column_width(column));
    }

    for (index, line) in template.lines.iter().enumerate() {
        write_line(sheet, FIRST_LINE_ROW + index as u32, line);
    }

    if !template.lines.is_empty() {
        let last_line_row = FIRST_LINE_ROW + template.lines.len() as u32 - 1;
        let mut validations = DataValidations::default();
        validations.add_data_validation_list(list_validation(
            QuoteTemplateColumn::Currency,
            last_line_row,
            CURRENCY_LIST_COLUMN,
            template.currencies.len(),
        ));
        validations.add_data_validation_list(list_validation(
            QuoteTemplateColumn::DeliveryMethod,
            last_line_row,
            DELIVERY_METHOD_LIST_COLUMN,
            DELIVERY_METHODS.len(),
        ));
        sheet.set_data_validations(validations);
    }

    protect(sheet);
}

fn write_line(sheet: &mut Worksheet, row: u32, line: &QuoteTemplateLine) {
    use QuoteTemplateColumn::*;
    for column in QuoteTemplateColumn::iter() {
        let cell = sheet.get_cell_mut((column.number(), row));
        match column {
            LineId => {
                cell.set_value_string(&line.id);
            }
            LineNumber => {
                cell.set_value_number(line.line_number as f64);
            }
            ItemCode => {
                cell.set_value_string(&line.item_code);
            }
            ItemName => {
                cell.set_value_string(&line.item_name);
            }
            Specifications => {
                cell.set_value_string(&line.specifications);
            }
            Unit => {
                cell.set_value_string(&line.unit);
            }
            RequestedPackSize => set_optional_number(cell, line.pack_size),
            RequestedPacks => set_optional_number(cell, line.number_of_packs.map(f64::from)),
            RequestedTotal => set_optional_number(cell, line.total_quantity),
            SupplyConditions => {
                cell.set_value_string(&line.supply_conditions);
            }
            _ => {}
        }
        if column.is_supplier_column() {
            sheet
                .get_style_mut((column.number(), row))
                .get_protection_mut()
                .set_locked(false);
        }
    }
}

fn set_optional_number(cell: &mut umya_spreadsheet::Cell, value: Option<f64>) {
    if let Some(value) = value {
        cell.set_value_number(value);
    }
}

/// The column's cells on the template's line rows offer the values listed in the lists sheet's
/// column.
fn list_validation(
    column: QuoteTemplateColumn,
    last_line_row: u32,
    list_column: u32,
    list_length: usize,
) -> DataValidation {
    let letter = string_from_column_index(&column.number());
    let list_letter = string_from_column_index(&list_column);
    let last_list_row = LISTS_FIRST_ROW + (list_length.max(1) as u32) - 1;
    let mut validation = DataValidation::default();
    validation
        .set_type(DataValidationValues::List)
        .set_allow_blank(true)
        .set_show_error_message(true)
        .set_error_title(column.heading())
        .set_error_message("Choose a value from the list")
        .set_formula1(format!(
            "{LISTS_SHEET_NAME}!${list_letter}${LISTS_FIRST_ROW}:${list_letter}${last_list_row}"
        ));
    validation
        .get_sequence_of_references_mut()
        .set_sqref(format!("{letter}{FIRST_LINE_ROW}:{letter}{last_line_row}"));
    validation
}

fn write_lists_sheet(sheet: &mut Worksheet, template: &QuoteTemplate) {
    set_page_margins(sheet);
    mark_draft(sheet, template.is_draft);
    for (column, heading) in [
        (CURRENCY_LIST_COLUMN, CURRENCY_LIST_HEADING),
        (DELIVERY_METHOD_LIST_COLUMN, DELIVERY_METHOD_LIST_HEADING),
    ] {
        sheet
            .get_cell_mut((column, LISTS_HEADING_ROW))
            .set_value_string(heading);
        sheet
            .get_style_mut((column, LISTS_HEADING_ROW))
            .get_font_mut()
            .set_bold(true);
        sheet
            .get_column_dimension_mut(&string_from_column_index(&column))
            .set_width(20.0);
    }
    for (index, code) in template.currencies.iter().enumerate() {
        sheet
            .get_cell_mut((CURRENCY_LIST_COLUMN, LISTS_FIRST_ROW + index as u32))
            .set_value_string(code);
    }
    for (index, (_, method)) in DELIVERY_METHODS.iter().enumerate() {
        sheet
            .get_cell_mut((DELIVERY_METHOD_LIST_COLUMN, LISTS_FIRST_ROW + index as u32))
            .set_value_string(*method);
    }
    protect(sheet);
}

/// While the tender is in Planning, the sheet's first row is the DRAFT banner and every printed
/// page's header says DRAFT. umya-spreadsheet can't write a header picture, which is how Excel
/// puts a watermark behind a sheet, so the banner and the header mark it instead.
fn mark_draft(sheet: &mut Worksheet, is_draft: bool) {
    if !is_draft {
        return;
    }
    sheet
        .get_cell_mut((1, DRAFT_ROW))
        .set_value_string(DRAFT_BANNER);
    let font = sheet.get_style_mut((1, DRAFT_ROW)).get_font_mut();
    font.set_bold(true);
    font.set_size(16.0);
    font.get_color_mut().set_argb("FFC00000");
    sheet
        .get_header_footer_mut()
        .get_odd_header_mut()
        .set_value(format!("&C&\"-,Bold\"&20{DRAFT_MARK}"));
}

/// Excel's default margins, in inches. umya-spreadsheet otherwise writes them all as 0, which
/// leaves the page header no room to print and runs the printout to the paper's edge.
fn set_page_margins(sheet: &mut Worksheet) {
    sheet
        .get_page_margins_mut()
        .set_left(0.7)
        .set_right(0.7)
        .set_top(0.75)
        .set_bottom(0.75)
        .set_header(0.3)
        .set_footer(0.3);
}

/// Locks the sheet: only the cells left unlocked can be changed. No password, as the lock is
/// there so a returned template reads back, not to keep anything secret.
fn protect(sheet: &mut Worksheet) {
    sheet.get_sheet_protection_mut().set_sheet(true);
}

fn join(first: &str, second: &str) -> String {
    match (first.is_empty(), second.is_empty()) {
        (_, true) => first.to_string(),
        (true, false) => second.to_string(),
        (false, false) => format!("{first} {second}"),
    }
}

fn column_width(column: QuoteTemplateColumn) -> f64 {
    use QuoteTemplateColumn::*;
    match column {
        LineId => 38.0,
        LineNumber => 6.0,
        ItemName | Specifications | SupplyConditions | ShelfLife | LeadTimeComment
        | SupplierComment => 30.0,
        _ => 16.0,
    }
}
