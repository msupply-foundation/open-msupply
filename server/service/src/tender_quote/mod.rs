//! A tender's quotes: the suppliers' answers to each line (spec/procurement/sourcing,
//! spec/procurement/evaluation).

pub trait TenderQuoteServiceTrait: Sync + Send {}

pub struct TenderQuoteService;
impl TenderQuoteServiceTrait for TenderQuoteService {}
