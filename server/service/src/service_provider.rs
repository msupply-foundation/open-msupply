use crate::{
    ListError, ListResult,
    app_data::{AppDataService, AppDataServiceTrait},
    asset::AssetServiceTrait,
    auth::{AuthService, AuthServiceTrait},
    barcode::{BarcodeService, BarcodeServiceTrait},
    campaign::{CampaignService, CampaignServiceTrait},
    catalogue::{AssetCatalogueServiceTrait, CatalogueService},
    clinician::{ClinicianService, ClinicianServiceTrait},
    cold_chain::{ColdChainService, ColdChainServiceTrait},
    contact::{ContactService, ContactServiceTrait},
    contact_form::{ContactFormService, ContactFormServiceTrait},
    currency::{CurrencyService, CurrencyServiceTrait},
    custom_field::{CustomFieldService, CustomFieldServiceTrait},
    dashboard::{
        invoice_count::{InvoiceCountService, InvoiceCountServiceTrait},
        item_count::{ItemCountServiceTrait, ItemServiceCount},
        requisition_count::{RequisitionCountService, RequisitionCountServiceTrait},
        stock_expiry_count::{StockExpiryCountServiceTrait, StockExpiryServiceCount},
    },
    demographic::DemographicServiceTrait,
    display_settings_service::{DisplaySettingsService, DisplaySettingsServiceTrait},
    document::{
        document_registry::{DocumentRegistryService, DocumentRegistryServiceTrait},
        document_service::{DocumentService, DocumentServiceTrait},
        form_schema_service::{FormSchemaService, FormSchemaServiceTrait},
    },
    email::{EmailService, EmailServiceTrait},
    help_document::{HelpDocumentService, HelpDocumentServiceTrait},
    insurance::{InsuranceService, InsuranceServiceTrait},
    insurance_provider::{InsuranceProviderService, InsuranceProviderServiceTrait},
    invoice::{InvoiceService, InvoiceServiceTrait},
    invoice_line::{InvoiceLineService, InvoiceLineServiceTrait},
    item::ItemServiceTrait,
    item_stats::{ItemStatsService, ItemStatsServiceTrait},
    label_printer_settings_service::LabelPrinterSettingsServiceTrait,
    ledger_fix::ledger_fix_driver::LedgerFixTrigger,
    localisations::LocalisationsService,
    location::{LocationService, LocationServiceTrait},
    log_service::{LogService, LogServiceTrait},
    master_list::{MasterListService, MasterListServiceTrait},
    name::{NameService, NameServiceTrait},
    plugin::{FrontendPluginCache, PluginService, PluginServiceTrait},
    plugin_data::{PluginDataService, PluginDataServiceTrait},
    preference::{PreferenceService, PreferenceServiceTrait},
    prescription_request::{PrescriptionRequestService, PrescriptionRequestServiceTrait},
    prescription_request_line::{
        PrescriptionRequestLineService, PrescriptionRequestLineServiceTrait,
    },
    pricing::{PricingService, PricingServiceTrait},
    printer::{PrinterService, PrinterServiceTrait},
    processors::ProcessorsTrigger,
    program::ProgramServiceTrait,
    programs::{
        contact_trace::{ContactTraceService, ContactTraceServiceTrait},
        encounter::{EncounterService, EncounterServiceTrait},
        patient::{PatientService, PatientServiceTrait},
        program_enrolment::{ProgramEnrolmentService, ProgramEnrolmentServiceTrait},
        program_event::{ProgramEventService, ProgramEventServiceTrait},
    },
    purchase_order::{PurchaseOrderService, PurchaseOrderServiceTrait},
    purchase_order_line::{PurchaseOrderLineService, PurchaseOrderLineServiceTrait},
    repack::{RepackService, RepackServiceTrait},
    report::report_service::{ReportService, ReportServiceTrait},
    requisition::{
        RequisitionService, RequisitionServiceTrait,
        indicator_value::{IndicatorValueService, IndicatorValueServiceTrait},
        program_indicator::{ProgramIndicatorService, ProgramIndicatorServiceTrait},
    },
    requisition_line::{RequisitionLineService, RequisitionLineServiceTrait},
    rnr_form::{RnRFormService, RnRFormServiceTrait},
    sensor::{SensorService, SensorServiceTrait},
    settings::{MailSettings, Settings},
    settings_service::{SettingsService, SettingsServiceTrait},
    shipping_method::{ShippingMethodService, ShippingMethodServiceTrait},
    site::{SiteService, SiteServiceTrait},
    standalone_central::{StandaloneCentralService, StandaloneCentralServiceTrait},
    standard_reports::StandardReports,
    stock_line::{StockLineService, StockLineServiceTrait},
    stock_relocation::{StockRelocationService, StockRelocationServiceTrait},
    stocktake::{StocktakeService, StocktakeServiceTrait},
    stocktake_line::{StocktakeLineService, StocktakeLineServiceTrait},
    store::{get_store, get_stores},
    sync::{
        settings::BatchSize,
        site_auth::{SiteAuthService, SiteAuthTrait},
        sync_status::status::{SyncStatusService, SyncStatusTrait},
        synchroniser_driver::{SiteIsInitialisedTrigger, SyncTrigger},
    },
    sync_message::{SyncMessageService, SyncMessageTrait},
    temperature_excursion::{TemperatureExcursionService, TemperatureExcursionServiceTrait},
    tender::{TenderService, TenderServiceTrait},
    tender_document::{TenderDocumentService, TenderDocumentServiceTrait},
    tender_evaluation::{TenderEvaluationService, TenderEvaluationServiceTrait},
    tender_exchange_rate::{TenderExchangeRateService, TenderExchangeRateServiceTrait},
    tender_line::{TenderLineService, TenderLineServiceTrait},
    tender_quote::{TenderQuoteService, TenderQuoteServiceTrait},
    tender_supplier::{TenderSupplierService, TenderSupplierServiceTrait},
    vaccination::{VaccinationService, VaccinationServiceTrait},
    vaccine_course::VaccineCourseServiceTrait,
    vvm::{VVMService, VVMServiceTrait},
};
use repository::{
    PaginationOption, RepositoryError, StorageConnection, StorageConnectionManager, Store,
    StoreFilter, StoreSort,
};

