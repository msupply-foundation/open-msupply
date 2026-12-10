//! Writes a quote template as an Excel workbook, in the layout [`super::layout`] gives.

use std::io::Cursor;

use strum::IntoEnumIterator;
use umya_spreadsheet::{
    Border, Coordinate, DataValidation, DataValidationValues, DataValidations, Font,
    HorizontalAlignmentValues, Pane, PaneStateValues, PaneValues, RichText, TextElement,
    VerticalAlignmentValues, Worksheet,
    helper::coordinate::{index_from_coordinate, string_from_column_index},
    writer::xlsx,
};

use super::{
    QuoteTemplate, QuoteTemplateLine,
    layout::{
        CURRENCY_LIST_HEADING, CURRENCY_LIST_SHEET_NAME, DRAFT_BANNER, DRAFT_MARK, DRAFT_ROW,
        FIRST_LINE_ROW, HEADING_ROW, HEADING_ROW_HEIGHT, HELP_LINK_RANGE, HELP_LINK_TEXT,
        HELP_LINK_URL, INSTRUCTIONS, INSTRUCTIONS_BORDER, INSTRUCTIONS_FILL, INSTRUCTIONS_RANGE,
        INSTRUCTIONS_TITLE, LIST_FIRST_ROW, MANUFACTURER_LIST_HEADINGS,
        MANUFACTURER_LIST_NAME_COLUMN, MANUFACTURER_LIST_SHEET_NAME, QUOTE_SHEET_NAME,
        QuoteTemplateColumn, SECTION_TEXT_COLOUR, SECTIONS, SUPPLIER_CODE_ROW, SUPPLIER_ID_ROW,
        SUPPLIER_LINE_FILL, SUPPLIER_NAME_ROW, TENDER_ID_ROW, TENDER_LINE_FILL,
        TOP_BLOCK_LABEL_COLUMN, TOP_BLOCK_ROW_HEIGHT, TOP_BLOCK_ROWS, TOP_BLOCK_VALUE_COLUMN,
        price_heading,
    },
};
use crate::tender_quote::details::DELIVERY_METHODS;

/// The last row Excel has: the lists apply to every row from the first line down, so a row the
/// supplier adds below the lines offers them too.
const LAST_EXCEL_ROW: u32 = 1_048_576;

/// The workbook's bytes.
pub(super) fn write(template: &QuoteTemplate) -> Result<Vec<u8>, String> {
    let mut book = umya_spreadsheet::new_file();
    let quote = book
        .get_sheet_mut(&0)
        .ok_or_else(|| "A new workbook has no sheet".to_string())?;
    quote.set_name(QUOTE_SHEET_NAME);
    write_quote_sheet(quote, template);

    let manufacturers = book
        .new_sheet(MANUFACTURER_LIST_SHEET_NAME)
        .map_err(|error| error.to_string())?;
    write_manufacturer_list(manufacturers, template);

    let currencies = book
        .new_sheet(CURRENCY_LIST_SHEET_NAME)
        .map_err(|error| error.to_string())?;
    write_currency_list(currencies, template);

    let mut bytes = Cursor::new(Vec::new());
    xlsx::write_writer(&book, &mut bytes).map_err(|error| error.to_string())?;
    Ok(bytes.into_inner())
}

fn write_quote_sheet(sheet: &mut Worksheet, template: &QuoteTemplate) {
    set_page_margins(sheet);
    mark_draft(sheet, template.is_draft);
    write_top_block(sheet, template);
    write_instructions(sheet);
    write_sections(sheet, template);

    for column in QuoteTemplateColumn::iter() {
        let number = column.number();
        let heading = match column {
            QuoteTemplateColumn::PricePerPack => price_heading(template.incoterm),
            _ => column.heading().to_string(),
        };
        sheet
            .get_cell_mut((number, HEADING_ROW))
            .set_value_string(heading);
        let style = sheet.get_style_mut((number, HEADING_ROW));
        style.get_font_mut().set_bold(true);
        let alignment = style.get_alignment_mut();
        alignment.set_wrap_text(true);
        alignment.set_vertical(VerticalAlignmentValues::Top);
        sheet
            .get_column_dimension_mut(&string_from_column_index(&number))
            .set_width(column.width());
    }
    sheet
        .get_row_dimension_mut(&HEADING_ROW)
        .set_height(HEADING_ROW_HEIGHT)
        .set_custom_height(true);

    for (index, line) in template.lines.iter().enumerate() {
        write_line(sheet, FIRST_LINE_ROW + index as u32, line);
    }

    freeze_headings(sheet);
    sheet.set_data_validations(validations(template));
}

