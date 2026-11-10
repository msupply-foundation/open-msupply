//! A tender's evaluation: each quote's outcome, the lines' ranks and preferred quotes
//! (spec/procurement/evaluation).

pub mod rerank;

pub use rerank::rerank_after_rate_change;

pub trait TenderEvaluationServiceTrait: Sync + Send {}

pub struct TenderEvaluationService;
impl TenderEvaluationServiceTrait for TenderEvaluationService {}
