use std::collections::HashMap;

use repository::{
    EqualFilter, KeyType, KeyValueStoreRepository, Pagination, PermissionType, RepositoryError,
    StorageConnection, StoreRowRepository, UserPermissionFilter, UserPermissionRepository,
    UserPermissionRow,
};
use util::{
    constants::{PATIENT_CONTEXT_ID, PLUGIN_USER_ID},
    uuid::uuid,
};

use crate::{auth_data::AuthData, service_provider::ServiceContext};

mod invoice_view;
pub use invoice_view::*;

#[derive(Debug, Clone)]
pub enum PermissionDSL {
    HasPermission(PermissionType),
    /// The matching permission context for the Permission will be extracted and added to the user's
    /// capabilities.
    HasDynamicPermission(PermissionType),
    NoPermissionRequired,
    HasStoreAccess,
    And(Vec<PermissionDSL>),
    Any(Vec<PermissionDSL>),
}

/// Resources for permission checks
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum Resource {
    RouteMe,
    // name
    QueryName,
    MutateNameProperties,
    ConfigureNameProperties,
    // location
    QueryLocation,
    MutateLocation,
    // sensor
    QuerySensor,
    MutateSensor,
    // temperature log
    QueryTemperatureLog,
    // temperature breach
    QueryTemperatureBreach,
    MutateTemperatureBreach,
    // store
    QueryStore,
    StoreAccess,
    // master list
    QueryMasterList,
    // items
    QueryItems,
    MutateItems,
    MutateItemNamesCodesAndUnits,
    // stock
    StockCount,
    QueryStockLine,
    MutateStockLine,
    CreateRepack,
    // contact
    QueryContact,
    // stocktake
    QueryStocktake,
    MutateStocktake,
    // inventory adjustment
    MutateInventoryAdjustment,
    // requisition
    QueryRequisition,
    MutateRequisition,
    RequisitionChart,
    RequisitionStats,
    RequisitionSend,
    CreateOutboundShipmentFromRequisition,
    // stock take line
    InsertStocktakeLine,
    UpdateStocktakeLine,
    DeleteStocktakeLine,
    // invoice
    InvoiceCount, // Deprecated: requires all invoice count permissions combined
    QueryInvoice,
    QueryOutboundShipment,
    QueryInboundShipment,
    QueryPrescription,
    QueryPrescriptionRequest,
    QuerySupplierReturn,
    QueryCustomerReturn,
    // outbound shipment
    MutateOutboundShipment,
    // inbound shipment
    MutateInboundShipment,
    VerifyInboundShipment,
    // supplier return
    MutateSupplierReturn,
    // customer return
    MutateCustomerReturn,
    // prescription
    MutatePrescription,
    MutatePrescriptionRequest,
    // reporting
    Report,
    ReportDev,
    QueryLog,
    // view/edit server setting
    ServerAdmin,
    // clinician
    QueryClinician,
    MutateClinician,

    // document
    QueryDocument,
    MutateDocument,
    QueryDocumentRegistry,
    MutateDocumentRegistry,
    QueryJsonSchema,
    MutateJsonSchema,
    // patient
    QueryPatient,
    MutatePatient,
    AllocatePatientNumber,
    // patient program
    QueryProgram,
    QueryEncounter,
    QueryContactTrace,
    MutateProgram,
    AllocateProgramNumber,
    MutateEncounter,
    MutateContactTrace,
    // RnR
    QueryRnRForms,
    MutateRnRForms,

    SyncInfo,
    ManualSync,
    QueryReasonOptions,
    QueryStorePreferences,
    /// A store's common medicines, the Simple dispensing screen's cards (#2188)
    QueryCommonMedicines,
    MutateCommonMedicines,
    ColdChainApi,
    // assets
    AddAsset,
    EditAsset,
    MutateAssetCatalogueItem,
    QueryAsset,
    MutateAssetStatus,
    // demographic
    QueryDemographic,
    MutateDemographic,
    // vaccine course
    MutateVaccineCourse,
    QueryVaccineCourse,
    MutateImmunisationProgram,
    // contact form
    MutateContactForm,
    NoPermissionRequired,
    // Plugin data
    MutatePluginData,
    ReadPluginData,
    // Configure plugin
    ConfigurePlugin,
    // Plugin Graphql
    PluginGraphql,
    // Preferences
    MutatePreferences,
    QueryVvmStatus,
    MutateVvmStatus,
    // Campaigns
    QueryCampaigns,
    MutateCampaigns,
    // Custom fields (config)
    QueryCustomFieldConfig,
    MutateCustomFieldConfig,
    // Purchase Order
    QueryPurchaseOrder,
    MutatePurchaseOrder,
    AuthorisePurchaseOrder,
    FinalisePurchaseOrder,
    // Tenders (procurement)
    QueryTender,
    MutateTender,
    ConfirmTender,
    QueryTenderQuote,
    MutateTenderQuote,
    QueryTenderContract,
    // Inbound Shipment External
    MutateInboundShipmentExternal,
    QueryInboundShipmentExternal,
    AuthoriseInboundShipmentExternal,
    VerifyInboundShipmentExternal,
    // Help documents
    QueryHelpDocuments,
    MutateHelpDocuments,

    MutateSites,
    ImportExportCentralData,

    // Central records, edited one at a time on a central server that owns its central data
    // (`service::central_records`)
    QueryCentralRecords,
    /// Units, items, item categories, item warnings, item directions and store item settings.
    MutateCentralItems,
    /// Master lists, their lines and the stores they are joined to.
    MutateCentralMasterLists,
    /// Names and the stores that see them.
    MutateCentralNames,
    /// Stores and their preferences.
    MutateCentralStores,
    /// Currencies, reasons, VVM statuses, abbreviations, diagnoses and location types.
    MutateCentralReferenceData,
    QueryCentralUsers,
    /// Users and the stores they can log in to.
    MutateCentralUsers,
    MutateCentralUserPermissions,
}