/// The supplier's code and name, and the identifiers loading reads back, in columns D and E.
fn write_top_block(sheet: &mut Worksheet, template: &QuoteTemplate) {
    for (row, label) in TOP_BLOCK_ROWS {
        sheet
            .get_cell_mut((TOP_BLOCK_LABEL_COLUMN, row))
            .set_value_string(label);
        let style = sheet.get_style_mut((TOP_BLOCK_LABEL_COLUMN, row));
        style.get_font_mut().set_size(9.0);
        style.get_alignment_mut().set_wrap_text(true);
        let value = match row {
            SUPPLIER_CODE_ROW => &template.supplier_code,
            SUPPLIER_NAME_ROW => &template.supplier_name,
            SUPPLIER_ID_ROW => &template.tender_supplier_id,
            TENDER_ID_ROW => &template.tender_id,
            _ => continue,
        };
        sheet
            .get_cell_mut((TOP_BLOCK_VALUE_COLUMN, row))
            .set_value_string(value);
    }
    for row in SUPPLIER_CODE_ROW..=INSTRUCTIONS_LAST_ROW {
        sheet
            .get_row_dimension_mut(&row)
            .set_height(TOP_BLOCK_ROW_HEIGHT)
            .set_custom_height(true);
    }
}

/// The last row of the instructions box, before the help link under it.
const INSTRUCTIONS_LAST_ROW: u32 = 6;

/// How to fill in the template, in a box beside the top block, with the link to the help on
/// offering more than one product under it. Both are filled and edged as one box.
fn write_instructions(sheet: &mut Worksheet) {
    let mut title = TextElement::default();
    title.set_text(format!("{INSTRUCTIONS_TITLE}\n"));
    title.get_run_properties_mut().set_bold(true);
    let mut body = TextElement::default();
    body.set_text(INSTRUCTIONS);
    body.set_run_properties(Font::default());
    let mut text = RichText::default();
    text.add_rich_text_elements(title);
    text.add_rich_text_elements(body);
    let (first_column, first_row) = range_start(INSTRUCTIONS_RANGE);
    sheet
        .get_cell_mut((first_column, first_row))
        .set_rich_text(text);

    let (link_column, link_row) = range_start(HELP_LINK_RANGE);
    let link = sheet.get_cell_mut((link_column, link_row));
    link.set_value_string(HELP_LINK_TEXT);
    link.get_hyperlink_mut().set_url(HELP_LINK_URL);
    let font = sheet.get_style_mut((link_column, link_row)).get_font_mut();
    font.set_underline("single");
    font.get_color_mut().set_argb("FF0563C1");

    let last_column = range_end(HELP_LINK_RANGE).0;
    for row in first_row..=link_row {
        for column in first_column..=last_column {
            let style = sheet.get_style_mut((column, row));
            style.set_background_color(INSTRUCTIONS_FILL);
            if row == first_row {
                let alignment = style.get_alignment_mut();
                alignment.set_wrap_text(true);
                alignment.set_vertical(VerticalAlignmentValues::Top);
            }
            let borders = style.get_borders_mut();
            if row == first_row {
                thin(borders.get_top_mut());
            }
            if row == link_row {
                thin(borders.get_bottom_mut());
            }
            if column == first_column {
                thin(borders.get_left_mut());
            }
            if column == last_column {
                thin(borders.get_right_mut());
            }
        }
    }
    sheet.add_merge_cells(INSTRUCTIONS_RANGE);
    sheet.add_merge_cells(HELP_LINK_RANGE);
}

fn thin(border: &mut Border) {
    border.set_border_style(Border::BORDER_THIN);
    border.get_color_mut().set_argb(INSTRUCTIONS_BORDER);
}

