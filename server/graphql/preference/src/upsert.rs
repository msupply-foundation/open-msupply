use std::collections::BTreeMap;

use async_graphql::*;
use graphql_core::{
    ContextExt,
    standard_graphql_error::{StandardGraphqlError, validate_auth},
};
use graphql_types::types::{
    InvoiceNodeStatus, TenderMethod, dispensing_screen::DispensingScreenNode,
    patient::GenderTypeNode,
};
use repository::{GenderType, InvoiceStatus};
use service::{
    auth::{Resource, ResourceAccessRequest},
    preference::{
        BackdatingData, CommonMedicine, DispensingScreenOption, StoreOverrideUpdate,
        StorePrefUpdate, UpsertPreferenceError, UpsertPreferences,
        WarnWhenMissingRecentStocktakeData,
    },
};

#[derive(InputObject)]
pub struct BoolStorePrefInput {
    pub store_id: String,
    pub value: bool,
}

/// One store's edit of a global preference it may override. A null `value`
/// CLEARS the store's override, returning the store to the global value — the
/// only way back once a store has pinned its own.
#[derive(InputObject)]
pub struct BoolStoreOverrideInput {
    pub store_id: String,
    pub value: Option<bool>,
}

/// One store's edit of the dispensing screen. A null `value` CLEARS the
/// store's own value, returning the store to the global value.
#[derive(InputObject)]
pub struct DispensingScreenStoreOverrideInput {
    pub store_id: String,
    pub value: Option<DispensingScreenNode>,
}

#[derive(InputObject)]
pub struct IntegerStorePrefInput {
    pub store_id: String,
    pub value: i32,
}

#[derive(InputObject)]
pub struct FloatStorePrefInput {
    pub store_id: String,
    pub value: f64,
}

#[derive(InputObject)]
pub struct StringStorePrefInput {
    pub store_id: String,
    pub value: String,
}

#[derive(InputObject)]
pub struct BackdatingInput {
    pub shipments_enabled: bool,
    pub inventory_adjustments_enabled: bool,
    pub max_days: i32,
}

#[derive(InputObject)]
pub struct WarnWhenMissingRecentStocktakeDataInput {
    pub enabled: bool,
    pub max_age: u32,
    pub min_items: u32,
}

#[derive(InputObject)]
pub struct WarnWhenMissingRecentStocktakeInput {
    pub store_id: String,
    pub value: WarnWhenMissingRecentStocktakeDataInput,
}

#[derive(InputObject)]
pub struct CommonMedicineInput {
    pub item_id: String,
    pub amounts: Vec<f64>,
}

#[derive(InputObject)]
pub struct CommonMedicinesInput {
    pub store_id: String,
    pub value: Vec<CommonMedicineInput>,
}

#[derive(InputObject)]
pub struct InvoiceStatusOptionsInput {
    pub store_id: String,
    pub value: Vec<InvoiceNodeStatus>,
}

#[derive(InputObject)]
pub struct UpsertPreferencesInput {
    // Global preferences
    pub allow_tracking_of_stock_by_donor: Option<bool>,
    pub authorise_purchase_order: Option<bool>,
    pub authorise_purchase_order_store_override: Option<Vec<BoolStoreOverrideInput>>,
    pub custom_translations: Option<BTreeMap<String, String>>,
    /// v2 custom translations, shape: `language -> namespace -> key -> value`.
    /// Passed as a JSON value to avoid nested-map InputObject friction.
    pub custom_translations_v2: Option<serde_json::Value>,
    pub gender_options: Option<Vec<GenderTypeNode>>,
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
    pub backdating: Option<BackdatingInput>,
    pub receive_payments_from_prescriptions: Option<bool>,
    pub global_logo: Option<String>,
    pub decimal_places_for_numbers: Option<i32>,
    pub tender_price_blind_methods: Option<Vec<TenderMethod>>,

