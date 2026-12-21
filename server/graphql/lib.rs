#![recursion_limit = "256"]

mod expanded_size;
mod logger;
mod one_sign_in;

use expanded_size::ExpandedSizeLimit;
pub use expanded_size::QUERY_TOO_LARGE;
use logger::{GraphQLRequestLogger, QueryLogInfo};
pub use one_sign_in::{NO_SIGN_IN_OVER_WEBSOCKET, ONE_SIGN_IN_PER_REQUEST};
use one_sign_in::{OneSignInPerRequest, WebSocketConnection};

use std::sync::Mutex;
use tokio::sync::RwLock;

pub use graphql_core::OperationalStatus;

use actix_web::body::{BodySize, MessageBody};
use actix_web::web::{self, Data};
use actix_web::{HttpRequest, guard};
use actix_web::{HttpResponse, Responder};

use async_graphql::{
    EmptyMutation, EmptySubscription, MergedSubscription, Object, ObjectType, Schema,
    SchemaBuilder, Subscription, SubscriptionType,
};
use async_graphql::{MergedObject, Response};
use async_graphql_actix_web::{GraphQLRequest, GraphQLResponse, GraphQLSubscription};

use graphql_ancillary_item::AncillaryItemMutations;
use graphql_asset::property::AssetPropertiesQueries;
use graphql_asset::{
    AssetMutations, AssetQueries,
    logs::{AssetLogMutations, AssetLogQueries, AssetLogReasonMutations, AssetLogReasonQueries},
};
use graphql_asset_catalogue::AssetCatalogueMutations;
use graphql_asset_catalogue::AssetCatalogueQueries;
use graphql_batch_mutations::BatchMutations;
use graphql_central_data::{CentralDataMutations, CentralDataQueries};
use graphql_central_item::{
    item::{CentralItemMutations, CentralItemQueries},
    item_category::{CentralItemCategoryMutations, CentralItemCategoryQueries},
    item_direction::{CentralItemDirectionMutations, CentralItemDirectionQueries},
    item_store_join::{CentralItemStoreJoinMutations, CentralItemStoreJoinQueries},
    item_warning::{CentralItemWarningMutations, CentralItemWarningQueries},
    unit::{CentralUnitMutations, CentralUnitQueries},
};
use graphql_central_master_list::master_list::{
    CentralMasterListMutations, CentralMasterListQueries,
};
use graphql_central_name::{
    name::{CentralNameMutations, CentralNameQueries},
    store::{CentralStoreMutations, CentralStoreQueries},
    store_preference::{CentralStorePreferenceMutations, CentralStorePreferenceQueries},
};
use graphql_central_reference::{
    abbreviation::{CentralAbbreviationMutations, CentralAbbreviationQueries},
    currency::{CentralCurrencyMutations, CentralCurrencyQueries},
    diagnosis::{CentralDiagnosisMutations, CentralDiagnosisQueries},
    location_type::{CentralLocationTypeMutations, CentralLocationTypeQueries},
    reason_option::{CentralReasonOptionMutations, CentralReasonOptionQueries},
    vvm_status::{CentralVVMStatusMutations, CentralVVMStatusQueries},
};
use graphql_central_user::user::{CentralUserMutations, CentralUserQueries};
use graphql_clinician::{ClinicianMutations, ClinicianQueries};
use graphql_cold_chain::{ColdChainMutations, ColdChainQueries};
use graphql_common_medicine::{CommonMedicineMutations, CommonMedicineQueries};
use graphql_contact::ContactQueries;
use graphql_contact_form::ContactFormMutations;
use graphql_core::loader::LoaderRegistry;
use graphql_core::standard_graphql_error::StandardGraphqlError;
use graphql_core::{BoxedSelfRequest, RequestUserData, SelfRequest, auth_data_from_request};
use graphql_demographic::{DemographicIndicatorQueries, DemographicMutations};
use graphql_form_schema::{FormSchemaMutations, FormSchemaQueries};
use graphql_general::campaign::{CampaignMutations, CampaignQueries};
use graphql_general::custom_field::{CustomFieldConfigQueries, CustomFieldMutations};
use graphql_general::help_document::{HelpDocumentMutations, HelpDocumentQueries};
use graphql_general::{
    BarcodeMutations, CentralGeneralMutations, DiscoveryQueries, GeneralMutations, GeneralQueries,
    InitialisationMutations, InitialisationQueries, InitialisationSubscriptions, MigrationQueries,
    SyncStatusSubscriptions,
};
use graphql_inventory_adjustment::InventoryAdjustmentMutations;
use graphql_invoice::{InvoiceMutations, InvoiceQueries};
use graphql_invoice_line::{InvoiceLineMutations, InvoiceLineQueries};
use graphql_item_bundle::BundledItemMutations;
use graphql_item_variant::{ItemVariantMutations, ItemVariantQueries};
use graphql_location::{LocationMutations, LocationQueries};
use graphql_plugin::{
    CentralPluginMutations, CentralPluginQueries, PluginMutations, PluginQueries,
};
use graphql_preference::{PreferenceMutations, PreferenceQueries};
use graphql_prescription_request::{PrescriptionRequestMutations, PrescriptionRequestQueries};
use graphql_printer::{PrinterMutations, PrinterQueries};
use graphql_programs::{ProgramsMutations, ProgramsQueries};
use graphql_purchase_order::{PurchaseOrderMutations, PurchaseOrderQueries};
use graphql_purchase_order_line::{PurchaseOrderLineMutations, PurchaseOrderLineQueries};
use graphql_repack::{RepackMutations, RepackQueries};
use graphql_reports::{CentralReportMutations, ReportQueries};
use graphql_requisition::{RequisitionMutations, RequisitionQueries};
use graphql_requisition_line::{RequisitionLineMutations, RequisitionLineQueries};
use graphql_site::{CentralSiteMutations, CentralSiteQueries};
use graphql_stock_line::{StockLineMutations, StockLineQueries};
use graphql_stock_relocation::{StockRelocationMutations, StockRelocationQueries};
use graphql_stocktake::{StocktakeMutations, StocktakeQueries};
use graphql_stocktake_line::{StocktakeLineMutations, StocktakeLineQueries};
use graphql_sync_message::{SyncMessageMutations, SyncMessageQueries};
use graphql_tender::{
    TenderMutations, TenderQueries,
    hsh::{HshCentralMutations, HshCentralQueries},
};
use graphql_vaccine_course::{VaccineCourseMutations, VaccineCourseQueries};
use graphql_vvm::{VVMMutations, VVMQueries};

use repository::StorageConnectionManager;

use futures::stream::Stream;
use tokio::sync::broadcast;

use service::auth_data::AuthData;
use service::boajs::utils::{ExecuteGraphQlError, ExecuteGraphql};
use service::plugin::validation::ValidatedPluginBucket;
use service::service_provider::ServiceProvider;
use service::settings::Settings;
use service::subscription::ResolvedSubscription;
use service::sync::CentralServerConfig;