impl Resource {
    /// Whether this resource writes records that only the site hosting the store may author:
    /// the tables classed `RemoteOwned` in the sync styles (invoices, requisitions, stocktakes,
    /// stock lines, purchase orders, R&R forms, ...), encounters and contact traces, and the
    /// store's number counters, which don't sync. Requests for these are rejected when the
    /// request's store is not active on this site, see [`validate_store_active_on_site`].
    ///
    /// Reads, and writes to data central is allowed to edit for any store (assets, locations,
    /// preferences, name properties, ...), return false.
    ///
    /// Deliberately an exhaustive match: adding a resource forces a decision here.
    pub fn requires_store_active_on_site(&self) -> bool {
        match self {
            // Store owned data, only the site hosting the store may write it
            Resource::MutateStockLine
            | Resource::CreateRepack
            | Resource::MutateStocktake
            | Resource::InsertStocktakeLine
            | Resource::UpdateStocktakeLine
            | Resource::DeleteStocktakeLine
            | Resource::MutateInventoryAdjustment
            | Resource::MutateRequisition
            | Resource::RequisitionSend
            | Resource::CreateOutboundShipmentFromRequisition
            | Resource::MutateOutboundShipment
            | Resource::MutateInboundShipment
            | Resource::VerifyInboundShipment
            | Resource::MutateInboundShipmentExternal
            | Resource::AuthoriseInboundShipmentExternal
            | Resource::VerifyInboundShipmentExternal
            | Resource::MutateSupplierReturn
            | Resource::MutateCustomerReturn
            | Resource::MutatePrescription
            | Resource::MutatePrescriptionRequest
            // Written at the store's own site and synced as `RemoteOwned` (#2188)
            | Resource::MutateCommonMedicines
            | Resource::MutateRnRForms
            | Resource::MutateVvmStatus
            | Resource::MutatePurchaseOrder
            | Resource::AuthorisePurchaseOrder
            | Resource::FinalisePurchaseOrder
            | Resource::MutateTender
            | Resource::ConfirmTender
            | Resource::MutateTenderQuote
            // Synced as `Remote` + `Patient`, but edits from other sites reach the store's site
            // through sync, never through these mutations
            | Resource::MutateEncounter
            | Resource::MutateContactTrace
            // Number counters aren't synced, so another site would hand out duplicate numbers
            | Resource::AllocatePatientNumber
            | Resource::AllocateProgramNumber
            // Central records are edited from one of the central server's own stores: the
            // permission held in a store on another site doesn't count
            | Resource::MutateCentralItems
            | Resource::MutateCentralMasterLists
            | Resource::MutateCentralNames
            | Resource::MutateCentralStores
            | Resource::MutateCentralReferenceData
            | Resource::MutateCentralUsers
            | Resource::MutateCentralUserPermissions => true,

            // Reads, allowed for any store
            Resource::RouteMe
            | Resource::QueryName
            | Resource::QueryLocation
            | Resource::QuerySensor
            | Resource::QueryTemperatureLog
            | Resource::QueryTemperatureBreach
            | Resource::QueryStore
            | Resource::StoreAccess
            | Resource::QueryMasterList
            | Resource::QueryItems
            | Resource::StockCount
            | Resource::QueryStockLine
            | Resource::QueryContact
            | Resource::QueryStocktake
            | Resource::QueryRequisition
            | Resource::RequisitionChart
            | Resource::RequisitionStats
            | Resource::InvoiceCount
            | Resource::QueryInvoice
            | Resource::QueryOutboundShipment
            | Resource::QueryInboundShipment
            | Resource::QueryInboundShipmentExternal
            | Resource::QueryPrescription
            | Resource::QueryPrescriptionRequest
            | Resource::QuerySupplierReturn
            | Resource::QueryCustomerReturn
            | Resource::Report
            | Resource::ReportDev
            | Resource::QueryLog
            | Resource::QueryClinician
            | Resource::QueryDocument
            | Resource::QueryDocumentRegistry
            | Resource::QueryJsonSchema
            | Resource::QueryPatient
            | Resource::QueryProgram
            | Resource::QueryEncounter
            | Resource::QueryContactTrace
            | Resource::QueryRnRForms
            | Resource::SyncInfo
            | Resource::QueryReasonOptions
            | Resource::QueryStorePreferences
            | Resource::QueryCommonMedicines
            | Resource::QueryAsset
            | Resource::QueryDemographic
            | Resource::QueryVaccineCourse
            | Resource::ReadPluginData
            | Resource::PluginGraphql
            | Resource::QueryVvmStatus
            | Resource::QueryCampaigns
            | Resource::QueryCustomFieldConfig
            | Resource::QueryPurchaseOrder
            | Resource::QueryTender
            | Resource::QueryTenderQuote
            | Resource::QueryTenderContract
            | Resource::QueryHelpDocuments
            | Resource::NoPermissionRequired => false,

            // Central, shared or patient data that may be edited for a store on another site
            Resource::MutateNameProperties
            | Resource::ConfigureNameProperties
            | Resource::MutateLocation
            | Resource::MutateSensor
            | Resource::MutateTemperatureBreach
            | Resource::ColdChainApi
            | Resource::MutateItems
            | Resource::MutateItemNamesCodesAndUnits
            | Resource::ServerAdmin
            | Resource::ManualSync
            | Resource::MutateClinician
            | Resource::MutateDocument
            | Resource::MutateDocumentRegistry
            | Resource::MutateJsonSchema
            | Resource::MutatePatient
            | Resource::MutateProgram
            | Resource::AddAsset
            | Resource::EditAsset
            | Resource::MutateAssetCatalogueItem
            | Resource::MutateAssetStatus
            | Resource::MutateDemographic
            | Resource::MutateVaccineCourse
            | Resource::MutateImmunisationProgram
            | Resource::MutateContactForm
            | Resource::MutatePluginData
            | Resource::ConfigurePlugin
            | Resource::MutatePreferences
            | Resource::MutateCampaigns
            | Resource::MutateCustomFieldConfig
            | Resource::MutateHelpDocuments
            | Resource::MutateSites
            | Resource::ImportExportCentralData
            | Resource::QueryCentralRecords
            | Resource::QueryCentralUsers => false,
        }
    }
}

