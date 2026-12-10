use std::collections::BTreeMap;

use super::{Preference, PreferenceProvider, UpsertPreferenceError, get_preference_provider};
use crate::{
    preference::{
        BackdatingData, CustomTranslationsV2Value, DispensingScreenOption,
        WarnWhenMissingRecentStocktakeData,
    },
    service_provider::ServiceContext,
};
use repository::{GenderType, InvoiceStatus, StorageConnection, TenderMethod, TransactionError};

#[derive(Debug, PartialEq, Clone)]
pub struct StorePrefUpdate<T> {
    pub store_id: String,
    pub value: T,
}

/// One store's edit of a global preference it may override. `None` clears the
/// store's row so the store follows the global value again.
#[derive(Debug, PartialEq, Clone)]
pub struct StoreOverrideUpdate<T> {
    pub store_id: String,
    pub value: Option<T>,
}

#[derive(Debug, PartialEq, Clone, Default)]
pub struct UpsertPreferences {
    // Global preferences
    pub allow_tracking_of_stock_by_donor: Option<bool>,
    pub authorise_purchase_order: Option<bool>,
    pub authorise_purchase_order_store_override: Option<Vec<StoreOverrideUpdate<bool>>>,
    /// Legacy v1 custom translations (flat, applied to all languages). Edited
    /// directly via the "legacy" namespace in the v2 editor; not auto-derived.
    pub custom_translations: Option<BTreeMap<String, String>>,
    pub custom_translations_v2: Option<CustomTranslationsV2Value>,
    pub gender_options: Option<Vec<GenderType>>,
    pub prevent_transfers_months_before_initialisation: Option<i32>,
    pub show_contact_tracing: Option<bool>,
    pub sync_records_display_threshold: Option<i32>,
    pub warning_for_excess_request: Option<bool>,
    pub adjust_for_number_of_days_out_of_stock: Option<bool>,
    pub days_in_month: Option<f64>,
    pub expired_stock_prevent_issue: Option<bool>,
    pub expired_stock_issue_threshold: Option<i32>,
    pub item_margin_overrides_supplier_margin: Option<bool>,
    pub transfer_stock_to_internal_customers_at_cost_price: Option<bool>,
    pub is_gaps: Option<bool>,
    pub display_population_based_forecasting: Option<bool>,
    pub global_table_configs: Option<serde_json::Value>,
    pub global_table_default_configs: Option<serde_json::Value>,
    pub backdating: Option<BackdatingData>,
    pub receive_payments_from_prescriptions: Option<bool>,
    pub global_logo: Option<String>,
    pub decimal_places_for_numbers: Option<i32>,
    pub tender_price_blind_methods: Option<Vec<TenderMethod>>,

    // Store preferences
    pub blind_stocktake: Option<Vec<StorePrefUpdate<bool>>>,
    pub manage_vaccines_in_doses: Option<Vec<StorePrefUpdate<bool>>>,
    pub manage_vvm_status_for_stock: Option<Vec<StorePrefUpdate<bool>>>,
    pub order_in_packs: Option<Vec<StorePrefUpdate<bool>>>,
    pub sort_by_vvm_status_then_expiry: Option<Vec<StorePrefUpdate<bool>>>,
    pub use_simplified_mobile_ui: Option<Vec<StorePrefUpdate<bool>>>,
    pub disable_manual_returns: Option<Vec<StorePrefUpdate<bool>>>,
    pub requisition_auto_finalise: Option<Vec<StorePrefUpdate<bool>>>,
    pub inbound_shipment_auto_verify: Option<Vec<StorePrefUpdate<bool>>>,
    pub can_create_internal_order_from_a_requisition: Option<Vec<StorePrefUpdate<bool>>>,
    pub select_destination_store_for_an_internal_order: Option<Vec<StorePrefUpdate<bool>>>,
    pub can_change_target_months_of_stock: Option<Vec<StorePrefUpdate<bool>>>,
    pub show_activity_in_internal_orders: Option<Vec<StorePrefUpdate<bool>>>,
    pub show_forecasting_in_internal_orders: Option<Vec<StorePrefUpdate<bool>>>,
    pub external_inbound_shipment_lines_must_be_authorised: Option<Vec<StorePrefUpdate<bool>>>,
    pub number_of_months_to_check_for_consumption_when_calculating_out_of_stock_products:
        Option<Vec<StorePrefUpdate<i32>>>,
    pub number_of_months_threshold_to_show_low_stock_alerts_for_products:
        Option<Vec<StorePrefUpdate<f64>>>,
    pub number_of_months_threshold_to_show_over_stock_alerts_for_products:
        Option<Vec<StorePrefUpdate<f64>>>,
    pub first_threshold_for_expiring_items: Option<Vec<StorePrefUpdate<i32>>>,
    pub second_threshold_for_expiring_items: Option<Vec<StorePrefUpdate<i32>>>,
    pub warn_when_missing_recent_stocktake:
        Option<Vec<StorePrefUpdate<WarnWhenMissingRecentStocktakeData>>>,
    pub store_custom_colour: Option<Vec<StorePrefUpdate<String>>>,
    pub invoice_status_options: Option<Vec<StorePrefUpdate<Vec<InvoiceStatus>>>>,
    pub show_indicative_price_in_requisitions: Option<Vec<StorePrefUpdate<bool>>>,
    pub do_not_print_placeholder_line_labels: Option<Vec<StorePrefUpdate<bool>>>,
    pub prompt_for_batch_and_expiry_on_inbound_shipments: Option<Vec<StorePrefUpdate<bool>>>,
    pub can_confirm_own_tender: Option<Vec<StorePrefUpdate<bool>>>,

