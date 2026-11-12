//! The rejections of changing and deleting a supplier's quotes, each its own type so the front
//! end can tell them apart.

use async_graphql::*;
use service::tender_quote::TenderQuoteDetailField as ServiceField;

/// A detail of a quote a change can be rejected for
#[derive(Enum, Copy, Clone, PartialEq, Eq, Debug)]
#[graphql(remote = "service::tender_quote::TenderQuoteDetailField")]
pub enum TenderQuoteDetailField {
    OfferedNumberOfPacks,
    OfferedPackSize,
    PricePerPack,
    ShelfLife,
    Manufacturer,
    ManufacturerLeadTimeWeeks,
    DeliveryTimeWeeks,
}

pub struct TenderQuotesNotReceived;
#[Object]
impl TenderQuotesNotReceived {
    pub async fn description(&self) -> &str {
        "Quotes can be changed or deleted once the tender has reached Responses Received"
    }
}

pub struct TenderQuoteChangeReasonRequired;
#[Object]
impl TenderQuoteChangeReasonRequired {
    pub async fn description(&self) -> &str {
        "Changing or deleting a supplier's quote needs a reason"
    }
}

/// A detail of the quote that is outside its rule
macro_rules! detail_error {
    ($name:ident, $description:literal) => {
        pub struct $name(pub ServiceField);
        #[Object]
        impl $name {
            pub async fn description(&self) -> &str {
                $description
            }

            pub async fn field(&self) -> TenderQuoteDetailField {
                self.0.into()
            }
        }
    };
}

detail_error!(
    TenderQuoteDetailNotMoreThanZero,
    "The offered number of packs, offered pack size and price per pack must be more than 0"
);
detail_error!(
    TenderQuoteDetailRequired,
    "The shelf life or expiry and the manufacturer can't be blank"
);
detail_error!(
    TenderQuoteWeeksNegative,
    "The manufacturer lead time and delivery time are 0 weeks or more"
);

pub struct TenderQuoteCurrencyNotFound;
#[Object]
impl TenderQuoteCurrencyNotFound {
    pub async fn description(&self) -> &str {
        "The currency isn't one of open mSupply's currencies"
    }
}