fn all_permissions() -> HashMap<Resource, PermissionDSL> {
    // TODO use match instead of map (unless there is a specific case for map)
    let mut map = HashMap::new();
    // me: No permission needed
    map.insert(Resource::RouteMe, PermissionDSL::NoPermissionRequired);
    map.insert(
        Resource::ServerAdmin,
        PermissionDSL::HasPermission(PermissionType::ServerAdmin),
    );

    // name
    map.insert(Resource::QueryName, PermissionDSL::HasStoreAccess);
    map.insert(
        Resource::MutateNameProperties,
        PermissionDSL::HasPermission(PermissionType::NamePropertiesMutate),
    );

    map.insert(
        Resource::ConfigureNameProperties,
        PermissionDSL::And(vec![
            PermissionDSL::HasPermission(PermissionType::EditCentralData),
            PermissionDSL::HasPermission(PermissionType::NamePropertiesMutate),
        ]),
    );

    // location
    map.insert(Resource::QueryLocation, PermissionDSL::HasStoreAccess);
    map.insert(
        Resource::MutateLocation,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::LocationMutate),
        ]),
    );

    // sensor
    map.insert(
        Resource::QuerySensor,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::SensorQuery),
        ]),
    );
    map.insert(
        Resource::MutateSensor,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::SensorMutate),
        ]),
    );

    // temperature breach (uses sensor permissions)
    map.insert(
        Resource::QueryTemperatureBreach,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::SensorQuery),
        ]),
    );

    map.insert(
        Resource::MutateTemperatureBreach,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::SensorMutate),
        ]),
    );

    // temperature log (uses sensor permissions)
    map.insert(
        Resource::QueryTemperatureLog,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::SensorQuery),
        ]),
    );

    // store: No permission needed
    map.insert(Resource::QueryStore, PermissionDSL::NoPermissionRequired);
    map.insert(Resource::StoreAccess, PermissionDSL::HasStoreAccess);
    // master list
    map.insert(Resource::QueryMasterList, PermissionDSL::HasStoreAccess);

    // items
    map.insert(Resource::QueryItems, PermissionDSL::HasStoreAccess);
    map.insert(
        Resource::MutateItems,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::ItemMutate),
        ]),
    );
    map.insert(
        Resource::MutateItemNamesCodesAndUnits,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::ItemNamesCodesAndUnitsMutate),
        ]),
    );

    // stock
    map.insert(
        Resource::StockCount,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::StockLineQuery),
        ]),
    );
    map.insert(
        Resource::QueryStockLine,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::StockLineQuery),
        ]),
    );
    map.insert(
        Resource::MutateStockLine,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::StockLineMutate),
        ]),
    );
    map.insert(
        Resource::MutateInventoryAdjustment,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::InventoryAdjustmentMutate),
        ]),
    );
    map.insert(
        Resource::CreateRepack,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::CreateRepack),
        ]),
    );
    // contact
    map.insert(
        Resource::QueryContact,
        PermissionDSL::And(vec![PermissionDSL::HasStoreAccess]),
    );
    // stocktake
    map.insert(
        Resource::QueryStocktake,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::StocktakeQuery),
        ]),
    );
    map.insert(
        Resource::MutateStocktake,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::StocktakeMutate),
        ]),
    );
    // stock take line
    map.insert(
        Resource::InsertStocktakeLine,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::StocktakeMutate),
        ]),
    );
    map.insert(
        Resource::UpdateStocktakeLine,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::StocktakeMutate),
        ]),
    );
    map.insert(
        Resource::DeleteStocktakeLine,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::StocktakeMutate),
        ]),
    );
    // requisition
    map.insert(
        Resource::QueryRequisition,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::RequisitionQuery),
        ]),
    );
    map.insert(
        Resource::MutateRequisition,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::RequisitionMutate),
        ]),
    );
    map.insert(
        Resource::RequisitionChart,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::RequisitionQuery),
        ]),
    );
    map.insert(
        Resource::RequisitionStats,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::RequisitionQuery),
        ]),
    );
    map.insert(
        Resource::RequisitionSend,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::RequisitionSend),
        ]),
    );

    map.insert(
        Resource::CreateOutboundShipmentFromRequisition,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::RequisitionCreateOutboundShipment),
        ]),
    );
    // r&r form
    map.insert(
        Resource::QueryRnRForms,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::RnrFormQuery),
        ]),
    );
    map.insert(
        Resource::MutateRnRForms,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::RnrFormMutate),
        ]),
    );
    // invoice
    map.insert(
        Resource::QueryInvoice,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::OutboundShipmentQuery),
            PermissionDSL::HasPermission(PermissionType::InboundShipmentQuery),
            PermissionDSL::HasPermission(PermissionType::InboundShipmentExternalQuery),
            PermissionDSL::HasPermission(PermissionType::PrescriptionQuery),
            PermissionDSL::HasPermission(PermissionType::SupplierReturnQuery),
            PermissionDSL::HasPermission(PermissionType::CustomerReturnQuery),
        ]),
    );
    map.insert(
        Resource::QueryOutboundShipment,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::OutboundShipmentQuery),
        ]),
    );
    map.insert(
        Resource::QueryInboundShipment,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::InboundShipmentQuery),
        ]),
    );
    map.insert(
        Resource::QueryPrescription,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::PrescriptionQuery),
        ]),
    );
    map.insert(
        Resource::QueryPrescriptionRequest,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::PrescriptionRequestQuery),
        ]),
    );
    map.insert(
        Resource::QuerySupplierReturn,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::SupplierReturnQuery),
        ]),
    );
    map.insert(
        Resource::QueryCustomerReturn,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::CustomerReturnQuery),
        ]),
    );
    // Deprecated: combined invoice count resource requiring all query permissions
    map.insert(
        Resource::InvoiceCount,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::OutboundShipmentQuery),
            PermissionDSL::HasPermission(PermissionType::InboundShipmentQuery),
            PermissionDSL::HasPermission(PermissionType::InboundShipmentExternalQuery),
        ]),
    );
    // outbound shipment
    map.insert(
        Resource::MutateOutboundShipment,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::OutboundShipmentMutate),
        ]),
    );
    // inbound shipment
    map.insert(
        Resource::MutateInboundShipment,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::InboundShipmentMutate),
        ]),
    );
    map.insert(
        Resource::VerifyInboundShipment,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::InboundShipmentVerify),
        ]),
    );
    // inbound shipment external
    map.insert(
        Resource::QueryInboundShipmentExternal,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::InboundShipmentExternalQuery),
        ]),
    );
    map.insert(
        Resource::MutateInboundShipmentExternal,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::InboundShipmentExternalMutate),
        ]),
    );
    map.insert(
        Resource::VerifyInboundShipmentExternal,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::InboundShipmentExternalVerify),
        ]),
    );
    map.insert(
        Resource::AuthoriseInboundShipmentExternal,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::InboundShipmentExternalAuthorise),
        ]),
    );
    // Supplier return
    map.insert(
        Resource::MutateSupplierReturn,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::SupplierReturnMutate),
        ]),
    );
    // Customer return
    map.insert(
        Resource::MutateCustomerReturn,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::CustomerReturnMutate),
        ]),
    );
    // prescription
    map.insert(
        Resource::MutatePrescription,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::PrescriptionMutate),
        ]),
    );
    map.insert(
        Resource::MutatePrescriptionRequest,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::PrescriptionRequestMutate),
        ]),
    );

    // report
    map.insert(
        Resource::Report,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::Report),
        ]),
    );
    // report development
    map.insert(
        Resource::ReportDev,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            // SQL reports can do raw queries, i.e. you need to be server admin
            PermissionDSL::HasPermission(PermissionType::ServerAdmin),
        ]),
    );

    map.insert(
        Resource::QueryLog,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::LogQuery),
        ]),
    );

    map.insert(Resource::QueryClinician, PermissionDSL::HasStoreAccess);

    map.insert(
        Resource::MutateClinician,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::MutateClinician),
        ]),
    );

    // TODO add permissions from central
    map.insert(
        Resource::QueryDocument,
        PermissionDSL::HasDynamicPermission(PermissionType::DocumentQuery),
    );
    map.insert(
        Resource::MutateDocument,
        PermissionDSL::HasDynamicPermission(PermissionType::DocumentMutate),
    );
    map.insert(
        Resource::QueryDocumentRegistry,
        PermissionDSL::And(vec![
            PermissionDSL::HasDynamicPermission(PermissionType::DocumentQuery),
            PermissionDSL::HasStoreAccess,
        ]),
    );
    map.insert(
        Resource::MutateDocumentRegistry,
        PermissionDSL::HasDynamicPermission(PermissionType::DocumentMutate),
    );
    map.insert(
        Resource::QueryJsonSchema,
        PermissionDSL::NoPermissionRequired,
    );
    // Form schemas are what every site draws its program forms from, and an
    // insert replaces one by id, so only a server admin may write them.
    map.insert(
        Resource::MutateJsonSchema,
        PermissionDSL::HasPermission(PermissionType::ServerAdmin),
    );

    // patient
    map.insert(
        Resource::QueryPatient,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::PatientQuery),
            PermissionDSL::HasDynamicPermission(PermissionType::DocumentQuery),
        ]),
    );
    map.insert(
        Resource::MutatePatient,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::PatientMutate),
            // permission to read the related doc types when reading the mutated patient
            PermissionDSL::HasDynamicPermission(PermissionType::DocumentQuery),
        ]),
    );
    // The patient-code counter. A patient-side action despite the counter being
    // a NumberRowType::Program one: the user is creating a patient, not a
    // program enrolment, so it must not drag in the program/document
    // permissions (#268). Deliberately NOT Resource::MutatePatient — that also
    // requires DocumentQuery, and allocating a number reads no document.
    map.insert(
        Resource::AllocatePatientNumber,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::PatientMutate),
        ]),
    );
    map.insert(
        Resource::QueryProgram,
        PermissionDSL::Any(vec![
            PermissionDSL::And(vec![
                PermissionDSL::HasStoreAccess,
                PermissionDSL::HasDynamicPermission(PermissionType::DocumentQuery),
            ]),
            PermissionDSL::HasPermission(PermissionType::EditCentralData),
        ]),
    );
    map.insert(
        Resource::QueryEncounter,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasDynamicPermission(PermissionType::DocumentQuery),
        ]),
    );
    map.insert(
        Resource::QueryContactTrace,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasDynamicPermission(PermissionType::DocumentQuery),
        ]),
    );
    map.insert(
        Resource::MutateProgram,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasDynamicPermission(PermissionType::DocumentMutate),
        ]),
    );
    // Same permissions as MutateProgram, split out so it can be blocked for stores on other sites
    map.insert(
        Resource::AllocateProgramNumber,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasDynamicPermission(PermissionType::DocumentMutate),
        ]),
    );
    map.insert(
        Resource::MutateEncounter,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasDynamicPermission(PermissionType::DocumentMutate),
        ]),
    );
    map.insert(
        Resource::MutateContactTrace,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasDynamicPermission(PermissionType::DocumentMutate),
        ]),
    );
    map.insert(
        Resource::ColdChainApi,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasDynamicPermission(PermissionType::ColdChainApi),
        ]),
    );

    // sync info and manual sync, not permission needed
    map.insert(Resource::SyncInfo, PermissionDSL::NoPermissionRequired);
    map.insert(Resource::ManualSync, PermissionDSL::NoPermissionRequired);

    map.insert(
        Resource::QueryReasonOptions,
        PermissionDSL::NoPermissionRequired,
    );
    map.insert(
        Resource::QueryStorePreferences,
        PermissionDSL::HasStoreAccess,
    );
    // Whoever works in the store reads its cards; whoever dispenses there sets
    // them up (#2188)
    map.insert(
        Resource::QueryCommonMedicines,
        PermissionDSL::HasStoreAccess,
    );
    map.insert(
        Resource::MutateCommonMedicines,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::PrescriptionMutate),
        ]),
    );

    map.insert(
        Resource::AddAsset,
        // Adding needs "Add / edit assets" (or adding by data matrix), in the store or as a
        // central data editor. Store access alone isn't enough: "Change asset status" alone
        // doesn't let a user add equipment (#2522).
        PermissionDSL::And(vec![
            PermissionDSL::Any(vec![
                PermissionDSL::HasPermission(PermissionType::AssetMutate),
                PermissionDSL::HasPermission(PermissionType::AssetMutateViaDataMatrix),
            ]),
            PermissionDSL::Any(vec![
                PermissionDSL::HasStoreAccess,
                PermissionDSL::HasPermission(PermissionType::EditCentralData),
            ]),
        ]),
    );

    map.insert(
        Resource::EditAsset,
        PermissionDSL::Any(vec![
            // Central edit: must have BOTH AssetMutate AND EditCentralData
            PermissionDSL::And(vec![
                PermissionDSL::HasPermission(PermissionType::AssetMutate),
                PermissionDSL::HasPermission(PermissionType::EditCentralData),
            ]),
            // Local edit: must have BOTH AssetMutate AND HasStoreAccess
            PermissionDSL::And(vec![
                PermissionDSL::HasPermission(PermissionType::AssetMutate),
                PermissionDSL::HasStoreAccess,
            ]),
        ]),
    );

    map.insert(
        Resource::MutateAssetCatalogueItem,
        PermissionDSL::And(vec![
            PermissionDSL::HasPermission(PermissionType::AssetCatalogueItemMutate),
            PermissionDSL::HasPermission(PermissionType::EditCentralData),
        ]),
    );

    map.insert(
        Resource::MutateAssetStatus,
        PermissionDSL::And(vec![
            PermissionDSL::Any(vec![
                PermissionDSL::HasPermission(PermissionType::AssetMutate),
                PermissionDSL::HasPermission(PermissionType::AssetStatusMutate),
            ]),
            PermissionDSL::Any(vec![
                PermissionDSL::HasStoreAccess,
                PermissionDSL::HasPermission(PermissionType::EditCentralData),
            ]),
        ]),
    );

    map.insert(
        Resource::QueryAsset,
        PermissionDSL::HasPermission(PermissionType::AssetQuery),
    );
    map.insert(
        Resource::QueryDemographic,
        PermissionDSL::NoPermissionRequired,
    );
    map.insert(
        Resource::MutateDemographic,
        PermissionDSL::HasPermission(PermissionType::EditCentralData),
    );
    map.insert(
        Resource::MutateVaccineCourse,
        PermissionDSL::HasPermission(PermissionType::EditCentralData),
    );
    map.insert(
        Resource::MutateImmunisationProgram,
        PermissionDSL::HasPermission(PermissionType::EditCentralData),
    );
    map.insert(
        Resource::QueryVaccineCourse,
        PermissionDSL::NoPermissionRequired,
    );
    map.insert(
        Resource::NoPermissionRequired,
        PermissionDSL::NoPermissionRequired,
    );

    // contact form
    map.insert(Resource::MutateContactForm, PermissionDSL::HasStoreAccess);

    // plugin data
    map.insert(
        Resource::MutatePluginData,
        PermissionDSL::Any(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::ServerAdmin), // Server admins can add data without store-relationship
        ]),
    );
    map.insert(
        Resource::ReadPluginData,
        PermissionDSL::NoPermissionRequired, // Plugin data doesn't get any special protections...
    );
    map.insert(
        Resource::MutatePreferences,
        PermissionDSL::HasPermission(PermissionType::EditCentralData),
    );

    // configure
    map.insert(
        Resource::ConfigurePlugin,
        PermissionDSL::HasPermission(PermissionType::ServerAdmin), // Server admins can install plugins
    );

    // plugin graphql
    map.insert(Resource::PluginGraphql, PermissionDSL::HasStoreAccess);

    // vvm status - queries only need authentication
    map.insert(
        Resource::QueryVvmStatus,
        PermissionDSL::NoPermissionRequired,
    );

    // vvm status - mutations need permission
    map.insert(
        Resource::MutateVvmStatus,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::ViewAndEditVvmStatus),
        ]),
    );

    map.insert(
        Resource::MutateCampaigns,
        PermissionDSL::HasPermission(PermissionType::EditCentralData),
    );

    map.insert(Resource::QueryCampaigns, PermissionDSL::HasStoreAccess);

    // Help documents (uploaded centrally, listed on the Help page on every site).
    // Read is open to any authenticated user; write is ServerAdmin only.
    map.insert(
        Resource::QueryHelpDocuments,
        PermissionDSL::NoPermissionRequired,
    );
    map.insert(
        Resource::MutateHelpDocuments,
        PermissionDSL::HasPermission(PermissionType::ServerAdmin),
    );

    // Custom field config is a central-server admin screen — restricted to
    // server admins (the client nav is gated the same way, see ManageNav).
    map.insert(
        Resource::QueryCustomFieldConfig,
        PermissionDSL::HasPermission(PermissionType::ServerAdmin),
    );
    map.insert(
        Resource::MutateCustomFieldConfig,
        PermissionDSL::HasPermission(PermissionType::ServerAdmin),
    );

    map.insert(
        Resource::QueryPurchaseOrder,
        PermissionDSL::HasPermission(PermissionType::PurchaseOrderQuery),
    );
    map.insert(
        Resource::MutatePurchaseOrder,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::PurchaseOrderMutate),
        ]),
    );
    map.insert(
        Resource::AuthorisePurchaseOrder,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::PurchaseOrderAuthorise),
        ]),
    );
    map.insert(
        Resource::FinalisePurchaseOrder,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::PurchaseOrderFinalise),
        ]),
    );

    map.insert(
        Resource::QueryTender,
        PermissionDSL::HasPermission(PermissionType::TenderQuery),
    );
    map.insert(
        Resource::MutateTender,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::TenderMutate),
        ]),
    );
    map.insert(
        Resource::ConfirmTender,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::TenderConfirm),
        ]),
    );
    map.insert(
        Resource::QueryTenderQuote,
        PermissionDSL::HasPermission(PermissionType::TenderQuoteQuery),
    );
    map.insert(
        Resource::MutateTenderQuote,
        PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::HasPermission(PermissionType::TenderQuoteMutate),
        ]),
    );
    map.insert(
        Resource::QueryTenderContract,
        PermissionDSL::HasPermission(PermissionType::TenderContractQuery),
    );

    map.insert(
        Resource::MutateSites,
        PermissionDSL::HasPermission(PermissionType::EditCentralData),
    );
    map.insert(
        Resource::ImportExportCentralData,
        PermissionDSL::HasPermission(PermissionType::EditCentralData),
    );

    // Central records: the same permissions as their sheets in the central data import
    for resource in [
        Resource::QueryCentralRecords,
        Resource::MutateCentralItems,
        Resource::MutateCentralMasterLists,
        Resource::MutateCentralNames,
        Resource::MutateCentralStores,
        Resource::MutateCentralReferenceData,
    ] {
        map.insert(
            resource,
            PermissionDSL::And(vec![
                PermissionDSL::HasStoreAccess,
                PermissionDSL::HasPermission(PermissionType::EditCentralData),
            ]),
        );
    }
    for resource in [
        Resource::QueryCentralUsers,
        Resource::MutateCentralUsers,
        Resource::MutateCentralUserPermissions,
    ] {
        map.insert(
            resource,
            PermissionDSL::And(vec![
                PermissionDSL::HasStoreAccess,
                PermissionDSL::HasPermission(PermissionType::ServerAdmin),
            ]),
        );
    }

    map
}