    // Dispensing (#2188): the global value, and a store's own value (a None
    // value removes it)
    pub dispensing_screen: Option<DispensingScreenOption>,
    pub dispensing_screen_store_override: Option<Vec<StoreOverrideUpdate<DispensingScreenOption>>>,
    pub use_unnamed_patient: Option<bool>,
    pub use_unnamed_patient_store_override: Option<Vec<StoreOverrideUpdate<bool>>>,
    pub start_with_unnamed_patient: Option<bool>,
    pub start_with_unnamed_patient_store_override: Option<Vec<StoreOverrideUpdate<bool>>>,
    pub ask_for_patient_type: Option<bool>,
    pub ask_for_patient_type_store_override: Option<Vec<StoreOverrideUpdate<bool>>>,
}

pub fn upsert_preferences(
    ctx: &ServiceContext,
    UpsertPreferences {
        // Global preferences
        allow_tracking_of_stock_by_donor: allow_tracking_of_stock_by_donor_input,
        authorise_purchase_order: authorise_purchase_order_input,
        authorise_purchase_order_store_override: authorise_purchase_order_store_override_input,
        custom_translations: custom_translations_input,
        custom_translations_v2: custom_translations_v2_input,
        gender_options: gender_options_input,
        prevent_transfers_months_before_initialisation:
            prevent_transfers_months_before_initialisation_input,
        show_contact_tracing: show_contact_tracing_input,
        sync_records_display_threshold: sync_records_display_threshold_input,
        adjust_for_number_of_days_out_of_stock: adjust_for_number_of_days_out_of_stock_input,
        days_in_month: days_in_month_input,
        expired_stock_prevent_issue: expired_stock_prevent_issue_input,
        expired_stock_issue_threshold: expired_stock_issue_threshold_input,
        item_margin_overrides_supplier_margin: item_margin_overrides_supplier_margin_input,
        transfer_stock_to_internal_customers_at_cost_price:
            transfer_stock_to_internal_customers_at_cost_price_input,
        is_gaps: is_gaps_input,
        display_population_based_forecasting: display_population_based_forecasting_input,
        global_table_configs: global_table_configs_input,
        global_table_default_configs: global_table_default_configs_input,
        backdating: backdating_input,
        receive_payments_from_prescriptions: receive_payments_from_prescriptions_input,
        global_logo: global_logo_input,
        decimal_places_for_numbers: decimal_places_for_numbers_input,
        tender_price_blind_methods: tender_price_blind_methods_input,

        // Store preferences
        blind_stocktake: blind_stocktake_input,
        manage_vaccines_in_doses: manage_vaccines_in_doses_input,
        manage_vvm_status_for_stock: manage_vvm_status_for_stock_input,
        order_in_packs: order_in_packs_input,
        sort_by_vvm_status_then_expiry: sort_by_vvm_status_then_expiry_input,
        use_simplified_mobile_ui: use_simplified_mobile_ui_input,
        disable_manual_returns: disable_manual_returns_input,
        requisition_auto_finalise: requisition_auto_finalise_input,
        inbound_shipment_auto_verify: inbound_shipment_auto_verify_input,
        warning_for_excess_request: warning_for_excess_request_input,
        can_create_internal_order_from_a_requisition:
            can_create_internal_order_from_a_requisition_input,
        select_destination_store_for_an_internal_order:
            select_destination_store_for_an_internal_order_input,
        can_change_target_months_of_stock: can_change_target_months_of_stock_input,
        show_activity_in_internal_orders: show_activity_in_internal_orders_input,
        show_forecasting_in_internal_orders: show_forecasting_in_internal_orders_input,
        external_inbound_shipment_lines_must_be_authorised:
            external_inbound_shipment_lines_must_be_authorised_input,
        number_of_months_to_check_for_consumption_when_calculating_out_of_stock_products:
            number_of_months_to_check_for_consumption_when_calculating_out_of_stock_products_input,
        number_of_months_threshold_to_show_low_stock_alerts_for_products:
            number_of_months_threshold_to_show_low_stock_alerts_for_products_input,
        number_of_months_threshold_to_show_over_stock_alerts_for_products:
            number_of_months_threshold_to_show_over_stock_alerts_for_products_input,
        first_threshold_for_expiring_items: first_threshold_for_expiring_items_input,
        second_threshold_for_expiring_items: second_threshold_for_expiring_items_input,
        warn_when_missing_recent_stocktake: warn_when_missing_recent_stocktake_input,
        store_custom_colour: store_custom_colour_input,
        invoice_status_options: invoice_status_options_input,
        show_indicative_price_in_requisitions: show_indicative_price_in_requisitions_input,
        do_not_print_placeholder_line_labels: do_not_print_placeholder_line_labels_input,
        prompt_for_batch_and_expiry_on_inbound_shipments:
            prompt_for_batch_and_expiry_on_inbound_shipments_input,
        can_confirm_own_tender: can_confirm_own_tender_input,
        dispensing_screen: dispensing_screen_input,
        dispensing_screen_store_override: dispensing_screen_store_override_input,
        use_unnamed_patient: use_unnamed_patient_input,
        use_unnamed_patient_store_override: use_unnamed_patient_store_override_input,
        start_with_unnamed_patient: start_with_unnamed_patient_input,
        start_with_unnamed_patient_store_override: start_with_unnamed_patient_store_override_input,
        ask_for_patient_type: ask_for_patient_type_input,
        ask_for_patient_type_store_override: ask_for_patient_type_store_override_input,
    }: UpsertPreferences,
) -> Result<(), UpsertPreferenceError> {
    let PreferenceProvider {
        // Global preferences
        allow_tracking_of_stock_by_donor,
        authorise_purchase_order,
        custom_translations,
        custom_translations_v2,
        gender_options,
        prevent_transfers_months_before_initialisation,
        show_contact_tracing,
        sync_records_display_threshold,
        adjust_for_number_of_days_out_of_stock,
        days_in_month,
        expired_stock_prevent_issue,
        expired_stock_issue_threshold,
        item_margin_overrides_supplier_margin,
        transfer_stock_to_internal_customers_at_cost_price,
        is_gaps,
        display_population_based_forecasting,
        global_table_configs,
        global_table_default_configs,
        backdating,
        receive_payments_from_prescriptions,
        global_logo,
        decimal_places_for_numbers,
        tender_price_blind_methods,

        // Store preferences
        blind_stocktake,
        manage_vaccines_in_doses,
        manage_vvm_status_for_stock,
        order_in_packs,
        sort_by_vvm_status_then_expiry,
        use_simplified_mobile_ui,
        disable_manual_returns,
        requisition_auto_finalise,
        inbound_shipment_auto_verify,
        warning_for_excess_request,
        can_create_internal_order_from_a_requisition,
        select_destination_store_for_an_internal_order,
        can_change_target_months_of_stock,
        show_activity_in_internal_orders,
        show_forecasting_in_internal_orders,
        number_of_months_to_check_for_consumption_when_calculating_out_of_stock_products,
        number_of_months_threshold_to_show_low_stock_alerts_for_products,
        number_of_months_threshold_to_show_over_stock_alerts_for_products,
        first_threshold_for_expiring_items,
        second_threshold_for_expiring_items,
        warn_when_missing_recent_stocktake,
        store_custom_colour,
        invoice_status_options,
        external_inbound_shipment_lines_must_be_authorised,
        show_indicative_price_in_requisitions,
        do_not_print_placeholder_line_labels,
        prompt_for_batch_and_expiry_on_inbound_shipments,
        can_confirm_own_tender,
        dispensing_screen,
        use_unnamed_patient,
        start_with_unnamed_patient,
        ask_for_patient_type,
    }: PreferenceProvider = get_preference_provider();

    ctx.connection
        .transaction_sync(|connection| {
            // Global preferences
            if let Some(input) = allow_tracking_of_stock_by_donor_input {
                allow_tracking_of_stock_by_donor.upsert(connection, input, None)?;
            }

            if let Some(input) = authorise_purchase_order_input {
                authorise_purchase_order.upsert(connection, input, None)?;
            }

            if let Some(input) = authorise_purchase_order_store_override_input {
                upsert_store_override_input(connection, authorise_purchase_order, input)?;
            }

            if let Some(input) = gender_options_input {
                gender_options.upsert(connection, input, None)?;
            }

            if let Some(input) = custom_translations_input {
                custom_translations.upsert(connection, input, None)?;
            }

            if let Some(input) = custom_translations_v2_input {
                // v2 is saved independently of v1. The legacy v1 map is only
                // changed via the direct `custom_translations` input above
                // (the "legacy" namespace in the editor).
                custom_translations_v2.upsert(connection, input, None)?;
            }

            if let Some(input) = prevent_transfers_months_before_initialisation_input {
                prevent_transfers_months_before_initialisation.upsert(connection, input, None)?;
            }

            if let Some(input) = show_contact_tracing_input {
                show_contact_tracing.upsert(connection, input, None)?;
            }

            if let Some(input) = sync_records_display_threshold_input {
                sync_records_display_threshold.upsert(connection, input, None)?;
            }

            if let Some(input) = warning_for_excess_request_input {
                warning_for_excess_request.upsert(connection, input, None)?;
            }

            if let Some(input) = adjust_for_number_of_days_out_of_stock_input {
                adjust_for_number_of_days_out_of_stock.upsert(connection, input, None)?;
            }

            if let Some(input) = days_in_month_input {
                days_in_month.upsert(connection, input, None)?;
            }
            if let Some(input) = expired_stock_prevent_issue_input {
                expired_stock_prevent_issue.upsert(connection, input, None)?;
            }

            if let Some(input) = expired_stock_issue_threshold_input {
                expired_stock_issue_threshold.upsert(connection, input, None)?;
            }

            if let Some(input) = is_gaps_input {
                is_gaps.upsert(connection, input, None)?;
            }

            if let Some(input) = item_margin_overrides_supplier_margin_input {
                item_margin_overrides_supplier_margin.upsert(connection, input, None)?;
            }

            if let Some(input) = transfer_stock_to_internal_customers_at_cost_price_input {
                transfer_stock_to_internal_customers_at_cost_price.upsert(connection, input, None)?;
            }

            if let Some(input) = display_population_based_forecasting_input {
                display_population_based_forecasting.upsert(connection, input, None)?;
            }

            if let Some(input) = global_table_configs_input {
                global_table_configs.upsert(connection, input, None)?;
            }

            if let Some(input) = global_table_default_configs_input {
                global_table_default_configs.upsert(connection, input, None)?;
            }

            if let Some(input) = backdating_input {
                backdating.upsert(connection, input, None)?;
            }

            if let Some(input) = receive_payments_from_prescriptions_input {
                receive_payments_from_prescriptions.upsert(connection, input, None)?;
            }

            if let Some(input) = global_logo_input {
                global_logo.upsert(connection, input, None)?;
            }

            if let Some(input) = decimal_places_for_numbers_input {
                decimal_places_for_numbers.upsert(connection, input, None)?;
            }

            if let Some(input) = tender_price_blind_methods_input {
                tender_price_blind_methods.upsert(connection, input, None)?;
            }

            // Store preferences, input could be array of store IDs and values - iterate and insert...
            if let Some(inputs) = blind_stocktake_input {
                upsert_store_input(connection, blind_stocktake, inputs)?;
            }

            if let Some(inputs) = manage_vaccines_in_doses_input {
                upsert_store_input(connection, manage_vaccines_in_doses, inputs)?;
            }

            if let Some(inputs) = manage_vvm_status_for_stock_input {
                upsert_store_input(connection, manage_vvm_status_for_stock, inputs)?;
            }

            if let Some(inputs) = order_in_packs_input {
                upsert_store_input(connection, order_in_packs, inputs)?;
            }

            if let Some(inputs) = sort_by_vvm_status_then_expiry_input {
                upsert_store_input(connection, sort_by_vvm_status_then_expiry, inputs)?;
            }

            if let Some(inputs) = use_simplified_mobile_ui_input {
                upsert_store_input(connection, use_simplified_mobile_ui, inputs)?;
            }
            if let Some(inputs) = disable_manual_returns_input {
                upsert_store_input(connection, disable_manual_returns, inputs)?;
            }

            if let Some(inputs) = requisition_auto_finalise_input {
                upsert_store_input(connection, requisition_auto_finalise, inputs)?;
            }

            if let Some(inputs) = inbound_shipment_auto_verify_input {
                upsert_store_input(connection, inbound_shipment_auto_verify, inputs)?;
            }

            if let Some(inputs) = can_create_internal_order_from_a_requisition_input {
                upsert_store_input(
                    connection,
                    can_create_internal_order_from_a_requisition,
                    inputs,
                )?;

            }

            if let Some(inputs) = select_destination_store_for_an_internal_order_input {
                upsert_store_input(
                    connection,
                    select_destination_store_for_an_internal_order,
                    inputs,
                )?;
            }

            if let Some(inputs) = can_change_target_months_of_stock_input {
                upsert_store_input(connection, can_change_target_months_of_stock, inputs)?;
            }

            if let Some(inputs) = show_activity_in_internal_orders_input {
                upsert_store_input(connection, show_activity_in_internal_orders, inputs)?;
            }

            if let Some(inputs) = show_forecasting_in_internal_orders_input {
                upsert_store_input(connection, show_forecasting_in_internal_orders, inputs)?;
            }

            if let Some(input) = external_inbound_shipment_lines_must_be_authorised_input {
                upsert_store_input(connection, external_inbound_shipment_lines_must_be_authorised, input)?;
            }

            if let Some(input) = number_of_months_to_check_for_consumption_when_calculating_out_of_stock_products_input {
                upsert_store_input(
                    connection,
                    number_of_months_to_check_for_consumption_when_calculating_out_of_stock_products,
                    input,
                )?;
            }

             if let Some(input) = number_of_months_threshold_to_show_low_stock_alerts_for_products_input {
                upsert_store_input(
                    connection,
                    number_of_months_threshold_to_show_low_stock_alerts_for_products,
                    input,
                )?;
            }

            if let Some(input) = number_of_months_threshold_to_show_over_stock_alerts_for_products_input {
                upsert_store_input(
                    connection,
                    number_of_months_threshold_to_show_over_stock_alerts_for_products,
                    input,
                )?;
            }

            if let Some(input) = first_threshold_for_expiring_items_input {
                upsert_store_input(
                    connection,
                    first_threshold_for_expiring_items,
                    input,
                )?;
            }

            if let Some(input) = second_threshold_for_expiring_items_input {
                upsert_store_input(
                    connection,
                    second_threshold_for_expiring_items,
                    input,
                )?;
            }

            if let Some(input) = warn_when_missing_recent_stocktake_input {
                upsert_store_input(
                    connection,
                    warn_when_missing_recent_stocktake,
                    input,
                )?;
            }

            if let Some(input) = store_custom_colour_input {
                upsert_store_input(connection, store_custom_colour, input)?;
            }

            if let Some(input) = invoice_status_options_input {
                upsert_store_input(connection, invoice_status_options, input)?;
            }

            if let Some(input) = show_indicative_price_in_requisitions_input {
                upsert_store_input(connection, show_indicative_price_in_requisitions, input)?;
            }

            if let Some(input) = do_not_print_placeholder_line_labels_input {
                upsert_store_input(connection, do_not_print_placeholder_line_labels, input)?;
            }

            if let Some(input) = prompt_for_batch_and_expiry_on_inbound_shipments_input {
                upsert_store_input(connection, prompt_for_batch_and_expiry_on_inbound_shipments, input)?;
            }

            if let Some(input) = can_confirm_own_tender_input {
                upsert_store_input(connection, can_confirm_own_tender, input)?;
            }

            // Dispensing (#2188)
            if let Some(input) = dispensing_screen_input {
                dispensing_screen.upsert(connection, input, None)?;
            }
            if let Some(input) = dispensing_screen_store_override_input {
                upsert_store_override_input(connection, dispensing_screen, input)?;
            }
            if let Some(input) = use_unnamed_patient_input {
                use_unnamed_patient.upsert(connection, input, None)?;
            }
            if let Some(input) = use_unnamed_patient_store_override_input {
                upsert_store_override_input(connection, use_unnamed_patient, input)?;
            }
            if let Some(input) = start_with_unnamed_patient_input {
                start_with_unnamed_patient.upsert(connection, input, None)?;
            }
            if let Some(input) = start_with_unnamed_patient_store_override_input {
                upsert_store_override_input(connection, start_with_unnamed_patient, input)?;
            }
            if let Some(input) = ask_for_patient_type_input {
                ask_for_patient_type.upsert(connection, input, None)?;
            }
            if let Some(input) = ask_for_patient_type_store_override_input {
                upsert_store_override_input(connection, ask_for_patient_type, input)?;
            }

            Ok(())
        })
        .map_err(|error: TransactionError<UpsertPreferenceError>| error.to_inner_error())?;

    Ok(())
}