    // Store preferences
    pub blind_stocktake: Option<Vec<BoolStorePrefInput>>,
    pub manage_vaccines_in_doses: Option<Vec<BoolStorePrefInput>>,
    pub manage_vvm_status_for_stock: Option<Vec<BoolStorePrefInput>>,
    pub order_in_packs: Option<Vec<BoolStorePrefInput>>,
    pub sort_by_vvm_status_then_expiry: Option<Vec<BoolStorePrefInput>>,
    pub use_simplified_mobile_ui: Option<Vec<BoolStorePrefInput>>,
    pub disable_manual_returns: Option<Vec<BoolStorePrefInput>>,
    pub requisition_auto_finalise: Option<Vec<BoolStorePrefInput>>,
    pub inbound_shipment_auto_verify: Option<Vec<BoolStorePrefInput>>,
    pub can_create_internal_order_from_a_requisition: Option<Vec<BoolStorePrefInput>>,
    pub select_destination_store_for_an_internal_order: Option<Vec<BoolStorePrefInput>>,
    pub can_change_target_months_of_stock: Option<Vec<BoolStorePrefInput>>,
    pub external_inbound_shipment_lines_must_be_authorised: Option<Vec<BoolStorePrefInput>>,
    pub number_of_months_to_check_for_consumption_when_calculating_out_of_stock_products:
        Option<Vec<IntegerStorePrefInput>>,
    pub number_of_months_threshold_to_show_low_stock_alerts_for_products:
        Option<Vec<FloatStorePrefInput>>,
    pub number_of_months_threshold_to_show_over_stock_alerts_for_products:
        Option<Vec<FloatStorePrefInput>>,
    pub first_threshold_for_expiring_items: Option<Vec<IntegerStorePrefInput>>,
    pub second_threshold_for_expiring_items: Option<Vec<IntegerStorePrefInput>>,
    pub warn_when_missing_recent_stocktake: Option<Vec<WarnWhenMissingRecentStocktakeInput>>,
    pub store_custom_colour: Option<Vec<StringStorePrefInput>>,
    pub invoice_status_options: Option<Vec<InvoiceStatusOptionsInput>>,
    pub show_indicative_price_in_requisitions: Option<Vec<BoolStorePrefInput>>,
    pub do_not_print_placeholder_line_labels: Option<Vec<BoolStorePrefInput>>,
    pub prompt_for_batch_and_expiry_on_inbound_shipments: Option<Vec<BoolStorePrefInput>>,
    pub can_confirm_own_tender: Option<Vec<BoolStorePrefInput>>,
    pub common_medicines: Option<Vec<CommonMedicinesInput>>,
    // Dispensing (#2188): the global value, and a store's own value
    pub dispensing_screen: Option<DispensingScreenNode>,
    pub dispensing_screen_store_override: Option<Vec<DispensingScreenStoreOverrideInput>>,
    pub use_unnamed_patient: Option<bool>,
    pub use_unnamed_patient_store_override: Option<Vec<BoolStoreOverrideInput>>,
    pub start_with_unnamed_patient: Option<bool>,
    pub start_with_unnamed_patient_store_override: Option<Vec<BoolStoreOverrideInput>>,
    pub ask_for_patient_type: Option<bool>,
    pub ask_for_patient_type_store_override: Option<Vec<BoolStoreOverrideInput>>,
}

pub fn upsert_preferences(
    ctx: &Context<'_>,
    store_id: String,
    input: UpsertPreferencesInput,
) -> Result<()> {
    validate_auth(
        ctx,
        &ResourceAccessRequest {
            resource: Resource::MutatePreferences,
            store_id: Some(store_id.to_string()),
            require_central_standalone: false,
        },
    )?;
    let service_provider = ctx.service_provider();
    let service_context = service_provider.basic_context()?;

    service_provider
        .preference_service
        .upsert(&service_context, input.to_domain())
        .map_err(|error| match error {
            // Failed validation is the caller's error, not a server fault
            UpsertPreferenceError::InvalidValue(_, _) => {
                StandardGraphqlError::BadUserInput(error.to_string()).extend()
            }
            _ => error.into(),
        })?;

    Ok(())
}

