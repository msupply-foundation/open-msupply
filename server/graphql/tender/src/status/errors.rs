//! The rejections of a tender's status moves, each its own type so the front end can tell them
//! apart.

use async_graphql::*;

use crate::types::TenderConfirmGap;

pub struct ConfirmTenderNotInPlanning;
#[Object]
impl ConfirmTenderNotInPlanning {
    pub async fn description(&self) -> &str {
        "Only a tender in Planning can be confirmed"
    }
}

pub struct CannotConfirmOwnTender;
#[Object]
impl CannotConfirmOwnTender {
    pub async fn description(&self) -> &str {
        "This store doesn't let the user who created a tender confirm it"
    }
}

/// The page of the tender a gap is fixed on
#[derive(Enum, Copy, Clone, PartialEq, Eq, Debug)]
pub enum TenderPage {
    Plan,
    Items,
    Source,
}

/// What holds up confirming, on one page
#[derive(SimpleObject)]
pub struct TenderPageConfirmGaps {
    pub page: TenderPage,
    pub gaps: Vec<TenderConfirmGap>,
}

/// Every gap that holds up confirming, grouped by the page it is fixed on, in page order
pub struct TenderHasConfirmGaps(pub Vec<TenderConfirmGap>);
#[Object]
impl TenderHasConfirmGaps {
    pub async fn description(&self) -> &str {
        "The tender has gaps that must be fixed before it can be confirmed"
    }

    /// Each page with a gap, in page order
    pub async fn pages(&self) -> Vec<TenderPageConfirmGaps> {
        [TenderPage::Plan, TenderPage::Items, TenderPage::Source]
            .into_iter()
            .filter_map(|page| {
                let gaps: Vec<TenderConfirmGap> = self
                    .0
                    .iter()
                    .copied()
                    .filter(|gap| gap_page(*gap) == page)
                    .collect();
                (!gaps.is_empty()).then_some(TenderPageConfirmGaps { page, gaps })
            })
            .collect()
    }
}

pub fn gap_page(gap: TenderConfirmGap) -> TenderPage {
    use TenderConfirmGap as Gap;
    match gap {
        Gap::Description
        | Gap::Method
        | Gap::Incoterm
        | Gap::AdvertisementDate
        | Gap::ResponseDeadline
        | Gap::Term
        | Gap::ContractPeriodLength
        | Gap::ContractEndDate
        | Gap::ResponseDeadlineBeforeAdvertisement => TenderPage::Plan,
        Gap::NoLines | Gap::IncompleteLines => TenderPage::Items,
        Gap::NoInvitedSupplier | Gap::NoAdvertisingRoute => TenderPage::Source,
    }
}

pub struct ReturnTenderNotConfirmed;
#[Object]
impl ReturnTenderNotConfirmed {
    pub async fn description(&self) -> &str {
        "Only a confirmed tender can be returned to Planning"
    }
}

pub struct MarkTenderNotConfirmed;
#[Object]
impl MarkTenderNotConfirmed {
    pub async fn description(&self) -> &str {
        "Only a confirmed tender can be marked as sent"
    }
}

pub struct TenderAdvertisedThroughHsh;
#[Object]
impl TenderAdvertisedThroughHsh {
    pub async fn description(&self) -> &str {
        "A tender advertised through HSH is uploaded to HSH instead"
    }
}

pub struct TenderHasNoInvitedSupplier;
#[Object]
impl TenderHasNoInvitedSupplier {
    pub async fn description(&self) -> &str {
        "The tender has no invited supplier"
    }
}
