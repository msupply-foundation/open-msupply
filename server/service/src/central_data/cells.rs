use super::sheet::{Sheet, SheetRow, Value};
use chrono::NaiveDate;
use repository::trim_spaces;
use std::collections::HashMap;

#[derive(Debug, Clone, PartialEq)]
pub struct RowError {
    pub sheet: String,
    /// As Excel shows it. `None` on a sheet name, which has no row.
    pub row: Option<u32>,
    pub column: Option<String>,
    pub message: String,
}

/// Cells are read trimmed: keep a saved value whose cell differs only by its spaces.
pub fn keep_padded(cell: Option<String>, saved: Option<&str>) -> Option<String> {
    match saved {
        Some(saved) if trim_spaces(saved) == cell.as_deref().unwrap_or("") => {
            Some(saved.to_string())
        }
        _ => cell,
    }
}

/// As `keep_padded`, but a blank cell keeps the saved value too.
pub fn keep_or_saved(cell: Option<String>, saved: Option<&str>) -> Option<String> {
    keep_padded(cell, saved).or(saved.map(str::to_string))
}

/// A choice column's cell for `value`, as `Row::choice` reads it back.
pub fn choice_cell<T: PartialEq>(choices: &[(&'static str, T)], value: &T) -> Value {
    choices
        .iter()
        .find(|(_, choice)| choice == value)
        .map_or(Value::Empty, |(label, _)| Value::Text(label.to_string()))
}

/// `A`, `A and B`, `A, B and C`, for a message naming several records.
pub fn and_list(items: &[impl AsRef<str>]) -> String {
    let items: Vec<&str> = items.iter().map(AsRef::as_ref).collect();
    match items.as_slice() {
        [] => String::new(),
        [only] => only.to_string(),
        [rest @ .., last] => format!("{} and {last}", rest.join(", ")),
    }
}

/// `one of A, B, C`: the choices as a row error lists them.
pub fn one_of<T>(choices: &[(&str, T)]) -> String {
    let listed: Vec<&str> = choices.iter().map(|(choice, _)| *choice).collect();
    format!("one of {}", listed.join(", "))
}

/// The value, or its default with the error added to `errors`.
pub fn collect<T: Default>(errors: &mut Vec<RowError>, result: Result<T, RowError>) -> T {
    result.unwrap_or_else(|error| {
        errors.push(error);
        T::default()
    })
}

/// Builds a choice column's `one_of` text, only when an error needs it.
pub type Choices = fn() -> String;

pub struct Row<'a> {
    pub sheet: &'a str,
    pub number: u32,
    pub headers: &'a [String],
    pub cells: &'a [String],
    /// Record id → the earlier row of this sheet that changed it, for a message naming that row.
    pub changed_by: Option<&'a HashMap<String, u32>>,
}

impl<'a> Row<'a> {
    pub fn new(sheet: &'a Sheet, row: &'a SheetRow) -> Self {
        Row {
            sheet: &sheet.name,
            number: row.number,
            headers: &sheet.headers,
            cells: &row.cells,
            changed_by: None,
        }
    }

    /// The earlier row of this sheet that changed the record, if one did.
    pub fn changed_by(&self, record_id: &str) -> Option<u32> {
        self.changed_by?.get(record_id).copied()
    }

    /// `None` when the sheet has no such column. A blank cell is `Some("")`.
    pub fn cell(&self, column: &str) -> Option<&str> {
        let position = self.headers.iter().position(|header| header == column)?;
        Some(self.cells.get(position).map_or("", String::as_str))
    }

    pub fn has(&self, column: &str) -> bool {
        self.headers.iter().any(|header| header == column)
    }

    /// `id` when the row has one, else `key_column`.
    pub fn found_by<'c>(&self, key_column: &'c str) -> &'c str {
        if self.text("id").is_some() {
            "id"
        } else {
            key_column
        }
    }

    /// The column a reference was found by: `code_column` when the row fills it, else `id_column`.
    pub fn reference_column<'c>(&self, code_column: &'c str, id_column: &'c str) -> &'c str {
        if self.text(code_column).is_some() {
            code_column
        } else {
            id_column
        }
    }

    /// `None` when the column is missing or the cell is blank.
    pub fn text(&self, column: &str) -> Option<String> {
        self.cell(column)
            .filter(|cell| !cell.is_empty())
            .map(str::to_string)
    }

    /// An optional text column: a blank cell clears it, a missing column keeps `saved`.
    pub fn optional_text(&self, column: &str, saved: Option<&str>) -> Option<String> {
        if self.has(column) {
            keep_padded(self.text(column), saved)
        } else {
            saved.map(str::to_string)
        }
    }

    /// An optional column's value: a blank cell gives the default, a missing column keeps `saved`.
    pub fn optional<T: Default>(&self, column: &str, cell: Option<T>, saved: Option<T>) -> T {
        if self.has(column) {
            cell.unwrap_or_default()
        } else {
            saved.unwrap_or_default()
        }
    }

    pub fn bool(&self, column: &str) -> Result<Option<bool>, RowError> {
        match self.text(column) {
            None => Ok(None),
            Some(text) => parse_bool(&text).map(Some).ok_or_else(|| {
                self.error(column, format!("\"{text}\" must be TRUE, FALSE, 1 or 0"))
            }),
        }
    }

    pub fn int(&self, column: &str) -> Result<Option<i32>, RowError> {
        let Some(text) = self.text(column) else {
            return Ok(None);
        };
        // Excel numbers are floats: 3 can read as "3.0".
        match text.parse::<f64>() {
            Ok(number)
                if number.fract() == 0.0
                    && number >= i32::MIN as f64
                    && number <= i32::MAX as f64 =>
            {
                Ok(Some(number as i32))
            }
            _ => Err(self.error(column, format!("\"{text}\" must be a whole number"))),
        }
    }

    pub fn number(&self, column: &str) -> Result<Option<f64>, RowError> {
        let Some(text) = self.text(column) else {
            return Ok(None);
        };
        match text.parse::<f64>() {
            Ok(number) if number.is_finite() => Ok(Some(number)),
            _ => Err(self.error(column, format!("\"{text}\" must be a number"))),
        }
    }

    /// `YYYY-MM-DD`, as typed or as the reader writes a cell Excel holds as a date.
    pub fn date(&self, column: &str) -> Result<Option<NaiveDate>, RowError> {
        let Some(text) = self.text(column) else {
            return Ok(None);
        };
        NaiveDate::parse_from_str(&text, "%Y-%m-%d")
            .map(Some)
            .map_err(|_| self.error(column, format!("\"{text}\" must be a date, as YYYY-MM-DD")))
    }

    /// One of `choices`, written as listed and read in any letter case.
    pub fn choice<T: Clone>(
        &self,
        column: &str,
        choices: &[(&str, T)],
    ) -> Result<Option<T>, RowError> {
        let Some(text) = self.text(column) else {
            return Ok(None);
        };
        match choices
            .iter()
            .find(|(choice, _)| choice.eq_ignore_ascii_case(&text))
        {
            Some((_, value)) => Ok(Some(value.clone())),
            None => Err(self.error(column, format!("\"{text}\" must be {}", one_of(choices)))),
        }
    }

    /// Adds an error for each missing column that has none yet.
    pub fn require_for_new(
        &self,
        errors: &mut Vec<RowError>,
        record: &str,
        columns: &[(&str, bool)],
    ) {
        self.require_for_new_with_choices(errors, record, columns, &[]);
    }

    /// As `require_for_new`, and a missing column in `choices` lists its choices, as its `one_of`
    /// call words them. Only called for a missing column, so a row with the cell builds nothing.
    pub fn require_for_new_with_choices(
        &self,
        errors: &mut Vec<RowError>,
        record: &str,
        columns: &[(&str, bool)],
        choices: &[(&str, Choices)],
    ) {
        debug_assert!(
            choices
                .iter()
                .all(|(choice, _)| columns.iter().any(|(column, _)| column == choice)),
            "every choice column is one of the required columns"
        );
        for (column, missing) in columns {
            if !*missing || errors.iter().any(|e| e.column.as_deref() == Some(column)) {
                continue;
            }
            let mut message = format!("{column} is required for a new {record}");
            if let Some((_, one_of)) = choices.iter().find(|(choice, _)| choice == column) {
                message.push_str(&format!(" and must be {}", one_of()));
            }
            errors.push(self.error(column, message));
        }
    }

    pub fn error(&self, column: &str, message: impl Into<String>) -> RowError {
        RowError {
            sheet: self.sheet.to_string(),
            row: Some(self.number),
            column: Some(column.to_string()),
            message: message.into(),
        }
    }

    /// _not found_ on `column`, quoting its cell.
    pub fn not_found(&self, column: &str) -> RowError {
        let value = self.text(column).unwrap_or_default();
        self.error(column, super::lookup::not_found(column, &value))
    }
}