use crate::subscription::SubscriptionTriggerHandle;
use util::constants::SYSTEM_USER_ID;

pub struct ServiceProvider {
    pub connection_manager: StorageConnectionManager,
    pub validation_service: Box<dyn AuthServiceTrait>,

    pub location_service: Box<dyn LocationServiceTrait>,
    pub site_service: Box<dyn SiteServiceTrait>,

    // Cold chain
    pub sensor_service: Box<dyn SensorServiceTrait>,
    pub temperature_excursion_service: Box<dyn TemperatureExcursionServiceTrait>,
    pub cold_chain_service: Box<dyn ColdChainServiceTrait>,

    pub name_service: Box<dyn NameServiceTrait>,
    pub invoice_service: Box<dyn InvoiceServiceTrait>,
    pub master_list_service: Box<dyn MasterListServiceTrait>,
    pub stocktake_service: Box<dyn StocktakeServiceTrait>,
    pub stocktake_line_service: Box<dyn StocktakeLineServiceTrait>,
    pub invoice_line_service: Box<dyn InvoiceLineServiceTrait>,
    pub requisition_service: Box<dyn RequisitionServiceTrait>,
    pub requisition_line_service: Box<dyn RequisitionLineServiceTrait>,
    pub general_service: Box<dyn GeneralServiceTrait>,
    pub clinician_service: Box<dyn ClinicianServiceTrait>,
    pub rnr_form_service: Box<dyn RnRFormServiceTrait>,
    // Dashboard:
    pub invoice_count_service: Box<dyn InvoiceCountServiceTrait>,
    pub stock_expiry_count_service: Box<dyn StockExpiryCountServiceTrait>,
    pub item_service: Box<dyn ItemServiceTrait>,
    pub item_count_service: Box<dyn ItemCountServiceTrait>,
    pub requisition_count_service: Box<dyn RequisitionCountServiceTrait>,
    // Stock stats
    pub item_stats_service: Box<dyn ItemStatsServiceTrait>,
    // Stock
    pub stock_line_service: Box<dyn StockLineServiceTrait>,
    pub repack_service: Box<dyn RepackServiceTrait>,
    // Reports
    pub report_service: Box<dyn ReportServiceTrait>,

