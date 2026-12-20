//! A store's legacy preferences: one row per store, its id the store's. A store without a row has
//! the defaults, and its first save adds the row. Never deleted, as remote sites can't apply it.
//!
//! The row's changelog entry names no store, so it is sent to every site, as it is when the legacy
//! sync brings it.

use crate::{
    service_provider::ServiceContext,
    store_preference::{
        UpsertStorePreferenceError, store_preference_errors, upsert_store_preference_unchecked,
    },
};
use repository::{
    RepositoryError, StorageConnection, StorePreferenceRow, StorePreferenceRowRepository,
    StoreRowRepository,
};

/// `None` keeps the saved value (or the default, for a store without a row).
#[derive(Default)]
pub struct UpdateStorePreferences {
    pub store_id: String,
    pub pack_to_one: Option<bool>,
    pub response_requisition_requires_authorisation: Option<bool>,
    pub request_requisition_requires_authorisation: Option<bool>,
    pub om_program_module: Option<bool>,
    pub vaccine_module: Option<bool>,
    pub issue_in_foreign_currency: Option<bool>,
    pub monthly_consumption_look_back_period: Option<f64>,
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

#[derive(Debug, PartialEq)]
pub enum SaveStorePreferencesError {
    StoreDoesNotExist,
    /// The first rule the preferences break, in the order `store_preference_errors` checks them.
    Rule(UpsertStorePreferenceError),
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for SaveStorePreferencesError {
    fn from(error: RepositoryError) -> Self {
        SaveStorePreferencesError::DatabaseError(error)
    }
}

/// The store's preferences, the defaults if it has no row. `None` for a store not saved.
pub fn store_preferences(
    ctx: &ServiceContext,
    store_id: &str,
) -> Result<Option<StorePreferenceRow>, RepositoryError> {
    find(&ctx.connection, store_id)
}

fn find(
    connection: &StorageConnection,
    store_id: &str,
) -> Result<Option<StorePreferenceRow>, RepositoryError> {
    if !StoreRowRepository::new(connection).check_exists_by_id(store_id)? {
        return Ok(None);
    }
    let row = StorePreferenceRowRepository::new(connection).find_one_by_id_or_default(store_id)?;
    Ok(Some(StorePreferenceRow {
        id: store_id.to_string(),
        ..row
    }))
}

pub fn update_store_preferences(
    ctx: &ServiceContext,
    input: UpdateStorePreferences,
) -> Result<StorePreferenceRow, SaveStorePreferencesError> {
    ctx.connection
        .transaction_sync(|connection| {
            let Some(saved) = find(connection, &input.store_id)? else {
                return Err(SaveStorePreferencesError::StoreDoesNotExist);
            };
            let UpdateStorePreferences {
                store_id: _,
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
            let row = StorePreferenceRow {
                pack_to_one: pack_to_one.unwrap_or(saved.pack_to_one),
                response_requisition_requires_authorisation:
                    response_requisition_requires_authorisation
                        .unwrap_or(saved.response_requisition_requires_authorisation),
                request_requisition_requires_authorisation:
                    request_requisition_requires_authorisation
                        .unwrap_or(saved.request_requisition_requires_authorisation),
                om_program_module: om_program_module.unwrap_or(saved.om_program_module),
                vaccine_module: vaccine_module.unwrap_or(saved.vaccine_module),
                issue_in_foreign_currency: issue_in_foreign_currency
                    .unwrap_or(saved.issue_in_foreign_currency),
                monthly_consumption_look_back_period: monthly_consumption_look_back_period
                    .unwrap_or(saved.monthly_consumption_look_back_period),
                months_lead_time: months_lead_time.unwrap_or(saved.months_lead_time),
                months_overstock: months_overstock.unwrap_or(saved.months_overstock),
                months_understock: months_understock.unwrap_or(saved.months_understock),
                months_items_expire: months_items_expire.unwrap_or(saved.months_items_expire),
                stocktake_frequency: stocktake_frequency.unwrap_or(saved.stocktake_frequency),
                extra_fields_in_requisition: extra_fields_in_requisition
                    .unwrap_or(saved.extra_fields_in_requisition),
                keep_requisition_lines_with_zero_requested_quantity_on_finalised:
                    keep_requisition_lines_with_zero_requested_quantity_on_finalised.unwrap_or(
                        saved.keep_requisition_lines_with_zero_requested_quantity_on_finalised,
                    ),
                use_consumption_and_stock_from_customers_for_internal_orders:
                    use_consumption_and_stock_from_customers_for_internal_orders.unwrap_or(
                        saved.use_consumption_and_stock_from_customers_for_internal_orders,
                    ),
                manually_link_internal_order_to_inbound_shipment:
                    manually_link_internal_order_to_inbound_shipment
                        .unwrap_or(saved.manually_link_internal_order_to_inbound_shipment),
                edit_prescribed_quantity_on_prescription: edit_prescribed_quantity_on_prescription
                    .unwrap_or(saved.edit_prescribed_quantity_on_prescription),
                ..saved.clone()
            };
            if let Some(error) = store_preference_errors(&saved, &row).into_iter().next() {
                return Err(SaveStorePreferencesError::Rule(error));
            }
            upsert_store_preference_unchecked(connection, &row)?;
            Ok(row)
        })
        .map_err(|error| error.to_inner_error())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        central_records::test_helpers::{changelog_mark, context, logged_since},
        store_preference::StorePreferenceMonths,
    };
    use repository::{
        ChangelogTableName, RowActionType,
        mock::{MockDataInserts, mock_store_a},
    };

    #[actix_rt::test]
    async fn a_store_without_a_row_has_the_defaults_and_its_first_save_adds_it() {
        let ctx = context(
            "central_records_store_preference_save",
            MockDataInserts::none().names().stores(),
        )
        .await;
        let store_id = mock_store_a().id;
        let defaults = StorePreferenceRow {
            id: store_id.clone(),
            ..Default::default()
        };
        assert_eq!(
            store_preferences(&ctx, &store_id).unwrap(),
            Some(defaults.clone())
        );
        assert_eq!(store_preferences(&ctx, "missing").unwrap(), None);

        let mark = changelog_mark(&ctx.connection);
        let saved = update_store_preferences(
            &ctx,
            UpdateStorePreferences {
                store_id: store_id.clone(),
                months_lead_time: Some(2.0),
                vaccine_module: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(
            saved,
            StorePreferenceRow {
                months_lead_time: 2.0,
                vaccine_module: true,
                ..defaults.clone()
            }
        );
        assert_eq!(
            logged_since(&ctx.connection, mark),
            [(
                ChangelogTableName::StorePreference,
                store_id.clone(),
                RowActionType::Upsert
            )]
        );

        // Then an update keeps what it isn't given.
        let changed = update_store_preferences(
            &ctx,
            UpdateStorePreferences {
                store_id: store_id.clone(),
                pack_to_one: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
        assert!(changed.pack_to_one);
        assert!(changed.vaccine_module);
        assert_eq!(changed.months_lead_time, 2.0);
        assert_eq!(store_preferences(&ctx, &store_id).unwrap(), Some(changed));
    }

    #[actix_rt::test]
    async fn rules_refuse_and_a_refused_save_changes_nothing() {
        let ctx = context(
            "central_records_store_preference_rules",
            MockDataInserts::none().names().stores(),
        )
        .await;
        let store_id = mock_store_a().id;
        let mark = changelog_mark(&ctx.connection);
        for (input, error) in [
            (
                UpdateStorePreferences {
                    store_id: store_id.clone(),
                    months_understock: Some(-1.0),
                    ..Default::default()
                },
                SaveStorePreferencesError::Rule(UpsertStorePreferenceError::MonthsNegative(
                    StorePreferenceMonths::Understock,
                )),
            ),
            (
                UpdateStorePreferences {
                    store_id: store_id.clone(),
                    monthly_consumption_look_back_period: Some(0.0),
                    ..Default::default()
                },
                SaveStorePreferencesError::Rule(UpsertStorePreferenceError::LookBackBelowOne),
            ),
            (
                UpdateStorePreferences {
                    store_id: "missing".to_string(),
                    ..Default::default()
                },
                SaveStorePreferencesError::StoreDoesNotExist,
            ),
        ] {
            assert_eq!(update_store_preferences(&ctx, input), Err(error));
        }
        assert_eq!(logged_since(&ctx.connection, mark), []);
    }
}