#[derive(Debug)]
pub enum AuthDeniedKind {
    NotAuthenticated(String),
    InsufficientPermission {
        msg: String,
        required_permissions: PermissionDSL,
    },
    /// Write to a store hosted on another site, see [`Resource::requires_store_active_on_site`]
    StoreNotActiveOnSite {
        store_id: String,
    },
}

#[derive(Debug)]
pub enum AuthError {
    Denied(AuthDeniedKind),
    InternalError(String),
}

#[derive(Debug)]
pub struct ValidatedUserAuth {
    pub user_id: String,
}

/// Validates user is auth (no permissions checked).
///
/// Looks up the opaque session token in [`SessionStore`] and slides its expiry forward on every
/// successful call. There is no JWT to decode and no separate refresh token — the token is just
/// a key into the in-memory session table.
pub fn validate_auth(
    auth_data: &AuthData,
    auth_token: &Option<String>,
) -> Result<ValidatedUserAuth, AuthError> {
    let auth_token = match auth_token {
        Some(token) => token,
        None => {
            if auth_data.debug_no_access_control {
                return Ok(ValidatedUserAuth {
                    user_id: "dummy_user".to_string(),
                });
            }
            return Err(AuthError::Denied(AuthDeniedKind::NotAuthenticated(
                "Missing auth token".to_string(),
            )));
        }
    };
    let mut session_store = auth_data
        .session_store
        .write()
        .map_err(|e| AuthError::InternalError(format!("Session store lock poisoned: {e}")))?;
    match session_store.validate_and_slide(auth_token) {
        Some(session) => {
            crate::request_log::record_user(&session.user_id);
            Ok(ValidatedUserAuth {
                user_id: session.user_id,
            })
        }
        None => Err(AuthError::Denied(AuthDeniedKind::NotAuthenticated(
            "Invalid or expired session".to_string(),
        ))),
    }
}

pub struct ValidatedUser {
    pub user_id: String,
    /// Contains a list of user permission contexts
    capabilities: Vec<String>,
}

impl<'a> ValidatedUser {
    pub fn capabilities(&'a self) -> &'a Vec<String> {
        &self.capabilities
    }
}

/// Information about the resource a user wants to access
#[derive(Debug, Clone)]
pub struct ResourceAccessRequest {
    pub resource: Resource,
    /// The store id if specified
    pub store_id: Option<String>,
    /// For endpoints that configure central data in mixed configurations.
    pub require_central_standalone: bool,
}

fn validate_resource_permissions(
    _user_id: &str,
    user_permissions: &[UserPermissionRow],
    resource_request: &ResourceAccessRequest,
    required_permissions: &PermissionDSL,
    dynamic_permissions: &mut Vec<String>,
) -> Result<(), String> {
    // When this code runs, user_permissions have already been filtered by store (if specified).
    // It is possible to mis-configure an API call and not specify a store_id when it is required which could result in incorrect permission evaluation.
    // We use a StoreAccess permission to catch this case (As it checks both the permission and the store in the request)

    // println!(
    //     "validate_resource_permissions() user_permissions {:?} required {:?}",
    //     user_permissions, resource_permission
    // );

    match required_permissions {
        PermissionDSL::HasPermission(permission) => {
            if user_permissions.iter().any(|p| &p.permission == permission) {
                return Ok(());
            }
            return Err(format!("Missing permission: {permission:?}"));
        }
        PermissionDSL::HasDynamicPermission(permission) => {
            let user_permissions = user_permissions
                .iter()
                .filter(|p| &p.permission == permission)
                .collect::<Vec<_>>();
            if user_permissions.is_empty() {
                return Err(format!("Missing permission: {permission:?}"));
            }
            let mut contexts = user_permissions
                .iter()
                .filter_map(|p| p.context_id.clone())
                .collect::<Vec<_>>();

            dynamic_permissions.append(&mut contexts);

            return Ok(());
        }
        PermissionDSL::NoPermissionRequired => {
            return Ok(());
        }
        PermissionDSL::HasStoreAccess => {
            // The user_permissions are already filtered by store_id if resource_request.store_id
            // is specified. What remains to be checked is:
            // 1) that store_id is set, i.e. validate_auth() is used correctly with the required
            // parameters
            // 2) the filtered user_permissions contain StoreAccess
            let store_id = match &resource_request.store_id {
                Some(id) => id,
                None => return Err("Store id not specified in request".to_string()),
            };
            if user_permissions
                .iter()
                .any(|p| p.permission == PermissionType::StoreAccess)
            {
                return Ok(());
            }

            return Err(format!("Missing access to store: {store_id}"));
        }
        PermissionDSL::And(children) => {
            for child in children {
                validate_resource_permissions(
                    _user_id,
                    user_permissions,
                    resource_request,
                    child,
                    dynamic_permissions,
                )?
            }
        }
        PermissionDSL::Any(children) => {
            let mut found_any = false;
            for child in children {
                if validate_resource_permissions(
                    _user_id,
                    user_permissions,
                    resource_request,
                    child,
                    dynamic_permissions,
                )
                .is_ok()
                {
                    found_any = true;
                    // We could stop iterating children here but we want to collect all
                    // HasDynamicPermission instances that are valid in this Any list.
                }
            }
            if !found_any {
                return Err(format!("No permissions for any of: {children:?}"));
            }
            return Ok(());
        }
    };
    Ok(())
}

