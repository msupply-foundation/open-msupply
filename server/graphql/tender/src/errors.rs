//! The tender rejections a user can meet, each its own type so the front end can tell them
//! apart. Each mutation's error interface lists the ones it can return.

use async_graphql::*;
use repository::CustomFieldValueType;

use crate::types::TenderDetailField;

pub struct NotACentralServerStore;
#[Object]
impl NotACentralServerStore {
    pub async fn description(&self) -> &str {
        "Tenders can only be created in a store on the central server"
    }
}

pub struct TenderMethodRequired;
#[Object]
impl TenderMethodRequired {
    pub async fn description(&self) -> &str {
        "A competitive tender needs a method"
    }
}

pub struct MethodNotAllowedForDirectContracting;
#[Object]
impl MethodNotAllowedForDirectContracting {
    pub async fn description(&self) -> &str {
        "A direct-contracting tender has no method"
    }
}

/// Once a tender's upload to Health Supply Hub has started, HSH may hold part of what suppliers
/// see: its lines and invited suppliers can't change, as HSH can't change them
pub struct TenderUploadedToHsh;
#[Object]
impl TenderUploadedToHsh {
    pub async fn description(&self) -> &str {
        "The tender is on Health Supply Hub, so this can no longer be changed in mSupply"
    }
}

/// On the Health Supply Hub route suppliers are invited on HSH, which adds them to the tender as
/// they respond there
pub struct SuppliersInvitedOnHsh;
#[Object]
impl SuppliersInvitedOnHsh {
    pub async fn description(&self) -> &str {
        "On Health Supply Hub, suppliers are invited there"
    }
}

pub struct TenderIsFinalised;
#[Object]
impl TenderIsFinalised {
    pub async fn description(&self) -> &str {
        "The tender is finalised and can no longer be changed"
    }
}

/// A change to a detail that is read only at the tender's status
pub struct TenderFieldReadOnly(pub TenderDetailField);
#[Object]
impl TenderFieldReadOnly {
    pub async fn description(&self) -> &str {
        "The tender is confirmed, so this detail can no longer change"
    }

    pub async fn field(&self) -> TenderDetailField {
        self.0
    }
}

pub struct TooManySuppliersForDirectContracting;
#[Object]
impl TooManySuppliersForDirectContracting {
    pub async fn description(&self) -> &str {
        "A direct-contracting tender has at most one invited supplier"
    }
}

pub struct InvalidContractPeriod;
#[Object]
impl InvalidContractPeriod {
    pub async fn description(&self) -> &str {
        "The contract period must be a whole number of months, 1 or more, given in months only"
    }
}

pub struct ContractPeriodNeedsContractPeriodTerm;
#[Object]
impl ContractPeriodNeedsContractPeriodTerm {
    pub async fn description(&self) -> &str {
        "A contract period can be given only when the term is a contract period"
    }
}

pub struct ContractEndDateNeedsContractEndDateTerm;
#[Object]
impl ContractEndDateNeedsContractEndDateTerm {
    pub async fn description(&self) -> &str {
        "A contract end date can be given only when the term is a contract end date"
    }
}

pub struct TenderUnknownCustomFieldKey(pub String);
#[Object]
impl TenderUnknownCustomFieldKey {
    pub async fn description(&self) -> &str {
        "The custom field isn't one of the tender's"
    }

    pub async fn key(&self) -> &str {
        &self.0
    }
}

pub struct TenderInvalidCustomFieldValue {
    pub key: String,
    pub expected: CustomFieldValueType,
}
#[Object]
impl TenderInvalidCustomFieldValue {
    pub async fn description(&self) -> &str {
        "The custom field's value is of the wrong type"
    }

    pub async fn key(&self) -> &str {
        &self.key
    }

    /// The value type the field takes
    pub async fn expected_type(&self) -> &str {
        self.expected.as_ref()
    }
}

pub struct TenderUnknownCustomFieldOption {
    pub key: String,
    pub value: String,
}
#[Object]
impl TenderUnknownCustomFieldOption {
    pub async fn description(&self) -> &str {
        "The value isn't one of the custom field's options"
    }

    pub async fn key(&self) -> &str {
        &self.key
    }

    pub async fn value(&self) -> &str {
        &self.value
    }
}

pub struct TenderNotInPlanning;
#[Object]
impl TenderNotInPlanning {
    pub async fn description(&self) -> &str {
        "The tender isn't in Planning, so this can't be done"
    }
}

pub struct TenderHasBeenConfirmed;
#[Object]
impl TenderHasBeenConfirmed {
    pub async fn description(&self) -> &str {
        "Only tenders that have never been confirmed can be deleted"
    }
}

pub struct TenderAlreadyFinalised;
#[Object]
impl TenderAlreadyFinalised {
    pub async fn description(&self) -> &str {
        "The tender is already finalised"
    }
}

pub struct FinaliseReasonNotAllowedAtStatus;
#[Object]
impl FinaliseReasonNotAllowedAtStatus {
    pub async fn description(&self) -> &str {
        "The reason doesn't fit the tender's status"
    }
}

pub struct FinaliseCommentRequiredForOther;
#[Object]
impl FinaliseCommentRequiredForOther {
    pub async fn description(&self) -> &str {
        "Finalising for another reason needs an explanation"
    }
}

pub struct DocumentsForSuppliersLocked;
#[Object]
impl DocumentsForSuppliersLocked {
    pub async fn description(&self) -> &str {
        "Documents for suppliers are locked once the tender is confirmed"
    }
}

/// Downloaded from Health Supply Hub, so the tender keeps it: it can't be deleted, replaced or
/// removed
pub struct DownloadedFromHsh;
#[Object]
impl DownloadedFromHsh {
    pub async fn description(&self) -> &str {
        "Downloaded from Health Supply Hub, so it can't be deleted, replaced or removed"
    }
}
