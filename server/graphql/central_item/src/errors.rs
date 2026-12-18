//! Errors more than one kind of record in this crate gives, one struct per rule, so the screens
//! match on `__typename`.

use async_graphql::*;

macro_rules! central_error {
    ($name:ident, $description:literal) => {
        pub struct $name;
        #[Object]
        impl $name {
            pub async fn description(&self) -> &str {
                $description
            }
        }
    };
}

central_error!(CentralItemDoesNotExist, "The item doesn't exist");
central_error!(
    CentralCategoryDoesNotExist,
    "The category doesn't exist or is deleted"
);
central_error!(CentralWarningDoesNotExist, "The warning doesn't exist");
central_error!(CentralItemStoreDoesNotExist, "The store doesn't exist");
central_error!(CentralLocationDoesNotExist, "The location doesn't exist");
central_error!(
    CentralLocationTypeDoesNotExist,
    "The location type doesn't exist"
);
central_error!(CentralUnitDoesNotExist, "The unit doesn't exist");

pub(crate) use central_error;