/// Rejects a request for a store that is not active on this site, e.g. a central server writing
/// to a remote site's invoices. The remote site owns those records, so an edit made here would be
/// overwritten, never reach the site, or reuse its number counters.
fn validate_store_active_on_site(
    connection: &StorageConnection,
    store_id: &str,
) -> Result<(), AuthError> {
    if is_store_active_on_site(connection, store_id)? {
        return Ok(());
    }
    Err(AuthError::Denied(AuthDeniedKind::StoreNotActiveOnSite {
        store_id: store_id.to_string(),
    }))
}

/// Whether the store is hosted by this site. A store that doesn't exist isn't.
pub(crate) fn is_store_active_on_site(
    connection: &StorageConnection,
    store_id: &str,
) -> Result<bool, RepositoryError> {
    // Site id is set on first sync, before any data from other sites arrives. Until then every
    // store on this server is local (also the case for most tests).
    let Some(site_id) =
        KeyValueStoreRepository::new(connection).get_i32(KeyType::SettingsSyncSiteId)?
    else {
        return Ok(true);
    };
    Ok(matches!(
        StoreRowRepository::new(connection).find_one_by_id(store_id)?,
        Some(store) if store.site_id == site_id
    ))
}

pub trait AuthServiceTrait: Send + Sync {
    fn validate(
        &self,
        ctx: &ServiceContext,
        auth_data: &AuthData,
        auth_token: &Option<String>,
        override_user_id: &Option<String>,
        resource_request: &ResourceAccessRequest,
    ) -> Result<ValidatedUser, AuthError>;
}

pub struct AuthService {
    pub resource_permissions: HashMap<Resource, PermissionDSL>,
}

impl Default for AuthService {
    fn default() -> Self {
        AuthService {
            resource_permissions: all_permissions(),
        }
    }
}

impl AuthService {
    pub fn new() -> Self {
        Self::default()
    }
}

impl AuthServiceTrait for AuthService {
    fn validate(
        &self,
        context: &ServiceContext,
        auth_data: &AuthData,
        auth_token: &Option<String>,
        override_user_id: &Option<String>,
        resource_request: &ResourceAccessRequest,
    ) -> Result<ValidatedUser, AuthError> {
        let user_id = if let Some(override_user_id) = override_user_id {
            log::info!("Overriding user id with: {override_user_id}");
            override_user_id.clone()
        } else {
            validate_auth(auth_data, auth_token)?.user_id
        };

        let connection = &context.connection;

        // Checked before permissions so it also applies to plugins and debug_no_access_control
        if resource_request.resource.requires_store_active_on_site() {
            // Don't rely on HasStoreAccess to catch a missing store id, plugins and
            // debug_no_access_control skip the permission check
            let Some(store_id) = &resource_request.store_id else {
                return Err(AuthError::InternalError(format!(
                    "Store id not specified in request for resource {:?}",
                    resource_request.resource
                )));
            };
            validate_store_active_on_site(connection, store_id)?;
        }

        let mut permission_filter =
            UserPermissionFilter::new().user_id(EqualFilter::equal_to(user_id.to_string()));
        if let Some(store_id) = &resource_request.store_id {
            permission_filter =
                permission_filter.store_id(EqualFilter::equal_to(store_id.to_string()));
        }
        let mut user_permissions = UserPermissionRepository::new(connection).query(
            Pagination::all(),
            Some(permission_filter),
            None,
        )?;

        // Dynamically add Patient context permissions if the user has PatientQuery/PatientMutate
        // permissions.
        if user_permissions
            .iter()
            .any(|item| item.permission == PermissionType::PatientQuery)
        {
            user_permissions.push(UserPermissionRow {
                id: uuid(),
                user_id: context.user_id.clone(),
                store_id: Some(context.store_id.clone()),
                permission: PermissionType::DocumentQuery,
                context_id: Some(PATIENT_CONTEXT_ID.to_string()),
            })
        }
        if user_permissions
            .iter()
            .any(|item| item.permission == PermissionType::PatientMutate)
        {
            user_permissions.push(UserPermissionRow {
                id: uuid(),
                user_id: context.user_id.clone(),
                store_id: Some(context.store_id.clone()),
                permission: PermissionType::DocumentMutate,
                context_id: Some(PATIENT_CONTEXT_ID.to_string()),
            })
        }

        let required_permissions = match self.resource_permissions.get(&resource_request.resource) {
            Some(required_permissions) => required_permissions,
            None => {
                //The requested resource doesn't have a permission mapping assigned (server error)
                return Err(AuthError::InternalError(format!(
                    "Unable to identify required permissions for resource {:?}",
                    &resource_request.resource
                )));
            }
        };

        let mut dynamic_permissions = Vec::new();
        match validate_resource_permissions(
            &user_id,
            &user_permissions,
            resource_request,
            required_permissions,
            &mut dynamic_permissions,
        ) {
            Ok(_) => {}
            Err(msg) => {
                if auth_data.debug_no_access_control {
                    return Ok(ValidatedUser {
                        user_id,
                        capabilities: Vec::new(),
                    });
                }

                // This is only possible with override_user_id, used for plugins, i.e. for processors
                // we would use plugin user, overriding permissions.
                // TODO permissions to be configured for individual plugins, see carry over issue
                if user_id == PLUGIN_USER_ID {
                    return Ok(ValidatedUser {
                        user_id,
                        capabilities: Vec::new(),
                    });
                }

                return Err(AuthError::Denied(AuthDeniedKind::InsufficientPermission {
                    msg,
                    required_permissions: required_permissions.clone(),
                }));
            }
        };

        Ok(ValidatedUser {
            user_id,
            capabilities: dynamic_permissions,
        })
    }
}

impl From<RepositoryError> for AuthError {
    fn from(error: RepositoryError) -> Self {
        AuthError::InternalError(format!("{error:#?}"))
    }
}

#[cfg(test)]
mod validate_resource_permissions_test {
    use repository::{PermissionType, UserPermissionRow};

    use super::{PermissionDSL, Resource, ResourceAccessRequest, validate_resource_permissions};

