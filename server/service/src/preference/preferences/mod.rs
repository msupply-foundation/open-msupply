pub mod show_contact_tracing;
pub use show_contact_tracing::*;
pub mod manage_vaccines_in_doses;
pub use manage_vaccines_in_doses::*;
pub mod sort_by_vvm_status_then_expiry;
pub use sort_by_vvm_status_then_expiry::*;
pub mod manage_vvm_status_for_stock;
pub use manage_vvm_status_for_stock::*;
pub mod allow_tracking_of_stock_by_donor;
pub use allow_tracking_of_stock_by_donor::*;
pub mod use_simplified_mobile_ui;
pub use use_simplified_mobile_ui::*;
pub mod gender_options;
pub use gender_options::*;
pub mod order_in_packs;
pub use order_in_packs::*;
pub mod custom_translations;
pub use custom_translations::*;
pub mod custom_translations_v2;
pub use custom_translations_v2::*;
pub mod sync_records_display_threshold;
pub use sync_records_display_threshold::*;
pub mod authorise_purchase_order;
pub use authorise_purchase_order::*;
pub mod show_indicative_price_in_requisitions;
pub use show_indicative_price_in_requisitions::*;
pub mod prevent_transfers_months_before_initialisation;
pub use prevent_transfers_months_before_initialisation::*;
pub mod disable_manual_returns;
pub use disable_manual_returns::*;
pub mod requisition_auto_finalise;
pub use requisition_auto_finalise::*;
pub mod external_inbound_shipment_lines_must_be_authorised;
pub use external_inbound_shipment_lines_must_be_authorised::*;
pub mod inbound_shipment_auto_verify;
pub use inbound_shipment_auto_verify::*;
pub mod warning_for_excess_request;
pub use warning_for_excess_request::*;
pub mod can_create_internal_order_from_a_requisition;
pub use can_create_internal_order_from_a_requisition::*;
pub mod select_destination_store_for_an_internal_order;
pub use select_destination_store_for_an_internal_order::*;
pub mod can_change_target_months_of_stock;
pub use can_change_target_months_of_stock::*;
pub mod show_activity_in_internal_orders;
pub use show_activity_in_internal_orders::*;
pub mod show_forecasting_in_internal_orders;
pub use show_forecasting_in_internal_orders::*;
pub mod number_of_months_to_check_for_consumption_when_calculating_out_of_stock_products;
pub use number_of_months_to_check_for_consumption_when_calculating_out_of_stock_products::*;
pub mod number_of_months_threshold_to_show_low_stock_alerts_for_products;
pub use number_of_months_threshold_to_show_low_stock_alerts_for_products::*;
pub mod number_of_months_threshold_to_show_over_stock_alerts_for_products;
pub use number_of_months_threshold_to_show_over_stock_alerts_for_products::*;
pub mod first_threshold_for_expiring_items;
pub use first_threshold_for_expiring_items::*;
pub mod second_threshold_for_expiring_items;
pub use second_threshold_for_expiring_items::*;
pub mod adjust_for_number_of_days_out_of_stock;
pub use adjust_for_number_of_days_out_of_stock::*;
pub mod days_in_month;
pub use days_in_month::*;
pub mod expired_stock_prevent_issue;
pub use expired_stock_prevent_issue::*;
pub mod warn_when_missing_recent_stocktake;
pub use warn_when_missing_recent_stocktake::*;
pub mod store_custom_colour;
pub use store_custom_colour::*;
pub mod invoice_status_options;
pub use invoice_status_options::*;
pub mod item_margin_overrides_supplier_margin;
pub use item_margin_overrides_supplier_margin::*;
pub mod transfer_stock_to_internal_customers_at_cost_price;
pub use transfer_stock_to_internal_customers_at_cost_price::*;
pub mod is_gaps;
pub use is_gaps::*;
pub mod display_population_based_forecasting;
pub use display_population_based_forecasting::*;
pub mod global_table_configs;
pub use global_table_configs::*;
pub mod global_table_default_configs;
pub use global_table_default_configs::*;
pub mod backdating;
pub use backdating::*;
pub mod receive_payments_from_prescriptions;
pub use receive_payments_from_prescriptions::*;
pub mod do_not_print_placeholder_line_labels;
pub use do_not_print_placeholder_line_labels::*;
pub mod prompt_for_batch_and_expiry_on_inbound_shipments;
pub use prompt_for_batch_and_expiry_on_inbound_shipments::*;
pub mod can_confirm_own_tender;
pub use can_confirm_own_tender::*;
pub mod dispensing_screen;
pub use dispensing_screen::*;
pub mod use_unnamed_patient;
pub use use_unnamed_patient::*;
pub mod start_with_unnamed_patient;
pub use start_with_unnamed_patient::*;
pub mod ask_for_patient_type;
pub use ask_for_patient_type::*;
pub mod blind_stocktake;
pub use blind_stocktake::*;
pub mod global_logo;
pub use global_logo::*;
pub mod decimal_places_for_numbers;
pub use decimal_places_for_numbers::*;
pub mod tender_price_blind_methods;
pub use tender_price_blind_methods::*;
pub mod report_store_tags;
pub use report_store_tags::*;