fn upsert_store_input<P: Preference>(
    connection: &StorageConnection,
    preference: P,
    input: Vec<StorePrefUpdate<P::Value>>,
) -> Result<(), UpsertPreferenceError> {
    for update in input.into_iter() {
        preference.upsert(connection, update.value, Some(update.store_id))?;
    }
    Ok(())
}

/// Apply each store's override edit: a value pins it for that store, no value
/// drops the store's row so it follows the global value again.
fn upsert_store_override_input<P: Preference>(
    connection: &StorageConnection,
    preference: P,
    input: Vec<StoreOverrideUpdate<P::Value>>,
) -> Result<(), UpsertPreferenceError> {
    for update in input.into_iter() {
        match update.value {
            Some(value) => preference.upsert(connection, value, Some(update.store_id))?,
            None => preference.clear_store_override(connection, update.store_id)?,
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::preference::{
        CustomTranslations, CustomTranslationsV2, GlobalTableConfigs, GlobalTableDefaultConfigs,
    };
    use crate::service_provider::ServiceProvider;
    use crate::sync::test_util_set_is_central_server;
    use repository::PreferenceRowRepository;
    use repository::mock::MockDataInserts;
    use repository::test_db::setup_all;

    #[actix_rt::test]
    async fn upsert_v2_does_not_touch_v1() {
        let (_, _, connection_manager, _) =
            setup_all("upsert_v2_does_not_touch_v1", MockDataInserts::none()).await;

        let service_provider = ServiceProvider::new(connection_manager);
        let ctx = service_provider.basic_context().unwrap();
        test_util_set_is_central_server(true);

        // Seed an existing v1 (legacy) map.
        let v1 = BTreeMap::from([("button.close".to_string(), "Legacy Close".to_string())]);
        CustomTranslations
            .upsert(&ctx.connection, v1.clone(), None)
            .unwrap();

        // Saving v2 must NOT modify v1 (no auto-derivation).
        let v2: CustomTranslationsV2Value = serde_json::from_value(serde_json::json!({
            "fr": { "common": { "button.close": "Fermer (custom)" } }
        }))
        .unwrap();
        upsert_preferences(
            &ctx,
            UpsertPreferences {
                custom_translations_v2: Some(v2.clone()),
                ..Default::default()
            },
        )
        .unwrap();

        assert_eq!(
            CustomTranslationsV2.load(&ctx.connection, None).unwrap(),
            v2
        );
        // v1 is untouched
        assert_eq!(CustomTranslations.load(&ctx.connection, None).unwrap(), v1);

        // The legacy v1 map is edited directly via the custom_translations input.
        let new_v1 = BTreeMap::from([("button.save".to_string(), "Legacy Save".to_string())]);
        upsert_preferences(
            &ctx,
            UpsertPreferences {
                custom_translations: Some(new_v1.clone()),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(
            CustomTranslations.load(&ctx.connection, None).unwrap(),
            new_v1
        );

        // ...and can be cleared by sending an empty map.
        upsert_preferences(
            &ctx,
            UpsertPreferences {
                custom_translations: Some(BTreeMap::new()),
                ..Default::default()
            },
        )
        .unwrap();
        assert!(
            CustomTranslations
                .load(&ctx.connection, None)
                .unwrap()
                .is_empty()
        );
    }

    // spec internal-orders rules › store-context gates: show activity and show
    // forecasting are on unless set, and a store turns its own off
    // (OMS-REG-REPL-04.116, OMS-REG-REPL-17.33).
    #[actix_rt::test]
    async fn internal_order_display_preferences_are_on_until_a_store_turns_them_off() {
        use crate::preference::{ShowActivityInInternalOrders, ShowForecastingInInternalOrders};
        use repository::mock::{mock_store_a, mock_store_b};

        let (_, _, connection_manager, _) = setup_all(
            "internal_order_display_preferences_are_on_until_a_store_turns_them_off",
            MockDataInserts::none().names().stores(),
        )
        .await;
        let service_provider = ServiceProvider::new(connection_manager);
        let ctx = service_provider.basic_context().unwrap();
        test_util_set_is_central_server(true);
        let (a, b) = (mock_store_a().id, mock_store_b().id);

        let shown = |store: &str| {
            (
                ShowActivityInInternalOrders
                    .load(&ctx.connection, Some(store.to_string()))
                    .unwrap(),
                ShowForecastingInInternalOrders
                    .load(&ctx.connection, Some(store.to_string()))
                    .unwrap(),
            )
        };
        assert_eq!(shown(&a), (true, true));

        upsert_preferences(
            &ctx,
            UpsertPreferences {
                show_activity_in_internal_orders: Some(vec![StorePrefUpdate {
                    store_id: a.clone(),
                    value: false,
                }]),
                show_forecasting_in_internal_orders: Some(vec![StorePrefUpdate {
                    store_id: a.clone(),
                    value: false,
                }]),
                ..Default::default()
            },
        )
        .unwrap();

        assert_eq!(shown(&a), (false, false));
        assert_eq!(shown(&b), (true, true));
    }

    #[actix_rt::test]
    async fn dispensing_preferences_save_globally_and_per_store() {
        use crate::preference::{
            AskForPatientType, DispensingScreen, DispensingScreenOption, StartWithUnnamedPatient,
            UseUnnamedPatient,
        };
        use repository::mock::{mock_store_a, mock_store_b};

        let (_, _, connection_manager, _) = setup_all(
            "dispensing_preferences_save_globally_and_per_store",
            MockDataInserts::none().names().stores(),
        )
        .await;
        let service_provider = ServiceProvider::new(connection_manager);
        let ctx = service_provider.basic_context().unwrap();
        test_util_set_is_central_server(true);
        let (a, b) = (mock_store_a().id, mock_store_b().id);
        fn override_for<T>(store: &str, value: Option<T>) -> Option<Vec<StoreOverrideUpdate<T>>> {
            Some(vec![StoreOverrideUpdate {
                store_id: store.to_string(),
                value,
            }])
        }

        // spec rules › dispensing preferences: Standard and off until set.
        assert_eq!(
            DispensingScreen
                .load(&ctx.connection, Some(a.clone()))
                .unwrap(),
            DispensingScreenOption::Standard
        );
        for loaded in [
            UseUnnamedPatient.load(&ctx.connection, Some(a.clone())),
            StartWithUnnamedPatient.load(&ctx.connection, Some(a.clone())),
            AskForPatientType.load(&ctx.connection, Some(a.clone())),
        ] {
            assert!(!loaded.unwrap());
        }

        // One save sets every global value, and store A's own values.
        upsert_preferences(
            &ctx,
            UpsertPreferences {
                dispensing_screen: Some(DispensingScreenOption::Simple),
                dispensing_screen_store_override: override_for(
                    &a,
                    Some(DispensingScreenOption::Standard),
                ),
                use_unnamed_patient: Some(true),
                use_unnamed_patient_store_override: override_for(&a, Some(false)),
                start_with_unnamed_patient: Some(true),
                start_with_unnamed_patient_store_override: override_for(&a, Some(false)),
                ask_for_patient_type: Some(true),
                ask_for_patient_type_store_override: override_for(&a, Some(false)),
                ..Default::default()
            },
        )
        .unwrap();

        // Store A keeps its own values; store B follows the global ones.
        let screen = |store: &str| {
            DispensingScreen
                .load(&ctx.connection, Some(store.to_string()))
                .unwrap()
        };
        assert_eq!(screen(&a), DispensingScreenOption::Standard);
        assert_eq!(screen(&b), DispensingScreenOption::Simple);
        for (pref, store, expected) in [
            (
                &UseUnnamedPatient as &dyn Preference<Value = bool>,
                &a,
                false,
            ),
            (&UseUnnamedPatient, &b, true),
            (&StartWithUnnamedPatient, &a, false),
            (&StartWithUnnamedPatient, &b, true),
            (&AskForPatientType, &a, false),
            (&AskForPatientType, &b, true),
        ] {
            assert_eq!(
                pref.load(&ctx.connection, Some(store.clone())).unwrap(),
                expected,
                "{} at {store}",
                pref.key_str()
            );
        }

        // A null value removes store A's own value: it follows global again.
        upsert_preferences(
            &ctx,
            UpsertPreferences {
                dispensing_screen_store_override: override_for(&a, None),
                use_unnamed_patient_store_override: override_for(&a, None),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(screen(&a), DispensingScreenOption::Simple);
        assert!(
            UseUnnamedPatient
                .load(&ctx.connection, Some(a.clone()))
                .unwrap()
        );
        // The others were not in that save, so A still has its own.
        assert!(
            !AskForPatientType
                .load(&ctx.connection, Some(a.clone()))
                .unwrap()
        );
    }

    #[actix_rt::test]
    async fn dispensing_preferences_are_listed_globally_and_per_store() {
        use crate::preference::{
            DispensingScreenOption, PrefKey, PreferenceService, PreferenceServiceTrait,
            PreferenceType,
        };
        use repository::mock::{mock_store_a, mock_store_b};

        let (_, _, connection_manager, _) = setup_all(
            "dispensing_preferences_are_listed_globally_and_per_store",
            MockDataInserts::none().names().stores(),
        )
        .await;
        let service_provider = ServiceProvider::new(connection_manager.clone());
        let ctx = service_provider.basic_context().unwrap();
        test_util_set_is_central_server(true);
        let (a, b) = (mock_store_a().id, mock_store_b().id);
        fn own<T>(store: &str, value: Option<T>) -> StoreOverrideUpdate<T> {
            StoreOverrideUpdate {
                store_id: store.to_string(),
                value,
            }
        }

        // Simple and on for every store; A has its own value for each, and B
        // its own dispensing screen too.
        upsert_preferences(
            &ctx,
            UpsertPreferences {
                dispensing_screen: Some(DispensingScreenOption::Simple),
                dispensing_screen_store_override: Some(vec![
                    own(&a, Some(DispensingScreenOption::Standard)),
                    own(&b, Some(DispensingScreenOption::Standard)),
                ]),
                use_unnamed_patient: Some(true),
                use_unnamed_patient_store_override: Some(vec![own(&a, Some(false))]),
                start_with_unnamed_patient: Some(true),
                start_with_unnamed_patient_store_override: Some(vec![own(&a, Some(false))]),
                ask_for_patient_type: Some(true),
                ask_for_patient_type_store_override: Some(vec![own(&a, Some(false))]),
                ..Default::default()
            },
        )
        .unwrap();

        let service = PreferenceService {};
        let listed = |store_id: Option<&str>, pref_type: PreferenceType| {
            service
                .get_preference_descriptions(
                    connection_manager.connection().unwrap(),
                    store_id.map(str::to_string),
                    pref_type,
                )
                .unwrap()
        };
        let overriding = |key: PrefKey| {
            let mut ids: Vec<String> = listed(None, PreferenceType::Global)
                .into_iter()
                .find(|d| d.key.to_string() == key.to_string())
                .unwrap_or_else(|| panic!("{key} is listed globally"))
                .overriding_stores
                .unwrap_or_default()
                .into_iter()
                .map(|s| s.store_id)
                .collect();
            ids.sort();
            ids
        };
        let mut a_and_b = vec![a.clone(), b.clone()];
        a_and_b.sort();
        let switches = [
            PrefKey::UseUnnamedPatient,
            PrefKey::StartWithUnnamedPatient,
            PrefKey::AskForPatientType,
        ];

        // The global listing has all four, each naming the stores with their
        // own value (spec global-preferences, OMS-REG-GPREF-01.38).
        assert_eq!(overriding(PrefKey::DispensingScreen), a_and_b);
        for key in switches.clone() {
            assert_eq!(overriding(key.clone()), vec![a.clone()], "{key}");
        }

        // A store's listing has all four too, each saying whether the store
        // has its own value and what the global value is.
        let in_store = |store: &str, key: PrefKey| {
            listed(Some(store), PreferenceType::Store)
                .into_iter()
                .find(|d| d.key.to_string() == key.to_string())
                .unwrap_or_else(|| panic!("{key} is listed for {store}"))
        };
        let screen_a = in_store(&a, PrefKey::DispensingScreen);
        assert_eq!(screen_a.value, serde_json::json!("STANDARD"));
        let screen_override = screen_a.store_override.unwrap();
        assert!(screen_override.is_overridden);
        assert_eq!(screen_override.global_value, serde_json::json!("SIMPLE"));
        for key in switches.clone() {
            let at_a = in_store(&a, key.clone());
            assert_eq!(at_a.value, serde_json::json!(false), "{key} at A");
            assert!(at_a.store_override.unwrap().is_overridden, "{key} at A");
            let at_b = in_store(&b, key.clone());
            assert_eq!(at_b.value, serde_json::json!(true), "{key} at B");
            assert!(!at_b.store_override.unwrap().is_overridden, "{key} at B");
        }

        // Removing A's own dispensing screen leaves B's alone, and removing a
        // value B never had is not an error.
        upsert_preferences(
            &ctx,
            UpsertPreferences {
                dispensing_screen_store_override: Some(vec![own(&a, None)]),
                use_unnamed_patient_store_override: Some(vec![own(&b, None)]),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(overriding(PrefKey::DispensingScreen), vec![b.clone()]);
        assert_eq!(overriding(PrefKey::UseUnnamedPatient), vec![a.clone()]);
    }

    // The React front end saves its shared table layouts to global_table_configs
    // and the Solid front end to global_table_default_configs. The shapes differ,
    // so a save from one front end must never change the other's layouts.
    #[actix_rt::test]
    async fn upsert_table_default_configs_does_not_touch_table_configs() {
        let (_, _, connection_manager, _) = setup_all(
            "upsert_table_default_configs_does_not_touch_table_configs",
            MockDataInserts::none(),
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let ctx = service_provider.basic_context().unwrap();
        test_util_set_is_central_server(true);

        let react_layouts = serde_json::json!({
            "stock-list": { "columnPinning": { "left": ["itemCode"] } }
        });
        GlobalTableConfigs
            .upsert(&ctx.connection, react_layouts.clone(), None)
            .unwrap();

        let solid_layouts = serde_json::json!({
            "stock-list": { "base": { "columnPinning": { "left": ["item-code"] } } }
        });
        upsert_preferences(
            &ctx,
            UpsertPreferences {
                global_table_default_configs: Some(solid_layouts.clone()),
                ..Default::default()
            },
        )
        .unwrap();

        assert_eq!(
            GlobalTableDefaultConfigs
                .load(&ctx.connection, None)
                .unwrap(),
            solid_layouts
        );
        assert_eq!(
            GlobalTableConfigs.load(&ctx.connection, None).unwrap(),
            react_layouts
        );
    }

    #[actix_rt::test]
    async fn upsert_table_configs_does_not_touch_table_default_configs() {
        let (_, _, connection_manager, _) = setup_all(
            "upsert_table_configs_does_not_touch_table_default_configs",
            MockDataInserts::none(),
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let ctx = service_provider.basic_context().unwrap();
        test_util_set_is_central_server(true);

        let solid_layouts = serde_json::json!({
            "stock-list": { "base": { "columnPinning": { "left": ["item-code"] } } }
        });
        GlobalTableDefaultConfigs
            .upsert(&ctx.connection, solid_layouts.clone(), None)
            .unwrap();

        let react_layouts = serde_json::json!({
            "stock-list": { "columnPinning": { "left": ["itemCode"] } }
        });
        upsert_preferences(
            &ctx,
            UpsertPreferences {
                global_table_configs: Some(react_layouts.clone()),
                ..Default::default()
            },
        )
        .unwrap();

        assert_eq!(
            GlobalTableConfigs.load(&ctx.connection, None).unwrap(),
            react_layouts
        );
        assert_eq!(
            GlobalTableDefaultConfigs
                .load(&ctx.connection, None)
                .unwrap(),
            solid_layouts
        );
    }

    // The migration fragment that converts global_table_configs writes this
    // row id directly, so it must match what the preference saves to.
    #[actix_rt::test]
    async fn upsert_table_default_configs_writes_global_row() {
        let (_, _, connection_manager, _) = setup_all(
            "upsert_table_default_configs_writes_global_row",
            MockDataInserts::none(),
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let ctx = service_provider.basic_context().unwrap();
        test_util_set_is_central_server(true);

        let layouts = serde_json::json!({ "stock-list": { "base": {} } });
        upsert_preferences(
            &ctx,
            UpsertPreferences {
                global_table_default_configs: Some(layouts.clone()),
                ..Default::default()
            },
        )
        .unwrap();

        let row = PreferenceRowRepository::new(&ctx.connection)
            .find_one_by_id("global_table_default_configs_global")
            .unwrap()
            .expect("global_table_default_configs_global row");
        assert_eq!(row.key, "global_table_default_configs");
        assert_eq!(row.store_id, None);
        assert_eq!(
            serde_json::from_str::<serde_json::Value>(&row.value).unwrap(),
            layouts
        );
    }

    #[actix_rt::test]
    async fn upsert_table_default_configs_requires_central_server() {
        let (_, _, connection_manager, _) = setup_all(
            "upsert_table_default_configs_requires_central_server",
            MockDataInserts::none(),
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let ctx = service_provider.basic_context().unwrap();
        test_util_set_is_central_server(false);

        let result = upsert_preferences(
            &ctx,
            UpsertPreferences {
                global_table_default_configs: Some(serde_json::json!({})),
                ..Default::default()
            },
        );

        assert_eq!(result, Err(UpsertPreferenceError::NotACentralServer));
        assert_eq!(
            PreferenceRowRepository::new(&ctx.connection)
                .find_one_by_id("global_table_default_configs_global")
                .unwrap(),
            None
        );
    }
}