impl UpsertPreferencesInput {
    pub fn to_domain(&self) -> UpsertPreferences {
        let UpsertPreferencesInput {
            // Global preferences
            allow_tracking_of_stock_by_donor,
            authorise_purchase_order,
            authorise_purchase_order_store_override,
            custom_translations,
            custom_translations_v2,
            prevent_transfers_months_before_initialisation,
            gender_options,
            show_contact_tracing,
            sync_records_display_threshold,
            warning_for_excess_request,
            adjust_for_number_of_days_out_of_stock,
            days_in_month,
            expired_stock_prevent_issue,
            expired_stock_issue_threshold,
            item_margin_overrides_supplier_margin,
            transfer_stock_to_internal_customers_at_cost_price,
            is_gaps,
            display_population_based_forecasting,
            global_table_configs,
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
            can_create_internal_order_from_a_requisition,
            select_destination_store_for_an_internal_order,
            can_change_target_months_of_stock,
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
            common_medicines,
            dispensing_screen,
            dispensing_screen_store_override,
            use_unnamed_patient,
            use_unnamed_patient_store_override,
            start_with_unnamed_patient,
            start_with_unnamed_patient_store_override,
            ask_for_patient_type,
            ask_for_patient_type_store_override,
        } = self;

        UpsertPreferences {
            // Global preferences
            allow_tracking_of_stock_by_donor: *allow_tracking_of_stock_by_donor,
            authorise_purchase_order: *authorise_purchase_order,
            authorise_purchase_order_store_override: authorise_purchase_order_store_override
                .as_ref()
                .map(|i| i.iter().map(|i| i.to_domain()).collect()),
            custom_translations: custom_translations.clone(),
            custom_translations_v2: custom_translations_v2
                .clone()
                .and_then(|v| serde_json::from_value(v).ok()),
            gender_options: gender_options
                .as_ref()
                .map(|i| i.iter().map(|i| GenderType::from(*i)).collect()),
            prevent_transfers_months_before_initialisation:
                *prevent_transfers_months_before_initialisation,
            show_contact_tracing: *show_contact_tracing,
            sync_records_display_threshold: *sync_records_display_threshold,
            warning_for_excess_request: *warning_for_excess_request,
            adjust_for_number_of_days_out_of_stock: *adjust_for_number_of_days_out_of_stock,
            days_in_month: *days_in_month,
            expired_stock_prevent_issue: *expired_stock_prevent_issue,
            expired_stock_issue_threshold: *expired_stock_issue_threshold,
            item_margin_overrides_supplier_margin: *item_margin_overrides_supplier_margin,
            transfer_stock_to_internal_customers_at_cost_price:
                *transfer_stock_to_internal_customers_at_cost_price,
            is_gaps: *is_gaps,
            display_population_based_forecasting: *display_population_based_forecasting,

            global_table_configs: global_table_configs.clone(),
            backdating: backdating.as_ref().map(|b| BackdatingData {
                shipments_enabled: b.shipments_enabled,
                inventory_adjustments_enabled: b.inventory_adjustments_enabled,
                max_days: b.max_days,
            }),
            receive_payments_from_prescriptions: *receive_payments_from_prescriptions,
            global_logo: global_logo.clone(),
            decimal_places_for_numbers: *decimal_places_for_numbers,
            tender_price_blind_methods: tender_price_blind_methods
                .as_ref()
                .map(|methods| methods.iter().map(|method| (*method).into()).collect()),
            // Store preferences
            blind_stocktake: blind_stocktake
                .as_ref()
                .map(|i| i.iter().map(|i| i.to_domain()).collect()),
            manage_vaccines_in_doses: manage_vaccines_in_doses
                .as_ref()
                .map(|i| i.iter().map(|i| i.to_domain()).collect()),
            manage_vvm_status_for_stock: manage_vvm_status_for_stock
                .as_ref()
                .map(|i| i.iter().map(|i| i.to_domain()).collect()),
            order_in_packs: order_in_packs
                .as_ref()
                .map(|i| i.iter().map(|i| i.to_domain()).collect()),
            sort_by_vvm_status_then_expiry: sort_by_vvm_status_then_expiry
                .as_ref()
                .map(|i| i.iter().map(|i| i.to_domain()).collect()),
            use_simplified_mobile_ui: use_simplified_mobile_ui
                .as_ref()
                .map(|i| i.iter().map(|i| i.to_domain()).collect()),
            disable_manual_returns: disable_manual_returns
                .as_ref()
                .map(|i| i.iter().map(|i| i.to_domain()).collect()),
            requisition_auto_finalise: requisition_auto_finalise
                .as_ref()
                .map(|i| i.iter().map(|i| i.to_domain()).collect()),
            inbound_shipment_auto_verify: inbound_shipment_auto_verify
                .as_ref()
                .map(|i| i.iter().map(|i| i.to_domain()).collect()),
            can_create_internal_order_from_a_requisition:
                can_create_internal_order_from_a_requisition
                    .as_ref()
                    .map(|i| i.iter().map(|i| i.to_domain()).collect()),
            select_destination_store_for_an_internal_order:
                select_destination_store_for_an_internal_order
                    .as_ref()
                    .map(|i| i.iter().map(|i| i.to_domain()).collect()),
            can_change_target_months_of_stock: can_change_target_months_of_stock
                .as_ref()
                .map(|i| i.iter().map(|i| i.to_domain()).collect()),
            number_of_months_to_check_for_consumption_when_calculating_out_of_stock_products:
                number_of_months_to_check_for_consumption_when_calculating_out_of_stock_products
                    .as_ref()
                    .map(|i| i.iter().map(|i| i.to_domain()).collect()),
            number_of_months_threshold_to_show_low_stock_alerts_for_products:
                number_of_months_threshold_to_show_low_stock_alerts_for_products
                    .as_ref()
                    .map(|i| i.iter().map(|i| i.to_domain()).collect()),
            number_of_months_threshold_to_show_over_stock_alerts_for_products:
                number_of_months_threshold_to_show_over_stock_alerts_for_products
                    .as_ref()
                    .map(|i| i.iter().map(|i| i.to_domain()).collect()),
            first_threshold_for_expiring_items: first_threshold_for_expiring_items
                .as_ref()
                .map(|i| i.iter().map(|i| i.to_domain()).collect()),
            second_threshold_for_expiring_items: second_threshold_for_expiring_items
                .as_ref()
                .map(|i| i.iter().map(|i| i.to_domain()).collect()),
            warn_when_missing_recent_stocktake: warn_when_missing_recent_stocktake
                .as_ref()
                .map(|i| i.iter().map(|i| i.to_domain()).collect()),
            store_custom_colour: store_custom_colour
                .as_ref()
                .map(|i| i.iter().map(|i| i.to_domain()).collect()),
            invoice_status_options: invoice_status_options
                .as_ref()
                .map(|i| i.iter().map(|i| i.to_domain()).collect()),
            external_inbound_shipment_lines_must_be_authorised:
                external_inbound_shipment_lines_must_be_authorised
                    .as_ref()
                    .map(|i| i.iter().map(|i| i.to_domain()).collect()),
            show_indicative_price_in_requisitions: show_indicative_price_in_requisitions
                .as_ref()
                .map(|i| i.iter().map(|i| i.to_domain()).collect()),
            do_not_print_placeholder_line_labels: do_not_print_placeholder_line_labels
                .as_ref()
                .map(|i| i.iter().map(|i| i.to_domain()).collect()),
            prompt_for_batch_and_expiry_on_inbound_shipments:
                prompt_for_batch_and_expiry_on_inbound_shipments
                    .as_ref()
                    .map(|i| i.iter().map(|i| i.to_domain()).collect()),
            can_confirm_own_tender: can_confirm_own_tender
                .as_ref()
                .map(|i| i.iter().map(|i| i.to_domain()).collect()),
            common_medicines: common_medicines
                .as_ref()
                .map(|i| i.iter().map(|i| i.to_domain()).collect()),
            dispensing_screen: dispensing_screen.map(DispensingScreenOption::from),
            dispensing_screen_store_override: dispensing_screen_store_override
                .as_ref()
                .map(|i| i.iter().map(|i| i.to_domain()).collect()),
            use_unnamed_patient: *use_unnamed_patient,
            use_unnamed_patient_store_override: use_unnamed_patient_store_override
                .as_ref()
                .map(|i| i.iter().map(|i| i.to_domain()).collect()),
            start_with_unnamed_patient: *start_with_unnamed_patient,
            start_with_unnamed_patient_store_override: start_with_unnamed_patient_store_override
                .as_ref()
                .map(|i| i.iter().map(|i| i.to_domain()).collect()),
            ask_for_patient_type: *ask_for_patient_type,
            ask_for_patient_type_store_override: ask_for_patient_type_store_override
                .as_ref()
                .map(|i| i.iter().map(|i| i.to_domain()).collect()),
        }
    }
}