pub struct PreferenceProvider {
    // Global preferences
    pub allow_tracking_of_stock_by_donor: AllowTrackingOfStockByDonor,
    pub authorise_purchase_order: AuthorisePurchaseOrder,
    pub custom_translations: CustomTranslations,
    pub custom_translations_v2: CustomTranslationsV2,
    pub gender_options: GenderOptions,
    pub prevent_transfers_months_before_initialisation: PreventTransfersMonthsBeforeInitialisation,
    pub show_contact_tracing: ShowContactTracing,
    pub sync_records_display_threshold: SyncRecordsDisplayThreshold,
    pub warning_for_excess_request: WarningForExcessRequest,
    pub adjust_for_number_of_days_out_of_stock: AdjustForNumberOfDaysOutOfStock,
    pub days_in_month: DaysInMonth,
    pub expired_stock_prevent_issue: ExpiredStockPreventIssue,
    pub expired_stock_issue_threshold: ExpiredStockIssueThreshold,
    pub item_margin_overrides_supplier_margin: ItemMarginOverridesSupplierMargin,
    pub transfer_stock_to_internal_customers_at_cost_price:
        TransferStockToInternalCustomersAtCostPrice,
    pub is_gaps: IsGaps,
    pub display_population_based_forecasting: DisplayPopulationBasedForecasting,
    pub global_table_configs: GlobalTableConfigs,
    pub global_table_default_configs: GlobalTableDefaultConfigs,
    pub backdating: Backdating,
    pub receive_payments_from_prescriptions: ReceivePaymentsFromPrescriptions,
    pub global_logo: GlobalLogo,
    pub decimal_places_for_numbers: DecimalPlacesForNumbers,
    pub tender_price_blind_methods: TenderPriceBlindMethods,

    // Store preferences
    pub blind_stocktake: BlindStocktake,
    pub manage_vaccines_in_doses: ManageVaccinesInDoses,
    pub manage_vvm_status_for_stock: ManageVvmStatusForStock,
    pub order_in_packs: OrderInPacks,
    pub sort_by_vvm_status_then_expiry: SortByVvmStatusThenExpiry,
    pub use_simplified_mobile_ui: UseSimplifiedMobileUi,
    pub requisition_auto_finalise: RequisitionAutoFinalise,
    pub inbound_shipment_auto_verify: InboundShipmentAutoVerify,
    pub disable_manual_returns: DisableManualReturns,
    pub can_create_internal_order_from_a_requisition: CanCreateInternalOrderFromARequisition,
    pub select_destination_store_for_an_internal_order: SelectDestinationStoreForAnInternalOrder,
    pub can_change_target_months_of_stock: CanChangeTargetMonthsOfStock,
    pub show_activity_in_internal_orders: ShowActivityInInternalOrders,
    pub show_forecasting_in_internal_orders: ShowForecastingInInternalOrders,
    pub external_inbound_shipment_lines_must_be_authorised:
        ExternalInboundShipmentLinesMustBeAuthorised,
    pub number_of_months_to_check_for_consumption_when_calculating_out_of_stock_products:
        NumberOfMonthsToCheckForConsumptionWhenCalculatingOutOfStockProducts,
    pub number_of_months_threshold_to_show_low_stock_alerts_for_products:
        NumberOfMonthsThresholdToShowLowStockAlertsForProducts,
    pub number_of_months_threshold_to_show_over_stock_alerts_for_products:
        NumberOfMonthsThresholdToShowOverStockAlertsForProducts,
    pub first_threshold_for_expiring_items: FirstThresholdForExpiringItems,
    pub second_threshold_for_expiring_items: SecondThresholdForExpiringItems,
    pub warn_when_missing_recent_stocktake: WarnWhenMissingRecentStocktake,
    pub store_custom_colour: StoreCustomColour,
    pub invoice_status_options: InvoiceStatusOptions,
    pub show_indicative_price_in_requisitions: ShowIndicativePriceInRequisitions,
    pub do_not_print_placeholder_line_labels: DoNotPrintPlaceholderLineLabels,
    pub prompt_for_batch_and_expiry_on_inbound_shipments: PromptForBatchAndExpiryOnInboundShipments,
    pub can_confirm_own_tender: CanConfirmOwnTender,

