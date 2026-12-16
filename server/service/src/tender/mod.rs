//! Procurement tenders (spec/procurement). Tenders are run only on the central server and
//! never sync.

use chrono::{FixedOffset, NaiveDate};
use repository::{PaginationOption, RepositoryError, Tender, TenderRow, TenderSort};

use crate::{InputWithResult, ListError, ListResult, service_provider::ServiceContext};

pub mod attention;
pub mod common;
pub mod confirm;
pub mod confirm_gaps;
pub mod delete;
pub mod duplicate;
pub mod estimated_costs;
pub mod finalise;
pub mod insert;
pub mod mark_as_sent;
pub(crate) mod purchases;
pub mod query;
pub mod return_to_planning;
pub mod update;

#[cfg(test)]
mod test_constraints;
#[cfg(test)]
mod test_permissions;
#[cfg(test)]
pub(crate) mod test_util;

pub use attention::{TenderAttention, tender_attention, tender_term_end_date, today_in_time_zone};
pub use common::{
    HIGH_RISK_TENDER_LOG_TYPES, is_high_risk_tender_log, tender_ever_confirmed,
    tenders_ever_confirmed,
};
pub use confirm::{ConfirmTenderError, ConfirmTenderInput};
pub use confirm_gaps::{TenderConfirmGap, tender_confirm_gaps};
pub use delete::DeleteTenderError;
pub use duplicate::DuplicateTenderError;
pub use estimated_costs::{
    TenderEstimatedCostBasis, TenderEstimatedCosts, TenderEstimatedCostsError,
    TenderEstimatedCostsInput, TenderLineEstimatedCost, TenderLinePurchase,
};
pub use finalise::{FinaliseTenderError, FinaliseTenderInput, finalise_reasons_for_status};
pub use insert::{InsertTenderError, InsertTenderInput};
pub use mark_as_sent::{MarkTenderAsSentError, MarkTenderAsSentInput};
pub use query::TenderListFilter;
pub use return_to_planning::{ReturnTenderToPlanningError, ReturnTenderToPlanningInput};
pub use update::{TenderDetailField, UpdateTenderError, UpdateTenderInput};

/// The custom-field scope a tender's `custom_fields` are checked against.
pub const TENDER_CUSTOM_FIELD_SCOPE: &str = "tender";

pub trait TenderServiceTrait: Sync + Send {
    /// The attention filter, if given, is worked out with "today" in `time_zone`.
    fn get_tenders(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        pagination: Option<PaginationOption>,
        filter: Option<TenderListFilter>,
        sort: Option<TenderSort>,
        time_zone: &FixedOffset,
    ) -> Result<ListResult<Tender>, ListError> {
        query::get_tenders(ctx, store_id, pagination, filter, sort, time_zone)
    }

    fn get_tender(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        id: &str,
    ) -> Result<Option<Tender>, RepositoryError> {
        query::get_tender(ctx, store_id, id)
    }

    fn insert_tender(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        input: InsertTenderInput,
    ) -> Result<TenderRow, InsertTenderError> {
        insert::insert_tender(ctx, store_id, input)
    }

    fn update_tender(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        input: UpdateTenderInput,
    ) -> Result<TenderRow, UpdateTenderError> {
        update::update_tender(ctx, store_id, input)
    }

    fn delete_tenders(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        ids: Vec<String>,
    ) -> Vec<InputWithResult<String, Result<String, DeleteTenderError>>> {
        delete::delete_tenders(ctx, store_id, ids)
    }

    fn duplicate_tenders(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        ids: Vec<String>,
    ) -> Vec<InputWithResult<String, Result<TenderRow, DuplicateTenderError>>> {
        duplicate::duplicate_tenders(ctx, store_id, ids)
    }

    fn finalise_tender(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        input: FinaliseTenderInput,
    ) -> Result<TenderRow, FinaliseTenderError> {
        finalise::finalise_tender(ctx, store_id, input)
    }

    fn confirm_tender(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        input: ConfirmTenderInput,
    ) -> Result<TenderRow, ConfirmTenderError> {
        confirm::confirm_tender(ctx, store_id, input)
    }

    /// Whether the store's "confirm own tender" preference stops the context's user confirming
    /// the tender.
    fn own_tender_confirm_blocked(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        tender_id: &str,
    ) -> Result<bool, ConfirmTenderError> {
        confirm::own_tender_confirm_blocked(ctx, store_id, tender_id)
    }

    fn return_tender_to_planning(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        input: ReturnTenderToPlanningInput,
    ) -> Result<TenderRow, ReturnTenderToPlanningError> {
        return_to_planning::return_tender_to_planning(ctx, store_id, input)
    }

    /// `today` is the date sent given to each invited supplier without one.
    fn mark_tender_as_sent(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        input: MarkTenderAsSentInput,
        today: NaiveDate,
    ) -> Result<TenderRow, MarkTenderAsSentError> {
        mark_as_sent::mark_tender_as_sent(ctx, store_id, input, today)
    }

    fn tender_estimated_costs(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        input: TenderEstimatedCostsInput,
    ) -> Result<TenderEstimatedCosts, TenderEstimatedCostsError> {
        estimated_costs::tender_estimated_costs(ctx, store_id, input)
    }
}

pub struct TenderService;
impl TenderServiceTrait for TenderService {}
