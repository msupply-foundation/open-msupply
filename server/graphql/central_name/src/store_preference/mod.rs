//! A store's legacy preferences. Never deleted; a store without a row has the defaults, and its
//! first save adds the row.

use crate::validate;
use async_graphql::*;
use graphql_core::{
    ContextExt, simple_generic_errors::RecordNotFound, standard_graphql_error::StandardGraphqlError,
};
use repository::StorePreferenceRow;
use service::{
    auth::Resource,
    central_records::store_preference::{
        SaveStorePreferencesError, UpdateStorePreferences, store_preferences,
        update_store_preferences,
    },
    store_preference::{StorePreferenceMonths, UpsertStorePreferenceError},
};

#[derive(Default, Clone)]
pub struct CentralStorePreferenceQueries;

#[Object]
impl CentralStorePreferenceQueries {
    /// The preferences of the store `forStoreId`, the defaults if it has none saved. `null` for
    /// a store not on this server.
    pub async fn store_preferences(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        for_store_id: String,
    ) -> Result<Option<CentralStorePreferenceNode>> {
        validate(ctx, Resource::QueryCentralRecords, &store_id)?;
        let service_context = ctx.service_provider().basic_context()?;

        Ok(store_preferences(&service_context, &for_store_id)
            .map_err(StandardGraphqlError::from_repository_error)?
            .map(|row| CentralStorePreferenceNode { row }))
    }
}

#[derive(Default, Clone)]
pub struct CentralStorePreferenceMutations;

#[Object]
impl CentralStorePreferenceMutations {
    pub async fn update_store_preferences(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: UpdateCentralStorePreferencesInput,
    ) -> Result<UpdateCentralStorePreferencesResponse> {
        update(ctx, &store_id, input)
    }
}

pub struct CentralStorePreferenceNode {
    pub row: StorePreferenceRow,
}

#[Object]
impl CentralStorePreferenceNode {
    pub async fn store_id(&self) -> &str {
        &self.row.id
    }
    pub async fn pack_to_one(&self) -> bool {
        self.row.pack_to_one
    }
    pub async fn response_requisition_requires_authorisation(&self) -> bool {
        self.row.response_requisition_requires_authorisation
    }
    pub async fn request_requisition_requires_authorisation(&self) -> bool {
        self.row.request_requisition_requires_authorisation
    }
    pub async fn om_program_module(&self) -> bool {
        self.row.om_program_module
    }
    pub async fn vaccine_module(&self) -> bool {
        self.row.vaccine_module
    }
    pub async fn issue_in_foreign_currency(&self) -> bool {
        self.row.issue_in_foreign_currency
    }
    /// Months the average monthly consumption looks back over: 1 or more.
    pub async fn monthly_consumption_look_back_period(&self) -> f64 {
        self.row.monthly_consumption_look_back_period
    }
    pub async fn months_lead_time(&self) -> f64 {
        self.row.months_lead_time
    }
    pub async fn months_overstock(&self) -> f64 {
        self.row.months_overstock
    }
    pub async fn months_understock(&self) -> f64 {
        self.row.months_understock
    }
    pub async fn months_items_expire(&self) -> f64 {
        self.row.months_items_expire
    }
    pub async fn stocktake_frequency(&self) -> f64 {
        self.row.stocktake_frequency
    }
    pub async fn extra_fields_in_requisition(&self) -> bool {
        self.row.extra_fields_in_requisition
    }
    pub async fn keep_requisition_lines_with_zero_requested_quantity_on_finalised(&self) -> bool {
        self.row
            .keep_requisition_lines_with_zero_requested_quantity_on_finalised
    }
    pub async fn use_consumption_and_stock_from_customers_for_internal_orders(&self) -> bool {
        self.row
            .use_consumption_and_stock_from_customers_for_internal_orders
    }
    pub async fn manually_link_internal_order_to_inbound_shipment(&self) -> bool {
        self.row.manually_link_internal_order_to_inbound_shipment
    }
    pub async fn edit_prescribed_quantity_on_prescription(&self) -> bool {
        self.row.edit_prescribed_quantity_on_prescription
    }
}

/// A field left out keeps its saved value.
#[derive(InputObject)]
pub struct UpdateCentralStorePreferencesInput {
    /// The store whose preferences these are.
    pub store_id: String,
    pub pack_to_one: Option<bool>,
    pub response_requisition_requires_authorisation: Option<bool>,
    pub request_requisition_requires_authorisation: Option<bool>,
    pub om_program_module: Option<bool>,
    pub vaccine_module: Option<bool>,
    pub issue_in_foreign_currency: Option<bool>,
    /// 1 or more.
    pub monthly_consumption_look_back_period: Option<f64>,
    /// Not negative, as each month count below.
    pub months_lead_time: Option<f64>,
    pub months_overstock: Option<f64>,
    pub months_understock: Option<f64>,
    pub months_items_expire: Option<f64>,
    pub stocktake_frequency: Option<f64>,
    pub extra_fields_in_requisition: Option<bool>,
    pub keep_requisition_lines_with_zero_requested_quantity_on_finalised: Option<bool>,
    pub use_consumption_and_stock_from_customers_for_internal_orders: Option<bool>,
    pub manually_link_internal_order_to_inbound_shipment: Option<bool>,
    pub edit_prescribed_quantity_on_prescription: Option<bool>,
}