pub type OperationalSchema = async_graphql::Schema<Queries, Mutations, Subscriptions>;
pub type InitialisationSchema = async_graphql::Schema<
    InitialisationQueries,
    InitialisationMutations,
    InitialisationSubscriptions,
>;
pub type MigrationSchema =
    async_graphql::Schema<MigrationQueries, EmptyMutation, async_graphql::EmptySubscription>;

#[derive(Default, Clone)]
pub struct CentralServerMutationNode;
#[Object]
impl CentralServerMutationNode {
    async fn item_variant(&self) -> ItemVariantMutations {
        ItemVariantMutations
    }
    async fn bundled_item(&self) -> BundledItemMutations {
        BundledItemMutations
    }
    async fn ancillary_item(&self) -> AncillaryItemMutations {
        AncillaryItemMutations
    }
    async fn asset_catalogue(&self) -> AssetCatalogueMutations {
        AssetCatalogueMutations
    }
    async fn log_reason(&self) -> AssetLogReasonMutations {
        AssetLogReasonMutations
    }
    async fn demographic(&self) -> DemographicMutations {
        DemographicMutations
    }
    async fn vaccine_course(&self) -> VaccineCourseMutations {
        VaccineCourseMutations
    }

    async fn general(&self) -> CentralGeneralMutations {
        CentralGeneralMutations
    }

    async fn barcode(&self) -> BarcodeMutations {
        BarcodeMutations
    }

    async fn plugins(&self) -> CentralPluginMutations {
        CentralPluginMutations
    }

    async fn preferences(&self) -> PreferenceMutations {
        PreferenceMutations
    }

    async fn campaign(&self) -> CampaignMutations {
        CampaignMutations
    }

    async fn help_document(&self) -> HelpDocumentMutations {
        HelpDocumentMutations
    }

    async fn custom_field(&self) -> CustomFieldMutations {
        CustomFieldMutations
    }

    async fn reports(&self) -> CentralReportMutations {
        CentralReportMutations
    }

    async fn site(&self) -> CentralSiteMutations {
        CentralSiteMutations
    }

    async fn central_data(&self) -> CentralDataMutations {
        CentralDataMutations
    }

    async fn unit(&self) -> CentralUnitMutations {
        CentralUnitMutations
    }

    async fn item(&self) -> CentralItemMutations {
        CentralItemMutations
    }

    async fn item_category(&self) -> CentralItemCategoryMutations {
        CentralItemCategoryMutations
    }

    async fn item_direction(&self) -> CentralItemDirectionMutations {
        CentralItemDirectionMutations
    }

    async fn item_store_join(&self) -> CentralItemStoreJoinMutations {
        CentralItemStoreJoinMutations
    }

    async fn item_warning(&self) -> CentralItemWarningMutations {
        CentralItemWarningMutations
    }

    async fn master_list(&self) -> CentralMasterListMutations {
        CentralMasterListMutations
    }

    async fn name(&self) -> CentralNameMutations {
        CentralNameMutations
    }

    async fn store(&self) -> CentralStoreMutations {
        CentralStoreMutations
    }

    async fn store_preference(&self) -> CentralStorePreferenceMutations {
        CentralStorePreferenceMutations
    }

    async fn user(&self) -> CentralUserMutations {
        CentralUserMutations
    }

    async fn abbreviation(&self) -> CentralAbbreviationMutations {
        CentralAbbreviationMutations
    }

    async fn currency(&self) -> CentralCurrencyMutations {
        CentralCurrencyMutations
    }

    async fn diagnosis(&self) -> CentralDiagnosisMutations {
        CentralDiagnosisMutations
    }

    async fn location_type(&self) -> CentralLocationTypeMutations {
        CentralLocationTypeMutations
    }

    async fn reason_option(&self) -> CentralReasonOptionMutations {
        CentralReasonOptionMutations
    }

    async fn vvm_status(&self) -> CentralVVMStatusMutations {
        CentralVVMStatusMutations
    }

    async fn hsh(&self) -> HshCentralMutations {
        HshCentralMutations
    }
}

#[derive(Default, Clone)]
pub struct CentralServerQueryNode;
#[Object]
impl CentralServerQueryNode {
    async fn plugin(&self) -> CentralPluginQueries {
        CentralPluginQueries
    }

    async fn sync_message(&self) -> SyncMessageQueries {
        SyncMessageQueries
    }

    async fn site(&self) -> CentralSiteQueries {
        CentralSiteQueries
    }

    async fn central_data(&self) -> CentralDataQueries {
        CentralDataQueries
    }

    async fn unit(&self) -> CentralUnitQueries {
        CentralUnitQueries
    }

    async fn item(&self) -> CentralItemQueries {
        CentralItemQueries
    }

    async fn item_category(&self) -> CentralItemCategoryQueries {
        CentralItemCategoryQueries
    }

    async fn item_direction(&self) -> CentralItemDirectionQueries {
        CentralItemDirectionQueries
    }

    async fn item_store_join(&self) -> CentralItemStoreJoinQueries {
        CentralItemStoreJoinQueries
    }

    async fn item_warning(&self) -> CentralItemWarningQueries {
        CentralItemWarningQueries
    }

    async fn master_list(&self) -> CentralMasterListQueries {
        CentralMasterListQueries
    }

    async fn name(&self) -> CentralNameQueries {
        CentralNameQueries
    }

    async fn store(&self) -> CentralStoreQueries {
        CentralStoreQueries
    }

    async fn store_preference(&self) -> CentralStorePreferenceQueries {
        CentralStorePreferenceQueries
    }

    async fn user(&self) -> CentralUserQueries {
        CentralUserQueries
    }

    async fn abbreviation(&self) -> CentralAbbreviationQueries {
        CentralAbbreviationQueries
    }

    async fn currency(&self) -> CentralCurrencyQueries {
        CentralCurrencyQueries
    }

    async fn diagnosis(&self) -> CentralDiagnosisQueries {
        CentralDiagnosisQueries
    }

    async fn location_type(&self) -> CentralLocationTypeQueries {
        CentralLocationTypeQueries
    }

    async fn reason_option(&self) -> CentralReasonOptionQueries {
        CentralReasonOptionQueries
    }

    async fn vvm_status(&self) -> CentralVVMStatusQueries {
        CentralVVMStatusQueries
    }

    async fn custom_field(&self) -> CustomFieldConfigQueries {
        CustomFieldConfigQueries
    }

    async fn hsh(&self) -> HshCentralQueries {
        HshCentralQueries
    }
}

#[derive(Default, Clone)]
pub struct CentralServerMutations;
#[Object]
impl CentralServerMutations {
    async fn central_server(&self) -> async_graphql::Result<CentralServerMutationNode> {
        if !CentralServerConfig::is_central_server() {
            return Err(StandardGraphqlError::from_str_slice("Not a central server"));
        };

        Ok(CentralServerMutationNode)
    }
}