/// The column and row of a range's first cell, such as (7, 2) for "G2:P6".
fn range_start(range: &str) -> (u32, u32) {
    cell_of(range.split(':').next().unwrap_or(range))
}

/// The column and row of a range's last cell, such as (16, 6) for "G2:P6".
fn range_end(range: &str) -> (u32, u32) {
    cell_of(range.split(':').next_back().unwrap_or(range))
}

fn cell_of(coordinate: &str) -> (u32, u32) {
    let (column, row, _, _) = index_from_coordinate(coordinate);
    (column.unwrap_or(1), row.unwrap_or(1))
}

/// Each section's label across its columns, in white bold on the section's fill.
fn write_sections(sheet: &mut Worksheet, template: &QuoteTemplate) {
    for section in &SECTIONS {
        let label = section.label.unwrap_or(&template.tender_name);
        sheet
            .get_cell_mut((section.first.number(), section.row))
            .set_value_string(label);
        for number in section.first.number()..=section.last.number() {
            let style = sheet.get_style_mut((number, section.row));
            style.set_background_color(section.fill);
            let font = style.get_font_mut();
            font.set_bold(true);
            font.get_color_mut().set_argb(SECTION_TEXT_COLOUR);
            style
                .get_alignment_mut()
                .set_horizontal(HorizontalAlignmentValues::Center);
        }
        sheet.add_merge_cells(format!(
            "{}{row}:{}{row}",
            string_from_column_index(&section.first.number()),
            string_from_column_index(&section.last.number()),
            row = section.row,
        ));
    }
}