impl DispensingScreenStoreOverrideInput {
    pub fn to_domain(&self) -> StoreOverrideUpdate<DispensingScreenOption> {
        StoreOverrideUpdate {
            store_id: self.store_id.clone(),
            value: self.value.map(DispensingScreenOption::from),
        }
    }
}

impl BoolStoreOverrideInput {
    pub fn to_domain(&self) -> StoreOverrideUpdate<bool> {
        StoreOverrideUpdate {
            store_id: self.store_id.clone(),
            value: self.value,
        }
    }
}

impl BoolStorePrefInput {
    pub fn to_domain(&self) -> StorePrefUpdate<bool> {
        StorePrefUpdate {
            store_id: self.store_id.clone(),
            value: self.value,
        }
    }
}

impl IntegerStorePrefInput {
    pub fn to_domain(&self) -> StorePrefUpdate<i32> {
        StorePrefUpdate {
            store_id: self.store_id.clone(),
            value: self.value,
        }
    }
}

impl FloatStorePrefInput {
    pub fn to_domain(&self) -> StorePrefUpdate<f64> {
        StorePrefUpdate {
            store_id: self.store_id.clone(),
            value: self.value,
        }
    }
}

impl StringStorePrefInput {
    pub fn to_domain(&self) -> StorePrefUpdate<String> {
        StorePrefUpdate {
            store_id: self.store_id.clone(),
            value: self.value.clone(),
        }
    }
}

