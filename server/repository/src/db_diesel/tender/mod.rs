//! Procurement tenders. None of these tables sync: tenders are run only on the central server.
pub mod tender;
pub mod tender_contract_row;
pub mod tender_document;
pub mod tender_document_row;
pub mod tender_document_version_row;
pub mod tender_exchange_rate;
pub mod tender_exchange_rate_row;
pub mod tender_line;
pub mod tender_line_row;
pub mod tender_quote;
pub mod tender_quote_row;
pub mod tender_row;
pub mod tender_supplier;
pub mod tender_supplier_row;

pub use tender::*;
pub use tender_contract_row::*;
pub use tender_document::*;
pub use tender_document_row::*;
pub use tender_document_version_row::*;
pub use tender_exchange_rate::*;
pub use tender_exchange_rate_row::*;
pub use tender_line::*;
pub use tender_line_row::*;
pub use tender_quote::*;
pub use tender_quote_row::*;
pub use tender_row::*;
pub use tender_supplier::*;
pub use tender_supplier_row::*;

/// How many ids one tender statement names at most. SQLite binds each id of an `IN (…)` list as
/// its own parameter, and a long tender's lines run to thousands of ids, so a longer list is sent
/// a batch at a time: well within SQLite's limit on a statement's parameters (32,766 since 3.32),
/// and few enough statements that the batching costs nothing noticeable.
pub const TENDER_IDS_PER_STATEMENT: usize = 500;

#[cfg(test)]
mod tests;