    // Document
    pub document_service: Box<dyn DocumentServiceTrait>,
    pub document_registry_service: Box<dyn DocumentRegistryServiceTrait>,
    pub form_schema_service: Box<dyn FormSchemaServiceTrait>,
    pub insurance_service: Box<dyn InsuranceServiceTrait>,
    pub insurance_provider_service: Box<dyn InsuranceProviderServiceTrait>,
    pub patient_service: Box<dyn PatientServiceTrait>,
    pub program_enrolment_service: Box<dyn ProgramEnrolmentServiceTrait>,
    pub encounter_service: Box<dyn EncounterServiceTrait>,
    pub program_event_service: Box<dyn ProgramEventServiceTrait>,
    pub contact_trace_service: Box<dyn ContactTraceServiceTrait>,
    pub program_indicator_service: Box<dyn ProgramIndicatorServiceTrait>,
    pub indicator_value_service: Box<dyn IndicatorValueServiceTrait>,
    // Settings
    pub settings: Box<dyn SettingsServiceTrait>,
    // App Data Service
    pub app_data_service: Box<dyn AppDataServiceTrait>,
    // Sync
    pub site_auth_service: Box<dyn SiteAuthTrait>,
    pub sync_status_service: Box<dyn SyncStatusTrait>,
    pub standalone_central_service: Box<dyn StandaloneCentralServiceTrait>,
    // Triggers
    processors_trigger: ProcessorsTrigger,
    pub sync_trigger: SyncTrigger,
    pub site_is_initialised_trigger: SiteIsInitialisedTrigger,
    pub ledger_fix_trigger: LedgerFixTrigger,
    // Settings
    pub display_settings_service: Box<dyn DisplaySettingsServiceTrait>,
    // Barcodes
    pub barcode_service: Box<dyn BarcodeServiceTrait>,
    // Log
    pub log_service: Box<dyn LogServiceTrait>,
    // Plugin
    pub plugin_data_service: Box<dyn PluginDataServiceTrait>,
    pub plugin_service: Box<dyn PluginServiceTrait>,
    // Currency
    pub currency_service: Box<dyn CurrencyServiceTrait>,
    // Asset catalogue
    pub catalogue_service: Box<dyn AssetCatalogueServiceTrait>,
    // Assets
    pub asset_service: Box<dyn AssetServiceTrait>,
    // Label Printer
    pub label_printer_settings_service: Box<dyn LabelPrinterSettingsServiceTrait>,
    // Demographic
    pub demographic_service: Box<dyn DemographicServiceTrait>,
    // Vaccine Course
    pub vaccine_course_service: Box<dyn VaccineCourseServiceTrait>,
    // Vaccinations
    pub vaccination_service: Box<dyn VaccinationServiceTrait>,
    // Printer Configuration
    pub printer_service: Box<dyn PrinterServiceTrait>,
    // Programs
    pub program_service: Box<dyn ProgramServiceTrait>,
    pub pricing_service: Box<dyn PricingServiceTrait>,
    // Translations
    pub localisations_service: Box<LocalisationsService>,
    // Standard Reports
    pub standard_reports: Box<StandardReports>,
    // Emails
    pub email_service: Box<dyn EmailServiceTrait>,
    // Contact Form
    pub contact_form_service: Box<dyn ContactFormServiceTrait>,
    // Cache
    pub(crate) frontend_plugins_cache: FrontendPluginCache,
    // Preferences
    pub preference_service: Box<dyn PreferenceServiceTrait>,
    // VVM
    pub vvm_service: Box<dyn VVMServiceTrait>,
    // Campaign
    pub campaign_service: Box<dyn CampaignServiceTrait>,
    // Purchase Orders
    pub purchase_order_service: Box<dyn PurchaseOrderServiceTrait>,
    pub purchase_order_line_service: Box<dyn PurchaseOrderLineServiceTrait>,
    pub tender_service: Box<dyn TenderServiceTrait>,
    pub tender_line_service: Box<dyn TenderLineServiceTrait>,
    pub tender_document_service: Box<dyn TenderDocumentServiceTrait>,
    pub tender_supplier_service: Box<dyn TenderSupplierServiceTrait>,
    pub tender_quote_service: Box<dyn TenderQuoteServiceTrait>,
    pub tender_exchange_rate_service: Box<dyn TenderExchangeRateServiceTrait>,
    pub tender_evaluation_service: Box<dyn TenderEvaluationServiceTrait>,
    // Prescription Requests (prescriber-authored prescriptions)
    pub prescription_request_service: Box<dyn PrescriptionRequestServiceTrait>,
    pub prescription_request_line_service: Box<dyn PrescriptionRequestLineServiceTrait>,
    // Contacts
    pub contact_service: Box<dyn ContactServiceTrait>,
    // Properties v2
    pub custom_field_service: Box<dyn CustomFieldServiceTrait>,
    // Shipping Method
    pub shipping_method_service: Box<dyn ShippingMethodServiceTrait>,
    // Stock Relocation (Replenishments)
    pub stock_relocation_service: Box<dyn StockRelocationServiceTrait>,
    // Sync Message
    pub sync_message_service: Box<dyn SyncMessageTrait>,
    // Help documents (uploaded centrally, synced to remotes for the Help page)
    pub help_document_service: Box<dyn HelpDocumentServiceTrait>,
    // Subscription trigger handle — used by SyncLogger and changelog callbacks
    // to send events to the shared subscription worker.
    pub subscription_trigger: SubscriptionTriggerHandle,
    // Yaml only fields ----- Not stored in KV store
    pub(crate) batch_size: BatchSize,
    pub(crate) disable_integration_transaction: bool,
    pub(crate) relax_hardware_id_token_checks: bool,
}

