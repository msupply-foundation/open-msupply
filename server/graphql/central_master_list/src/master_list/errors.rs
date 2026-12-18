//! The errors more than one master list mutation gives.
use async_graphql::*;

pub struct CentralMasterListNameRequired;
#[Object]
impl CentralMasterListNameRequired {
    pub async fn description(&self) -> &str {
        "A master list needs a name"
    }
}

pub struct CentralMasterListDiscountOutOfRange;
#[Object]
impl CentralMasterListDiscountOutOfRange {
    pub async fn description(&self) -> &str {
        "A discount is from 0 to 100 percent"
    }
}

/// Only one list can be the default price list, as an item's default price is read from it.
pub struct CentralMasterListDefaultPriceListTaken {
    pub other_id: String,
}
#[Object]
impl CentralMasterListDefaultPriceListTaken {
    pub async fn description(&self) -> &str {
        "Another master list is already the default price list"
    }

    /// The list that is.
    pub async fn other_id(&self) -> &str {
        &self.other_id
    }
}

/// The placeholder master list the server keeps for programs without one, which nobody edits.
pub struct CentralMasterListProtected;
#[Object]
impl CentralMasterListProtected {
    pub async fn description(&self) -> &str {
        "The server needs this master list as it is"
    }
}

/// The master list a line or join is for isn't there.
pub struct CentralMasterListNotFound;
#[Object]
impl CentralMasterListNotFound {
    pub async fn description(&self) -> &str {
        "The master list doesn't exist"
    }
}

pub struct CentralMasterListLineNegativePrice;
#[Object]
impl CentralMasterListLineNegativePrice {
    pub async fn description(&self) -> &str {
        "A price can't be negative"
    }
}

/// Another line already puts the item on the master list.
pub struct CentralMasterListLineDuplicate {
    pub other_id: String,
}
#[Object]
impl CentralMasterListLineDuplicate {
    pub async fn description(&self) -> &str {
        "The item is already on the master list"
    }

    pub async fn other_id(&self) -> &str {
        &self.other_id
    }
}

pub struct CentralMasterListNameNotFound;
#[Object]
impl CentralMasterListNameNotFound {
    pub async fn description(&self) -> &str {
        "The name doesn't exist"
    }
}

pub struct CentralMasterListNameIsPatient;
#[Object]
impl CentralMasterListNameIsPatient {
    pub async fn description(&self) -> &str {
        "Patients aren't given master lists here"
    }
}

pub struct CentralMasterListNameIsSystemName;
#[Object]
impl CentralMasterListNameIsSystemName {
    pub async fn description(&self) -> &str {
        "The server needs this name's master lists as they are"
    }
}

pub struct CentralMasterListNameDeleted;
#[Object]
impl CentralMasterListNameDeleted {
    pub async fn description(&self) -> &str {
        "The name is deleted, so it can't be given a master list"
    }
}

/// Another join already gives the master list to the name.
pub struct CentralMasterListNameJoinDuplicate {
    pub other_id: String,
}
#[Object]
impl CentralMasterListNameJoinDuplicate {
    pub async fn description(&self) -> &str {
        "The name already has the master list"
    }

    pub async fn other_id(&self) -> &str {
        &self.other_id
    }
}
