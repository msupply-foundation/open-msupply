//! The price-blind preference (spec/procurement/evaluation/data.md, "Preferences").

use repository::{TenderMethod, mock::MockDataInserts, test_db::setup_all};

use crate::{
    preference::{Preference, TenderPriceBlindMethods},
    service_provider::ServiceProvider,
};

#[actix_rt::test]
async fn tender_price_blind_methods_list_rfq_and_rft_until_changed() {
    let (_, _, connection_manager, _) = setup_all(
        "tender_price_blind_methods_list_rfq_and_rft_until_changed",
        MockDataInserts::none(),
    )
    .await;
    let service_provider = ServiceProvider::new(connection_manager);
    let ctx = service_provider.basic_context().unwrap();

    // covers: OMS-REG-PRCM-EVL-03.3
    // No value has been set: every competitive method's evaluation starts price blind.
    let methods = TenderPriceBlindMethods.load(&ctx.connection, None).unwrap();
    assert_eq!(methods, vec![TenderMethod::Rfq, TenderMethod::Rft]);
}