pub struct ServiceContext {
    pub connection: StorageConnection,
    pub(crate) processors_trigger: ProcessorsTrigger,
    pub(crate) frontend_plugins_cache: FrontendPluginCache,
    pub user_id: String,
    pub store_id: String,
    pub batch_size: BatchSize,
    pub disable_integration_transaction: bool,
    pub relax_hardware_id_token_checks: bool,
}

impl ServiceProvider {
    // TODO we should really use `new` with processors_trigger, we constructs ServiceProvider manually in tests though
    // and it would be a bit of refactor
    // Should update tests to use `setup_all_with_data_and_service_provider` instead

    // Used in tests, and for the CLI & test_connection tool
    pub fn new(connection_manager: StorageConnectionManager) -> Self {
        ServiceProvider::new_with_triggers(
            connection_manager,
            ProcessorsTrigger::new_void(),
            SyncTrigger::new_void(),
            LedgerFixTrigger::new_void(),
            SiteIsInitialisedTrigger::new_void(),
            None, // Mail not required for test/CLI setups
            None,
            SubscriptionTriggerHandle::new_void(),
            BatchSize::default(),
            false,
            false,
        )
    }

    pub fn new_with_triggers(
        connection_manager: StorageConnectionManager,
        processors_trigger: ProcessorsTrigger,
        sync_trigger: SyncTrigger,
        ledger_fix_trigger: LedgerFixTrigger,
        site_is_initialised_trigger: SiteIsInitialisedTrigger,
        mail_settings: Option<MailSettings>,
        settings: Option<Settings>,
        subscription_trigger: SubscriptionTriggerHandle,
        batch_size: BatchSize,
        disable_integration_transaction: bool,
        relax_hardware_id_token_checks: bool,
    ) -> Self {
        ServiceProvider {
            connection_manager: connection_manager.clone(),
            validation_service: Box::new(AuthService::new()),
            location_service: Box::new(LocationService {}),
            site_service: Box::new(SiteService {}),
            sensor_service: Box::new(SensorService {}),
            cold_chain_service: Box::new(ColdChainService {}),
            master_list_service: Box::new(MasterListService {}),
            invoice_line_service: Box::new(InvoiceLineService {}),
            invoice_count_service: Box::new(InvoiceCountService {}),
            requisition_count_service: Box::new(RequisitionCountService {}),
            invoice_service: Box::new(InvoiceService {}),
            stock_expiry_count_service: Box::new(StockExpiryServiceCount {}),
            stocktake_service: Box::new(StocktakeService {}),
            stocktake_line_service: Box::new(StocktakeLineService {}),
            requisition_service: Box::new(RequisitionService {}),
            requisition_line_service: Box::new(RequisitionLineService {}),
            item_service: Box::new(crate::item::ItemService {}),
            item_stats_service: Box::new(ItemStatsService {}),
            clinician_service: Box::new(ClinicianService {}),
            general_service: Box::new(GeneralService {}),
            report_service: Box::new(ReportService {}),
            settings: Box::new(SettingsService::new(settings.clone())),
            batch_size,
            document_service: Box::new(DocumentService {}),
            document_registry_service: Box::new(DocumentRegistryService {}),
            form_schema_service: Box::new(FormSchemaService {}),
            patient_service: Box::new(PatientService {}),
            program_enrolment_service: Box::new(ProgramEnrolmentService {}),
            program_indicator_service: Box::new(ProgramIndicatorService {}),
            indicator_value_service: Box::new(IndicatorValueService {}),
            program_event_service: Box::new(ProgramEventService {}),
            encounter_service: Box::new(EncounterService {}),
            contact_trace_service: Box::new(ContactTraceService {}),
            app_data_service: Box::new(AppDataService {}),
            site_auth_service: Box::new(SiteAuthService),
            sync_status_service: Box::new(SyncStatusService),
            standalone_central_service: Box::new(StandaloneCentralService),
            processors_trigger,
            sync_trigger,
            site_is_initialised_trigger,
            display_settings_service: Box::new(DisplaySettingsService {}),
            stock_line_service: Box::new(StockLineService {}),
            item_count_service: Box::new(ItemServiceCount {}),
            barcode_service: Box::new(BarcodeService {}),
            repack_service: Box::new(RepackService {}),
            log_service: Box::new(LogService {}),
            plugin_data_service: Box::new(PluginDataService {}),
            temperature_excursion_service: Box::new(TemperatureExcursionService {}),
            currency_service: Box::new(CurrencyService {}),
            catalogue_service: Box::new(CatalogueService {}),
            asset_service: Box::new(crate::asset::AssetService {}),
            label_printer_settings_service: Box::new(
                crate::label_printer_settings_service::LabelPrinterSettingsService {},
            ),
            name_service: Box::new(NameService {}),
            demographic_service: Box::new(crate::demographic::DemographicService {}),
            vaccine_course_service: Box::new(crate::vaccine_course::VaccineCourseService {}),
            program_service: Box::new(crate::program::ProgramService {}),
            pricing_service: Box::new(PricingService {}),
            rnr_form_service: Box::new(RnRFormService {}),
            vaccination_service: Box::new(VaccinationService {}),
            localisations_service: Box::new(LocalisationsService::new()),
            standard_reports: Box::new(StandardReports {}),
            email_service: Box::new(EmailService::new(mail_settings.clone())),
            contact_form_service: Box::new(ContactFormService {}),
            plugin_service: Box::new(PluginService {}),
            insurance_service: Box::new(InsuranceService {}),
            insurance_provider_service: Box::new(InsuranceProviderService {}),
            printer_service: Box::new(PrinterService {}),
            frontend_plugins_cache: FrontendPluginCache::new(),
            preference_service: Box::new(PreferenceService {}),
            vvm_service: Box::new(VVMService {}),
            campaign_service: Box::new(CampaignService),
            purchase_order_service: Box::new(PurchaseOrderService),
            purchase_order_line_service: Box::new(PurchaseOrderLineService),
            tender_service: Box::new(TenderService),
            tender_line_service: Box::new(TenderLineService),
            tender_document_service: Box::new(TenderDocumentService),
            tender_supplier_service: Box::new(TenderSupplierService),
            tender_quote_service: Box::new(TenderQuoteService),
            tender_exchange_rate_service: Box::new(TenderExchangeRateService),
            tender_evaluation_service: Box::new(TenderEvaluationService),
            prescription_request_service: Box::new(PrescriptionRequestService),
            prescription_request_line_service: Box::new(PrescriptionRequestLineService),
            contact_service: Box::new(ContactService {}),
            custom_field_service: Box::new(CustomFieldService {}),
            sync_message_service: Box::new(SyncMessageService),
            help_document_service: Box::new(HelpDocumentService),
            ledger_fix_trigger,
            shipping_method_service: Box::new(ShippingMethodService {}),
            stock_relocation_service: Box::new(StockRelocationService),
            subscription_trigger,
            disable_integration_transaction,
            relax_hardware_id_token_checks,
        }
    }