#[derive(Enum, Copy, Clone, PartialEq, Eq)]
pub enum CentralStorePreferenceMonthsField {
    MonthsLeadTime,
    MonthsOverstock,
    MonthsUnderstock,
    MonthsItemsExpire,
    StocktakeFrequency,
}

/// A month count below 0.
pub struct CentralStorePreferenceMonthsNegative(pub CentralStorePreferenceMonthsField);

#[Object]
impl CentralStorePreferenceMonthsNegative {
    pub async fn description(&self) -> &str {
        "A number of months can't be negative"
    }

    pub async fn field(&self) -> CentralStorePreferenceMonthsField {
        self.0
    }
}

central_error!(
    CentralStorePreferenceLookBackBelowOne,
    "The consumption look-back period must be at least 1 month"
);

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum UpdateCentralStorePreferencesErrorInterface {
    StoreDoesNotExist(RecordNotFound),
    MonthsNegative(CentralStorePreferenceMonthsNegative),
    LookBackBelowOne(CentralStorePreferenceLookBackBelowOne),
}

#[derive(SimpleObject)]
pub struct UpdateCentralStorePreferencesError {
    pub error: UpdateCentralStorePreferencesErrorInterface,
}

#[derive(Union)]
pub enum UpdateCentralStorePreferencesResponse {
    Error(UpdateCentralStorePreferencesError),
    Response(CentralStorePreferenceNode),
}

fn update(
    ctx: &Context<'_>,
    store_id: &str,
    input: UpdateCentralStorePreferencesInput,
) -> Result<UpdateCentralStorePreferencesResponse> {
    validate(ctx, Resource::MutateCentralStores, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let UpdateCentralStorePreferencesInput {
        store_id,
        pack_to_one,
        response_requisition_requires_authorisation,
        request_requisition_requires_authorisation,
        om_program_module,
        vaccine_module,
        issue_in_foreign_currency,
        monthly_consumption_look_back_period,
        months_lead_time,
        months_overstock,
        months_understock,
        months_items_expire,
        stocktake_frequency,
        extra_fields_in_requisition,
        keep_requisition_lines_with_zero_requested_quantity_on_finalised,
        use_consumption_and_stock_from_customers_for_internal_orders,
        manually_link_internal_order_to_inbound_shipment,
        edit_prescribed_quantity_on_prescription,
    } = input;
    let input = UpdateStorePreferences {
        store_id,
        pack_to_one,
        response_requisition_requires_authorisation,
        request_requisition_requires_authorisation,
        om_program_module,
        vaccine_module,
        issue_in_foreign_currency,
        monthly_consumption_look_back_period,
        months_lead_time,
        months_overstock,
        months_understock,
        months_items_expire,
        stocktake_frequency,
        extra_fields_in_requisition,
        keep_requisition_lines_with_zero_requested_quantity_on_finalised,
        use_consumption_and_stock_from_customers_for_internal_orders,
        manually_link_internal_order_to_inbound_shipment,
        edit_prescribed_quantity_on_prescription,
    };

    use UpdateCentralStorePreferencesErrorInterface as Out;
    let error = match update_store_preferences(&service_context, input) {
        Ok(row) => {
            return Ok(UpdateCentralStorePreferencesResponse::Response(
                CentralStorePreferenceNode { row },
            ));
        }
        Err(SaveStorePreferencesError::StoreDoesNotExist) => Out::StoreDoesNotExist(RecordNotFound),
        Err(SaveStorePreferencesError::Rule(UpsertStorePreferenceError::MonthsNegative(
            months,
        ))) => Out::MonthsNegative(CentralStorePreferenceMonthsNegative(match months {
            StorePreferenceMonths::LeadTime => CentralStorePreferenceMonthsField::MonthsLeadTime,
            StorePreferenceMonths::Overstock => CentralStorePreferenceMonthsField::MonthsOverstock,
            StorePreferenceMonths::Understock => {
                CentralStorePreferenceMonthsField::MonthsUnderstock
            }
            StorePreferenceMonths::ItemsExpire => {
                CentralStorePreferenceMonthsField::MonthsItemsExpire
            }
            StorePreferenceMonths::StocktakeFrequency => {
                CentralStorePreferenceMonthsField::StocktakeFrequency
            }
        })),
        Err(SaveStorePreferencesError::Rule(UpsertStorePreferenceError::LookBackBelowOne)) => {
            Out::LookBackBelowOne(CentralStorePreferenceLookBackBelowOne)
        }
        Err(error @ SaveStorePreferencesError::DatabaseError(_)) => {
            return Err(StandardGraphqlError::InternalError(format!("{error:#?}")).extend());
        }
    };
    Ok(UpdateCentralStorePreferencesResponse::Error(
        UpdateCentralStorePreferencesError { error },
    ))
}

#[cfg(test)]
mod tests;
