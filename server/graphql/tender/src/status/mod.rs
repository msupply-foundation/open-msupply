//! A tender's status moves (spec/procurement): confirming, returning to Planning and marking as
//! sent, and whether the user can confirm.

mod confirm;
mod errors;
mod mark_as_sent;
mod return_to_planning;

#[cfg(test)]
mod tests;

use async_graphql::*;

use confirm::{
    ConfirmInput, ConfirmPermissionResponse, ConfirmResponse, confirm_tender,
    get_tender_confirm_permission,
};
use mark_as_sent::{MarkAsSentInput, MarkAsSentResponse, mark_tender_as_sent};
use return_to_planning::{
    ReturnToPlanningInput, ReturnToPlanningResponse, return_tender_to_planning,
};

#[derive(Default, Clone)]
pub struct TenderStatusQueries;

#[Object]
impl TenderStatusQueries {
    /// Whether the user can confirm the tender and, if not, why: the "confirm tenders" ability,
    /// or the store's "confirm own tender" preference. Gaps in the tender are its `confirmGaps`
    pub async fn tender_confirm_permission(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        tender_id: String,
    ) -> Result<ConfirmPermissionResponse> {
        get_tender_confirm_permission(ctx, &store_id, &tender_id)
    }
}

#[derive(Default, Clone)]
pub struct TenderStatusMutations;

#[Object]
impl TenderStatusMutations {
    /// Moves a tender in Planning to Confirmed
    pub async fn confirm_tender(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: ConfirmInput,
    ) -> Result<ConfirmResponse> {
        confirm_tender(ctx, &store_id, input)
    }

    /// Moves a confirmed tender back to Planning, clearing its confirmation
    pub async fn return_tender_to_planning(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: ReturnToPlanningInput,
    ) -> Result<ReturnToPlanningResponse> {
        return_tender_to_planning(ctx, &store_id, input)
    }

    /// Moves a confirmed tender to Advertised, giving each invited supplier with no date sent
    /// today's date. It can't be undone
    pub async fn mark_tender_as_sent(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: MarkAsSentInput,
        #[graphql(desc = "Timezone offset, in hours, today is counted in")] timezone_offset: Option<
            i32,
        >,
    ) -> Result<MarkAsSentResponse> {
        mark_tender_as_sent(ctx, &store_id, input, timezone_offset)
    }
}
