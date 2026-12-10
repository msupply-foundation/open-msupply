use crate::preference::{PrefKey, Preference, PreferenceType, PreferenceValueType};

/// Whether the internal order line editor shows the line's forecast: the forecast panel
/// (method, monthly demand, target stock) and its calculation. Display only; every line
/// still captures a forecast and its suggestion still comes from it. On unless set.
pub struct ShowForecastingInInternalOrders;

impl Preference for ShowForecastingInInternalOrders {
    type Value = bool;

    fn key(&self) -> PrefKey {
        PrefKey::ShowForecastingInInternalOrders
    }

    fn preference_type(&self) -> PreferenceType {
        PreferenceType::Store
    }

    fn value_type(&self) -> PreferenceValueType {
        PreferenceValueType::Boolean
    }

    fn default_value(&self) -> Self::Value {
        true
    }
}