impl WarnWhenMissingRecentStocktakeDataInput {
    pub fn to_domain(&self) -> WarnWhenMissingRecentStocktakeData {
        WarnWhenMissingRecentStocktakeData {
            enabled: self.enabled,
            max_age: self.max_age,
            min_items: self.min_items,
        }
    }
}

impl WarnWhenMissingRecentStocktakeInput {
    pub fn to_domain(&self) -> StorePrefUpdate<WarnWhenMissingRecentStocktakeData> {
        StorePrefUpdate {
            store_id: self.store_id.clone(),
            value: self.value.to_domain(),
        }
    }
}

impl InvoiceStatusOptionsInput {
    pub fn to_domain(&self) -> StorePrefUpdate<Vec<InvoiceStatus>> {
        StorePrefUpdate {
            store_id: self.store_id.clone(),
            value: self.value.iter().map(|s| (*s).into()).collect(),
        }
    }
}

impl CommonMedicinesInput {
    pub fn to_domain(&self) -> StorePrefUpdate<Vec<CommonMedicine>> {
        StorePrefUpdate {
            store_id: self.store_id.clone(),
            value: self
                .value
                .iter()
                .map(|medicine| CommonMedicine {
                    item_id: medicine.item_id.clone(),
                    amounts: medicine.amounts.clone(),
                })
                .collect(),
        }
    }
}