    // Dispensing (#2188): global, and a store may have its own value
    pub dispensing_screen: DispensingScreen,
    pub use_unnamed_patient: UseUnnamedPatient,
    pub start_with_unnamed_patient: StartWithUnnamedPatient,
    pub ask_for_patient_type: AskForPatientType,
}

pub fn get_preference_provider() -> PreferenceProvider {
    PreferenceProvider {
        // Global preferences
        allow_tracking_of_stock_by_donor: AllowTrackingOfStockByDonor,
        authorise_purchase_order: AuthorisePurchaseOrder,
        custom_translations: CustomTranslations,
        custom_translations_v2: CustomTranslationsV2,
        gender_options: GenderOptions,
        show_contact_tracing: ShowContactTracing,
        sync_records_display_threshold: SyncRecordsDisplayThreshold,
        prevent_transfers_months_before_initialisation: PreventTransfersMonthsBeforeInitialisation,
        warning_for_excess_request: WarningForExcessRequest,
        adjust_for_number_of_days_out_of_stock: AdjustForNumberOfDaysOutOfStock,
        days_in_month: DaysInMonth,
        expired_stock_prevent_issue: ExpiredStockPreventIssue,
        expired_stock_issue_threshold: ExpiredStockIssueThreshold,
        item_margin_overrides_supplier_margin: ItemMarginOverridesSupplierMargin,
        transfer_stock_to_internal_customers_at_cost_price:
            TransferStockToInternalCustomersAtCostPrice,
        is_gaps: IsGaps,
        display_population_based_forecasting: DisplayPopulationBasedForecasting,
        global_table_configs: GlobalTableConfigs,
        global_table_default_configs: GlobalTableDefaultConfigs,
        backdating: Backdating,
        receive_payments_from_prescriptions: ReceivePaymentsFromPrescriptions,
        global_logo: GlobalLogo,
        decimal_places_for_numbers: DecimalPlacesForNumbers,
        tender_price_blind_methods: TenderPriceBlindMethods,

        // Store preferences
        blind_stocktake: BlindStocktake,
        manage_vaccines_in_doses: ManageVaccinesInDoses,
        manage_vvm_status_for_stock: ManageVvmStatusForStock,
        order_in_packs: OrderInPacks,
        sort_by_vvm_status_then_expiry: SortByVvmStatusThenExpiry,
        use_simplified_mobile_ui: UseSimplifiedMobileUi,
        disable_manual_returns: DisableManualReturns,
        requisition_auto_finalise: RequisitionAutoFinalise,
        inbound_shipment_auto_verify: InboundShipmentAutoVerify,
        can_create_internal_order_from_a_requisition: CanCreateInternalOrderFromARequisition,
        select_destination_store_for_an_internal_order: SelectDestinationStoreForAnInternalOrder,
        can_change_target_months_of_stock: CanChangeTargetMonthsOfStock,
        show_activity_in_internal_orders: ShowActivityInInternalOrders,
        show_forecasting_in_internal_orders: ShowForecastingInInternalOrders,
        external_inbound_shipment_lines_must_be_authorised:
            ExternalInboundShipmentLinesMustBeAuthorised,
        number_of_months_to_check_for_consumption_when_calculating_out_of_stock_products:
            NumberOfMonthsToCheckForConsumptionWhenCalculatingOutOfStockProducts,
        number_of_months_threshold_to_show_low_stock_alerts_for_products:
            NumberOfMonthsThresholdToShowLowStockAlertsForProducts,
        number_of_months_threshold_to_show_over_stock_alerts_for_products:
            NumberOfMonthsThresholdToShowOverStockAlertsForProducts,
        first_threshold_for_expiring_items: FirstThresholdForExpiringItems,
        second_threshold_for_expiring_items: SecondThresholdForExpiringItems,
        store_custom_colour: StoreCustomColour,
        warn_when_missing_recent_stocktake: WarnWhenMissingRecentStocktake,
        invoice_status_options: InvoiceStatusOptions,
        show_indicative_price_in_requisitions: ShowIndicativePriceInRequisitions,
        do_not_print_placeholder_line_labels: DoNotPrintPlaceholderLineLabels,
        prompt_for_batch_and_expiry_on_inbound_shipments: PromptForBatchAndExpiryOnInboundShipments,
        can_confirm_own_tender: CanConfirmOwnTender,
        dispensing_screen: DispensingScreen,
        use_unnamed_patient: UseUnnamedPatient,
        start_with_unnamed_patient: StartWithUnnamedPatient,
        ask_for_patient_type: AskForPatientType,
    }
}