    #[actix_rt::test]
    async fn test_validate_resource_permissions() {
        let user_id = "test_user_id";
        let store_id = "test_store_id";

        let user_permissions: Vec<UserPermissionRow> = vec![];
        let resource_request = ResourceAccessRequest {
            resource: Resource::MutateLocation,
            store_id: Some(store_id.to_string()),
            require_central_standalone: false,
        };
        let required_permissions = PermissionDSL::HasPermission(PermissionType::ServerAdmin);

        //Ensure validation fails if user has no permissions
        let validation_result = validate_resource_permissions(
            user_id,
            &user_permissions,
            &resource_request,
            &required_permissions,
            &mut Vec::new(),
        );
        assert!(validation_result.is_err());

        //Ensure validation succeeds if user has single required permission
        let user_permissions: Vec<UserPermissionRow> = vec![UserPermissionRow {
            id: "dummy_id".to_string(),
            user_id: user_id.to_string(),
            permission: PermissionType::ServerAdmin,
            store_id: None,
            context_id: None,
        }];
        let validation_result = validate_resource_permissions(
            user_id,
            &user_permissions,
            &resource_request,
            &required_permissions,
            &mut Vec::new(),
        );
        assert!(validation_result.is_ok());

        //Test DSL user has 1 out of any 1 permission - any(1 perm)
        let required_permissions = PermissionDSL::Any(vec![PermissionDSL::HasPermission(
            PermissionType::ServerAdmin,
        )]);
        let validation_result = validate_resource_permissions(
            user_id,
            &user_permissions,
            &resource_request,
            &required_permissions,
            &mut Vec::new(),
        );
        assert!(validation_result.is_ok());

        //Test DSL user has 1 out of any 2 permissions - any(2 perm)
        let required_permissions = PermissionDSL::Any(vec![
            PermissionDSL::HasPermission(PermissionType::ServerAdmin),
            PermissionDSL::HasPermission(PermissionType::StocktakeMutate),
        ]);
        let validation_result = validate_resource_permissions(
            user_id,
            &user_permissions,
            &resource_request,
            &required_permissions,
            &mut Vec::new(),
        );
        assert!(validation_result.is_ok());

        //Test DSL user has 0 out of any 1 permission - any(1 perm)
        let required_permissions = PermissionDSL::Any(vec![PermissionDSL::HasPermission(
            PermissionType::StocktakeMutate,
        )]);
        let validation_result = validate_resource_permissions(
            user_id,
            &user_permissions,
            &resource_request,
            &required_permissions,
            &mut Vec::new(),
        );
        assert!(validation_result.is_err());

        //Test DSL user has 1 out of 2 required permission - And(2 perm)
        let user_permissions: Vec<UserPermissionRow> = vec![UserPermissionRow {
            id: "dummy_id2".to_string(),
            user_id: user_id.to_string(),
            permission: PermissionType::StocktakeMutate,
            store_id: Some(store_id.to_string()),
            context_id: None,
        }];
        let required_permissions = PermissionDSL::And(vec![
            PermissionDSL::HasPermission(PermissionType::ServerAdmin),
            PermissionDSL::HasPermission(PermissionType::StocktakeMutate),
        ]);
        let validation_result = validate_resource_permissions(
            user_id,
            &user_permissions,
            &resource_request,
            &required_permissions,
            &mut Vec::new(),
        );
        assert!(validation_result.is_err());

        //Test DSL user has 2 out of 2 required permission - And(2 perm)
        let user_permissions: Vec<UserPermissionRow> = vec![
            UserPermissionRow {
                id: "dummy_id1".to_string(),
                user_id: user_id.to_string(),
                permission: PermissionType::ServerAdmin,
                store_id: None,
                context_id: None,
            },
            UserPermissionRow {
                id: "dummy_id2".to_string(),
                user_id: user_id.to_string(),
                permission: PermissionType::StocktakeMutate,
                store_id: Some(store_id.to_string()),
                context_id: None,
            },
        ];
        let required_permissions = PermissionDSL::And(vec![
            PermissionDSL::HasPermission(PermissionType::ServerAdmin),
            PermissionDSL::HasPermission(PermissionType::StocktakeMutate),
        ]);
        let validation_result = validate_resource_permissions(
            user_id,
            &user_permissions,
            &resource_request,
            &required_permissions,
            &mut Vec::new(),
        );
        assert!(validation_result.is_ok());

        //Test DSL user has Any(1,And(1,2))
        let required_permissions = PermissionDSL::Any(vec![
            PermissionDSL::HasPermission(PermissionType::ServerAdmin),
            PermissionDSL::And(vec![
                PermissionDSL::HasPermission(PermissionType::StocktakeMutate),
                PermissionDSL::HasStoreAccess,
            ]),
        ]);
        let user_permissions: Vec<UserPermissionRow> = vec![
            UserPermissionRow {
                id: "dummy_id2".to_string(),
                user_id: user_id.to_string(),
                permission: PermissionType::StocktakeMutate,
                store_id: Some(store_id.to_string()),
                context_id: None,
            },
            UserPermissionRow {
                id: "dummy_id2".to_string(),
                user_id: user_id.to_string(),
                permission: PermissionType::StoreAccess,
                store_id: Some(store_id.to_string()),
                context_id: None,
            },
        ];
        let validation_result = validate_resource_permissions(
            user_id,
            &user_permissions,
            &resource_request,
            &required_permissions,
            &mut Vec::new(),
        );
        assert!(validation_result.is_ok());

        let required_permissions = PermissionDSL::Any(vec![
            PermissionDSL::HasPermission(PermissionType::ServerAdmin),
            PermissionDSL::And(vec![
                PermissionDSL::HasPermission(PermissionType::StocktakeMutate),
                PermissionDSL::HasStoreAccess,
            ]),
        ]);
        let user_permissions: Vec<UserPermissionRow> = vec![UserPermissionRow {
            id: "dummy_id2".to_string(),
            user_id: user_id.to_string(),
            permission: PermissionType::ServerAdmin,
            store_id: None,
            context_id: None,
        }];
        let validation_result = validate_resource_permissions(
            user_id,
            &user_permissions,
            &resource_request,
            &required_permissions,
            &mut Vec::new(),
        );
        assert!(validation_result.is_ok());

        //Test DSL user has And(1,Any(1,2))
        let required_permissions = PermissionDSL::And(vec![
            PermissionDSL::HasStoreAccess,
            PermissionDSL::Any(vec![
                PermissionDSL::HasPermission(PermissionType::ServerAdmin),
                PermissionDSL::HasPermission(PermissionType::StocktakeMutate),
            ]),
        ]);
        let user_permissions: Vec<UserPermissionRow> = vec![
            UserPermissionRow {
                id: "dummy_id2".to_string(),
                user_id: user_id.to_string(),
                permission: PermissionType::StocktakeMutate,
                store_id: Some(store_id.to_string()),
                context_id: None,
            },
            UserPermissionRow {
                id: "dummy_id2".to_string(),
                user_id: user_id.to_string(),
                permission: PermissionType::StoreAccess,
                store_id: Some(store_id.to_string()),
                context_id: None,
            },
        ];
        let validation_result = validate_resource_permissions(
            user_id,
            &user_permissions,
            &resource_request,
            &required_permissions,
            &mut Vec::new(),
        );
        assert!(validation_result.is_ok());

        let user_permissions: Vec<UserPermissionRow> = vec![
            UserPermissionRow {
                id: "dummy_id2".to_string(),
                user_id: user_id.to_string(),
                permission: PermissionType::ServerAdmin,
                store_id: None,
                context_id: None,
            },
            UserPermissionRow {
                id: "dummy_id2".to_string(),
                user_id: user_id.to_string(),
                permission: PermissionType::StoreAccess,
                store_id: Some(store_id.to_string()),
                context_id: None,
            },
        ];
        let validation_result = validate_resource_permissions(
            user_id,
            &user_permissions,
            &resource_request,
            &required_permissions,
            &mut Vec::new(),
        );
        assert!(validation_result.is_ok());
    }
}

#[cfg(test)]
mod allocate_patient_number_test {
    use repository::{PermissionType, UserPermissionRow};

    use super::{Resource, ResourceAccessRequest, all_permissions, validate_resource_permissions};

    fn permission(permission: PermissionType) -> UserPermissionRow {
        UserPermissionRow {
            id: format!("{permission:?}"),
            user_id: "test_user_id".to_string(),
            store_id: Some("test_store_id".to_string()),
            permission,
            context_id: None,
        }
    }

    /// The patient-code counter must cost PatientMutate and nothing else
    /// (#268). It used to be gated on Resource::MutateProgram, whose
    /// DocumentMutate is granted only by a program context from central — so
    /// on a datafile without programs configured, no combination of store
    /// permissions could reach it and the Generate button never appeared.
    #[actix_rt::test]
    async fn allocate_patient_number_needs_only_patient_mutate() {
        let user_id = "test_user_id";
        let resource_request = ResourceAccessRequest {
            resource: Resource::AllocatePatientNumber,
            store_id: Some("test_store_id".to_string()),
            require_central_standalone: false,
        };
        let required_permissions = all_permissions()
            .get(&Resource::AllocatePatientNumber)
            .expect("AllocatePatientNumber must be mapped")
            .clone();

        let validate = |user_permissions: &[UserPermissionRow]| {
            validate_resource_permissions(
                user_id,
                user_permissions,
                &resource_request,
                &required_permissions,
                &mut Vec::new(),
            )
        };

        // Store access plus patient-mutate is enough — no document/program
        // permission of any kind.
        assert!(
            validate(&[
                permission(PermissionType::StoreAccess),
                permission(PermissionType::PatientMutate),
            ])
            .is_ok()
        );

        // ... and patient-mutate is genuinely required: the document-mutate
        // that used to gate this does not stand in for it.
        assert!(
            validate(&[
                permission(PermissionType::StoreAccess),
                permission(PermissionType::DocumentMutate),
            ])
            .is_err()
        );

        // Store access is still required, as for every other store resource.
        assert!(validate(&[permission(PermissionType::PatientMutate)]).is_err());
    }
}

#[cfg(test)]
mod permission_validation_test {
    use std::sync::{Arc, RwLock};

    use super::*;
    use crate::{service_provider::ServiceProvider, session_store::SessionStore};
    use repository::{
        NameRow, StoreRow, UserAccountRow, UserPermissionRowRepository,
        mock::{MockData, MockDataInserts, mock_user_account_a},
        test_db::{setup_all, setup_all_with_data},
    };

