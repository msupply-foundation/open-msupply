use crate::preference::{PrefKey, Preference, PreferenceType, PreferenceValueType};

/// Whether the user who created a tender may confirm it in this store. Off, someone else
/// has to confirm it, even when the creator has the "confirm tenders" permission. On unless
/// set.
pub struct CanConfirmOwnTender;

impl Preference for CanConfirmOwnTender {
    type Value = bool;

    fn key(&self) -> PrefKey {
        PrefKey::CanConfirmOwnTender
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