fn write_line(sheet: &mut Worksheet, row: u32, line: &QuoteTemplateLine) {
    use QuoteTemplateColumn::*;
    for column in QuoteTemplateColumn::iter() {
        let cell = sheet.get_cell_mut((column.number(), row));
        match column {
            LineNumber => {
                cell.set_value_number(line.line_number as f64);
            }
            LineId => {
                cell.set_value_string(&line.id);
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
            RequestedPacks => set_optional_number(cell, line.number_of_packs.map(f64::from)),
            RequestedPackSize => set_optional_number(cell, line.pack_size),
            RequestedTotal => set_optional_number(cell, line.total_quantity),
            SupplyConditions => {
                cell.set_value_string(&line.supply_conditions);
            }
            Unit => {
                cell.set_value_string(&line.unit);
            }
            _ => {}
        }
        let fill = if column.is_supplier_column() {
            SUPPLIER_LINE_FILL
        } else {
            TENDER_LINE_FILL
        };
        sheet
            .get_style_mut((column.number(), row))
            .set_background_color(fill);
    }
}

fn set_optional_number(cell: &mut umya_spreadsheet::Cell, value: Option<f64>) {
    if let Some(value) = value {
        cell.set_value_number(value);
    }
}

/// The headings stay in view as the lines scroll.
fn freeze_headings(sheet: &mut Worksheet) {
    let mut top_left = Coordinate::default();
    top_left.set_coordinate(format!("A{FIRST_LINE_ROW}"));
    let mut pane = Pane::default();
    pane.set_vertical_split(HEADING_ROW as f64)
        .set_top_left_cell(top_left)
        .set_active_pane(PaneValues::BottomLeft)
        .set_state(PaneStateValues::Frozen);
    let views = sheet.get_sheet_views_mut().get_sheet_view_list_mut();
    if views.is_empty() {
        views.push(Default::default());
    }
    for view in views.iter_mut() {
        view.set_pane(pane.clone());
    }
}

/// The lists on every row from the first line down (spec/procurement/sourcing/rules.md, "The
/// quote template"). The currency list refuses any other value, because a quote can only be in
/// one of open mSupply's currencies. The manufacturer and delivery method lists take any other
/// value with no message: the setting for Excel's "warn, then accept" style can't be written
/// with umya-spreadsheet.
fn validations(template: &QuoteTemplate) -> DataValidations {
    let mut validations = DataValidations::default();
    if !template.currencies.is_empty() {
        let last = LIST_FIRST_ROW + template.currencies.len() as u32 - 1;
        validations.add_data_validation_list(list(
            QuoteTemplateColumn::Currency,
            format!("{CURRENCY_LIST_SHEET_NAME}!$A${LIST_FIRST_ROW}:$A${last}"),
            Some("Choose a currency from the list."),
        ));
    }
    if !template.manufacturers.is_empty() {
        let last = LIST_FIRST_ROW + template.manufacturers.len() as u32 - 1;
        let letter = string_from_column_index(&MANUFACTURER_LIST_NAME_COLUMN);
        validations.add_data_validation_list(list(
            QuoteTemplateColumn::Manufacturer,
            format!("{MANUFACTURER_LIST_SHEET_NAME}!${letter}${LIST_FIRST_ROW}:${letter}${last}"),
            None,
        ));
    }
    let methods: Vec<&str> = DELIVERY_METHODS.iter().map(|(_, word)| *word).collect();
    validations.add_data_validation_list(list(
        QuoteTemplateColumn::DeliveryMethod,
        format!("\"{}\"", methods.join(",")),
        None,
    ));
    validations
}

/// A dropdown of `values` on the column's cells. With a `refusal`, Excel refuses a value that
/// isn't one of them and says why; without one, it takes any value with no message.
fn list(column: QuoteTemplateColumn, values: String, refusal: Option<&str>) -> DataValidation {
    let letter = string_from_column_index(&column.number());
    let mut validation = DataValidation::default();
    validation
        .set_type(DataValidationValues::List)
        .set_allow_blank(true)
        .set_show_error_message(refusal.is_some())
        .set_formula1(values);
    if let Some(refusal) = refusal {
        validation
            .set_error_title(column.heading())
            .set_error_message(refusal);
    }
    validation
        .get_sequence_of_references_mut()
        .set_sqref(format!("{letter}{FIRST_LINE_ROW}:{letter}{LAST_EXCEL_ROW}"));
    validation
}

fn write_manufacturer_list(sheet: &mut Worksheet, template: &QuoteTemplate) {
    set_page_margins(sheet);
    mark_draft_header(sheet, template.is_draft);
    for (index, (heading, width)) in MANUFACTURER_LIST_HEADINGS.iter().enumerate() {
        let column = index as u32 + 1;
        write_list_heading(sheet, column, heading);
        sheet
            .get_column_dimension_mut(&string_from_column_index(&column))
            .set_width(*width);
    }
    for (index, manufacturer) in template.manufacturers.iter().enumerate() {
        let row = LIST_FIRST_ROW + index as u32;
        for (column, value) in [
            (1, &manufacturer.id),
            (2, &manufacturer.code),
            (MANUFACTURER_LIST_NAME_COLUMN, &manufacturer.name),
        ] {
            sheet.get_cell_mut((column, row)).set_value_string(value);
        }
    }
}

fn write_currency_list(sheet: &mut Worksheet, template: &QuoteTemplate) {
    set_page_margins(sheet);
    mark_draft_header(sheet, template.is_draft);
    write_list_heading(sheet, 1, CURRENCY_LIST_HEADING);
    for (index, code) in template.currencies.iter().enumerate() {
        sheet
            .get_cell_mut((1, LIST_FIRST_ROW + index as u32))
            .set_value_string(code);
    }
}

fn write_list_heading(sheet: &mut Worksheet, column: u32, heading: &str) {
    sheet.get_cell_mut((column, 1)).set_value_string(heading);
    sheet
        .get_style_mut((column, 1))
        .get_font_mut()
        .set_bold(true);
}

/// While the tender is in Planning, the quote sheet's first row is the DRAFT banner and every
/// printed page's header says DRAFT. umya-spreadsheet can't write a header picture, which is how
/// Excel puts a watermark behind a sheet, so the banner and the header mark it instead.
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
    mark_draft_header(sheet, is_draft);
}

/// The list sheets' first rows are their headings, as the MVP template has them, so only their
/// printed page headers say DRAFT.
fn mark_draft_header(sheet: &mut Worksheet, is_draft: bool) {
    if !is_draft {
        return;
    }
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