    /// Creates a new service context with a new DB connection
    pub fn basic_context(&self) -> Result<ServiceContext, RepositoryError> {
        Ok(ServiceContext {
            connection: self.connection()?,
            processors_trigger: self.processors_trigger.clone(),
            user_id: "".to_string(),
            store_id: "".to_string(),
            frontend_plugins_cache: self.frontend_plugins_cache.clone(),
            batch_size: self.batch_size.clone(),
            disable_integration_transaction: self.disable_integration_transaction,
            relax_hardware_id_token_checks: self.relax_hardware_id_token_checks,
        })
    }

    pub fn system_context(
        &self,
        store_id: Option<String>,
    ) -> Result<ServiceContext, RepositoryError> {
        Ok(ServiceContext {
            connection: self.connection()?,
            processors_trigger: self.processors_trigger.clone(),
            user_id: SYSTEM_USER_ID.to_string(),
            store_id: store_id.unwrap_or("".to_string()),
            frontend_plugins_cache: self.frontend_plugins_cache.clone(),
            batch_size: self.batch_size.clone(),
            disable_integration_transaction: self.disable_integration_transaction,
            relax_hardware_id_token_checks: self.relax_hardware_id_token_checks,
        })
    }

    pub fn context(
        &self,
        store_id: String,
        user_id: String,
    ) -> Result<ServiceContext, RepositoryError> {
        Ok(ServiceContext {
            connection: self.connection()?,
            processors_trigger: self.processors_trigger.clone(),
            user_id,
            store_id,
            frontend_plugins_cache: self.frontend_plugins_cache.clone(),
            batch_size: self.batch_size.clone(),
            disable_integration_transaction: self.disable_integration_transaction,
            relax_hardware_id_token_checks: self.relax_hardware_id_token_checks,
        })
    }

