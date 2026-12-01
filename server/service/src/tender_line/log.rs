//! What a tender line's log entries hold (spec/procurement/items/data.md, `activity_log`). Each
//! key is the kebab-case name of a `label.*` translation key, so the Log tab shows the value's
//! label.

use repository::TenderLineRow;
use serde::Serialize;

use super::common::ShownItemDetails;

/// The keys every entry about one line holds in its new values, so the entry names its line.
pub(crate) const LINE_IDENTITY_KEYS: &[&str] = &["line-number", "item-code", "item-name"];

/// The line's number, item code and item name.
#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) struct TenderLineIdentityLog {
    line_number: i64,
    item_code: String,
    item_name: String,
}

impl TenderLineIdentityLog {
    pub(crate) fn new(line: &TenderLineRow, item: &ShownItemDetails) -> Self {
        TenderLineIdentityLog {
            line_number: line.line_number,
            item_code: item.item_code.clone(),
            item_name: item.item_name.clone(),
        }
    }
}

/// Every value of the line a user enters, with the line's identity.
#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) struct TenderLineLog {
    line_number: i64,
    item_code: String,
    item_name: String,
    pack_size: Option<f64>,
    number_of_packs: Option<i32>,
    total_quantity: Option<f64>,
    supply_conditions: Option<String>,
    internal_comment: Option<String>,
    estimated_price_per_unit: Option<f64>,
}

impl TenderLineLog {
    pub(crate) fn new(line: &TenderLineRow, item: &ShownItemDetails) -> Self {
        TenderLineLog {
            line_number: line.line_number,
            item_code: item.item_code.clone(),
            item_name: item.item_name.clone(),
            pack_size: line.pack_size,
            number_of_packs: line.number_of_packs,
            total_quantity: line.total_quantity,
            supply_conditions: line.supply_conditions.clone(),
            internal_comment: line.internal_comment.clone(),
            estimated_price_per_unit: line.estimated_price_per_unit,
        }
    }
}

/// The lines imported from one file, or added from one master list: the entry names one or
/// the other, under its own key.
#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) struct TenderLinesImportedLog {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) file_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) master_list: Option<String>,
    pub(crate) number_of_lines: usize,
}

/// A moved line's item code and its number, before or after the move.
#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) struct MovedLineLog {
    pub(crate) item_code: String,
    pub(crate) line_number: i64,
}

/// The moved lines, each with its number before the move in the old values and after it in
/// the new.
#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) struct TenderLinesMovedLog {
    pub(crate) lines: Vec<MovedLineLog>,
}

pub(crate) fn to_json(value: &impl Serialize) -> Option<String> {
    Some(serde_json::to_string(value).unwrap_or_default())
}
