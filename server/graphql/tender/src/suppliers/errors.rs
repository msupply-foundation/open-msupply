//! The rejections of the Source tab's supplier operations, each its own type so the front end
//! can tell them apart.

use async_graphql::*;

pub struct AdvertisingRouteLocked;
#[Object]
impl AdvertisingRouteLocked {
    pub async fn description(&self) -> &str {
        "The advertising route can be changed only while the tender is in Planning"
    }
}

pub struct NotConnectedToHsh;
#[Object]
impl NotConnectedToHsh {
    pub async fn description(&self) -> &str {
        "Health Supply Hub can be chosen only when the central server is connected to it"
    }
}

pub struct TenderSentToSupplier;
#[Object]
impl TenderSentToSupplier {
    pub async fn description(&self) -> &str {
        "A supplier has already been sent this tender, so it can't move to Health Supply Hub"
    }
}

pub struct DirectContractingIsSentByUser;
#[Object]
impl DirectContractingIsSentByUser {
    pub async fn description(&self) -> &str {
        "A direct-contracting tender is sent by you, to its one supplier"
    }
}

pub struct OnlyApproverCanLeaveHsh;
#[Object]
impl OnlyApproverCanLeaveHsh {
    pub async fn description(&self) -> &str {
        "Only a procurement approver can change a tender away from Health Supply Hub"
    }
}

/// A rejection about one of the suppliers named in the request
macro_rules! supplier_error {
    ($name:ident, $description:literal) => {
        pub struct $name(pub String);
        #[Object]
        impl $name {
            pub async fn description(&self) -> &str {
                $description
            }

            /// The supplier's name id
            pub async fn name_id(&self) -> &str {
                &self.0
            }
        }
    };
}

supplier_error!(
    NotASupplierOfStore,
    "Only a supplier of the tender's store can be invited"
);
supplier_error!(
    SupplierIsAStore,
    "A supplier that is itself a store can't be invited"
);
supplier_error!(SupplierIsOnHold, "A supplier on hold can't be invited");
supplier_error!(
    SupplierAlreadyInvited,
    "The supplier is already invited to the tender"
);

pub struct TenderSupplierAddedByHsh;
#[Object]
impl TenderSupplierAddedByHsh {
    pub async fn description(&self) -> &str {
        "A supplier added from Health Supply Hub can't be removed"
    }
}

pub struct TenderSupplierHasQuotes;
#[Object]
impl TenderSupplierHasQuotes {
    pub async fn description(&self) -> &str {
        "A supplier with quotes can't be removed"
    }
}

pub struct DateSentInFuture;
#[Object]
impl DateSentInFuture {
    pub async fn description(&self) -> &str {
        "The date sent can't be later than today"
    }
}

pub struct DateRespondedInFuture;
#[Object]
impl DateRespondedInFuture {
    pub async fn description(&self) -> &str {
        "The date responded can't be later than today"
    }
}

pub struct DateRespondedBeforeDateSent;
#[Object]
impl DateRespondedBeforeDateSent {
    pub async fn description(&self) -> &str {
        "The date responded can't be earlier than the date sent"
    }
}

pub struct ValidUntilDateNotAfterResponse;
#[Object]
impl ValidUntilDateNotAfterResponse {
    pub async fn description(&self) -> &str {
        "The valid-until date must be later than the date responded, or the date sent when there is no date responded"
    }
}

pub struct TenderSupplierDatesFromHsh;
#[Object]
impl TenderSupplierDatesFromHsh {
    pub async fn description(&self) -> &str {
        "The tender is on Health Supply Hub, so the dates sent and responded come from there"
    }
}
