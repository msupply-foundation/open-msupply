use crate::service_provider::ServiceContext;

pub mod types;
use repository::StorageConnection;
pub use types::*;
mod query_preference;

pub mod preferences;
pub use preferences::*;
pub mod upsert;
pub mod upsert_helpers;

pub use upsert::*;

pub trait PreferenceServiceTrait: Sync + Send {
    fn get_preference_provider(&self) -> PreferenceProvider {
        get_preference_provider()
    }

    fn get_preference_descriptions(
        &self,
        connection: StorageConnection,
        store_id: Option<String>,
        pref_type: PreferenceType,
    ) -> Result<Vec<PreferenceDescription>, PreferenceError> {
        let PreferenceProvider {
            // Global preferences
            allow_tracking_of_stock_by_donor,
            authorise_purchase_order,
            // v1 custom translations are hidden from the preferences edit list; they can still
            // be edited via the v2 custom translations editor (legacy namespace) when needed.
            custom_translations: _,
            custom_translations_v2,
            gender_options,
            prevent_transfers_months_before_initialisation,
            show_contact_tracing,
            sync_records_display_threshold,
            warning_for_excess_request,
            adjust_for_number_of_days_out_of_stock,
            days_in_month,
            expired_stock_prevent_issue,
            expired_stock_issue_threshold,
            show_indicative_price_in_requisitions,
            item_margin_overrides_supplier_margin,
            transfer_stock_to_internal_customers_at_cost_price,
            is_gaps,
            display_population_based_forecasting,
            global_table_configs: _, // Not included in preference descriptions UI
            global_table_default_configs: _, // Not included in preference descriptions UI
            backdating,
            // Hidden from the preferences edit UI until prescription payment
            // functionality is implemented (#6179)
            receive_payments_from_prescriptions: _,
            global_logo,
            decimal_places_for_numbers,
            // TO-DO: list it for editing once a surface for it is specified
            tender_price_blind_methods: _,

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
            can_create_internal_order_from_a_requisition,
            select_destination_store_for_an_internal_order,
            can_change_target_months_of_stock,
            show_activity_in_internal_orders,
            show_forecasting_in_internal_orders,
            external_inbound_shipment_lines_must_be_authorised,
            number_of_months_to_check_for_consumption_when_calculating_out_of_stock_products,
            number_of_months_threshold_to_show_low_stock_alerts_for_products,
            number_of_months_threshold_to_show_over_stock_alerts_for_products,
            first_threshold_for_expiring_items,
            second_threshold_for_expiring_items,
            warn_when_missing_recent_stocktake,
            store_custom_colour,
            invoice_status_options,
            do_not_print_placeholder_line_labels,
            prompt_for_batch_and_expiry_on_inbound_shipments,
            can_confirm_own_tender,
            // Dispensing (#2188)
            dispensing_screen,
            use_unnamed_patient,
            start_with_unnamed_patient,
            ask_for_patient_type,
        } = self.get_preference_provider();

        let input = AppendIfTypeInputs {
            pref_type,
            connection,
            store_id: store_id.clone(),
        };

        let mut prefs: Vec<PreferenceDescription> = Vec::new();

        // Global preferences
        append_if_type(allow_tracking_of_stock_by_donor, &mut prefs, &input)?;
        append_if_type(authorise_purchase_order, &mut prefs, &input)?;
        append_if_type(custom_translations_v2, &mut prefs, &input)?;
        append_if_type(gender_options, &mut prefs, &input)?;
        append_if_type(
            prevent_transfers_months_before_initialisation,
            &mut prefs,
            &input,
        )?;
        append_if_type(show_contact_tracing, &mut prefs, &input)?;
        append_if_type(sync_records_display_threshold, &mut prefs, &input)?;
        append_if_type(warning_for_excess_request, &mut prefs, &input)?;
        append_if_type(adjust_for_number_of_days_out_of_stock, &mut prefs, &input)?;
        append_if_type(days_in_month, &mut prefs, &input)?;
        append_if_type(expired_stock_prevent_issue, &mut prefs, &input)?;
        append_if_type(expired_stock_issue_threshold, &mut prefs, &input)?;
        append_if_type(show_indicative_price_in_requisitions, &mut prefs, &input)?;
        append_if_type(item_margin_overrides_supplier_margin, &mut prefs, &input)?;
        append_if_type(
            transfer_stock_to_internal_customers_at_cost_price,
            &mut prefs,
            &input,
        )?;
        append_if_type(is_gaps, &mut prefs, &input)?;
        append_if_type(display_population_based_forecasting, &mut prefs, &input)?;
        append_if_type(backdating, &mut prefs, &input)?;
        append_if_type(global_logo, &mut prefs, &input)?;
        append_if_type(decimal_places_for_numbers, &mut prefs, &input)?;
        // TODO: receive_payments_from_prescriptions intentionally omitted, hidden from
        // the edit UI until prescription payment functionality exists

        // Store preferences
        append_if_type(blind_stocktake, &mut prefs, &input)?;
        append_if_type(order_in_packs, &mut prefs, &input)?;
        append_if_type(sort_by_vvm_status_then_expiry, &mut prefs, &input)?;
        append_if_type(use_simplified_mobile_ui, &mut prefs, &input)?;
        append_if_type(disable_manual_returns, &mut prefs, &input)?;
        append_if_type(requisition_auto_finalise, &mut prefs, &input)?;
        append_if_type(inbound_shipment_auto_verify, &mut prefs, &input)?;
        append_if_type(manage_vvm_status_for_stock, &mut prefs, &input)?;
        append_if_type(manage_vaccines_in_doses, &mut prefs, &input)?;
        append_if_type(
            can_create_internal_order_from_a_requisition,
            &mut prefs,
            &input,
        )?;
        append_if_type(
            select_destination_store_for_an_internal_order,
            &mut prefs,
            &input,
        )?;
        append_if_type(can_change_target_months_of_stock, &mut prefs, &input)?;
        append_if_type(show_activity_in_internal_orders, &mut prefs, &input)?;
        append_if_type(show_forecasting_in_internal_orders, &mut prefs, &input)?;
        append_if_type(
            external_inbound_shipment_lines_must_be_authorised,
            &mut prefs,
            &input,
        )?;
        append_if_type(
            number_of_months_to_check_for_consumption_when_calculating_out_of_stock_products,
            &mut prefs,
            &input,
        )?;
        append_if_type(
            number_of_months_threshold_to_show_low_stock_alerts_for_products,
            &mut prefs,
            &input,
        )?;
        append_if_type(
            number_of_months_threshold_to_show_over_stock_alerts_for_products,
            &mut prefs,
            &input,
        )?;
        append_if_type(first_threshold_for_expiring_items, &mut prefs, &input)?;
        append_if_type(second_threshold_for_expiring_items, &mut prefs, &input)?;
        append_if_type(store_custom_colour, &mut prefs, &input)?;
        append_if_type(warn_when_missing_recent_stocktake, &mut prefs, &input)?;
        append_if_type(invoice_status_options, &mut prefs, &input)?;
        append_if_type(do_not_print_placeholder_line_labels, &mut prefs, &input)?;
        append_if_type(
            prompt_for_batch_and_expiry_on_inbound_shipments,
            &mut prefs,
            &input,
        )?;
        append_if_type(can_confirm_own_tender, &mut prefs, &input)?;

        // Dispensing (#2188): global preferences a store may override. Last,
        // so every earlier row keeps its place in both listings.
        append_if_type(dispensing_screen, &mut prefs, &input)?;
        append_if_type(use_unnamed_patient, &mut prefs, &input)?;
        append_if_type(start_with_unnamed_patient, &mut prefs, &input)?;
        append_if_type(ask_for_patient_type, &mut prefs, &input)?;

        Ok(prefs)
    }

