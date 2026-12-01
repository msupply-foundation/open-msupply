//! Checks each filled-in row of a returned quote template against the tender's lines and a
//! quote's details (spec/procurement/sourcing/rules.md, "Loading quotes" and "A quote's
//! details").

use std::collections::HashMap;

use repository::CurrencyRow;
use serde::{Serialize, Serializer};
use strum::IntoEnumIterator;

use super::read::QuoteSheet;
use crate::tender_quote::{
    details::{self, Manufacturers},
    quote_template::layout::{FIRST_LINE_ROW, QuoteTemplateColumn},
};

/// A tender line a row can quote for, as a row names it.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct LineForQuotes {
    pub id: String,
    pub line_number: i64,
    pub item_code: String,
    pub item_name: String,
}

/// A row that loads as a quote: what the supplier offers for the tender line.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuoteFromFile {
    /// The row's number in the file, from 1.
    pub row_number: u32,
    pub tender_line_id: String,
    pub line_number: i64,
    pub item_code: String,
    pub item_name: String,
    pub supplier_reference: Option<String>,
    pub offered_number_of_packs: f64,
    pub offered_pack_size: f64,
    pub price_per_pack: f64,
    pub currency_id: String,
    pub currency_code: String,
    pub shelf_life: String,
    /// As the supplier wrote it.
    pub manufacturer: String,
    /// The manufacturer of that name in open mSupply, when there is exactly one.
    pub manufacturer_id: Option<String>,
    pub delivery_time: String,
    /// `SEA`, `AIR` or `ROAD`, or any other method as the supplier wrote it.
    pub delivery_method: String,
    pub supplier_comment: Option<String>,
}

/// A filled-in row that can't be loaded, with each reason.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RefusedQuoteRow {
    /// The row's number in the file, from 1.
    pub row_number: u32,
    /// The tender line's number, when the row names one of the tender's lines; otherwise the
    /// number in the row's Line# column, if it holds one.
    pub line_number: Option<i64>,
    pub problems: Vec<QuoteRowProblem>,
}

/// Why a row can't be loaded. Each detail problem names the template column.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "SCREAMING_SNAKE_CASE")]
pub enum QuoteRowProblem {
    /// The row's line identifier isn't one of the tender's lines; or, with no identifier, its
    /// line number isn't, or is blank.
    UnknownLine { value: Option<String> },
    /// The row's line identifier and line number are for different tender lines.
    LineMismatch {
        line_id: String,
        line_number: String,
    },
    /// A required detail is blank.
    Missing {
        #[serde(serialize_with = "column_name")]
        column: QuoteTemplateColumn,
    },
    NotANumber {
        #[serde(serialize_with = "column_name")]
        column: QuoteTemplateColumn,
        value: String,
    },
    /// The offered number of packs, pack size or price per pack must be more than 0.
    NotMoreThanZero {
        #[serde(serialize_with = "column_name")]
        column: QuoteTemplateColumn,
    },
    /// Not one of open mSupply's currencies.
    UnknownCurrency { value: String },
}

/// What a row is checked against: the tender's lines, open mSupply's currencies by code and its
/// manufacturers.
pub(crate) struct RowChecks<'a> {
    pub lines: &'a HashMap<String, LineForQuotes>,
    pub currencies: &'a HashMap<String, CurrencyRow>,
    pub manufacturers: &'a Manufacturers,
}

/// Each filled-in row of the sheet, as a quote or refused. A row with none of the supplier's
/// columns filled in is the supplier not quoting for the line, so it is left out, wherever it
/// is: a blank row the supplier left between their quotes is left out the same way.
pub(crate) fn check_rows(
    sheet: &QuoteSheet,
    checks: &RowChecks,
) -> (Vec<QuoteFromFile>, Vec<RefusedQuoteRow>) {
    let by_number: HashMap<i64, &LineForQuotes> = checks
        .lines
        .values()
        .map(|line| (line.line_number, line))
        .collect();
    let mut quotes = Vec::new();
    let mut refused = Vec::new();
    for row in FIRST_LINE_ROW..=sheet.last_row {
        let filled = QuoteTemplateColumn::iter()
            .filter(|column| column.is_supplier_column())
            .any(|column| sheet.value((column.number(), row)).is_some());
        if !filled {
            continue;
        }
        match check_row(sheet, row, checks, &by_number) {
            Ok(quote) => quotes.push(quote),
            Err(rejection) => refused.push(rejection),
        }
    }
    (quotes, refused)
}