#[derive(Default, Clone)]
pub struct CentralServerQueries;
#[Object]
impl CentralServerQueries {
    async fn central_server(&self) -> async_graphql::Result<CentralServerQueryNode> {
        if !CentralServerConfig::is_central_server() {
            return Err(StandardGraphqlError::from_str_slice("Not a central server"));
        };

        Ok(CentralServerQueryNode)
    }
}
#[derive(MergedObject, Default, Clone)]
pub struct Queries(
    pub ContactQueries,
    pub InvoiceQueries,
    pub InvoiceLineQueries,
    pub LocationQueries,
    pub ColdChainQueries,
    pub StocktakeQueries,
    pub StocktakeLineQueries,
    pub GeneralQueries,
    pub RequisitionQueries,
    pub RequisitionLineQueries,
    pub ReportQueries,
    pub StockLineQueries,
    pub PrescriptionRequestQueries,
    pub StockRelocationQueries,
    pub RepackQueries,
    pub PrinterQueries,
    pub ProgramsQueries,
    pub FormSchemaQueries,
    pub ClinicianQueries,
    pub PluginQueries,
    pub AssetCatalogueQueries,
    pub AssetQueries,
    pub AssetLogQueries,
    pub AssetLogReasonQueries,
    pub AssetPropertiesQueries,
    pub DemographicIndicatorQueries,
    pub VaccineCourseQueries,
    pub ItemVariantQueries,
    pub PreferenceQueries,
    pub CommonMedicineQueries,
    pub CentralServerQueries,
    pub VVMQueries,
    pub CampaignQueries,
    pub PurchaseOrderQueries,
    pub PurchaseOrderLineQueries,
    pub TenderQueries,
    pub HelpDocumentQueries,
);

impl Queries {
    pub fn new() -> Queries {
        Queries(
            ContactQueries,
            InvoiceQueries,
            InvoiceLineQueries,
            LocationQueries,
            ColdChainQueries,
            StocktakeQueries,
            StocktakeLineQueries,
            GeneralQueries,
            RequisitionQueries,
            RequisitionLineQueries,
            ReportQueries,
            StockLineQueries,
            PrescriptionRequestQueries,
            StockRelocationQueries,
            RepackQueries,
            PrinterQueries,
            ProgramsQueries,
            FormSchemaQueries,
            ClinicianQueries,
            PluginQueries,
            AssetCatalogueQueries,
            AssetQueries,
            AssetLogQueries,
            AssetLogReasonQueries,
            AssetPropertiesQueries,
            DemographicIndicatorQueries,
            VaccineCourseQueries,
            ItemVariantQueries,
            PreferenceQueries,
            CommonMedicineQueries,
            CentralServerQueries,
            VVMQueries,
            CampaignQueries,
            PurchaseOrderQueries,
            PurchaseOrderLineQueries,
            TenderQueries::default(),
            HelpDocumentQueries,
        )
    }
}

#[derive(MergedObject, Default, Clone)]
pub struct Mutations(
    pub InvoiceMutations,
    pub InvoiceLineMutations,
    pub LocationMutations,
    pub StocktakeMutations,
    pub StocktakeLineMutations,
    pub BatchMutations,
    pub RequisitionMutations,
    pub RequisitionLineMutations,
    pub StockLineMutations,
    pub PrescriptionRequestMutations,
    pub StockRelocationMutations,
    pub RepackMutations,
    pub PrinterMutations,
    pub GeneralMutations,
    pub ProgramsMutations,
    pub FormSchemaMutations,
    pub PluginMutations,
    pub ColdChainMutations,
    pub CentralServerMutations,
    pub AssetMutations,
    pub AssetLogMutations,
    pub InventoryAdjustmentMutations,
    pub ContactFormMutations,
    pub VVMMutations,
    pub ClinicianMutations,
    pub PurchaseOrderMutations,
    pub PurchaseOrderLineMutations,
    pub TenderMutations,
    pub SyncMessageMutations,
    pub CommonMedicineMutations,
);

impl Mutations {
    pub fn new() -> Mutations {
        Mutations(
            InvoiceMutations,
            InvoiceLineMutations,
            LocationMutations,
            StocktakeMutations,
            StocktakeLineMutations,
            BatchMutations,
            RequisitionMutations,
            RequisitionLineMutations,
            StockLineMutations,
            PrescriptionRequestMutations,
            StockRelocationMutations,
            RepackMutations,
            PrinterMutations,
            GeneralMutations,
            ProgramsMutations,
            FormSchemaMutations,
            PluginMutations,
            ColdChainMutations,
            CentralServerMutations,
            AssetMutations,
            AssetLogMutations,
            InventoryAdjustmentMutations,
            ContactFormMutations,
            VVMMutations,
            ClinicianMutations,
            PurchaseOrderMutations,
            PurchaseOrderLineMutations,
            TenderMutations::default(),
            SyncMessageMutations,
            CommonMedicineMutations,
        )
    }
}

#[derive(Default, Clone)]
pub struct BaseSubscriptions;

#[Subscription]
impl BaseSubscriptions {
    /// Simple subscription to verify WebSocket connectivity
    async fn ping(&self) -> impl Stream<Item = String> + use<> {
        futures::stream::once(async { "pong".to_string() })
    }
}

#[derive(MergedSubscription, Default, Clone)]
pub struct Subscriptions(pub BaseSubscriptions, pub SyncStatusSubscriptions);

/// The SDL `remote_server_cli export-graphql-schema` writes to the committed
/// pin, server/schema.graphql. One function for the exporter and the test that
/// checks the pin, so the two can't disagree about what "the schema" is.
pub fn operational_schema_sdl() -> String {
    OperationalSchema::build(Queries::new(), Mutations::new(), Subscriptions::default())
        .finish()
        .sdl()
}

/// Upper bound on GraphQL query complexity — async-graphql's field-count
/// metric: every selected field costs `1 + child_complexity`, fragment spreads
/// and inline fragments are expanded in place, `__typename` is free, and the
/// cost of *all* operations in one document is summed. There is no custom
/// `#[graphql(complexity)]` anywhere in this tree, so the default applies
/// everywhere (finding F-2, issue #362).
///
/// 800 is ~3.4x the most expensive operation measured anywhere — `itemById` in
/// `client/packages/system/src/Item/api/operations.graphql` at 232. Next widest:
/// `frontend/` 149, the built-in `Invoice` default report query 105, the 82
/// customer reports in `msupply-foundation/open-msupply-reports` 82,
/// `standard_forms/` 80, `standard_reports/` 57. Report printing runs through
/// the self-requester schema (`server/graphql/reports/src/print.rs`), so
/// implementer-authored reports share this ceiling — hence measuring the
/// out-of-tree reports repo too.
///
/// **What this does and does not bound.** It bounds the shape of the *document*:
/// absurdly wide selections, and packing many operations into one request. It
/// does **not** bound the work the server actually does, because the metric is
/// blind to list sizes — `items(page: { first: 10000000 }) { nodes { id } }`
/// scores about 4. Resolved-row cost is bounded only by per-query page caps, and
/// `DEFAULT_PAGINATION_MAX_LIMIT` is `u32::MAX` with only a handful of queries
/// setting their own `MAX_LIMIT`. Do not read this limit as a cost ceiling.
///
/// Query *depth* is deliberately not limited here: async-graphql already rejects
/// anything nested deeper than 32 via its own `recursive_depth` default, checked
/// before these rules run, so a `limit_depth` above 32 could never fire. Pinned
/// by `depth_is_bounded_by_async_graphql_default`.
///
/// If a legitimate query is ever rejected, raise this constant — do not remove
/// the limit.
const MAX_QUERY_COMPLEXITY: usize = 800;

