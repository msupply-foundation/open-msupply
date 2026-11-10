use crate::preference::{PrefKey, Preference, PreferenceType, PreferenceValueType};
use repository::TenderMethod;

/// The tender methods whose quotes are evaluated price blind: a line's evaluation page opens
/// with prices hidden for a tender with one of these methods. It sets only how the page opens;
/// the server returns prices to anyone who can view the tender.
pub struct TenderPriceBlindMethods;

impl Preference for TenderPriceBlindMethods {
    type Value = Vec<TenderMethod>;

    fn key(&self) -> PrefKey {
        PrefKey::TenderPriceBlindMethods
    }

    fn preference_type(&self) -> PreferenceType {
        PreferenceType::Global
    }

    fn value_type(&self) -> PreferenceValueType {
        PreferenceValueType::MultiChoice
    }

    fn default_value(&self) -> Self::Value {
        vec![TenderMethod::Rfq, TenderMethod::Rft]
    }
}

#[cfg(test)]
mod tests {
    use repository::{mock::MockDataInserts, test_db::setup_all};

    use super::*;
    use crate::{
        preference::{UpsertPreferences, upsert_preferences},
        service_provider::ServiceProvider,
        sync::test_util_set_is_central_server,
    };

    #[actix_rt::test]
    async fn tender_price_blind_methods_default_to_both_methods() {
        let (_, _, connection_manager, _) = setup_all(
            "tender_price_blind_methods_default_to_both_methods",
            MockDataInserts::none(),
        )
        .await;
        let service_provider = ServiceProvider::new(connection_manager);
        let ctx = service_provider.basic_context().unwrap();
        test_util_set_is_central_server(true);

        assert_eq!(
            TenderPriceBlindMethods.load(&ctx.connection, None).unwrap(),
            vec![TenderMethod::Rfq, TenderMethod::Rft]
        );

        upsert_preferences(
            &ctx,
            UpsertPreferences {
                tender_price_blind_methods: Some(vec![TenderMethod::Rft]),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(
            TenderPriceBlindMethods.load(&ctx.connection, None).unwrap(),
            vec![TenderMethod::Rft]
        );

        // No method price blind is a choice of its own, not the default
        upsert_preferences(
            &ctx,
            UpsertPreferences {
                tender_price_blind_methods: Some(Vec::new()),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(
            TenderPriceBlindMethods.load(&ctx.connection, None).unwrap(),
            Vec::<TenderMethod>::new()
        );
    }
}