/// A whole number written in the row's Line# column.
fn whole_number(value: &str) -> Option<i64> {
    parse_number(value)
        .filter(|number| number.fract() == 0.0)
        .map(|number| number as i64)
}

/// The tender line a row is for: the one its line identifier names, or, with no identifier, the
/// one its line number names. A row with both is refused when they are for different lines.
fn row_line<'a>(
    line_id: Option<&str>,
    line_number: Option<&str>,
    lines: &'a HashMap<String, LineForQuotes>,
    by_number: &HashMap<i64, &'a LineForQuotes>,
) -> Result<&'a LineForQuotes, QuoteRowProblem> {
    let Some(line_id) = line_id else {
        return line_number
            .and_then(whole_number)
            .and_then(|number| by_number.get(&number).copied())
            .ok_or_else(|| QuoteRowProblem::UnknownLine {
                value: line_number.map(str::to_string),
            });
    };
    let line = lines
        .get(line_id)
        .ok_or_else(|| QuoteRowProblem::UnknownLine {
            value: Some(line_id.to_string()),
        })?;
    match line_number {
        Some(number) if whole_number(number) != Some(line.line_number) => {
            Err(QuoteRowProblem::LineMismatch {
                line_id: line_id.to_string(),
                line_number: number.to_string(),
            })
        }
        _ => Ok(line),
    }
}

fn check_row(
    sheet: &QuoteSheet,
    row: u32,
    checks: &RowChecks,
    by_number: &HashMap<i64, &LineForQuotes>,
) -> Result<QuoteFromFile, RefusedQuoteRow> {
    use QuoteTemplateColumn::*;
    let text = |column: QuoteTemplateColumn| sheet.value((column.number(), row));
    let mut problems = Vec::new();

    let line = match row_line(text(LineId), text(LineNumber), checks.lines, by_number) {
        Ok(line) => Some(line),
        Err(problem) => {
            problems.push(problem);
            None
        }
    };

    let mut required = |column: QuoteTemplateColumn| {
        let value = text(column);
        if value.is_none() {
            problems.push(QuoteRowProblem::Missing { column });
        }
        value
    };
    let packs = required(OfferedNumberOfPacks);
    let pack_size = required(OfferedPackSize);
    let price = required(PricePerPack);
    let currency = required(Currency);
    let shelf_life = required(ShelfLife);
    let delivery_time = required(DeliveryTime);
    let manufacturer = required(Manufacturer);
    let delivery_method = required(DeliveryMethod);

    let packs = packs.and_then(|value| more_than_zero(OfferedNumberOfPacks, value, &mut problems));
    let pack_size =
        pack_size.and_then(|value| more_than_zero(OfferedPackSize, value, &mut problems));
    let price = price.and_then(|value| more_than_zero(PricePerPack, value, &mut problems));
    let currency = currency.and_then(|value| {
        let found = checks.currencies.get(&value.to_uppercase());
        if found.is_none() {
            problems.push(QuoteRowProblem::UnknownCurrency {
                value: value.to_string(),
            });
        }
        found
    });

    match (
        line,
        packs,
        pack_size,
        price,
        currency,
        shelf_life,
        delivery_time,
        manufacturer,
        delivery_method,
    ) {
        (
            Some(line),
            Some(packs),
            Some(pack_size),
            Some(price),
            Some(currency),
            Some(shelf_life),
            Some(delivery_time),
            Some(manufacturer),
            Some(method),
        ) if problems.is_empty() => Ok(QuoteFromFile {
            row_number: row,
            tender_line_id: line.id.clone(),
            line_number: line.line_number,
            item_code: line.item_code.clone(),
            item_name: line.item_name.clone(),
            supplier_reference: text(SupplierReference).map(str::to_string),
            offered_number_of_packs: packs,
            offered_pack_size: pack_size,
            price_per_pack: price,
            currency_id: currency.id.clone(),
            currency_code: currency.code.clone(),
            shelf_life: shelf_life.to_string(),
            manufacturer: manufacturer.to_string(),
            manufacturer_id: checks.manufacturers.link(manufacturer),
            delivery_time: delivery_time.to_string(),
            delivery_method: details::delivery_method(method),
            supplier_comment: text(SupplierComment).map(str::to_string),
        }),
        _ => Err(RefusedQuoteRow {
            row_number: row,
            line_number: line
                .map(|line| line.line_number)
                .or_else(|| text(LineNumber).and_then(whole_number)),
            problems,
        }),
    }
}