/// Upper bound on how many selections a request holds with every fragment written out in place
/// (#2839, see `expanded_size.rs`). It's checked before async-graphql's own depth and complexity
/// checks, whose work grows with that size.
///
/// It counts what the complexity limit doesn't: `__typename`, inline fragments and fragment
/// spreads, one each. A document inside the complexity limit has at most 800 other fields, one
/// `__typename` per selection set adds at most as many again, and spreads are rarely more than
/// that, so four times the complexity limit leaves room to spare. Every query this repo ships is
/// measured against it in `shipped_queries_are_within_the_expanded_size_limit`.
const MAX_EXPANDED_SIZE: usize = 4 * MAX_QUERY_COMPLEXITY;

/// The limits every schema gets: the complexity and expanded-size limits above, and one
/// `authToken` per request (#2839, see `one_sign_in.rs`).
fn with_request_limits<Q, M, S>(builder: SchemaBuilder<Q, M, S>) -> SchemaBuilder<Q, M, S>
where
    Q: ObjectType + 'static,
    M: ObjectType + 'static,
    S: SubscriptionType + 'static,
{
    builder
        .limit_complexity(MAX_QUERY_COMPLEXITY)
        .extension(ExpandedSizeLimit(MAX_EXPANDED_SIZE))
        .extension(OneSignInPerRequest)
}

/// We need to swap schema between initialisation and operational modes
/// this is done to avoid validations check in operational mode where
/// data for validation is not available, this struct helps achieve this
pub struct GraphqlSchema {
    pub(crate) operational: OperationalSchema,
    initialisation: InitialisationSchema,
    migration: MigrationSchema,
    /// Set on startup based on InitialisationStatus and then updated via SiteIsInitialisedCallback after initialisation
    operational_status: Data<RwLock<OperationalStatus>>,
    /// Copy of [`service::auth_data::AuthData::cookie_suffix`] so `auth_data_from_request` can
    /// look up the right cookie name without reaching into the schema's data map.
    cookie_suffix: String,
}

pub struct GraphSchemaData {
    pub connection_manager: Data<StorageConnectionManager>,
    pub loader_registry: Data<LoaderRegistry>,
    pub service_provider: Data<ServiceProvider>,
    pub auth: Data<AuthData>,
    pub settings: Data<Settings>,
    pub validated_plugins: Data<Mutex<ValidatedPluginBucket>>,
    pub subscription_broadcast: broadcast::Sender<ResolvedSubscription>,
}

impl GraphqlSchema {
    pub fn new(data: GraphSchemaData, operational_status: OperationalStatus) -> GraphqlSchema {
        let GraphSchemaData {
            connection_manager,
            loader_registry,
            service_provider,
            auth,
            settings,
            validated_plugins,
            subscription_broadcast,
        } = data;
        let cookie_suffix = auth.cookie_suffix.clone();
        let subscription_broadcast = Data::new(subscription_broadcast);

        // Self requester schema is a copy of operational schema, used for reports
        // needs to be available as data in operational schema
        let self_requester_schema = with_request_limits(OperationalSchema::build(
            Queries::new(),
            Mutations::new(),
            Subscriptions::default(),
        ))
        .data(connection_manager.clone())
        .data(loader_registry.clone())
        .data(service_provider.clone())
        .data(auth.clone())
        .data(settings.clone())
        .data(validated_plugins.clone())
        .extension(GraphQLRequestLogger)
        .finish();
        // Self requester does not need loggers

        // Shared operational status across all schemas
        let operational_status_ref = Data::new(RwLock::new(operational_status.clone()));

        // Operational schema
        let operational_builder = with_request_limits(OperationalSchema::build(
            Queries::new(),
            Mutations::new(),
            Subscriptions::default(),
        ))
        .data(connection_manager.clone())
        .data(loader_registry.clone())
        .data(service_provider.clone())
        .data(auth.clone())
        .data(settings.clone())
        .data(validated_plugins.clone())
        .data(subscription_broadcast.clone())
        // Add self requester to operational
        .data(Data::new(SelfRequestImpl::new_boxed(self_requester_schema)))
        .data(operational_status_ref.clone())
        .extension(GraphQLRequestLogger);

        // Initialisation schema should ony need service_provider
        let initialisation_builder = with_request_limits(InitialisationSchema::build(
            InitialisationQueries,
            InitialisationMutations,
            InitialisationSubscriptions::default(),
        ))
        .data(service_provider.clone())
        .data(subscription_broadcast.clone())
        .data(operational_status_ref.clone())
        .data(subscription_broadcast.clone())
        .extension(GraphQLRequestLogger);

        let migration_builder = with_request_limits(MigrationSchema::build(
            MigrationQueries,
            EmptyMutation,
            EmptySubscription,
        ))
        .data(service_provider.clone())
        .data(operational_status_ref.clone())
        .extension(GraphQLRequestLogger);

        GraphqlSchema {
            operational: operational_builder.finish(),
            initialisation: initialisation_builder.finish(),
            migration: migration_builder.finish(),
            operational_status: operational_status_ref.clone(),
            cookie_suffix,
        }
    }

    pub async fn set_operational_status(&self, operational_status: OperationalStatus) {
        (*self.operational_status.write().await) = operational_status;
    }

    pub async fn get_operational_status(&self) -> OperationalStatus {
        self.operational_status.read().await.clone()
    }

    async fn execute(
        &self,
        http_req: &HttpRequest,
        req: GraphQLRequest,
        log_info: QueryLogInfo,
    ) -> Response {
        let mut req = req.into_inner();
        req = req.data(log_info);

        match &*self.operational_status.read().await {
            OperationalStatus::Operational => {
                // auth_data is only available in schema in operational mode
                let user_data = auth_data_from_request(http_req, &self.cookie_suffix);
                self.operational.execute(req.data(user_data)).await
            }
            OperationalStatus::MigratingDatabase => self.migration.execute(req).await,
            OperationalStatus::Initialising => self.initialisation.execute(req).await,
        }
    }
}

pub fn attach_graphql_schema(
    graphql_schema: Data<GraphqlSchema>,
) -> impl FnOnce(&mut actix_web::web::ServiceConfig) {
    |cfg| {
        cfg.app_data(graphql_schema)
            .service(
                web::resource("/graphql")
                    .guard(guard::Post())
                    .to(graphql_index),
            )
            .service(
                web::resource("/graphql")
                    .guard(guard::Get())
                    .to(graphql_playground),
            )
            .service(
                web::resource("/graphql/ws")
                    .guard(guard::Get())
                    .to(graphql_ws),
            );
    }
}

