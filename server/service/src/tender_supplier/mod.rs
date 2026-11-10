//! A tender's suppliers: who is invited to quote (spec/procurement/sourcing).

pub trait TenderSupplierServiceTrait: Sync + Send {}

pub struct TenderSupplierService;
impl TenderSupplierServiceTrait for TenderSupplierService {}