fn number(
    column: QuoteTemplateColumn,
    value: &str,
    problems: &mut Vec<QuoteRowProblem>,
) -> Option<f64> {
    let number = parse_number(value);
    if number.is_none() {
        problems.push(QuoteRowProblem::NotANumber {
            column,
            value: value.to_string(),
        });
    }
    number
}

/// A number written as text, as a CSV saved from the template or a text cell holds it. One
/// currency sign before or after it is left out, and so are commas that can only be thousands
/// separators. A comma that could be a decimal comma makes the text not a number, so it is
/// never read as a different number: `4,50` is refused rather than read as 450, and so is
/// `1,000`, which is 1 where the comma is the decimal mark. `1,000.50` and `1,000,000` read
/// as 1000.5 and 1000000.
pub(crate) fn parse_number(value: &str) -> Option<f64> {
    let value = value.trim();
    let value = value
        .strip_prefix(is_currency_sign)
        .or_else(|| value.strip_suffix(is_currency_sign))
        .unwrap_or(value)
        .trim();
    let number = if value.contains(',') {
        without_thousands_separators(value)?
    } else {
        value.to_string()
    };
    number
        .parse::<f64>()
        .ok()
        .filter(|number| number.is_finite())
}

/// The number without its commas, when each comma separates thousands in the whole part and
/// the text can't be read with a decimal comma: it has a decimal point, or more than one comma.
fn without_thousands_separators(value: &str) -> Option<String> {
    let (whole, fraction) = match value.split_once('.') {
        Some((whole, fraction)) => (whole, Some(fraction)),
        None => (value, None),
    };
    let digits = |text: &str| text.chars().all(|character| character.is_ascii_digit());
    let groups: Vec<&str> = whole
        .strip_prefix(['-', '+'])
        .unwrap_or(whole)
        .split(',')
        .collect();
    let grouped = (1..=3).contains(&groups[0].len())
        && digits(groups[0])
        && groups[1..]
            .iter()
            .all(|group| group.len() == 3 && digits(group));
    let fraction_is_digits = fraction.is_none_or(digits);
    let unambiguous = fraction.is_some() || groups.len() > 2;
    (grouped && fraction_is_digits && unambiguous).then(|| value.replace(',', ""))
}

fn is_currency_sign(character: char) -> bool {
    matches!(
        character,
        '$' | '\u{a2}'..='\u{a5}' // ¢ £ ¤ ¥
            | '\u{20a0}'..='\u{20c0}' // € ₹ ₦ ₱ and the other currency symbols
            | '\u{e3f}' // ฿
            | '\u{17db}' // ៛
            | '\u{fdfc}' // ﷼
            | '\u{fe69}' // ﹩
            | '\u{ff04}' // ＄
            | '\u{ffe0}' | '\u{ffe1}' | '\u{ffe5}' | '\u{ffe6}' // ￠ ￡ ￥ ￦
    )
}

fn more_than_zero(
    column: QuoteTemplateColumn,
    value: &str,
    problems: &mut Vec<QuoteRowProblem>,
) -> Option<f64> {
    let number = number(column, value, problems)?;
    if number <= 0.0 {
        problems.push(QuoteRowProblem::NotMoreThanZero { column });
        return None;
    }
    Some(number)
}

/// A template column by its name in the quote details, such as `PRICE_PER_PACK`.
fn column_name<S: Serializer>(
    column: &QuoteTemplateColumn,
    serializer: S,
) -> Result<S::Ok, S::Error> {
    serializer.serialize_str(column.key())
}