/// WebSocket endpoint for GraphQL subscriptions.
/// Routes to the correct schema based on operational status,
/// mirroring how the HTTP handler routes requests.
async fn graphql_ws(
    schema: Data<GraphqlSchema>,
    req: HttpRequest,
    payload: web::Payload,
) -> Result<HttpResponse, actix_web::Error> {
    // Pull the session token out of the WS upgrade request once. The browser sends the HttpOnly
    // session cookie on the upgrade (same as any HTTP request) but `on_connection_init` only
    // sees the client-supplied connectionParams JSON — it has no access to the request. We
    // capture the cookie value here so the closure can use it as the auth fallback.
    let cookie_token = auth_data_from_request(&req, &schema.cookie_suffix).auth_token;
    let on_connection_init = move |value: serde_json::Value| {
        let cookie_token = cookie_token.clone();
        async move {
            let mut data = async_graphql::Data::default();
            // Prefer the explicit Authorization in connectionParams (used by API integrations
            // that aren't cookie-based); fall back to the cookie captured from the upgrade.
            let auth_token = value
                .get("Authorization")
                .and_then(|v| v.as_str())
                .map(|t| t.strip_prefix("Bearer ").unwrap_or(t).to_string())
                .or(cookie_token);
            // No signing in over the WebSocket (#2839, see `one_sign_in.rs`)
            data.insert(WebSocketConnection);
            if auth_token.is_some() {
                data.insert(RequestUserData {
                    auth_token,
                    override_user_id: None,
                });
            }
            Ok(data)
        }
    };

    match &*schema.operational_status.read().await {
        OperationalStatus::Operational => GraphQLSubscription::new(schema.operational.clone())
            .on_connection_init(on_connection_init)
            .start(&req, payload),
        OperationalStatus::Initialising => GraphQLSubscription::new(schema.initialisation.clone())
            .on_connection_init(on_connection_init)
            .start(&req, payload),
        OperationalStatus::MigratingDatabase => {
            //TODO: add migration status subscription and route to that instead of returning an error here
            Err(actix_web::error::ErrorServiceUnavailable(
                "Subscriptions unavailable during database migration",
            ))
        }
    }
}

/// Entrypoint for graphql
async fn graphql_index(
    schema: Data<GraphqlSchema>,
    http_req: HttpRequest,
    req: GraphQLRequest,
) -> HttpResponse {
    let log_info = QueryLogInfo::new();
    let response = schema.execute(&http_req, req, log_info.clone()).await;
    let http_response = GraphQLResponse::from(response).respond_to(&http_req);
    let size = match http_response.body().size() {
        BodySize::Sized(size) => usize::try_from(size).ok(),
        _ => None,
    };
    log_info.log_duration(size).await;
    http_response
}

async fn graphql_playground() -> HttpResponse {
    HttpResponse::Ok()
        .content_type("text/html; charset=utf-8")
        .body(include_str!("playground.html"))
}

// TODO remove this and just do reqwest query to self
/// Used for reports

struct SelfRequestImpl {
    schema: OperationalSchema,
}

impl SelfRequestImpl {
    fn new_boxed(schema: Schema<Queries, Mutations, Subscriptions>) -> BoxedSelfRequest {
        Box::new(SelfRequestImpl { schema })
    }
}

#[async_trait::async_trait]
impl SelfRequest for SelfRequestImpl {
    async fn call(
        &self,
        request: async_graphql::Request,
        user_data: RequestUserData,
    ) -> async_graphql::Response {
        execute_in_own_task(self.schema.clone(), request.data(user_data)).await
    }
}

/// Runs `request` against `schema` as a task of its own, and waits for it.
///
/// For a query made from inside another request (a report's data query, made while resolving
/// `generateReport`). Awaited in place, the second execution is polled on top of the first, so
/// the worker thread's stack has to hold two complete trips through the schema at once. In a debug
/// build each trip takes about 1 MB, mostly the chain of `MergedObject` frames `Queries` is built
/// from, so two of them overflow the default 2 MiB thread stack and abort the server (#897, #2535).
/// A task of its own is polled from the bottom of the worker's stack instead, so only one trip is
/// on the stack at a time.
async fn execute_in_own_task<Query, Mutation, Subscription>(
    schema: Schema<Query, Mutation, Subscription>,
    request: async_graphql::Request,
) -> async_graphql::Response
where
    Query: ObjectType + 'static,
    Mutation: ObjectType + 'static,
    Subscription: SubscriptionType + 'static,
{
    let mut task = AbortOnDrop(tokio::spawn(async move { schema.execute(request).await }));
    match (&mut task.0).await {
        Ok(response) => response,
        // A panic in the query is raised again in the request that made it
        Err(error) if error.is_panic() => std::panic::resume_unwind(error.into_panic()),
        Err(error) => async_graphql::Response::from_errors(vec![async_graphql::ServerError::new(
            format!("Query did not finish: {error}"),
            None,
        )]),
    }
}

/// Stops the spawned query when the request waiting on it goes away, so a client that disconnects
/// stops its report's data query too.
struct AbortOnDrop<T>(tokio::task::JoinHandle<T>);

impl<T> Drop for AbortOnDrop<T> {
    fn drop(&mut self) {
        self.0.abort();
    }
}

/// During server discovery we display initialisation status and site name
/// this needs to be queried from the server, to avoid self certificate and cors
/// issues a separate http graphql server is launched with just DiscoveryQueries
pub type DiscoverySchema =
    async_graphql::Schema<DiscoveryQueries, EmptyMutation, EmptySubscription>;

pub fn attach_discovery_graphql_schema(
    service_provider: Data<ServiceProvider>,
) -> impl FnOnce(&mut actix_web::web::ServiceConfig) {
    |cfg| {
        cfg.app_data(Data::new(
            // Served without signing in, to anyone on the network, so it needs the limits too
            with_request_limits(DiscoverySchema::build(
                DiscoveryQueries,
                EmptyMutation,
                EmptySubscription,
            ))
            .data(service_provider)
            .finish(),
        ))
        .service(
            web::resource("/graphql")
                .guard(guard::Post())
                .to(discovery_index),
        );
    }
}

async fn discovery_index(schema: Data<DiscoverySchema>, req: GraphQLRequest) -> GraphQLResponse {
    schema.execute(req.into_inner()).await.into()
}

pub struct PluginExecuteGraphql(pub Data<GraphqlSchema>);

#[async_trait::async_trait]
impl ExecuteGraphql for PluginExecuteGraphql {
    async fn execute_graphql(
        &self,
        override_user_id: &str,
        query: &str,
        variables: serde_json::Value,
    ) -> Result<serde_json::Value, ExecuteGraphQlError> {
        let request = async_graphql::Request::new(query)
            .variables(serde_json::from_value(variables)?)
            .data(RequestUserData {
                override_user_id: Some(override_user_id.to_string()),
                auth_token: None,
            });
        let response = self.0.operational.execute(request).await;
        // Response is either success with data field populated or error with errors field populated
        if response.is_err() {
            return Err(ExecuteGraphQlError::Graphql(serde_json::to_string(
                &response.errors,
            )?));
        }

        Ok(serde_json::to_value(response.data)?)
    }
}