/// `TRUE` or `FALSE` in any letter case, or `1` or `0`.
pub fn parse_bool(text: &str) -> Option<bool> {
    match text {
        "1" => Some(true),
        "0" => Some(false),
        _ if text.eq_ignore_ascii_case("true") => Some(true),
        _ if text.eq_ignore_ascii_case("false") => Some(false),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn with_row(cells: &[&str], test: impl FnOnce(Row)) {
        let headers: Vec<String> = ["text", "flag", "number"].map(String::from).to_vec();
        let cells: Vec<String> = cells.iter().map(|cell| cell.to_string()).collect();
        test(Row {
            sheet: "table",
            number: 7,
            headers: &headers,
            cells: &cells,
            changed_by: None,
        });
    }

    #[test]
    fn missing_column_and_blank_cell_differ() {
        with_row(&["", "TRUE"], |row| {
            assert_eq!(row.cell("text"), Some(""));
            assert_eq!(row.text("text"), None);
            // A row shorter than the header reads as blank cells.
            assert_eq!(row.cell("number"), Some(""));
            assert_eq!(row.cell("missing"), None);
            assert!(!row.has("missing"));
        });
    }

    #[test]
    fn found_by_is_id_when_the_row_has_one() {
        let headers: Vec<String> = ["id", "code"].map(String::from).to_vec();
        let found_by = |cells: [&str; 2]| {
            let cells: Vec<String> = cells.map(String::from).to_vec();
            let row = Row {
                sheet: "table",
                number: 2,
                headers: &headers,
                cells: &cells,
                changed_by: None,
            };
            row.found_by("code").to_string()
        };
        assert_eq!(found_by(["a1", "A"]), "id");
        assert_eq!(found_by(["", "A"]), "code");
    }

    // covers: OMS-REG-CDIO-01.27

    #[test]
    fn bool_accepts_true_and_false_in_any_case_or_1_and_0() {
        for (cell, expected) in [
            ("TRUE", Some(true)),
            ("false", Some(false)),
            ("1", Some(true)),
            ("0", Some(false)),
            ("", None),
        ] {
            with_row(&["", cell], |row| {
                assert_eq!(row.bool("flag"), Ok(expected))
            });
        }
        for typo in ["yes", "2", "-1"] {
            with_row(&["", typo], |row| {
                let error = row.bool("flag").unwrap_err();
                assert_eq!(
                    (error.row, error.column.as_deref()),
                    (Some(7), Some("flag"))
                );
                assert_eq!(
                    error.message,
                    format!("\"{typo}\" must be TRUE, FALSE, 1 or 0")
                );
            });
        }
    }

    // covers: OMS-REG-CDIO-01.239

    #[test]
    fn date_accepts_only_yyyy_mm_dd() {
        let day = |y, m, d| NaiveDate::from_ymd_opt(y, m, d);
        for (cell, expected) in [("2026-01-31", day(2026, 1, 31)), ("", None)] {
            with_row(&[cell], |row| assert_eq!(row.date("text"), Ok(expected)));
        }
        // Whole numbers too, so a year or a date typed without dashes isn't taken for a serial.
        for typo in [
            "31/01/2026",
            "2026-02-30",
            "46053",
            "2026",
            "20260131",
            "soon",
        ] {
            with_row(&[typo], |row| {
                assert_eq!(
                    row.date("text").unwrap_err().message,
                    format!("\"{typo}\" must be a date, as YYYY-MM-DD")
                );
            });
        }
    }

    // covers: OMS-REG-CDIO-01.28

    #[test]
    fn int_accepts_excel_floats_of_whole_numbers() {
        for (cell, expected) in [
            ("3", Some(3)),
            ("3.0", Some(3)),
            ("-2", Some(-2)),
            ("", None),
        ] {
            with_row(&["", "", cell], |row| {
                assert_eq!(row.int("number"), Ok(expected))
            });
        }
        for cell in ["3.5", "abc", "1e12"] {
            with_row(&["", "", cell], |row| {
                assert!(row.int("number").is_err(), "{cell}")
            });
        }
    }

    // covers: OMS-REG-CDIO-01.37

    #[test]
    fn and_list_joins_names_as_a_sentence() {
        assert_eq!(and_list(&[] as &[&str]), "");
        assert_eq!(and_list(&["MS"]), "MS");
        assert_eq!(and_list(&["MS".to_string(), "CL".to_string()]), "MS and CL");
        assert_eq!(and_list(&["A", "B", "C"]), "A, B and C");
    }

    #[test]
    fn choice_accepts_any_letter_case_and_lists_the_choices() {
        let choices = [("STOCK", 1), ("NON_STOCK", 2)];
        for (cell, expected) in [("non_stock", Some(2)), ("STOCK", Some(1)), ("", None)] {
            with_row(&[cell], |row| {
                assert_eq!(row.choice("text", &choices), Ok(expected))
            });
        }
        with_row(&["drug"], |row| {
            let error = row.choice("text", &choices).unwrap_err();
            assert_eq!(error.message, "\"drug\" must be one of STOCK, NON_STOCK");
        });
    }

    // covers: OMS-REG-CDIO-01.76

    #[test]
    fn number_accepts_decimals_and_refuses_text() {
        for (cell, expected) in [("-18.5", Some(-18.5)), ("4", Some(4.0)), ("", None)] {
            with_row(&["", "", cell], |row| {
                assert_eq!(row.number("number"), Ok(expected))
            });
        }
        for cell in ["abc", "inf", "NaN"] {
            with_row(&["", "", cell], |row| {
                let error = row.number("number").unwrap_err();
                assert_eq!(error.message, format!("\"{cell}\" must be a number"));
            });
        }
    }
}
