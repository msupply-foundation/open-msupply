//! Procurement tenders (spec/procurement): the tenders list, a tender, its plan details,
//! documents and status moves. Document files are uploaded through the server's
//! `/tender_documents` route and downloaded through `/sync_files/tender_document/...`.

use async_graphql::*;
use graphql_core::pagination::PaginationInput;

pub mod errors;
pub mod evaluation;
pub mod exchange_rates;
pub mod hsh;
pub mod lines;
pub mod mutations;
pub mod queries;
pub mod quotes;
pub mod source_documents;
pub mod status;
pub mod suppliers;
pub mod types;

#[cfg(test)]
mod tests;

use mutations::{
    MutationWithId,
    delete::{DeleteResponse, delete_tenders},
    duplicate::{DuplicateResponse, duplicate_tenders},
    finalise::{FinaliseInput, FinaliseResponse, finalise_tender},
    insert::{InsertInput, InsertResponse, insert_tender},
    remove_document_version::{
        RemoveDocumentVersionInput, RemoveDocumentVersionResponse, remove_tender_document_version,
    },
    update::{UpdateInput, UpdateResponse, update_tender},
};
use queries::*;

/// A tender's queries: the core's and each stage's, each stage's in its own folder.
#[derive(MergedObject, Default, Clone)]
pub struct TenderQueries(
    pub TenderCoreQueries,
    pub lines::TenderLineQueries,
    pub status::TenderStatusQueries,
    pub suppliers::TenderSupplierQueries,
    pub source_documents::TenderSourceDocumentQueries,
    pub exchange_rates::TenderExchangeRateQueries,
    pub evaluation::TenderEvaluationQueries,
    pub quotes::TenderQuoteQueries,
);

/// A tender's mutations: the core's and each stage's, each stage's in its own folder.
#[derive(MergedObject, Default, Clone)]
pub struct TenderMutations(
    pub TenderCoreMutations,
    pub lines::TenderLineMutations,
    pub status::TenderStatusMutations,
    pub suppliers::TenderSupplierMutations,
    pub source_documents::TenderSourceDocumentMutations,
    pub exchange_rates::TenderExchangeRateMutations,
    pub evaluation::TenderEvaluationMutations,
    pub quotes::TenderQuoteMutations,
    pub hsh::tender::TenderHshMutations,
);

#[derive(Default, Clone)]
pub struct TenderCoreQueries;

#[Object]
impl TenderCoreQueries {
    /// The store's tenders
    pub async fn tenders(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        page: Option<PaginationInput>,
        filter: Option<TenderFilterInput>,
        sort: Option<Vec<TenderSortInput>>,
        #[graphql(desc = "Timezone offset, in hours, today is counted in for attention")]
        timezone_offset: Option<i32>,
    ) -> Result<TendersResponse> {
        get_tenders(ctx, &store_id, page, filter, sort, timezone_offset)
    }

    pub async fn tender(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        id: String,
        #[graphql(desc = "Timezone offset, in hours, today is counted in for attention")]
        timezone_offset: Option<i32>,
    ) -> Result<TenderResponse> {
        get_tender(ctx, &store_id, &id, timezone_offset)
    }

    /// Each tender line's price per unit from what the store has paid before, for the
    /// Estimated Costs report
    pub async fn tender_estimated_costs(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: TenderEstimatedCostsInput,
    ) -> Result<TenderEstimatedCostsResponse> {
        get_tender_estimated_costs(ctx, &store_id, input)
    }
}

#[derive(Default, Clone)]
pub struct TenderCoreMutations;

#[Object]
impl TenderCoreMutations {
    pub async fn insert_tender(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: InsertInput,
    ) -> Result<InsertResponse> {
        insert_tender(ctx, &store_id, input)
    }

    /// Changes the plan details
    pub async fn update_tender(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: UpdateInput,
    ) -> Result<UpdateResponse> {
        update_tender(ctx, &store_id, input)
    }

    /// One result per id
    pub async fn delete_tenders(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        ids: Vec<String>,
    ) -> Result<Vec<MutationWithId<DeleteResponse>>> {
        delete_tenders(ctx, &store_id, ids)
    }

    /// One copy per id
    pub async fn duplicate_tenders(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        ids: Vec<String>,
    ) -> Result<Vec<MutationWithId<DuplicateResponse>>> {
        duplicate_tenders(ctx, &store_id, ids)
    }

    pub async fn finalise_tender(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: FinaliseInput,
    ) -> Result<FinaliseResponse> {
        finalise_tender(ctx, &store_id, input)
    }

    pub async fn remove_tender_document_version(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: RemoveDocumentVersionInput,
    ) -> Result<RemoveDocumentVersionResponse> {
        remove_tender_document_version(ctx, &store_id, input)
    }
}