#[cfg(test)]
mod tests {
    use super::{MAX_EXPANDED_SIZE, MAX_QUERY_COMPLEXITY, expanded_size};
    use async_graphql::parser::parse_query;
    use async_graphql::parser::types::{FragmentDefinition, Selection, SelectionSet};
    use async_graphql::{EmptyMutation, EmptySubscription, Name, Object, Positioned, Schema};
    use std::collections::HashMap;
    use std::path::{Path, PathBuf};

    struct DepthQuery;

    #[Object]
    impl DepthQuery {
        async fn value(&self) -> i32 {
            0
        }

        // Self-nesting object field, so an over-deep query is *type-valid* and
        // the depth guard is the only thing that can reject it. Selecting
        // sub-fields on the scalar `value` would also error, which would let a
        // depth test pass for the wrong reason.
        async fn nested(&self) -> DepthQuery {
            DepthQuery
        }
    }

    fn build_limited_schema() -> Schema<DepthQuery, EmptyMutation, EmptySubscription> {
        super::with_request_limits(Schema::build(DepthQuery, EmptyMutation, EmptySubscription))
            .finish()
    }

    // Regression test for security finding F-2 (issue #362): the schema builders
    // carried no complexity limit, so a degenerate wide document was planned and
    // (partially) executed before erroring. Pins the `with_request_limits` helper at
    // the async-graphql validation layer; the four real builders in
    // `GraphqlSchema::new` are covered because they call the same helper (grep
    // for `with_request_limits` to verify).
    #[actix_web::test]
    async fn query_complexity_is_bounded() {
        let schema = build_limited_schema();
        let response = schema.execute(wide_query(MAX_QUERY_COMPLEXITY + 1)).await;
        assert!(
            response.is_err(),
            "expected a complexity validation error, got: {:?}",
            response
        );
        let message = format!("{:?}", response.errors);
        assert!(
            message.contains("Query is too complex"),
            "expected complexity-limit error, got: {}",
            message
        );
    }

    // Why there is no `limit_depth`: async-graphql applies its own
    // `recursive_depth` guard (default 32) in `check_recursive_depth`, *before*
    // the validation rules that `limit_depth` belongs to. So any `limit_depth`
    // above 32 can never fire, and raising `limit_recursive_depth` to make one
    // fire would weaken the stack-overflow guard that default exists for.
    //
    // Depth is therefore bounded, just not by us — and it was already bounded
    // before this PR. This test pins that so the guard cannot disappear
    // unnoticed, and records the two distinct error messages, which are easy to
    // confuse: the built-in guard says "recursion depth", `limit_depth` says
    // "nested too deep".
    #[actix_web::test]
    async fn depth_is_bounded_by_async_graphql_default() {
        let schema = build_limited_schema();

        let allowed = schema.execute(nested_query(30)).await;
        assert!(
            allowed.is_ok(),
            "30 levels should be inside async-graphql's default guard, got: {:?}",
            allowed
        );

        let rejected = schema.execute(nested_query(33)).await;
        let message = format!("{:?}", rejected.errors);
        assert!(
            message.contains("recursion depth"),
            "33 levels should trip async-graphql's built-in recursion guard, got: {}",
            message
        );
    }

    // Sanity pin: a trivial legitimate query still passes validation, so the
    // limit does not break normal clients.
    #[actix_web::test]
    async fn shallow_query_still_passes() {
        let schema = build_limited_schema();
        let response = schema.execute("{ value }").await;
        assert!(response.is_ok(), "expected success, got: {:?}", response);
    }

    // A query nesting `levels` object selections, ending in a scalar.
    fn nested_query(levels: usize) -> String {
        let mut query = String::from("query {");
        for _ in 0..levels {
            query.push_str("nested {");
        }
        query.push_str("value");
        for _ in 0..levels {
            query.push('}');
        }
        query.push('}');
        query
    }

    // A shallow query selecting the same scalar `fields` times under aliases.
    fn wide_query(fields: usize) -> String {
        let mut query = String::from("query {");
        for index in 0..fields {
            query.push_str(&format!("f{}: value ", index));
        }
        query.push('}');
        query
    }

    /// Complexity of one selection set under async-graphql's own accounting.
    ///
    /// Mirrors `ComplexityCalculate` in async-graphql 7.2.1: every field costs
    /// `1 + child_complexity`; the visitor runs in `VisitMode::Inline`, so
    /// fragment spreads and inline fragments are expanded in place (and fragment
    /// *definitions* are not visited separately, so they are not double-counted);
    /// and `__typename` is skipped outright.
    ///
    /// `cost_walker_matches_async_graphql` pins this against the real validator,
    /// so a change in async-graphql's accounting fails there rather than
    /// silently skewing the report measurements below.
    fn selection_set_complexity(
        set: &SelectionSet,
        fragments: &HashMap<Name, Positioned<FragmentDefinition>>,
        spread_path: &mut Vec<Name>,
    ) -> usize {
        let mut complexity = 0;

        for item in &set.items {
            match &item.node {
                // `__typename` is free: async-graphql's validation visitor skips
                // it (`validation/visitor.rs`, `if field.node.name.node !=
                // "__typename"`), so the complexity calculator never sees it.
                // Counting it here over-stated every document that asks for it —
                // which is what the first pass at these figures got wrong.
                Selection::Field(field) if field.node.name.node == "__typename" => {}
                Selection::Field(field) => {
                    complexity += 1 + selection_set_complexity(
                        &field.node.selection_set.node,
                        fragments,
                        spread_path,
                    );
                }
                Selection::InlineFragment(inline) => {
                    complexity += selection_set_complexity(
                        &inline.node.selection_set.node,
                        fragments,
                        spread_path,
                    );
                }
                Selection::FragmentSpread(spread) => {
                    let name = &spread.node.fragment_name.node;
                    // A fragment cycle is illegal GraphQL and validation rejects
                    // it, but guard anyway so a malformed document fails the
                    // assertion rather than recursing forever.
                    if spread_path.contains(name) {
                        continue;
                    }
                    if let Some(fragment) = fragments.get(name) {
                        spread_path.push(name.clone());
                        complexity += selection_set_complexity(
                            &fragment.node.selection_set.node,
                            fragments,
                            spread_path,
                        );
                        spread_path.pop();
                    }
                }
            }
        }

        complexity
    }

    /// Highest complexity of any single operation in a document.
    ///
    /// async-graphql sums every operation in a document into one figure, but a
    /// generated client or report document carries exactly one operation plus the
    /// fragments it needs, so the per-operation maximum is what real traffic
    /// costs. Summing matters only for a hand-written document that packs several
    /// operations together — which is one of the things the limit exists to catch.
    fn max_operation_complexity(source: &str) -> usize {
        let document = parse_query(source).expect("query should parse");
        document
            .operations
            .iter()
            .map(|(_, operation)| {
                selection_set_complexity(
                    &operation.node.selection_set.node,
                    &document.fragments,
                    &mut Vec::new(),
                )
            })
            .max()
            .unwrap_or(0)
    }