    /// #3385: the request log names the user whose session a request used, and no one for a
    /// request without a valid session
    #[actix_rt::test]
    async fn the_request_log_names_the_signed_in_user() {
        use crate::request_log::{self, RequestLogFields};

        let auth_data = AuthData {
            session_store: Arc::new(RwLock::new(SessionStore::new())),
            cookie_suffix: "test".to_string(),
            no_ssl: true,
            debug_no_access_control: false,
        };
        let token = auth_data.session_store.write().unwrap().create("user_a");

        let logged_user = |token: Option<String>| {
            let auth_data = &auth_data;
            async move {
                let fields = RequestLogFields::default();
                request_log::scope(fields.clone(), async {
                    let _ = validate_auth(auth_data, &token);
                })
                .await;
                fields.caller().user_id
            }
        };

        assert_eq!(logged_user(Some(token)).await, Some("user_a".to_string()));
        assert_eq!(logged_user(Some("expired".to_string())).await, None);
        assert_eq!(logged_user(None).await, None);
    }

    #[actix_rt::test]
    async fn test_basic_permission_validation() {
        let auth_data = AuthData {
            session_store: Arc::new(RwLock::new(SessionStore::new())),
            cookie_suffix: "test".to_string(),
            no_ssl: true,
            debug_no_access_control: false,
        };
        let user_id = "test_user_id";
        let token = auth_data.session_store.write().unwrap().create(user_id);

        let (_, _, connection_manager, _) = setup_all(
            "basic_permission_validation",
            MockDataInserts::none().names().stores().user_accounts(),
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager.clone());
        let context = service_provider
            .context("".to_string(), user_id.to_string())
            .unwrap();
        let permission_repo = UserPermissionRowRepository::new(&context.connection);

        let mut service = AuthService::new();
        service.resource_permissions.clear();

        // validate user doesn't has access without resource -> permissions mapping
        assert!(
            service
                .validate(
                    &context,
                    &auth_data,
                    &Some(token.to_owned()),
                    &None,
                    &ResourceAccessRequest {
                        resource: Resource::QueryStocktake,
                        store_id: None,
                        require_central_standalone: false,
                    }
                )
                .is_err()
        );

        service.resource_permissions.insert(
            Resource::QueryStocktake,
            PermissionDSL::And(vec![
                PermissionDSL::HasStoreAccess,
                PermissionDSL::HasPermission(PermissionType::StocktakeQuery),
            ]),
        );

        // validate user doesn't has access
        assert!(
            service
                .validate(
                    &context,
                    &auth_data,
                    &Some(token.to_owned()),
                    &None,
                    &ResourceAccessRequest {
                        resource: Resource::QueryStocktake,
                        store_id: None,
                        require_central_standalone: false,
                    }
                )
                .is_err()
        );

        // validate user can't log in with wrong permission
        permission_repo
            .upsert_one(&UserPermissionRow {
                id: "permission1".to_string(),
                user_id: mock_user_account_a().id,
                store_id: Some("store_a".to_string()),
                permission: PermissionType::InboundShipmentMutate,
                context_id: None,
            })
            .unwrap();
        assert!(
            service
                .validate(
                    &context,
                    &auth_data,
                    &Some(token.to_owned()),
                    &None,
                    &ResourceAccessRequest {
                        resource: Resource::QueryStocktake,
                        store_id: Some("store_a".to_string()),
                        require_central_standalone: false,
                    }
                )
                .is_err()
        );

        // validate user can't log in with right permission but wrong store
        permission_repo
            .upsert_one(&UserPermissionRow {
                id: "permission1".to_string(),
                user_id: mock_user_account_a().id,
                store_id: Some("store_a".to_string()),
                permission: PermissionType::StocktakeQuery,
                context_id: None,
            })
            .unwrap();
        assert!(
            service
                .validate(
                    &context,
                    &auth_data,
                    &Some(token.to_owned()),
                    &None,
                    &ResourceAccessRequest {
                        resource: Resource::QueryStocktake,
                        store_id: Some("store_b".to_string()),
                        require_central_standalone: false,
                    }
                )
                .is_err()
        );

        // validate user can log in with right permission and right store
        assert!(
            service
                .validate(
                    &context,
                    &auth_data,
                    &Some(token.to_owned()),
                    &None,
                    &ResourceAccessRequest {
                        resource: Resource::QueryStocktake,
                        store_id: Some("store_a".to_string()),
                        require_central_standalone: false,
                    }
                )
                .is_err()
        );
    }