    fn upsert(
        &self,
        ctx: &ServiceContext,
        input: UpsertPreferences,
    ) -> Result<(), UpsertPreferenceError> {
        upsert_preferences(ctx, input)
    }
}

pub struct PreferenceService {}
impl PreferenceServiceTrait for PreferenceService {}

struct AppendIfTypeInputs {
    pref_type: PreferenceType,
    connection: StorageConnection,
    store_id: Option<String>,
}

fn append_if_type(
    pref: impl Preference,
    pref_descriptions: &mut Vec<PreferenceDescription>,
    AppendIfTypeInputs {
        pref_type,
        connection,
        store_id,
    }: &AppendIfTypeInputs,
) -> Result<(), PreferenceError> {
    // A preference is listed under its own type. A global preference that allows a
    // store override is also listed under Store, carrying the store's effective
    // value; under Global it always describes the global row, whatever store the
    // caller's context names.
    let listed = pref.preference_type() == *pref_type
        || (*pref_type == PreferenceType::Store && pref.allows_store_override());
    if listed {
        let store_id = match pref_type {
            PreferenceType::Global => None,
            PreferenceType::Store => store_id.clone(),
        };
        pref_descriptions.push(pref.as_description(connection, store_id)?);
    }
    Ok(())
}

// Note, we don't have a get_preference() function here as preferences can be accessed like this:
// `let can_manage = ManageVvmStatus.load(connection, store_id);`