    // Pins `selection_set_complexity` against async-graphql's real validator: for
    // a query the walker scores at N, a schema limited to N must accept it and
    // one limited to N-1 must reject it. If async-graphql ever changes how it
    // counts, this fails instead of the figures below quietly drifting.
    //
    // The `__typename` case is here deliberately: the first version of this
    // walker counted it, the real validator does not, and a test that only
    // exercised plain scalar selections did not notice.
    #[actix_web::test]
    async fn cost_walker_matches_async_graphql() {
        for (name, query) in [
            ("aliased scalars", wide_query(12)),
            (
                "nested objects",
                "{ nested { nested { value } value } value }".to_string(),
            ),
            (
                "with __typename, which the validator skips",
                "{ __typename nested { __typename value } }".to_string(),
            ),
        ] {
            let walked = max_operation_complexity(&query);
            assert!(walked > 1, "{} should be non-trivial", name);

            let at_limit = Schema::build(DepthQuery, EmptyMutation, EmptySubscription)
                .limit_complexity(walked)
                .finish();
            assert!(
                at_limit.execute(query.clone()).await.is_ok(),
                "{}: limit_complexity({}) must accept a query the walker scores at {}",
                name,
                walked,
                walked
            );

            let below_limit = Schema::build(DepthQuery, EmptyMutation, EmptySubscription)
                .limit_complexity(walked - 1)
                .finish();
            assert!(
                below_limit.execute(query).await.is_err(),
                "{}: limit_complexity({}) must reject it",
                name,
                walked - 1
            );
        }
    }

    fn repo_root() -> PathBuf {
        // CARGO_MANIFEST_DIR is <repo>/server/graphql.
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .ancestors()
            .nth(2)
            .expect("graphql crate should sit two levels below the repo root")
            .to_path_buf()
    }

    fn graphql_files_under(dir: &Path, found: &mut Vec<PathBuf>) {
        let Ok(entries) = std::fs::read_dir(dir) else {
            return;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                graphql_files_under(&path, found);
            } else if path.extension().is_some_and(|ext| ext == "graphql") {
                found.push(path);
            }
        }
    }

    // Reports are the query source most likely to be surprised by a cost
    // ceiling: they are authored outside the client, they are wide by nature, and
    // they run through the *self-requester* schema
    // (`server/graphql/reports/src/print.rs`), which carries the same limit as
    // client traffic. This walks every report and form query shipped in this
    // repo, all versions, plus the three built-in default queries, and asserts
    // each is inside the ceiling with the measured margin reported.
    //
    // Raised by review on #362 ("did you look at graphql used in the reports
    // repo?"). The 82 customer report queries in the separate
    // `msupply-foundation/open-msupply-reports` repo were measured the same way
    // out of band — worst case there is 82 — and every one of them was pinned
    // against the real validator at the time (82/82 exact, including the 29 that
    // select `__typename`). They are not checked in here, so this test covers
    // what this repo ships.
    #[actix_web::test]
    async fn shipped_report_queries_are_within_cost_limits() {
        let root = repo_root();
        let mut files = Vec::new();
        graphql_files_under(&root.join("standard_reports"), &mut files);
        graphql_files_under(&root.join("standard_forms"), &mut files);
        files.sort();

        assert!(
            files.len() > 20,
            "expected to find the shipped report/form queries under {}, found {} — has the layout moved?",
            root.display(),
            files.len()
        );

        let mut documents: Vec<(String, String)> = files
            .iter()
            .map(|path| {
                let label = path
                    .strip_prefix(&root)
                    .unwrap_or(path)
                    .display()
                    .to_string();
                let source = std::fs::read_to_string(path)
                    .unwrap_or_else(|error| panic!("failed to read {}: {}", label, error));
                (label, source)
            })
            .collect();

        for query in [
            service::report::definition::DefaultQuery::Invoice,
            service::report::definition::DefaultQuery::Stocktake,
            service::report::definition::DefaultQuery::Requisition,
        ] {
            let label = format!("built-in default query {:?}", query);
            documents.push((
                label,
                service::report::default_queries::get_default_gql_query(query).query,
            ));
        }

        let mut worst = (0usize, String::new());

        for (label, source) in &documents {
            let complexity = max_operation_complexity(source);
            assert!(
                complexity <= MAX_QUERY_COMPLEXITY,
                "report query {} has complexity {}, over MAX_QUERY_COMPLEXITY ({})",
                label,
                complexity,
                MAX_QUERY_COMPLEXITY
            );
            if complexity > worst.0 {
                worst = (complexity, label.clone());
            }
        }

        println!(
            "checked {} shipped report queries; worst complexity {} of {} — {}",
            documents.len(),
            worst.0,
            MAX_QUERY_COMPLEXITY,
            worst.1,
        );
    }

    // Every query this repo ships, measured against `MAX_EXPANDED_SIZE`: both front ends, the
    // report and form queries, the country plugins and reports, and the built-in default report
    // queries.
    #[test]
    fn shipped_queries_are_within_the_expanded_size_limit() {
        let root = repo_root();
        let mut files = Vec::new();
        for dir in [
            "frontend/src",
            "client/packages",
            "plugins",
            "standard_reports",
            "standard_forms",
            "private/reports",
            "private/plugins",
        ] {
            graphql_files_under(&root.join(dir), &mut files);
        }
        files.retain(|path| {
            !path
                .components()
                .any(|part| part.as_os_str() == "node_modules")
        });
        files.sort();

        let mut sources: Vec<(String, String)> = files
            .iter()
            .map(|path| {
                let label = path
                    .strip_prefix(&root)
                    .unwrap_or(path)
                    .display()
                    .to_string();
                (label, std::fs::read_to_string(path).unwrap())
            })
            .collect();
        for query in [
            service::report::definition::DefaultQuery::Invoice,
            service::report::definition::DefaultQuery::Stocktake,
            service::report::definition::DefaultQuery::Requisition,
        ] {
            sources.push((
                format!("built-in default query {query:?}"),
                service::report::default_queries::get_default_gql_query(query).query,
            ));
        }

        // A file holding only fragments doesn't parse on its own (a document needs an operation),
        // so it's parsed with a placeholder operation that isn't measured. Any other file that
        // doesn't parse fails the test rather than dropping out of it.
        const PLACEHOLDER: &str = "OnlyFragmentsPlaceholder";
        let documents: Vec<_> = sources
            .iter()
            .map(|(label, source)| {
                let document = parse_query(source).or_else(|error| {
                    parse_query(format!("{source}\nquery {PLACEHOLDER} {{ __typename }}"))
                        .map_err(|_| error)
                });
                (
                    label,
                    document.unwrap_or_else(|error| panic!("{label} doesn't parse: {error}")),
                )
            })
            .collect();
        assert!(
            documents.len() > 200,
            "expected the shipped queries, found {} — has the layout moved?",
            documents.len()
        );
        // A front end's operations spread fragments from its other files, so fragments are pooled.
        // Some names are defined differently in different front ends, so a document's own
        // fragments come first.
        let mut pool: HashMap<Name, Positioned<FragmentDefinition>> = HashMap::new();
        for (_, document) in &documents {
            for (name, fragment) in &document.fragments {
                pool.entry(name.clone()).or_insert_with(|| fragment.clone());
            }
        }

        let mut worst = (0, String::new());
        let mut operations = 0;
        for (label, document) in &documents {
            let mut fragments = pool.clone();
            fragments.extend(document.fragments.clone());
            for (name, operation) in document.operations.iter() {
                if name.is_some_and(|name| name.as_str() == PLACEHOLDER) {
                    continue;
                }
                operations += 1;
                let size = expanded_size::operation_size(
                    &operation.node.selection_set.node,
                    &fragments,
                    MAX_EXPANDED_SIZE,
                )
                .unwrap_or_else(|| {
                    panic!(
                        "an operation in {label} is over MAX_EXPANDED_SIZE ({MAX_EXPANDED_SIZE})"
                    )
                });
                if size > worst.0 {
                    worst = (size, label.to_string());
                }
            }
        }
        println!(
            "measured {operations} shipped operations in {} documents; largest {} of {MAX_EXPANDED_SIZE} — {}",
            documents.len(),
            worst.0,
            worst.1
        );
    }

    // Both front ends and mcp/ generate from the committed server/schema.graphql
    // rather than a live server, so a server change that skips re-exporting it
    // leaves every client type-checking against a schema the server no longer
    // serves. Checked here rather than by a CI job of its own because the
    // server test run has already built everything the export needs.
    #[test]
    fn committed_schema_matches_server() {
        let pin_path = repo_root().join("server/schema.graphql");
        let committed = std::fs::read_to_string(&pin_path)
            .unwrap_or_else(|e| panic!("reading {}: {}", pin_path.display(), e))
            // A Windows checkout with autocrlf still holds the same schema.
            .replace("\r\n", "\n");
        let exported = super::operational_schema_sdl();

        if committed == exported {
            return;
        }

        let first_difference = committed
            .lines()
            .zip(exported.lines())
            .position(|(c, e)| c != e)
            .unwrap_or_else(|| committed.lines().count().min(exported.lines().count()));
        panic!(
            "server/schema.graphql is out of date with the server's GraphQL types \
             (first difference at line {}: committed {:?}, server {:?}).\n\
             Re-export it with `cargo run --bin remote_server_cli -- export-graphql-schema` \
             in ./server, then regenerate the clients from it: `pnpm codegen` in ./frontend \
             and `yarn gql-codegen` in ./client.",
            first_difference + 1,
            committed
                .lines()
                .nth(first_difference)
                .unwrap_or("<end of file>"),
            exported
                .lines()
                .nth(first_difference)
                .unwrap_or("<end of file>"),
        );
    }
}