    #[actix_rt::test]
    async fn test_basic_user_store_permissions() {
        fn name() -> NameRow {
            NameRow {
                id: "name".to_string(),
                ..Default::default()
            }
        }

        fn store() -> StoreRow {
            StoreRow {
                id: "store".to_string(),
                name_id: name().id,
                code: "n/a".to_string(),
                ..Default::default()
            }
        }

        fn user() -> UserAccountRow {
            UserAccountRow {
                id: "user".to_string(),
                username: "user".to_string(),
                ..Default::default()
            }
        }

        fn user_without_permission() -> UserAccountRow {
            UserAccountRow {
                id: "user_without_permission".to_string(),
                username: "user".to_string(),
                ..Default::default()
            }
        }

        fn permissions() -> Vec<UserPermissionRow> {
            vec![
                UserPermissionRow {
                    id: "permission_requisition_mutation".to_string(),
                    user_id: user().id,
                    store_id: Some(store().id),
                    permission: PermissionType::RequisitionMutate,
                    context_id: None,
                },
                UserPermissionRow {
                    id: "permission_store_access".to_string(),
                    user_id: user().id,
                    store_id: Some(store().id),
                    permission: PermissionType::StoreAccess,
                    context_id: None,
                },
            ]
        }

        let (_, _, connection_manager, _) = setup_all_with_data(
            "test_basic_user_store_permissions",
            MockDataInserts::all(),
            MockData {
                stores: vec![store()],
                names: vec![name()],
                user_accounts: vec![user(), user_without_permission()],
                user_permissions: permissions(),
                ..Default::default()
            },
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider.basic_context().unwrap();

        let auth_data = AuthData {
            session_store: Arc::new(RwLock::new(SessionStore::new())),
            cookie_suffix: "test".to_string(),
            no_ssl: true,
            debug_no_access_control: false,
        };

        let token = auth_data.session_store.write().unwrap().create(&user().id);

        assert!(
            service_provider
                .validation_service
                .validate(
                    &context,
                    &auth_data,
                    &Some(token),
                    &None,
                    &ResourceAccessRequest {
                        resource: Resource::MutateRequisition,
                        store_id: Some(store().id),
                        require_central_standalone: false,
                    }
                )
                .is_ok()
        );

        let token = auth_data
            .session_store
            .write()
            .unwrap()
            .create(&user_without_permission().id);
        assert!(
            service_provider
                .validation_service
                .validate(
                    &context,
                    &auth_data,
                    &Some(token),
                    &None,
                    &ResourceAccessRequest {
                        resource: Resource::MutateRequisition,
                        store_id: Some(store().id),
                        require_central_standalone: false,
                    }
                )
                .is_err()
        );
    }

    #[actix_rt::test]
    async fn test_store_active_on_site() {
        const THIS_SITE_ID: i32 = 1;

        fn name() -> NameRow {
            NameRow {
                id: "name".to_string(),
                ..Default::default()
            }
        }

        fn local_store() -> StoreRow {
            StoreRow {
                id: "local_store".to_string(),
                name_id: name().id,
                code: "local".to_string(),
                site_id: THIS_SITE_ID,
                ..Default::default()
            }
        }

        fn remote_store() -> StoreRow {
            StoreRow {
                id: "remote_store".to_string(),
                name_id: name().id,
                code: "remote".to_string(),
                site_id: THIS_SITE_ID + 1,
                ..Default::default()
            }
        }

        fn user() -> UserAccountRow {
            UserAccountRow {
                id: "user".to_string(),
                username: "user".to_string(),
                ..Default::default()
            }
        }

        fn permissions() -> Vec<UserPermissionRow> {
            let permission_types = [
                PermissionType::StoreAccess,
                PermissionType::RequisitionQuery,
                PermissionType::RequisitionMutate,
                PermissionType::LocationMutate,
            ];
            vec![local_store(), remote_store()]
                .into_iter()
                .flat_map(|store| {
                    permission_types
                        .iter()
                        .map(move |permission| UserPermissionRow {
                            id: format!("{}_{permission:?}", store.id),
                            user_id: user().id,
                            store_id: Some(store.id.clone()),
                            permission: permission.clone(),
                            context_id: None,
                        })
                })
                .collect()
        }

        let (_, connection, connection_manager, _) = setup_all_with_data(
            "test_store_active_on_site",
            MockDataInserts::none(),
            MockData {
                stores: vec![local_store(), remote_store()],
                names: vec![name()],
                user_accounts: vec![user()],
                user_permissions: permissions(),
                ..Default::default()
            },
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider.basic_context().unwrap();
        let mut auth_data = AuthData {
            session_store: Arc::new(RwLock::new(SessionStore::new())),
            cookie_suffix: "test".to_string(),
            no_ssl: true,
            debug_no_access_control: false,
        };
        let token = auth_data.session_store.write().unwrap().create(&user().id);

        let validate = |auth_data: &AuthData, resource: Resource, store: StoreRow| {
            service_provider.validation_service.validate(
                &context,
                auth_data,
                &Some(token.clone()),
                &None,
                &ResourceAccessRequest {
                    resource,
                    store_id: Some(store.id),
                    require_central_standalone: false,
                },
            )
        };

        // Site id not set yet (not initialised): every store is local
        assert!(validate(&auth_data, Resource::MutateRequisition, remote_store()).is_ok());

        KeyValueStoreRepository::new(&connection)
            .set_i32(KeyType::SettingsSyncSiteId, Some(THIS_SITE_ID))
            .unwrap();

        // Store owned data can only be written on the site hosting the store
        assert!(validate(&auth_data, Resource::MutateRequisition, local_store()).is_ok());
        assert!(matches!(
            validate(&auth_data, Resource::MutateRequisition, remote_store()),
            Err(AuthError::Denied(AuthDeniedKind::StoreNotActiveOnSite { store_id }))
                if store_id == remote_store().id
        ));

        // Patient records and unsynced number counters are owned by the store's site too
        for resource in [
            Resource::MutateEncounter,
            Resource::MutateContactTrace,
            Resource::AllocatePatientNumber,
            Resource::AllocateProgramNumber,
        ] {
            assert!(
                matches!(
                    validate(&auth_data, resource.clone(), remote_store()),
                    Err(AuthError::Denied(
                        AuthDeniedKind::StoreNotActiveOnSite { .. }
                    ))
                ),
                "{:?}",
                resource
            );
        }

        // Reads and centrally editable data still work for remote stores
        assert!(validate(&auth_data, Resource::QueryRequisition, remote_store()).is_ok());
        assert!(validate(&auth_data, Resource::MutateLocation, remote_store()).is_ok());

        // Not bypassed by debug_no_access_control
        auth_data.debug_no_access_control = true;
        assert!(matches!(
            validate(&auth_data, Resource::MutateRequisition, remote_store()),
            Err(AuthError::Denied(
                AuthDeniedKind::StoreNotActiveOnSite { .. }
            ))
        ));

        // A missing store id is rejected rather than skipping the check
        let missing_store_id = service_provider.validation_service.validate(
            &context,
            &auth_data,
            &Some(token.clone()),
            &None,
            &ResourceAccessRequest {
                resource: Resource::MutateRequisition,
                store_id: None,
                require_central_standalone: false,
            },
        );
        assert!(matches!(missing_store_id, Err(AuthError::InternalError(_))));
    }
}

/// `insertFormSchema` writes, by id, the schemas every site draws its program
/// forms from, so writing one needs server admin (remaining work item 10).
#[cfg(test)]
mod mutate_json_schema_test {
    use repository::{PermissionType, UserPermissionRow};

    use super::{Resource, ResourceAccessRequest, all_permissions, validate_resource_permissions};

    #[test]
    fn insert_form_schema_needs_a_permission() {
        let required_permissions = all_permissions()
            .get(&Resource::MutateJsonSchema)
            .expect("MutateJsonSchema must be mapped")
            .clone();

        // A signed-in user holding no permission at all.
        let result = validate_resource_permissions(
            "test_user_id",
            &[],
            &ResourceAccessRequest {
                resource: Resource::MutateJsonSchema,
                store_id: None,
                require_central_standalone: false,
            },
            &required_permissions,
            &mut Vec::new(),
        );

        assert!(
            result.is_err(),
            "a user with no permission may write form schemas ({required_permissions:?})"
        );

        // A server admin may.
        let result = validate_resource_permissions(
            "test_user_id",
            &[UserPermissionRow {
                id: "server_admin".to_string(),
                user_id: "test_user_id".to_string(),
                permission: PermissionType::ServerAdmin,
                store_id: None,
                context_id: None,
            }],
            &ResourceAccessRequest {
                resource: Resource::MutateJsonSchema,
                store_id: None,
                require_central_standalone: false,
            },
            &required_permissions,
            &mut Vec::new(),
        );
        assert!(result.is_ok(), "{result:?}");
    }
}

#[cfg(test)]
mod import_export_central_data_test {
    use repository::{PermissionType, UserPermissionRow};

    use super::{Resource, ResourceAccessRequest, all_permissions, validate_resource_permissions};

    // covers: OMS-REG-CDIO-01.32

    #[test]
    fn import_and_export_need_the_central_data_edit_permission() {
        let required_permissions = all_permissions()
            .get(&Resource::ImportExportCentralData)
            .expect("ImportExportCentralData must be mapped")
            .clone();
        let validate = |permission: PermissionType| {
            validate_resource_permissions(
                "test_user_id",
                &[UserPermissionRow {
                    id: "permission".to_string(),
                    user_id: "test_user_id".to_string(),
                    permission,
                    store_id: None,
                    context_id: None,
                }],
                &ResourceAccessRequest {
                    resource: Resource::ImportExportCentralData,
                    store_id: None,
                    require_central_standalone: true,
                },
                &required_permissions,
                &mut Vec::new(),
            )
        };

        // Server admin alone only shows the menu entry.
        assert!(validate(PermissionType::ServerAdmin).is_err());
        assert!(validate(PermissionType::EditCentralData).is_ok());
    }
}

#[cfg(test)]
mod common_medicines_permission_test {
    use repository::{PermissionType, UserPermissionRow};

    use super::{Resource, ResourceAccessRequest, all_permissions, validate_resource_permissions};

    fn permission(permission: PermissionType) -> UserPermissionRow {
        UserPermissionRow {
            id: format!("{permission:?}"),
            user_id: "test_user_id".to_string(),
            permission,
            store_id: Some("store_a".to_string()),
            context_id: None,
        }
    }

    fn validate(resource: Resource, permissions: Vec<PermissionType>) -> Result<(), String> {
        let required = all_permissions()
            .get(&resource)
            .expect("resource must be mapped")
            .clone();
        validate_resource_permissions(
            "test_user_id",
            &permissions.into_iter().map(permission).collect::<Vec<_>>(),
            &ResourceAccessRequest {
                resource,
                store_id: Some("store_a".to_string()),
                require_central_standalone: false,
            },
            &required,
            &mut Vec::new(),
        )
    }

    // OMS-REG-DIS-12.237, .238: whoever can change dispensing records at the
    // store saves its common medicines, and only at the store's own site;
    // anyone with access to the store reads them
    #[test]
    fn common_medicines_permissions() {
        use PermissionType::*;

        assert!(
            validate(
                Resource::MutateCommonMedicines,
                vec![StoreAccess, PrescriptionMutate]
            )
            .is_ok()
        );
        assert!(validate(Resource::MutateCommonMedicines, vec![StoreAccess]).is_err());
        assert!(
            validate(
                Resource::MutateCommonMedicines,
                vec![StoreAccess, EditCentralData]
            )
            .is_err()
        );
        assert!(Resource::MutateCommonMedicines.requires_store_active_on_site());

        assert!(validate(Resource::QueryCommonMedicines, vec![StoreAccess]).is_ok());
        assert!(!Resource::QueryCommonMedicines.requires_store_active_on_site());
    }
}

/// Adding equipment (`insertAsset`) needs "Add / edit assets", or the scan-create permission
/// in its place, with store access or central data edit. Store access alone, or with only
/// "Change asset status" or "Edit central data", is refused (#2522).
#[cfg(test)]
mod add_asset_permission_test {
    use repository::{PermissionType, UserPermissionRow};

    use super::{Resource, ResourceAccessRequest, all_permissions, validate_resource_permissions};

    fn validate(permissions: &[PermissionType]) -> Result<(), String> {
        let required = all_permissions()
            .get(&Resource::AddAsset)
            .expect("AddAsset must be mapped")
            .clone();
        let rows: Vec<UserPermissionRow> = permissions
            .iter()
            .map(|permission| UserPermissionRow {
                id: format!("{permission:?}"),
                user_id: "test_user_id".to_string(),
                permission: permission.clone(),
                store_id: Some("store_a".to_string()),
                context_id: None,
            })
            .collect();
        validate_resource_permissions(
            "test_user_id",
            &rows,
            &ResourceAccessRequest {
                resource: Resource::AddAsset,
                store_id: Some("store_a".to_string()),
                require_central_standalone: false,
            },
            &required,
            &mut Vec::new(),
        )
    }

    #[test]
    fn adding_equipment_needs_a_permission_to_add_it() {
        use PermissionType::*;

        for allowed in [
            vec![StoreAccess, AssetMutate],
            vec![StoreAccess, AssetMutateViaDataMatrix],
            vec![EditCentralData, AssetMutate],
        ] {
            assert!(validate(&allowed).is_ok(), "{allowed:?} was refused");
        }

        for refused in [
            vec![StoreAccess],
            vec![StoreAccess, AssetStatusMutate],
            vec![StoreAccess, EditCentralData],
            vec![AssetMutate],
        ] {
            assert!(validate(&refused).is_err(), "{refused:?} was allowed");
        }
    }
}