    /// Establishes a new DB connection
    pub fn connection(&self) -> Result<StorageConnection, RepositoryError> {
        self.connection_manager.connection()
    }
}

impl ServiceContext {
    #[cfg(test)]
    pub(crate) fn new_without_triggers(connection: StorageConnection) -> ServiceContext {
        ServiceContext {
            connection,
            processors_trigger: ProcessorsTrigger::new_void(),
            user_id: "".to_string(),
            store_id: "".to_string(),
            frontend_plugins_cache: FrontendPluginCache::new(),
            batch_size: BatchSize::default(),
            disable_integration_transaction: false,
            relax_hardware_id_token_checks: false,
        }
    }
}

pub trait GeneralServiceTrait: Sync + Send {
    fn get_stores(
        &self,
        ctx: &ServiceContext,
        pagination: Option<PaginationOption>,
        filter: Option<StoreFilter>,
        sort: Option<StoreSort>,
    ) -> Result<ListResult<Store>, ListError> {
        get_stores(ctx, pagination, filter, sort)
    }

    fn get_store(
        &self,
        ctx: &ServiceContext,
        filter: StoreFilter,
    ) -> Result<Option<Store>, RepositoryError> {
        get_store(ctx, filter)
    }
}

pub struct GeneralService;

impl GeneralServiceTrait for GeneralService {}