#[cfg(test)]
mod common_medicine_schema_test {
    /// The body of one `type <name> { ... }` block in the schema's SDL.
    fn type_block(sdl: &str, name: &str) -> String {
        let start = sdl
            .find(&format!("type {name} {{"))
            .unwrap_or_else(|| panic!("no type {name} in the schema"));
        let end = sdl[start..].find("\n}").expect("an unclosed type") + start;
        sdl[start..end].to_string()
    }

    // OMS-REG-DIS-12.237: a store's own site reads and saves its common
    // medicines, so both are root fields. Everything under `centralServer`
    // refuses with "Not a central server" anywhere else.
    #[test]
    fn common_medicines_are_root_fields() {
        let sdl = super::operational_schema_sdl();

        assert!(type_block(&sdl, "Queries").contains("commonMedicines("));
        assert!(type_block(&sdl, "Mutations").contains("replaceCommonMedicines("));
    }
}

#[cfg(test)]
mod execute_in_own_task_tests {
    use super::execute_in_own_task;
    use async_graphql::{Context, EmptyMutation, EmptySubscription, Object, Schema};
    use std::sync::{Arc, Mutex};
    use std::time::Duration;
    use tokio::sync::oneshot;

    /// Sends on its channel when dropped, so a test can see a resolver's future go away.
    struct SignalOnDrop(Option<oneshot::Sender<()>>);

    impl Drop for SignalOnDrop {
        fn drop(&mut self) {
            if let Some(sender) = self.0.take() {
                let _ = sender.send(());
            }
        }
    }

    type DroppedSender = Arc<Mutex<Option<oneshot::Sender<()>>>>;

    struct ProbeQuery;

    #[Object]
    impl ProbeQuery {
        /// The tokio task the query runs in.
        async fn task_id(&self) -> String {
            format!("{:?}", tokio::task::try_id())
        }

        async fn panics(&self) -> i32 {
            None.expect("the query panicked")
        }

        /// Never finishes; signals through the schema's channel when its future is dropped.
        async fn waits_forever(&self, ctx: &Context<'_>) -> i32 {
            let sender = ctx.data_unchecked::<DroppedSender>().lock().unwrap().take();
            let _signal = SignalOnDrop(sender);
            std::future::pending::<i32>().await
        }
    }

    fn schema(dropped: DroppedSender) -> Schema<ProbeQuery, EmptyMutation, EmptySubscription> {
        Schema::build(ProbeQuery, EmptyMutation, EmptySubscription)
            .data(dropped)
            .finish()
    }

    // The query is polled as a task of its own, not on top of the request that made it
    // (#2535: two executions on one stack overflowed a debug server's 2 MiB thread stack)
    #[actix_rt::test]
    async fn the_query_runs_in_a_task_of_its_own() {
        let schema = schema(Default::default());
        let (caller, response) = tokio::spawn(async move {
            let caller = format!("{:?}", tokio::task::try_id());
            (
                caller,
                execute_in_own_task(schema, "{ taskId }".into()).await,
            )
        })
        .await
        .unwrap();

        assert!(response.errors.is_empty(), "{:?}", response.errors);
        let query_task = response.data.into_json().unwrap()["taskId"]
            .as_str()
            .unwrap()
            .to_string();
        assert!(query_task.starts_with("Some("), "{query_task}");
        assert_ne!(query_task, caller);
    }

    #[actix_rt::test]
    #[should_panic(expected = "the query panicked")]
    async fn a_panic_in_the_query_reaches_the_caller() {
        execute_in_own_task(schema(Default::default()), "{ panics }".into()).await;
    }

    // A client that disconnects stops its report's data query too
    #[actix_rt::test]
    async fn dropping_the_caller_stops_the_query() {
        let (sender, dropped) = oneshot::channel();
        let schema = schema(Arc::new(Mutex::new(Some(sender))));

        let caller = execute_in_own_task(schema, "{ waitsForever }".into());
        assert!(
            tokio::time::timeout(Duration::from_millis(100), caller)
                .await
                .is_err(),
            "the query never finishes, so the caller times out"
        );

        tokio::time::timeout(Duration::from_secs(5), dropped)
            .await
            .expect("the query's future was dropped when its caller was")
            .unwrap();
    }
}
