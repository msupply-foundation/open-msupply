//! A tender's exchange rates: what each quote currency is worth in the store's currency
//! (spec/procurement/evaluation).

pub trait TenderExchangeRateServiceTrait: Sync + Send {}

pub struct TenderExchangeRateService;
impl TenderExchangeRateServiceTrait for TenderExchangeRateService {}
