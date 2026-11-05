use chrono::{NaiveDate, NaiveDateTime};
use repository::TenderRow;
use serde::Serialize;

use crate::tender::common::enum_text;

/// The plan details as a "tender details changed" log entry holds them. The entry keeps only
/// the details that changed, each with its old and new value. Each key is the kebab-case name of
/// the detail's `label.*` translation key, so the log shows the detail's label.
#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
pub(super) struct TenderDetailsLog {
    sourcing_type: String,
    reference: Option<String>,
    description: Option<String>,
    method: Option<String>,
    incoterm: Option<String>,
    workflow: String,
    custom_fields: Option<serde_json::Value>,
    #[serde(rename = "advertisement-date")]
    planned_advertisement_datetime: Option<NaiveDateTime>,
    #[serde(rename = "response-deadline")]
    response_deadline_datetime: Option<NaiveDateTime>,
    term: Option<String>,
    contract_period_years: Option<i32>,
    contract_period_months: Option<i32>,
    contract_period_days: Option<i32>,
    contract_end_date: Option<NaiveDate>,
    notes: Option<String>,
}

impl From<&TenderRow> for TenderDetailsLog {
    fn from(tender: &TenderRow) -> Self {
        TenderDetailsLog {
            sourcing_type: tender.sourcing_type.as_ref().to_string(),
            reference: tender.reference.clone(),
            description: tender.description.clone(),
            method: enum_text(&tender.method),
            incoterm: enum_text(&tender.incoterm),
            workflow: tender.workflow.as_ref().to_string(),
            custom_fields: tender.custom_fields.clone(),
            planned_advertisement_datetime: tender.planned_advertisement_datetime,
            response_deadline_datetime: tender.response_deadline_datetime,
            term: enum_text(&tender.term),
            contract_period_years: tender.contract_period_years,
            contract_period_months: tender.contract_period_months,
            contract_period_days: tender.contract_period_days,
            contract_end_date: tender.contract_end_date,
            notes: tender.notes.clone(),
        }
    }
}
