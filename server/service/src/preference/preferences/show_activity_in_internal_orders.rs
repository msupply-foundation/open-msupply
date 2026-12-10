use crate::preference::{PrefKey, Preference, PreferenceType, PreferenceValueType};

/// Whether an internal order's lines offer an Activity: the line editor's picker and the
/// line table's column. Display only; a line keeps any activity it already carries. On
/// unless set.
pub struct ShowActivityInInternalOrders;

impl Preference for ShowActivityInInternalOrders {
    type Value = bool;

    fn key(&self) -> PrefKey {
        PrefKey::ShowActivityInInternalOrders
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
