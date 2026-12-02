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

#[cfg(test)]
mod tests;
