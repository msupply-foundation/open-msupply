//! The documents a tender is sourced with (spec/procurement/sourcing): an invited supplier's
//! documents and its quotes' photos and attachments. Files are uploaded through the server's
//! `/tender_documents/{store}/{tender}/{purpose}?ownerId=` route and removed with
//! `removeTenderDocumentVersion`.

use async_graphql::*;

pub mod query;

#[cfg(test)]
mod tests;

use query::{TenderSupplierDocumentsResponse, get_tender_supplier_documents};

#[derive(Default, Clone)]
pub struct TenderSourceDocumentQueries;

#[Object]
impl TenderSourceDocumentQueries {
    /// The invited supplier's documents and its quotes' photos and attachments, with at least
    /// one version that hasn't been removed, in the order they were first uploaded. Needs the
    /// "view suppliers' quotes" permission
    pub async fn tender_supplier_documents(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        tender_id: String,
        tender_supplier_id: String,
    ) -> Result<TenderSupplierDocumentsResponse> {
        get_tender_supplier_documents(ctx, &store_id, &tender_id, &tender_supplier_id)
    }
}

// A part with no operations is `EmptyMutation`, async-graphql's object with no fields: an
// `#[Object]` must have at least one field, and the part adds nothing to the schema. Uploading
// is the server's route and removing a version is the core's `removeTenderDocumentVersion`.
pub type TenderSourceDocumentMutations = async_graphql::EmptyMutation;
