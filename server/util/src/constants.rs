use chrono::Duration;

/// Code for the special inventory adjustment name
pub const INVENTORY_ADJUSTMENT_NAME_CODE: &str = "invad";
/// Code for the special repack name
pub const REPACK_NAME_CODE: &str = "repack";
/// Code for the special build name
pub const BUILD_NAME_CODE: &str = "build";
/// Number of days in a month (used in AMC calculation)
pub const APPROX_NUMBER_OF_DAYS_IN_A_MONTH_IS_30: f64 = 30.0;
// TODO: Reinstate this with correct translations
// https://github.com/msupply-foundation/open-msupply/issues/6930
// pub const NUMBER_OF_DAYS_IN_A_MONTH: f64 = 365.25 / 12.0;
pub const AVG_NUMBER_OF_DAYS_IN_A_MONTH: f64 = 365.25 / 12.0;

/// For use when service item is not specified in service invoice line
pub const DEFAULT_SERVICE_ITEM_CODE: &str = "service";
/// System names to not be included in name query
pub const SYSTEM_NAME_CODES: &[&str] = &[
    INVENTORY_ADJUSTMENT_NAME_CODE,
    BUILD_NAME_CODE,
    REPACK_NAME_CODE,
];
/// Stock line issue expiry warning offset from now
pub fn stock_line_expiring_soon_offset() -> Duration {
    Duration::weeks(6)
}
/// Expected delivery date offset (for request requisition insert)
pub fn expected_delivery_date_offset() -> Duration {
    Duration::weeks(2)
}
/// Default AMC calculation lookback
pub const DEFAULT_AMC_LOOKBACK_MONTHS: f64 = 3.0;
// System user
pub const SYSTEM_USER_ID: &str = "omsupply_system";
// Plugin user
pub const PLUGIN_USER_ID: &str = "omsupply_plugin";
// Missing program
pub const MISSING_PROGRAM: &str = "missing_program";

/// The default document type for a patient
pub const PATIENT_TYPE: &str = "Patient";
/// The default context ID for a patient
pub const PATIENT_CONTEXT_ID: &str = "Patient";
// Default context for immunisation
pub const IMMUNISATION_CONTEXT_ID: &str = "Immunisation";

pub const FEEDBACK_EMAIL: &str = "feedback@msupply.foundation";
pub const SUPPORT_EMAIL: &str = "support@msupply.foundation";
