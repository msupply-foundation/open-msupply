//! Every record id the GraphQL API takes, and whether a user working in store A can reach
//! store B's record with it.
//!
//! [`CLASSIFICATION`] gives every id argument of every query and mutation, and every id field
//! of their inputs, one of four classes. [`every_id_argument_is_classified`] reads them from
//! the real schema, so a new endpoint with an id nobody classified fails the test.
//!
//! - `StoreOwned(kind)`: the id names a record that belongs to a store. Called as a store A
//!   user with store B's record, the call must be refused or return nothing.
//! - `Shared`: names, items, master lists, programs, central data and the like.
//! - `NewRecordId`: an id the caller chooses for a record it's creating.
//! - `Exempt(reason)`: a deliberate cross-store id, with the reason.
//!
//! [`store_owned_ids_refuse_another_store`] executes the `StoreOwned` ids in [`EXECUTED`]
//! against store B's mock records, and those of tenders, which only a central server holds, in
//! [`EXECUTED_ON_CENTRAL`] on a central server. Every other `StoreOwned` id is listed in
//! [`NOT_YET_EXECUTED`], which may only shrink: move an id from there into [`EXECUTED`] once
//! its endpoint checks the store, and lower [`NOT_YET_EXECUTED_MAX`] to match.
//!
//! Each executed case pins the refusal it expects, so a call refused for an unrelated reason
//! (a missing field, a wrong status) fails. A record kind with a store-scoped lookup refuses
//! another store's record as not found, with the same error as an unknown id.
//!
//! What counts as an id: an argument or input field named `id`, `ids`, `…Id` or `…Ids` (a
//! string, `ID` or integer, or a `NullableStringUpdate`); a `location: NullableStringUpdate`
//! (a location's id); and a batch input's string list named `delete…` or `allocated…`. The
//! `storeId` argument of an operation (a field of `Queries`, `Mutations` or a `…Queries` /
//! `…Mutations` group) is the store the request is made in, which the permission check
//! covers, so it isn't listed. A `storeId` anywhere else is.
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet, VecDeque};

use async_graphql::parser::{
    parse_schema,
    types::{BaseType, Type, TypeKind, TypeSystemDefinition},
};
use graphql::{Mutations, Queries, operational_schema_sdl};
use graphql_core::test_helpers::{
    TestGraphqlSettings, run_test_gql_query, setup_graphql_test_with_data,
};
use repository::{
    InvoiceLineRowRepository, PermissionType, StockRelocationLineRowRepository,
    StockRelocationRowRepository, StorageConnection, TenderDocumentRowRepository,
    TenderDocumentVersionRowRepository, TenderLineRowRepository, TenderQuoteRowRepository,
    TenderRowRepository, TenderSupplierRowRepository, UserAccountRow, UserAccountRowRepository,
    UserPermissionRow, UserPermissionRowRepository,
    mock::{
        MockDataInserts, mock_asset_b, mock_cross_store_data, mock_inbound_shipment_c, mock_item_a,
        mock_item_b_stock_line_a, mock_location_1, mock_location_in_another_store,
        mock_outbound_shipment_a_invoice_lines, mock_outbound_shipment_e, mock_prescription_a,
        mock_prescription_a_invoice_line_a, mock_purchase_order_d, mock_sensor_1,
        mock_sensor_in_another_store, mock_stock_line_a, mock_store_a,
        mock_store_a_outbound_shipment_line, mock_store_a_stock_relocation, mock_store_a_tender,
        mock_store_a_tender_in_evaluation, mock_store_b, mock_store_b_asset,
        mock_store_b_prescription, mock_store_b_prescription_service_line,
        mock_store_b_purchase_order_line, mock_store_b_response_requisition,
        mock_store_b_stock_relocation, mock_store_b_stock_relocation_line, mock_store_b_tender,
        mock_store_b_tender_document, mock_store_b_tender_document_version,
        mock_store_b_tender_line, mock_store_b_tender_quote, mock_store_b_tender_quote_document,
        mock_store_b_tender_quote_document_version, mock_store_b_tender_supplier,
        mock_store_b_vvm_status_log, mock_supplier_return_a, mock_temperature_breach_2,
        mock_vvm_status_a,
    },
    vvm_status::vvm_status_log_row::VVMStatusLogRowRepository,
};
use serde_json::Value;
use service::sync::test_util_set_is_central_server;

/// The record kinds a `StoreOwned` id names.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Kind {
    Asset,
    IndicatorValue,
    Invoice,
    InvoiceLine,
    Location,
    PluginData,
    PrescriptionRequest,
    PrescriptionRequestLine,
    PurchaseOrder,
    PurchaseOrderLine,
    /// A record of one of several kinds, e.g. the record a report prints
    Record,
    Requisition,
    RequisitionLine,
    RnRForm,
    RnRFormLine,
    Sensor,
    StockLine,
    StockRelocation,
    StockRelocationLine,
    Stocktake,
    StocktakeLine,
    /// A store other than the one the request is made in
    Store,
    TemperatureBreach,
    Tender,
    TenderDocumentVersion,
    TenderLine,
    TenderQuote,
    TenderSupplier,
    VvmStatusLog,
}
use Kind as K;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Class {
    StoreOwned(Kind),
    Shared,
    NewRecordId,
    Exempt(&'static str),
}
use Class::*;

const PATIENTS: &str = "patients: which store may change a patient is a product question (#2569)";
const CENTRAL_DATA: &str =
    "central data pages set a store's preferences and estimates (saving needs EditCentralData)";
const SYNC_MESSAGES: &str =
    "sync messages are sent to other stores, and listed to server admins for every store";
const SITE_ADMIN: &str = "central's site admin assigns any store to a site";
const OWN_PERMISSIONS: &str = "the signed-in user's own permissions in a store";
const NAME_IN_STORE: &str = "reads a shared name or program order type as a given store sees it";
const EXCLUDED_FROM_COUNT: &str = "only leaves an order out of a count of the store's own orders";
const PLUGIN_REFERENCE: &str = "a plugin's own reference, to whatever record the plugin chooses";
const CENTRAL_RECORDS: &str = "central record pages edit any store's central records, on a central \
     server that owns its central data (needs EditCentralData or ServerAdmin in one of its own stores)";
const ITEM_STORE_LOCATION: &str = "the default location of an item in the store its input names: the save checks it is that store's";

/// Every id argument, grouped by operation (`Type.field`), one line per argument path.
#[rustfmt::skip]
const CLASSIFICATION: &[(&str, &[(&str, Class)])] = &[
    ("Queries.contacts", &[
        ("nameId", Shared),
    ]),
    ("Queries.invoice", &[
        ("id", StoreOwned(K::Invoice)),
    ]),
    ("Queries.draftStockOutLines", &[
        ("itemId", Shared),
        ("invoiceId", StoreOwned(K::Invoice)),
    ]),
    ("Queries.stocktake", &[
        ("id", StoreOwned(K::Stocktake)),
    ]),
    ("Queries.stocktakeLines", &[
        ("stocktakeId", StoreOwned(K::Stocktake)),
    ]),
    ("Queries.itemPrice", &[
        ("input.itemId", Shared),
        ("input.nameId", Shared),
    ]),
    ("Queries.store", &[
        ("id", Shared),
    ]),
    ("Queries.masterListLines", &[
        ("masterListId", Shared),
    ]),
    ("Queries.items", &[
        ("filter.categoryId", Shared),
        ("filter.notInRecord.id", StoreOwned(K::Record)),
    ]),
    ("Queries.requisitionLineChart", &[
        ("requestRequisitionLineId", StoreOwned(K::RequisitionLine)),
    ]),
    ("Queries.requisitionLineForecastPreview", &[
        ("input.requisitionId", StoreOwned(K::Requisition)),
        ("input.itemId", Shared),
        ("input.campaignId", Shared),
    ]),
    ("Queries.responseRequisitionStats", &[
        ("requisitionLineId", StoreOwned(K::RequisitionLine)),
    ]),
    ("Queries.itemBarcodes", &[
        ("itemId", Shared),
    ]),
    ("Queries.itemBarcodeProposals", &[
        ("itemId", Shared),
    ]),
    ("Queries.generateSupplierReturnLines", &[
        ("input.stockLineIds", StoreOwned(K::StockLine)),
        ("input.itemId", Shared),
        ("input.returnId", StoreOwned(K::Invoice)),
    ]),
    ("Queries.generateCustomerReturnLines", &[
        ("input.outboundShipmentLineIds", StoreOwned(K::InvoiceLine)),
        ("input.existingLinesInput.itemId", Shared),
        ("input.existingLinesInput.returnId", StoreOwned(K::Invoice)),
    ]),
    ("Queries.insurancePolicies", &[
        ("nameId", Exempt(PATIENTS)),
    ]),
    ("Queries.insurancePolicy", &[
        ("id", Exempt(PATIENTS)),
    ]),
    ("Queries.requisition", &[
        ("id", StoreOwned(K::Requisition)),
    ]),
    ("Queries.programRequisitionSettingsByCustomer", &[
        ("customerNameId", Shared),
    ]),
    ("Queries.hasCustomerProgramRequisitionSettings", &[
        ("customerNameIds", Shared),
    ]),
    ("Queries.report", &[
        ("id", Shared),
    ]),
    ("Queries.generateReport", &[
        ("reportId", Shared),
        ("dataId", StoreOwned(K::Record)),
    ]),
    ("Queries.generateReportDefinition", &[
        ("dataId", StoreOwned(K::Record)),
    ]),
    ("Queries.historicalStockLines", &[
        ("itemId", Shared),
    ]),
    ("Queries.prescriptionRequest", &[
        ("id", StoreOwned(K::PrescriptionRequest)),
    ]),
    ("Queries.stockRelocation", &[
        ("id", StoreOwned(K::StockRelocation)),
    ]),
    ("Queries.stockRelocationDraftLines", &[
        ("input.fromLocationId", StoreOwned(K::Location)),
        ("input.itemId", Shared),
        ("input.stockRelocationLineId", StoreOwned(K::StockRelocationLine)),
    ]),
    ("Queries.repack", &[
        ("invoiceId", StoreOwned(K::Invoice)),
    ]),
    ("Queries.repacksByStockLine", &[
        ("stockLineId", StoreOwned(K::StockLine)),
    ]),
    ("Queries.patient", &[
        ("patientId", Exempt(PATIENTS)),
    ]),
    ("Queries.periods", &[
        ("programId", Shared),
    ]),
    ("Queries.rAndRForm", &[
        ("rnrFormId", StoreOwned(K::RnRForm)),
    ]),
    ("Queries.schedulesWithPeriodsByProgram", &[
        ("programId", Shared),
    ]),
    ("Queries.vaccination", &[
        ("id", Exempt(PATIENTS)),
    ]),
    ("Queries.vaccinationCard", &[
        ("programEnrolmentId", Exempt(PATIENTS)),
    ]),
    ("Queries.assetCatalogueItem", &[
        ("id", Shared),
    ]),
    ("Queries.assetClass", &[
        ("id", Shared),
    ]),
    ("Queries.assetCategory", &[
        ("id", Shared),
    ]),
    ("Queries.assetType", &[
        ("id", Shared),
    ]),
    ("Queries.vaccineCourse", &[
        ("id", Shared),
    ]),
    ("Queries.vaccineCourseDose", &[
        ("id", Shared),
    ]),
    ("Queries.preferenceDescriptions", &[
        ("prefContext.storeId", Exempt(CENTRAL_DATA)),
    ]),
    ("Queries.consumptionEstimates", &[
        ("forStoreId", Exempt(CENTRAL_DATA)),
    ]),
    ("Queries.getVvmStatusLogByStockLine", &[
        ("stockLineId", StoreOwned(K::StockLine)),
    ]),
    ("Queries.purchaseOrder", &[
        ("id", StoreOwned(K::PurchaseOrder)),
    ]),
    ("Queries.purchaseOrderLine", &[
        ("id", StoreOwned(K::PurchaseOrderLine)),
    ]),
    ("Queries.unitsOrderedInOtherPurchaseOrders", &[
        ("itemId", Shared),
        ("excludePurchaseOrderId", Exempt(EXCLUDED_FROM_COUNT)),
    ]),
    ("Mutations.insertOutboundShipment", &[
        ("input.id", NewRecordId),
        ("input.otherPartyId", Shared),
    ]),
    ("Mutations.updateOutboundShipment", &[
        ("input.id", StoreOwned(K::Invoice)),
        ("input.currencyId", Shared),
        ("input.shippingMethodId", Shared),
        ("input.campaignId", Shared),
    ]),
    ("Mutations.updateOutboundShipmentName", &[
        ("input.id", StoreOwned(K::Invoice)),
        ("input.otherPartyId", Shared),
    ]),
    ("Mutations.deleteOutboundShipment", &[
        ("id", StoreOwned(K::Invoice)),
    ]),
    ("Mutations.duplicateOutboundShipment", &[
        ("id", StoreOwned(K::Invoice)),
    ]),
    ("Mutations.insertInboundShipment", &[
        ("input.id", NewRecordId),
        ("input.otherPartyId", Shared),
        ("input.requisitionId", StoreOwned(K::Requisition)),
        ("input.purchaseOrderId", StoreOwned(K::PurchaseOrder)),
    ]),
    ("Mutations.insertInboundShipmentExternal", &[
        ("input.id", NewRecordId),
        ("input.otherPartyId", Shared),
        ("input.requisitionId", StoreOwned(K::Requisition)),
        ("input.purchaseOrderId", StoreOwned(K::PurchaseOrder)),
    ]),
    ("Mutations.updateInboundShipment", &[
        ("input.id", StoreOwned(K::Invoice)),
        ("input.otherPartyId", Shared),
        ("input.currencyId", Shared),
        ("input.defaultDonor.donorId", Shared),
        ("input.campaignId", Shared),
    ]),
    ("Mutations.updateInboundShipmentExternal", &[
        ("input.id", StoreOwned(K::Invoice)),
        ("input.otherPartyId", Shared),
        ("input.currencyId", Shared),
        ("input.defaultDonor.donorId", Shared),
        ("input.campaignId", Shared),
    ]),
    ("Mutations.deleteInboundShipment", &[
        ("input.id", StoreOwned(K::Invoice)),
    ]),
    ("Mutations.duplicateInboundShipment", &[
        ("id", StoreOwned(K::Invoice)),
    ]),
    ("Mutations.deleteInboundShipmentExternal", &[
        ("input.id", StoreOwned(K::Invoice)),
    ]),
    ("Mutations.addToOutboundShipmentFromMasterList", &[
        ("input.shipmentId", StoreOwned(K::Invoice)),
        ("input.masterListId", Shared),
    ]),
    ("Mutations.addToInboundShipmentFromMasterList", &[
        ("input.shipmentId", StoreOwned(K::Invoice)),
        ("input.masterListId", Shared),
    ]),
    ("Mutations.insertPrescription", &[
        ("input.id", NewRecordId),
        ("input.patientId", Exempt(PATIENTS)),
        ("input.diagnosisId", Shared),
        ("input.programId", Shared),
        ("input.clinicianId", Shared),
    ]),
    ("Mutations.updatePrescription", &[
        ("input.id", StoreOwned(K::Invoice)),
        ("input.patientId", Exempt(PATIENTS)),
        ("input.clinicianId", Shared),
        ("input.diagnosisId", Shared),
        ("input.programId", Shared),
        ("input.nameInsuranceJoinId", Exempt(PATIENTS)),
    ]),
    ("Mutations.deletePrescription", &[
        ("id", StoreOwned(K::Invoice)),
    ]),
    ("Mutations.insertSupplierReturn", &[
        ("input.id", NewRecordId),
        ("input.supplierId", Shared),
        ("input.inboundShipmentId", StoreOwned(K::Invoice)),
        ("input.supplierReturnLines.id", NewRecordId),
        ("input.supplierReturnLines.stockLineId", StoreOwned(K::StockLine)),
        ("input.supplierReturnLines.reasonId", Shared),
    ]),
    ("Mutations.updateSupplierReturn", &[
        ("input.id", StoreOwned(K::Invoice)),
    ]),
    ("Mutations.updateSupplierReturnOtherParty", &[
        ("input.id", StoreOwned(K::Invoice)),
        ("input.otherPartyId", Shared),
    ]),
    ("Mutations.updateSupplierReturnLines", &[
        ("input.supplierReturnId", StoreOwned(K::Invoice)),
        ("input.supplierReturnLines.id", StoreOwned(K::InvoiceLine)),
        ("input.supplierReturnLines.stockLineId", StoreOwned(K::StockLine)),
        ("input.supplierReturnLines.reasonId", Shared),
    ]),
    ("Mutations.deleteSupplierReturn", &[
        ("id", StoreOwned(K::Invoice)),
    ]),
    ("Mutations.insertCustomerReturn", &[
        ("input.id", NewRecordId),
        ("input.customerId", Shared),
        ("input.outboundShipmentId", StoreOwned(K::Invoice)),
        ("input.customerReturnLines.id", NewRecordId),
        ("input.customerReturnLines.itemId", Shared),
        ("input.customerReturnLines.reasonId", Shared),
        ("input.customerReturnLines.itemVariantId", Shared),
        ("input.customerReturnLines.vvmStatusId", Shared),
    ]),
    ("Mutations.updateCustomerReturn", &[
        ("input.id", StoreOwned(K::Invoice)),
        ("input.otherPartyId", Shared),
    ]),
    ("Mutations.updateCustomerReturnLines", &[
        ("input.customerReturnId", StoreOwned(K::Invoice)),
        ("input.customerReturnLines.id", StoreOwned(K::InvoiceLine)),
        ("input.customerReturnLines.itemId", Shared),
        ("input.customerReturnLines.reasonId", Shared),
        ("input.customerReturnLines.itemVariantId", Shared),
        ("input.customerReturnLines.vvmStatusId", Shared),
    ]),
    ("Mutations.deleteCustomerReturn", &[
        ("id", StoreOwned(K::Invoice)),
    ]),
    ("Mutations.insertOutboundShipmentLine", &[
        ("input.id", NewRecordId),
        ("input.invoiceId", StoreOwned(K::Invoice)),
        ("input.stockLineId", StoreOwned(K::StockLine)),
        ("input.vvmStatusId", Shared),
    ]),
    ("Mutations.updateOutboundShipmentLine", &[
        ("input.id", StoreOwned(K::InvoiceLine)),
        ("input.stockLineId", StoreOwned(K::StockLine)),
        ("input.vvmStatusId", Shared),
        ("input.reasonOptionId", Shared),
    ]),
    ("Mutations.deleteOutboundShipmentLine", &[
        ("input.id", StoreOwned(K::InvoiceLine)),
    ]),
    ("Mutations.insertOutboundShipmentServiceLine", &[
        ("input.id", NewRecordId),
        ("input.invoiceId", StoreOwned(K::Invoice)),
        ("input.itemId", Shared),
    ]),
    ("Mutations.updateOutboundShipmentServiceLine", &[
        ("input.id", StoreOwned(K::InvoiceLine)),
        ("input.itemId", Shared),
    ]),
    ("Mutations.deleteOutboundShipmentServiceLine", &[
        ("input.id", StoreOwned(K::InvoiceLine)),
    ]),
    ("Mutations.insertOutboundShipmentUnallocatedLine", &[
        ("input.id", NewRecordId),
        ("input.invoiceId", StoreOwned(K::Invoice)),
        ("input.itemId", Shared),
    ]),
    ("Mutations.updateOutboundShipmentUnallocatedLine", &[
        ("input.id", StoreOwned(K::InvoiceLine)),
    ]),
    ("Mutations.deleteOutboundShipmentUnallocatedLine", &[
        ("input.id", StoreOwned(K::InvoiceLine)),
    ]),
    ("Mutations.allocateOutboundShipmentUnallocatedLine", &[
        ("lineId", StoreOwned(K::InvoiceLine)),
    ]),
    ("Mutations.saveOutboundShipmentItemLines", &[
        ("input.invoiceId", StoreOwned(K::Invoice)),
        ("input.itemId", Shared),
        ("input.lines.id", StoreOwned(K::InvoiceLine)),
        ("input.lines.stockLineId", StoreOwned(K::StockLine)),
        ("input.lines.programId", Shared),
        ("input.lines.campaignId", Shared),
        ("input.lines.vvmStatusId", Shared),
        ("input.lines.reasonOptionId", Shared),
    ]),
    ("Mutations.savePrescriptionItemLines", &[
        ("input.invoiceId", StoreOwned(K::Invoice)),
        ("input.itemId", Shared),
        ("input.lines.id", StoreOwned(K::InvoiceLine)),
        ("input.lines.stockLineId", StoreOwned(K::StockLine)),
    ]),
    ("Mutations.insertInboundShipmentLine", &[
        ("input.id", NewRecordId),
        ("input.invoiceId", StoreOwned(K::Invoice)),
        ("input.itemId", Shared),
        ("input.location", StoreOwned(K::Location)),
        ("input.itemVariantId", Shared),
        ("input.vvmStatusId", Shared),
        ("input.donorId", Shared),
        ("input.manufacturerId", Shared),
        ("input.campaignId", Shared),
        ("input.programId", Shared),
        ("input.purchaseOrderLineId", StoreOwned(K::PurchaseOrderLine)),
        ("input.reasonOptionId", Shared),
    ]),
    ("Mutations.insertInboundShipmentExternalLine", &[
        ("input.id", NewRecordId),
        ("input.invoiceId", StoreOwned(K::Invoice)),
        ("input.itemId", Shared),
        ("input.location", StoreOwned(K::Location)),
        ("input.itemVariantId", Shared),
        ("input.vvmStatusId", Shared),
        ("input.donorId", Shared),
        ("input.manufacturerId", Shared),
        ("input.campaignId", Shared),
        ("input.programId", Shared),
        ("input.purchaseOrderLineId", StoreOwned(K::PurchaseOrderLine)),
        ("input.reasonOptionId", Shared),
    ]),
    ("Mutations.updateInboundShipmentLine", &[
        ("input.id", StoreOwned(K::InvoiceLine)),
        ("input.itemId", Shared),
        ("input.location", StoreOwned(K::Location)),
        ("input.itemVariantId", Shared),
        ("input.vvmStatusId", Shared),
        ("input.donorId", Shared),
        ("input.manufacturerId", Shared),
        ("input.campaignId", Shared),
        ("input.programId", Shared),
        ("input.reasonOptionId", Shared),
    ]),
    ("Mutations.updateInboundShipmentExternalLine", &[
        ("input.id", StoreOwned(K::InvoiceLine)),
        ("input.itemId", Shared),
        ("input.location", StoreOwned(K::Location)),
        ("input.itemVariantId", Shared),
        ("input.vvmStatusId", Shared),
        ("input.donorId", Shared),
        ("input.manufacturerId", Shared),
        ("input.campaignId", Shared),
        ("input.programId", Shared),
        ("input.reasonOptionId", Shared),
    ]),
    ("Mutations.deleteInboundShipmentLine", &[
        ("input.id", StoreOwned(K::InvoiceLine)),
    ]),
    ("Mutations.deleteInboundShipmentExternalLine", &[
        ("input.id", StoreOwned(K::InvoiceLine)),
    ]),
    ("Mutations.insertInboundShipmentServiceLine", &[
        ("input.id", NewRecordId),
        ("input.invoiceId", StoreOwned(K::Invoice)),
        ("input.itemId", Shared),
    ]),
    ("Mutations.insertInboundShipmentExternalServiceLine", &[
        ("input.id", NewRecordId),
        ("input.invoiceId", StoreOwned(K::Invoice)),
        ("input.itemId", Shared),
    ]),
    ("Mutations.updateInboundShipmentServiceLine", &[
        ("input.id", StoreOwned(K::InvoiceLine)),
        ("input.itemId", Shared),
    ]),
    ("Mutations.updateInboundShipmentExternalServiceLine", &[
        ("input.id", StoreOwned(K::InvoiceLine)),
        ("input.itemId", Shared),
    ]),
    ("Mutations.deleteInboundShipmentServiceLine", &[
        ("input.id", StoreOwned(K::InvoiceLine)),
    ]),
    ("Mutations.deleteInboundShipmentExternalServiceLine", &[
        ("input.id", StoreOwned(K::InvoiceLine)),
    ]),
    ("Mutations.insertPrescriptionLine", &[
        ("input.id", NewRecordId),
        ("input.invoiceId", StoreOwned(K::Invoice)),
        ("input.stockLineId", StoreOwned(K::StockLine)),
    ]),
    ("Mutations.updatePrescriptionLine", &[
        ("input.id", StoreOwned(K::InvoiceLine)),
        ("input.stockLineId", StoreOwned(K::StockLine)),
    ]),
    ("Mutations.deletePrescriptionLine", &[
        ("input.id", StoreOwned(K::InvoiceLine)),
    ]),
    ("Mutations.insertLocation", &[
        ("input.id", NewRecordId),
        ("input.locationTypeId", Shared),
    ]),
    ("Mutations.updateLocation", &[
        ("input.id", StoreOwned(K::Location)),
        ("input.locationTypeId", Shared),
    ]),
    ("Mutations.deleteLocation", &[
        ("input.id", StoreOwned(K::Location)),
    ]),
    ("Mutations.insertStocktake", &[
        ("input.id", NewRecordId),
        ("input.masterListId", Shared),
        ("input.locationId", StoreOwned(K::Location)),
        ("input.vvmStatusId", Shared),
    ]),
    ("Mutations.updateStocktake", &[
        ("input.id", StoreOwned(K::Stocktake)),
    ]),
    ("Mutations.deleteStocktake", &[
        ("input.id", StoreOwned(K::Stocktake)),
    ]),
    ("Mutations.insertStocktakeLine", &[
        ("input.id", NewRecordId),
        ("input.stocktakeId", StoreOwned(K::Stocktake)),
        ("input.stockLineId", StoreOwned(K::StockLine)),
        ("input.location", StoreOwned(K::Location)),
        ("input.itemId", Shared),
        ("input.inventoryAdjustmentReasonId", Shared),
        ("input.itemVariantId", Shared),
        ("input.donorId", Shared),
        ("input.manufacturerId", Shared),
        ("input.reasonOptionId", Shared),
        ("input.vvmStatusId", Shared),
        ("input.campaignId", Shared),
        ("input.programId", Shared),
    ]),
    ("Mutations.updateStocktakeLine", &[
        ("input.id", StoreOwned(K::StocktakeLine)),
        ("input.location", StoreOwned(K::Location)),
        ("input.inventoryAdjustmentReasonId", Shared),
        ("input.itemVariantId", Shared),
        ("input.donorId", Shared),
        ("input.manufacturerId", Shared),
        ("input.reasonOptionId", Shared),
        ("input.vvmStatusId", Shared),
        ("input.campaignId", Shared),
        ("input.programId", Shared),
    ]),
    ("Mutations.deleteStocktakeLine", &[
        ("input.id", StoreOwned(K::StocktakeLine)),
    ]),
    ("Mutations.batchInboundShipment", &[
        ("input.insertInboundShipments.id", NewRecordId),
        ("input.insertInboundShipments.otherPartyId", Shared),
        ("input.insertInboundShipments.requisitionId", StoreOwned(K::Requisition)),
        ("input.insertInboundShipments.purchaseOrderId", StoreOwned(K::PurchaseOrder)),
        ("input.insertInboundShipmentLines.id", NewRecordId),
        ("input.insertInboundShipmentLines.invoiceId", StoreOwned(K::Invoice)),
        ("input.insertInboundShipmentLines.itemId", Shared),
        ("input.insertInboundShipmentLines.location", StoreOwned(K::Location)),
        ("input.insertInboundShipmentLines.itemVariantId", Shared),
        ("input.insertInboundShipmentLines.vvmStatusId", Shared),
        ("input.insertInboundShipmentLines.donorId", Shared),
        ("input.insertInboundShipmentLines.manufacturerId", Shared),
        ("input.insertInboundShipmentLines.campaignId", Shared),
        ("input.insertInboundShipmentLines.programId", Shared),
        ("input.insertInboundShipmentLines.purchaseOrderLineId", StoreOwned(K::PurchaseOrderLine)),
        ("input.insertInboundShipmentLines.reasonOptionId", Shared),
        ("input.insertFromInternalOrderLines.invoiceId", StoreOwned(K::Invoice)),
        ("input.insertFromInternalOrderLines.requisitionLineId", StoreOwned(K::RequisitionLine)),
        ("input.updateInboundShipmentLines.id", StoreOwned(K::InvoiceLine)),
        ("input.updateInboundShipmentLines.itemId", Shared),
        ("input.updateInboundShipmentLines.location", StoreOwned(K::Location)),
        ("input.updateInboundShipmentLines.itemVariantId", Shared),
        ("input.updateInboundShipmentLines.vvmStatusId", Shared),
        ("input.updateInboundShipmentLines.donorId", Shared),
        ("input.updateInboundShipmentLines.manufacturerId", Shared),
        ("input.updateInboundShipmentLines.campaignId", Shared),
        ("input.updateInboundShipmentLines.programId", Shared),
        ("input.updateInboundShipmentLines.reasonOptionId", Shared),
        ("input.deleteInboundShipmentLines.id", StoreOwned(K::InvoiceLine)),
        ("input.insertInboundShipmentServiceLines.id", NewRecordId),
        ("input.insertInboundShipmentServiceLines.invoiceId", StoreOwned(K::Invoice)),
        ("input.insertInboundShipmentServiceLines.itemId", Shared),
        ("input.updateInboundShipmentServiceLines.id", StoreOwned(K::InvoiceLine)),
        ("input.updateInboundShipmentServiceLines.itemId", Shared),
        ("input.deleteInboundShipmentServiceLines.id", StoreOwned(K::InvoiceLine)),
        ("input.updateInboundShipments.id", StoreOwned(K::Invoice)),
        ("input.updateInboundShipments.otherPartyId", Shared),
        ("input.updateInboundShipments.currencyId", Shared),
        ("input.updateInboundShipments.defaultDonor.donorId", Shared),
        ("input.updateInboundShipments.campaignId", Shared),
        ("input.deleteInboundShipments.id", StoreOwned(K::Invoice)),
    ]),
    ("Mutations.batchInboundShipmentExternal", &[
        ("input.insertInboundShipments.id", NewRecordId),
        ("input.insertInboundShipments.otherPartyId", Shared),
        ("input.insertInboundShipments.requisitionId", StoreOwned(K::Requisition)),
        ("input.insertInboundShipments.purchaseOrderId", StoreOwned(K::PurchaseOrder)),
        ("input.insertInboundShipmentLines.id", NewRecordId),
        ("input.insertInboundShipmentLines.invoiceId", StoreOwned(K::Invoice)),
        ("input.insertInboundShipmentLines.itemId", Shared),
        ("input.insertInboundShipmentLines.location", StoreOwned(K::Location)),
        ("input.insertInboundShipmentLines.itemVariantId", Shared),
        ("input.insertInboundShipmentLines.vvmStatusId", Shared),
        ("input.insertInboundShipmentLines.donorId", Shared),
        ("input.insertInboundShipmentLines.manufacturerId", Shared),
        ("input.insertInboundShipmentLines.campaignId", Shared),
        ("input.insertInboundShipmentLines.programId", Shared),
        ("input.insertInboundShipmentLines.purchaseOrderLineId", StoreOwned(K::PurchaseOrderLine)),
        ("input.insertInboundShipmentLines.reasonOptionId", Shared),
        ("input.insertFromInternalOrderLines.invoiceId", StoreOwned(K::Invoice)),
        ("input.insertFromInternalOrderLines.requisitionLineId", StoreOwned(K::RequisitionLine)),
        ("input.updateInboundShipmentLines.id", StoreOwned(K::InvoiceLine)),
        ("input.updateInboundShipmentLines.itemId", Shared),
        ("input.updateInboundShipmentLines.location", StoreOwned(K::Location)),
        ("input.updateInboundShipmentLines.itemVariantId", Shared),
        ("input.updateInboundShipmentLines.vvmStatusId", Shared),
        ("input.updateInboundShipmentLines.donorId", Shared),
        ("input.updateInboundShipmentLines.manufacturerId", Shared),
        ("input.updateInboundShipmentLines.campaignId", Shared),
        ("input.updateInboundShipmentLines.programId", Shared),
        ("input.updateInboundShipmentLines.reasonOptionId", Shared),
        ("input.deleteInboundShipmentLines.id", StoreOwned(K::InvoiceLine)),
        ("input.insertInboundShipmentServiceLines.id", NewRecordId),
        ("input.insertInboundShipmentServiceLines.invoiceId", StoreOwned(K::Invoice)),
        ("input.insertInboundShipmentServiceLines.itemId", Shared),
        ("input.updateInboundShipmentServiceLines.id", StoreOwned(K::InvoiceLine)),
        ("input.updateInboundShipmentServiceLines.itemId", Shared),
        ("input.deleteInboundShipmentServiceLines.id", StoreOwned(K::InvoiceLine)),
        ("input.updateInboundShipments.id", StoreOwned(K::Invoice)),
        ("input.updateInboundShipments.otherPartyId", Shared),
        ("input.updateInboundShipments.currencyId", Shared),
        ("input.updateInboundShipments.defaultDonor.donorId", Shared),
        ("input.updateInboundShipments.campaignId", Shared),
        ("input.deleteInboundShipments.id", StoreOwned(K::Invoice)),
    ]),
    ("Mutations.batchOutboundShipment", &[
        ("input.insertOutboundShipments.id", NewRecordId),
        ("input.insertOutboundShipments.otherPartyId", Shared),
        ("input.insertOutboundShipmentLines.id", NewRecordId),
        ("input.insertOutboundShipmentLines.invoiceId", StoreOwned(K::Invoice)),
        ("input.insertOutboundShipmentLines.stockLineId", StoreOwned(K::StockLine)),
        ("input.insertOutboundShipmentLines.vvmStatusId", Shared),
        ("input.updateOutboundShipmentLines.id", StoreOwned(K::InvoiceLine)),
        ("input.updateOutboundShipmentLines.stockLineId", StoreOwned(K::StockLine)),
        ("input.updateOutboundShipmentLines.vvmStatusId", Shared),
        ("input.updateOutboundShipmentLines.reasonOptionId", Shared),
        ("input.deleteOutboundShipmentLines.id", StoreOwned(K::InvoiceLine)),
        ("input.insertOutboundShipmentServiceLines.id", NewRecordId),
        ("input.insertOutboundShipmentServiceLines.invoiceId", StoreOwned(K::Invoice)),
        ("input.insertOutboundShipmentServiceLines.itemId", Shared),
        ("input.updateOutboundShipmentServiceLines.id", StoreOwned(K::InvoiceLine)),
        ("input.updateOutboundShipmentServiceLines.itemId", Shared),
        ("input.deleteOutboundShipmentServiceLines.id", StoreOwned(K::InvoiceLine)),
        ("input.insertOutboundShipmentUnallocatedLines.id", NewRecordId),
        ("input.insertOutboundShipmentUnallocatedLines.invoiceId", StoreOwned(K::Invoice)),
        ("input.insertOutboundShipmentUnallocatedLines.itemId", Shared),
        ("input.updateOutboundShipmentUnallocatedLines.id", StoreOwned(K::InvoiceLine)),
        ("input.deleteOutboundShipmentUnallocatedLines.id", StoreOwned(K::InvoiceLine)),
        ("input.allocatedOutboundShipmentUnallocatedLines", StoreOwned(K::InvoiceLine)),
        ("input.updateOutboundShipments.id", StoreOwned(K::Invoice)),
        ("input.updateOutboundShipments.currencyId", Shared),
        ("input.updateOutboundShipments.shippingMethodId", Shared),
        ("input.updateOutboundShipments.campaignId", Shared),
        ("input.deleteOutboundShipments", StoreOwned(K::Invoice)),
    ]),
    ("Mutations.batchRequestRequisition", &[
        ("input.insertRequestRequisitions.id", NewRecordId),
        ("input.insertRequestRequisitions.otherPartyId", Shared),
        ("input.insertRequestRequisitions.masterListId", Shared),
        ("input.insertRequestRequisitionLines.id", NewRecordId),
        ("input.insertRequestRequisitionLines.itemId", Shared),
        ("input.insertRequestRequisitionLines.requisitionId", StoreOwned(K::Requisition)),
        ("input.updateRequestRequisitionLines.id", StoreOwned(K::RequisitionLine)),
        ("input.updateRequestRequisitionLines.optionId", Shared),
        ("input.updateRequestRequisitionLines.campaignId", Shared),
        ("input.deleteRequestRequisitionLines.id", StoreOwned(K::RequisitionLine)),
        ("input.updateRequestRequisitions.id", StoreOwned(K::Requisition)),
        ("input.updateRequestRequisitions.otherPartyId", Shared),
        ("input.updateRequestRequisitions.destinationCustomerId", Shared),
        ("input.updateRequestRequisitions.originalCustomerId", Shared),
        ("input.deleteRequestRequisitions.id", StoreOwned(K::Requisition)),
    ]),
    ("Mutations.batchResponseRequisition", &[
        ("input.deleteResponseRequisitionLines.id", StoreOwned(K::RequisitionLine)),
        ("input.deleteResponseRequisitions.id", StoreOwned(K::Requisition)),
    ]),
    ("Mutations.batchStocktake", &[
        ("input.insertStocktakes.id", NewRecordId),
        ("input.insertStocktakes.masterListId", Shared),
        ("input.insertStocktakes.locationId", StoreOwned(K::Location)),
        ("input.insertStocktakes.vvmStatusId", Shared),
        ("input.insertStocktakeLines.id", NewRecordId),
        ("input.insertStocktakeLines.stocktakeId", StoreOwned(K::Stocktake)),
        ("input.insertStocktakeLines.stockLineId", StoreOwned(K::StockLine)),
        ("input.insertStocktakeLines.location", StoreOwned(K::Location)),
        ("input.insertStocktakeLines.itemId", Shared),
        ("input.insertStocktakeLines.inventoryAdjustmentReasonId", Shared),
        ("input.insertStocktakeLines.itemVariantId", Shared),
        ("input.insertStocktakeLines.donorId", Shared),
        ("input.insertStocktakeLines.manufacturerId", Shared),
        ("input.insertStocktakeLines.reasonOptionId", Shared),
        ("input.insertStocktakeLines.vvmStatusId", Shared),
        ("input.insertStocktakeLines.campaignId", Shared),
        ("input.insertStocktakeLines.programId", Shared),
        ("input.updateStocktakeLines.id", StoreOwned(K::StocktakeLine)),
        ("input.updateStocktakeLines.location", StoreOwned(K::Location)),
        ("input.updateStocktakeLines.inventoryAdjustmentReasonId", Shared),
        ("input.updateStocktakeLines.itemVariantId", Shared),
        ("input.updateStocktakeLines.donorId", Shared),
        ("input.updateStocktakeLines.manufacturerId", Shared),
        ("input.updateStocktakeLines.reasonOptionId", Shared),
        ("input.updateStocktakeLines.vvmStatusId", Shared),
        ("input.updateStocktakeLines.campaignId", Shared),
        ("input.updateStocktakeLines.programId", Shared),
        ("input.deleteStocktakeLines.id", StoreOwned(K::StocktakeLine)),
        ("input.updateStocktakes.id", StoreOwned(K::Stocktake)),
        ("input.deleteStocktakes.id", StoreOwned(K::Stocktake)),
    ]),
    ("Mutations.batchPrescription", &[
        ("input.insertPrescriptions.id", NewRecordId),
        ("input.insertPrescriptions.patientId", Exempt(PATIENTS)),
        ("input.insertPrescriptions.diagnosisId", Shared),
        ("input.insertPrescriptions.programId", Shared),
        ("input.insertPrescriptions.clinicianId", Shared),
        ("input.insertPrescriptionLines.id", NewRecordId),
        ("input.insertPrescriptionLines.invoiceId", StoreOwned(K::Invoice)),
        ("input.insertPrescriptionLines.stockLineId", StoreOwned(K::StockLine)),
        ("input.updatePrescriptionLines.id", StoreOwned(K::InvoiceLine)),
        ("input.updatePrescriptionLines.stockLineId", StoreOwned(K::StockLine)),
        ("input.deletePrescriptionLines.id", StoreOwned(K::InvoiceLine)),
        ("input.setPrescribedQuantity.invoiceId", StoreOwned(K::Invoice)),
        ("input.setPrescribedQuantity.itemId", Shared),
        ("input.updatePrescriptions.id", StoreOwned(K::Invoice)),
        ("input.updatePrescriptions.patientId", Exempt(PATIENTS)),
        ("input.updatePrescriptions.clinicianId", Shared),
        ("input.updatePrescriptions.diagnosisId", Shared),
        ("input.updatePrescriptions.programId", Shared),
        ("input.updatePrescriptions.nameInsuranceJoinId", Exempt(PATIENTS)),
        ("input.deletePrescriptions", StoreOwned(K::Invoice)),
        ("input.insertPrescriptionServiceLines.id", NewRecordId),
        ("input.insertPrescriptionServiceLines.invoiceId", StoreOwned(K::Invoice)),
        ("input.insertPrescriptionServiceLines.itemId", Shared),
        ("input.updatePrescriptionServiceLines.id", StoreOwned(K::InvoiceLine)),
        ("input.updatePrescriptionServiceLines.itemId", Shared),
        ("input.deletePrescriptionServiceLines.id", StoreOwned(K::InvoiceLine)),
    ]),
    ("Mutations.insertRequestRequisition", &[
        ("input.id", NewRecordId),
        ("input.otherPartyId", Shared),
        ("input.masterListId", Shared),
    ]),
    ("Mutations.insertProgramRequestRequisition", &[
        ("input.id", NewRecordId),
        ("input.otherPartyId", Shared),
        ("input.programOrderTypeId", Shared),
        ("input.periodId", Shared),
    ]),
    ("Mutations.updateRequestRequisition", &[
        ("input.id", StoreOwned(K::Requisition)),
        ("input.otherPartyId", Shared),
        ("input.destinationCustomerId", Shared),
        ("input.originalCustomerId", Shared),
    ]),
    ("Mutations.deleteRequestRequisition", &[
        ("input.id", StoreOwned(K::Requisition)),
    ]),
    ("Mutations.insertRequestFromResponseRequisition", &[
        ("input.id", NewRecordId),
        ("input.responseRequisitionId", StoreOwned(K::Requisition)),
        ("input.otherPartyId", Shared),
    ]),
    ("Mutations.useSuggestedQuantity", &[
        ("input.requestRequisitionId", StoreOwned(K::Requisition)),
    ]),
    ("Mutations.addFromMasterList", &[
        ("input.requestRequisitionId", StoreOwned(K::Requisition)),
        ("input.masterListId", Shared),
    ]),
    ("Mutations.responseAddFromMasterList", &[
        ("input.responseRequisitionId", StoreOwned(K::Requisition)),
        ("input.masterListId", Shared),
    ]),
    ("Mutations.insertResponseRequisition", &[
        ("input.id", NewRecordId),
        ("input.otherPartyId", Shared),
    ]),
    ("Mutations.insertProgramResponseRequisition", &[
        ("input.id", NewRecordId),
        ("input.otherPartyId", Shared),
        ("input.programOrderTypeId", Shared),
        ("input.periodId", Shared),
    ]),
    ("Mutations.updateResponseRequisition", &[
        ("input.id", StoreOwned(K::Requisition)),
    ]),
    ("Mutations.deleteResponseRequisition", &[
        ("input.id", StoreOwned(K::Requisition)),
    ]),
    ("Mutations.supplyRequestedQuantity", &[
        ("input.responseRequisitionId", StoreOwned(K::Requisition)),
    ]),
    ("Mutations.createRequisitionShipment", &[
        ("input.responseRequisitionId", StoreOwned(K::Requisition)),
    ]),
    ("Mutations.updateIndicatorValue", &[
        ("input.id", StoreOwned(K::IndicatorValue)),
    ]),
    ("Mutations.insertRequestRequisitionLine", &[
        ("input.id", NewRecordId),
        ("input.itemId", Shared),
        ("input.requisitionId", StoreOwned(K::Requisition)),
    ]),
    ("Mutations.updateRequestRequisitionLine", &[
        ("input.id", StoreOwned(K::RequisitionLine)),
        ("input.optionId", Shared),
        ("input.campaignId", Shared),
    ]),
    ("Mutations.deleteRequestRequisitionLine", &[
        ("input.id", StoreOwned(K::RequisitionLine)),
    ]),
    ("Mutations.refreshAncillaryItems", &[
        ("input.requisitionId", StoreOwned(K::Requisition)),
    ]),
    ("Mutations.insertResponseRequisitionLine", &[
        ("input.id", NewRecordId),
        ("input.itemId", Shared),
        ("input.requisitionId", StoreOwned(K::Requisition)),
    ]),
    ("Mutations.updateResponseRequisitionLine", &[
        ("input.id", StoreOwned(K::RequisitionLine)),
        ("input.optionId", Shared),
    ]),
    ("Mutations.deleteResponseRequisitionLine", &[
        ("input.id", StoreOwned(K::RequisitionLine)),
    ]),
    ("Mutations.insertStockLine", &[
        ("input.id", NewRecordId),
        ("input.itemId", Shared),
        ("input.location", StoreOwned(K::Location)),
        ("input.inventoryAdjustmentReasonId", Shared),
        ("input.reasonOptionId", Shared),
        ("input.itemVariantId", Shared),
        ("input.vvmStatusId", Shared),
        ("input.donorId", Shared),
        ("input.campaignId", Shared),
        ("input.programId", Shared),
        ("input.manufacturerId", Shared),
    ]),
    ("Mutations.updateStockLine", &[
        ("input.id", StoreOwned(K::StockLine)),
        ("input.location", StoreOwned(K::Location)),
        ("input.vvmStatusId", Shared),
        ("input.itemVariantId", Shared),
        ("input.donorId", Shared),
        ("input.campaignId", Shared),
        ("input.programId", Shared),
        ("input.manufacturerId", Shared),
    ]),
    ("Mutations.insertPrescriptionRequest", &[
        ("input.id", NewRecordId),
        ("input.patientId", Exempt(PATIENTS)),
        ("input.clinicianId", Shared),
        ("input.diagnosisId", Shared),
    ]),
    ("Mutations.updatePrescriptionRequest", &[
        ("input.id", StoreOwned(K::PrescriptionRequest)),
        ("input.patientId", Exempt(PATIENTS)),
        ("input.clinicianId", Shared),
        ("input.diagnosisId", Shared),
    ]),
    ("Mutations.deletePrescriptionRequest", &[
        ("id", StoreOwned(K::PrescriptionRequest)),
    ]),
    ("Mutations.upsertPrescriptionRequestLine", &[
        ("input.id", StoreOwned(K::PrescriptionRequestLine)),
        ("input.prescriptionRequestId", StoreOwned(K::PrescriptionRequest)),
        ("input.itemId", Shared),
    ]),
    ("Mutations.deletePrescriptionRequestLine", &[
        ("id", StoreOwned(K::PrescriptionRequestLine)),
    ]),
    ("Mutations.batchPrescriptionRequest", &[
        ("input.deletePrescriptionRequests", StoreOwned(K::PrescriptionRequest)),
        ("input.deletePrescriptionRequestLines", StoreOwned(K::PrescriptionRequestLine)),
    ]),
    ("Mutations.insertStockRelocation", &[
        ("input.id", NewRecordId),
    ]),
    ("Mutations.updateStockRelocation", &[
        ("input.id", StoreOwned(K::StockRelocation)),
    ]),
    ("Mutations.deleteStockRelocation", &[
        ("input.id", StoreOwned(K::StockRelocation)),
    ]),
    ("Mutations.deleteStockRelocations", &[
        ("ids", StoreOwned(K::StockRelocation)),
    ]),
    ("Mutations.batchStockRelocationLine", &[
        ("input.upsert.id", StoreOwned(K::StockRelocationLine)),
        ("input.upsert.stockRelocationId", StoreOwned(K::StockRelocation)),
        ("input.upsert.stockLineId", StoreOwned(K::StockLine)),
        ("input.upsert.destinationLocationId", StoreOwned(K::Location)),
        ("input.delete", StoreOwned(K::StockRelocationLine)),
    ]),
    ("Mutations.insertRepack", &[
        ("input.stockLineId", StoreOwned(K::StockLine)),
        ("input.newLocationId", StoreOwned(K::Location)),
    ]),
    ("Mutations.insertPrinter", &[
        ("input.id", NewRecordId),
    ]),
    ("Mutations.updatePrinter", &[
        ("input.id", Shared),
    ]),
    ("Mutations.manualSync", &[
        ("fetchPatientId", Exempt(PATIENTS)),
    ]),
    ("Mutations.proposeBarcode", &[
        ("input.itemId", Shared),
        ("input.manufacturerId", Shared),
    ]),
    ("Mutations.deleteBarcodeProposal", &[
        ("id", Shared),
    ]),
    ("Mutations.insertBarcode", &[
        ("input.itemId", Shared),
    ]),
    ("Mutations.updateNameProperties", &[
        ("input.id", Shared),
    ]),
    ("Mutations.insertInsurance", &[
        ("input.id", Exempt(PATIENTS)),
        ("input.nameId", Exempt(PATIENTS)),
        ("input.insuranceProviderId", Shared),
    ]),
    ("Mutations.updateInsurance", &[
        ("input.id", Exempt(PATIENTS)),
        ("input.insuranceProviderId", Shared),
    ]),
    ("Mutations.insertDocumentRegistry", &[
        ("input.id", NewRecordId),
        ("input.contextId", Shared),
        ("input.formSchemaId", Shared),
    ]),
    ("Mutations.insertPatient", &[
        ("input.id", Exempt(PATIENTS)),
        ("input.nextOfKinId", Exempt(PATIENTS)),
    ]),
    ("Mutations.updatePatient", &[
        ("input.id", Exempt(PATIENTS)),
        ("input.nextOfKinId", Exempt(PATIENTS)),
    ]),
    ("Mutations.updatePatientCustomFields", &[
        ("input.id", Exempt(PATIENTS)),
    ]),
    ("Mutations.insertProgramPatient", &[
        ("input.schemaId", Shared),
    ]),
    ("Mutations.updateProgramPatient", &[
        ("input.schemaId", Shared),
    ]),
    ("Mutations.linkPatientToStore", &[
        ("nameId", Exempt(PATIENTS)),
    ]),
    ("Mutations.insertProgramEnrolment", &[
        ("input.patientId", Exempt(PATIENTS)),
        ("input.schemaId", Shared),
    ]),
    ("Mutations.updateProgramEnrolment", &[
        ("input.patientId", Exempt(PATIENTS)),
        ("input.schemaId", Shared),
    ]),
    ("Mutations.insertEncounter", &[
        ("input.patientId", Exempt(PATIENTS)),
        ("input.schemaId", Shared),
    ]),
    ("Mutations.updateEncounter", &[
        ("input.schemaId", Shared),
    ]),
    ("Mutations.insertContactTrace", &[
        ("input.patientId", Exempt(PATIENTS)),
        ("input.schemaId", Shared),
    ]),
    ("Mutations.updateContactTrace", &[
        ("input.patientId", Exempt(PATIENTS)),
        ("input.schemaId", Shared),
    ]),
    ("Mutations.insertRnrForm", &[
        ("input.id", NewRecordId),
        ("input.supplierId", Shared),
        ("input.programId", Shared),
        ("input.periodId", Shared),
    ]),
    ("Mutations.updateRnrForm", &[
        ("input.id", StoreOwned(K::RnRForm)),
        ("input.lines.id", StoreOwned(K::RnRFormLine)),
    ]),
    ("Mutations.finaliseRnrForm", &[
        ("input.id", StoreOwned(K::RnRForm)),
    ]),
    ("Mutations.deleteRnrForm", &[
        ("input.id", StoreOwned(K::RnRForm)),
    ]),
    ("Mutations.insertVaccination", &[
        ("input.id", Exempt(PATIENTS)),
        ("input.encounterId", Exempt(PATIENTS)),
        ("input.vaccineCourseDoseId", Shared),
        ("input.clinicianId", Shared),
        ("input.facilityNameId", Shared),
        ("input.itemId", Shared),
        ("input.stockLineId", StoreOwned(K::StockLine)),
    ]),
    ("Mutations.updateVaccination", &[
        ("input.id", Exempt(PATIENTS)),
        ("input.facilityNameId", Shared),
        ("input.clinicianId", Shared),
        ("input.itemId", Shared),
        ("input.stockLineId", StoreOwned(K::StockLine)),
    ]),
    ("Mutations.insertFormSchema", &[
        ("input.id", NewRecordId),
    ]),
    ("Mutations.insertPluginData", &[
        ("input.id", NewRecordId),
        ("input.storeId", StoreOwned(K::Store)),
        ("input.relatedRecordId", Exempt(PLUGIN_REFERENCE)),
    ]),
    ("Mutations.updatePluginData", &[
        ("input.id", StoreOwned(K::PluginData)),
        ("input.storeId", StoreOwned(K::Store)),
        ("input.relatedRecordId", Exempt(PLUGIN_REFERENCE)),
    ]),
    ("Mutations.deletePluginData", &[
        ("id", StoreOwned(K::PluginData)),
    ]),
    ("Mutations.updateTemperatureBreach", &[
        ("input.id", StoreOwned(K::TemperatureBreach)),
    ]),
    ("Mutations.updateSensor", &[
        ("input.id", StoreOwned(K::Sensor)),
        ("input.locationId", StoreOwned(K::Location)),
    ]),
    ("Mutations.insertAsset", &[
        ("input.id", NewRecordId),
        ("input.storeId", StoreOwned(K::Store)),
        ("input.catalogueItemId", Shared),
        ("input.categoryId", Shared),
        ("input.classId", Shared),
        ("input.typeId", Shared),
        ("input.donorNameId", Shared),
    ]),
    ("Mutations.updateAsset", &[
        ("input.id", StoreOwned(K::Asset)),
        ("input.storeId", StoreOwned(K::Store)),
        ("input.catalogueItemId", Shared),
        ("input.locationIds", StoreOwned(K::Location)),
        ("input.donorNameId", Shared),
    ]),
    ("Mutations.deleteAsset", &[
        ("assetId", StoreOwned(K::Asset)),
    ]),
    ("Mutations.insertAssetLog", &[
        ("input.id", NewRecordId),
        ("input.assetId", StoreOwned(K::Asset)),
        ("input.reasonId", Shared),
    ]),
    ("Mutations.createInventoryAdjustment", &[
        ("input.stockLineId", StoreOwned(K::StockLine)),
        ("input.inventoryAdjustmentReasonId", Shared),
        ("input.reasonOptionId", Shared),
    ]),
    ("Mutations.insertContactForm", &[
        ("input.id", NewRecordId),
    ]),
    ("Mutations.insertVvmStatusLog", &[
        ("input.id", NewRecordId),
        ("input.statusId", Shared),
        ("input.stockLineId", StoreOwned(K::StockLine)),
    ]),
    ("Mutations.updateVvmStatusLog", &[
        ("input.id", StoreOwned(K::VvmStatusLog)),
    ]),
    ("Mutations.insertClinician", &[
        ("input.id", NewRecordId),
    ]),
    ("Mutations.insertPurchaseOrder", &[
        ("input.id", NewRecordId),
        ("input.supplierId", Shared),
    ]),
    ("Mutations.addToPurchaseOrderFromMasterList", &[
        ("input.purchaseOrderId", StoreOwned(K::PurchaseOrder)),
        ("input.masterListId", Shared),
    ]),
    ("Mutations.updatePurchaseOrder", &[
        ("input.id", StoreOwned(K::PurchaseOrder)),
        ("input.supplierId", Shared),
        ("input.donorId", Shared),
        ("input.currencyId", Shared),
    ]),
    ("Mutations.deletePurchaseOrder", &[
        ("id", StoreOwned(K::PurchaseOrder)),
    ]),
    ("Mutations.insertPurchaseOrderLine", &[
        ("input.id", NewRecordId),
        ("input.purchaseOrderId", StoreOwned(K::PurchaseOrder)),
        ("input.manufacturerId", Shared),
    ]),
    ("Mutations.updatePurchaseOrderLine", &[
        ("input.id", StoreOwned(K::PurchaseOrderLine)),
        ("input.itemId", Shared),
        ("input.manufacturerId", Shared),
    ]),
    ("Mutations.deletePurchaseOrderLines", &[
        ("ids", StoreOwned(K::PurchaseOrderLine)),
    ]),
    ("Mutations.insertSyncMessage", &[
        ("input.id", NewRecordId),
        ("input.toStoreId", Exempt(SYNC_MESSAGES)),
    ]),
    ("InvoiceNode.otherParty", &[
        ("storeId", Exempt(NAME_IN_STORE)),
    ]),
    ("InvoiceNode.defaultDonor", &[
        ("storeId", Exempt(NAME_IN_STORE)),
    ]),
    ("DraftStockOutLineNode.donor", &[
        ("storeId", Exempt(NAME_IN_STORE)),
    ]),
    ("DraftStockOutLineNode.manufacturer", &[
        ("storeId", Exempt(NAME_IN_STORE)),
    ]),
    ("UserNode.permissions", &[
        ("storeId", Exempt(OWN_PERMISSIONS)),
    ]),
    ("StoreNode.name", &[
        ("storeId", Exempt(NAME_IN_STORE)),
    ]),
    ("RequisitionNode.otherParty", &[
        ("storeId", Exempt(NAME_IN_STORE)),
    ]),
    ("RequisitionNode.destinationCustomer", &[
        ("storeId", Exempt(NAME_IN_STORE)),
    ]),
    ("ItemNode.stats", &[
        ("storeId", StoreOwned(K::Store)),
    ]),
    ("ItemNode.availableBatches", &[
        ("storeId", StoreOwned(K::Store)),
    ]),
    ("ItemNode.availableStockOnHand", &[
        ("storeId", StoreOwned(K::Store)),
    ]),
    ("ItemNode.stockOnHand", &[
        ("storeId", StoreOwned(K::Store)),
    ]),
    ("ItemNode.masterLists", &[
        ("storeId", StoreOwned(K::Store)),
    ]),
    ("ItemNode.itemStoreProperties", &[
        ("storeId", StoreOwned(K::Store)),
    ]),
    ("ItemNode.programs", &[
        ("storeId", StoreOwned(K::Store)),
    ]),
    ("StockLineNode.donor", &[
        ("storeId", Exempt(NAME_IN_STORE)),
    ]),
    ("StockLineNode.manufacturer", &[
        ("storeId", Exempt(NAME_IN_STORE)),
    ]),
    ("StockLineNode.programOrderType", &[
        ("storeId", Exempt(NAME_IN_STORE)),
    ]),
    ("AssetNode.donor", &[
        ("storeId", Exempt(NAME_IN_STORE)),
    ]),
    ("CentralPluginQueries.uploadedPluginInfo", &[
        ("fileId", Shared),
    ]),
    ("SyncMessageQueries.syncMessage", &[
        ("id", Exempt(SYNC_MESSAGES)),
    ]),
    ("CentralDataQueries.importPreview", &[
        ("fileId", Shared),
    ]),
    ("PurchaseOrderLineNode.manufacturer", &[
        ("storeId", Exempt(NAME_IN_STORE)),
    ]),
    ("InvoiceLineNode.donor", &[
        ("storeId", Exempt(NAME_IN_STORE)),
    ]),
    ("InvoiceLineNode.manufacturer", &[
        ("storeId", Exempt(NAME_IN_STORE)),
    ]),
    ("StocktakeLineNode.manufacturer", &[
        ("storeId", Exempt(NAME_IN_STORE)),
    ]),
    ("ItemVariantMutations.upsertItemVariant", &[
        ("input.id", Shared),
        ("input.itemId", Shared),
        ("input.locationTypeId", Shared),
        ("input.manufacturerId", Shared),
        ("input.packagingVariants.id", Shared),
    ]),
    ("ItemVariantMutations.deleteItemVariant", &[
        ("input.id", Shared),
    ]),
    ("ItemVariantMutations.promoteItemVariant", &[
        ("id", Shared),
    ]),
    ("BundledItemMutations.upsertBundledItem", &[
        ("input.id", Shared),
        ("input.principalItemVariantId", Shared),
        ("input.bundledItemVariantId", Shared),
    ]),
    ("BundledItemMutations.deleteBundledItem", &[
        ("input.id", Shared),
    ]),
    ("AncillaryItemMutations.upsertAncillaryItem", &[
        ("input.id", Shared),
        ("input.itemId", Shared),
        ("input.ancillaryItemId", Shared),
    ]),
    ("AncillaryItemMutations.deleteAncillaryItem", &[
        ("input.id", Shared),
    ]),
    ("AncillaryItemMutations.setSupplyWastageRate", &[
        ("input.itemId", Shared),
    ]),
    ("AssetCatalogueMutations.insertAssetCatalogueItem", &[
        ("input.id", NewRecordId),
        ("input.categoryId", Shared),
        ("input.classId", Shared),
        ("input.typeId", Shared),
    ]),
    ("AssetCatalogueMutations.deleteAssetCatalogueItem", &[
        ("assetCatalogueItemId", Shared),
    ]),
    ("AssetLogReasonMutations.insertAssetLogReason", &[
        ("input.id", NewRecordId),
    ]),
    ("AssetLogReasonMutations.deleteLogReason", &[
        ("reasonId", Shared),
    ]),
    ("DemographicMutations.insertDemographicIndicator", &[
        ("input.id", NewRecordId),
    ]),
    ("DemographicMutations.insertDemographicProjection", &[
        ("input.id", NewRecordId),
    ]),
    ("DemographicMutations.updateDemographicIndicator", &[
        ("input.id", Shared),
    ]),
    ("DemographicMutations.updateDemographicProjection", &[
        ("input.id", Shared),
    ]),
    ("VaccineCourseMutations.insertVaccineCourse", &[
        ("input.id", NewRecordId),
        ("input.programId", Shared),
        ("input.vaccineItems.id", Shared),
        ("input.vaccineItems.itemId", Shared),
        ("input.doses.id", Shared),
        ("input.storeConfigs.id", Shared),
        ("input.storeConfigs.storeId", Exempt(CENTRAL_DATA)),
        ("input.demographicId", Shared),
    ]),
    ("VaccineCourseMutations.updateVaccineCourse", &[
        ("input.id", Shared),
        ("input.vaccineItems.id", Shared),
        ("input.vaccineItems.itemId", Shared),
        ("input.doses.id", Shared),
        ("input.storeConfigs.id", Shared),
        ("input.storeConfigs.storeId", Exempt(CENTRAL_DATA)),
        ("input.demographicId", Shared),
    ]),
    ("VaccineCourseMutations.deleteVaccineCourse", &[
        ("vaccineCourseId", Shared),
    ]),
    ("CentralGeneralMutations.configureNameProperties", &[
        ("input.id", Shared),
        ("input.propertyId", Shared),
    ]),
    ("BarcodeMutations.insertBarcode", &[
        ("input.itemId", Shared),
        ("input.manufacturerId", Shared),
        ("input.packagingVariantId", Shared),
        ("input.itemVariantId", Shared),
    ]),
    ("BarcodeMutations.confirmBarcodeProposal", &[
        ("id", Shared),
        ("packagingVariantId", Shared),
        ("itemVariantId", Shared),
    ]),
    ("BarcodeMutations.deleteBarcode", &[
        ("id", Shared),
    ]),
    ("CentralPluginMutations.installUploadedPlugin", &[
        ("fileId", Shared),
        ("programs.programId", Shared),
    ]),
    ("CentralPluginMutations.uninstallPlugin", &[
        ("id", Shared),
    ]),
    ("PreferenceMutations.upsertPreferences", &[
        ("input.authorisePurchaseOrderStoreOverride.storeId", Exempt(CENTRAL_DATA)),
        ("input.blindStocktake.storeId", Exempt(CENTRAL_DATA)),
        ("input.manageVaccinesInDoses.storeId", Exempt(CENTRAL_DATA)),
        ("input.manageVvmStatusForStock.storeId", Exempt(CENTRAL_DATA)),
        ("input.orderInPacks.storeId", Exempt(CENTRAL_DATA)),
        ("input.sortByVvmStatusThenExpiry.storeId", Exempt(CENTRAL_DATA)),
        ("input.useSimplifiedMobileUi.storeId", Exempt(CENTRAL_DATA)),
        ("input.disableManualReturns.storeId", Exempt(CENTRAL_DATA)),
        ("input.requisitionAutoFinalise.storeId", Exempt(CENTRAL_DATA)),
        ("input.inboundShipmentAutoVerify.storeId", Exempt(CENTRAL_DATA)),
        ("input.canCreateInternalOrderFromARequisition.storeId", Exempt(CENTRAL_DATA)),
        ("input.selectDestinationStoreForAnInternalOrder.storeId", Exempt(CENTRAL_DATA)),
        ("input.canChangeTargetMonthsOfStock.storeId", Exempt(CENTRAL_DATA)),
        ("input.showActivityInInternalOrders.storeId", Exempt(CENTRAL_DATA)),
        ("input.showForecastingInInternalOrders.storeId", Exempt(CENTRAL_DATA)),
        ("input.externalInboundShipmentLinesMustBeAuthorised.storeId", Exempt(CENTRAL_DATA)),
        ("input.numberOfMonthsToCheckForConsumptionWhenCalculatingOutOfStockProducts.storeId", Exempt(CENTRAL_DATA)),
        ("input.numberOfMonthsThresholdToShowLowStockAlertsForProducts.storeId", Exempt(CENTRAL_DATA)),
        ("input.numberOfMonthsThresholdToShowOverStockAlertsForProducts.storeId", Exempt(CENTRAL_DATA)),
        ("input.firstThresholdForExpiringItems.storeId", Exempt(CENTRAL_DATA)),
        ("input.secondThresholdForExpiringItems.storeId", Exempt(CENTRAL_DATA)),
        ("input.warnWhenMissingRecentStocktake.storeId", Exempt(CENTRAL_DATA)),
        ("input.storeCustomColour.storeId", Exempt(CENTRAL_DATA)),
        ("input.invoiceStatusOptions.storeId", Exempt(CENTRAL_DATA)),
        ("input.showIndicativePriceInRequisitions.storeId", Exempt(CENTRAL_DATA)),
        ("input.doNotPrintPlaceholderLineLabels.storeId", Exempt(CENTRAL_DATA)),
        ("input.promptForBatchAndExpiryOnInboundShipments.storeId", Exempt(CENTRAL_DATA)),
        ("input.dispensingScreenStoreOverride.storeId", Exempt(CENTRAL_DATA)),
        ("input.useUnnamedPatientStoreOverride.storeId", Exempt(CENTRAL_DATA)),
        ("input.startWithUnnamedPatientStoreOverride.storeId", Exempt(CENTRAL_DATA)),
        ("input.askForPatientTypeStoreOverride.storeId", Exempt(CENTRAL_DATA)),
        ("input.canConfirmOwnTender.storeId", Exempt(CENTRAL_DATA)),
    ]),
    ("PreferenceMutations.replaceConsumptionEstimates", &[
        ("input.forStoreId", Exempt(CENTRAL_DATA)),
    ]),
    ("PreferenceMutations.clearConsumptionEstimates", &[
        ("forStoreId", Exempt(CENTRAL_DATA)),
    ]),
    ("CampaignMutations.upsertCampaign", &[
        ("input.id", Shared),
    ]),
    ("CampaignMutations.deleteCampaign", &[
        ("input.id", Shared),
    ]),
    ("CampaignMutations.deleteCampaigns", &[
        ("ids", Shared),
    ]),
    ("HelpDocumentMutations.insertHelpDocument", &[
        ("input.id", NewRecordId),
    ]),
    ("HelpDocumentMutations.deleteHelpDocument", &[
        ("input.id", Shared),
    ]),
    ("CustomFieldMutations.updateScopes", &[
        ("input.updates.customFieldId", Shared),
    ]),
    ("CentralReportMutations.installUploadedReports", &[
        ("fileId", Shared),
    ]),
    ("CentralReportMutations.updateReport", &[
        ("input.id", Shared),
        ("input.storeTagIds", Shared),
    ]),
    ("CentralSiteMutations.upsertSite", &[
        ("input.id", Shared),
    ]),
    ("CentralSiteMutations.deleteSite", &[
        ("siteId", Shared),
    ]),
    ("CentralSiteMutations.assignStoresToSite", &[
        ("input.siteId", Shared),
        ("input.storeIds", Exempt(SITE_ADMIN)),
    ]),
    ("CentralSiteMutations.clearSiteToken", &[
        ("siteId", Shared),
    ]),
    ("CentralSiteMutations.clearSiteHardwareId", &[
        ("siteId", Shared),
    ]),
    ("CentralSiteMutations.setSiteMultiDevice", &[
        ("siteId", Shared),
    ]),
    ("CentralDataMutations.errorsFile", &[
        ("fileId", Shared),
    ]),
    ("CentralDataMutations.import", &[
        ("fileId", Shared),
    ]),
    ("ItemVariantNode.manufacturer", &[
        ("storeId", Exempt(NAME_IN_STORE)),
    ]),
    ("VaccinationCardItemNode.facilityName", &[
        ("storeId", Exempt(NAME_IN_STORE)),
    ]),
    ("IndicatorLineNode.customerIndicatorInfo", &[
        ("periodId", Shared),
        ("storeId", StoreOwned(K::Store)),
    ]),
    ("CustomerIndicatorInformationNode.customer", &[
        ("storeId", Exempt(NAME_IN_STORE)),
    ]),
    ("IndicatorColumnNode.value", &[
        ("periodId", Shared),
        ("storeId", StoreOwned(K::Store)),
        ("customerNameId", Shared),
    ]),
    ("Mutations.insertPrescriptionServiceLine", &[
        ("input.id", NewRecordId),
        ("input.invoiceId", StoreOwned(K::Invoice)),
        ("input.itemId", Shared),
    ]),
    ("Mutations.updatePrescriptionServiceLine", &[
        ("input.id", StoreOwned(K::InvoiceLine)),
        ("input.itemId", Shared),
    ]),
    ("Mutations.deletePrescriptionServiceLine", &[
        ("input.id", StoreOwned(K::InvoiceLine)),
    ]),
    ("Mutations.replaceCommonMedicines", &[
        ("input.itemId", Shared),
    ]),
    // Tenders (central only)
    ("Queries.tender", &[
        ("id", StoreOwned(K::Tender)),
    ]),
    ("Queries.tenderConfirmPermission", &[
        ("tenderId", StoreOwned(K::Tender)),
    ]),
    ("Queries.tenderEstimatedCosts", &[
        ("input.tenderId", StoreOwned(K::Tender)),
    ]),
    ("Queries.tenderEvaluationLine", &[
        ("tenderId", StoreOwned(K::Tender)),
        ("tenderLineId", StoreOwned(K::TenderLine)),
    ]),
    ("Queries.tenderEvaluationLines", &[
        ("tenderId", StoreOwned(K::Tender)),
    ]),
    ("Queries.tenderExchangeRates", &[
        ("tenderId", StoreOwned(K::Tender)),
    ]),
    ("Queries.tenderInvitableSuppliers", &[
        ("tenderId", StoreOwned(K::Tender)),
    ]),
    ("Queries.tenderItemHistory", &[
        ("itemId", Shared),
    ]),
    ("Queries.tenderLines", &[
        ("tenderId", StoreOwned(K::Tender)),
    ]),
    ("Queries.tenderQuotes", &[
        ("tenderId", StoreOwned(K::Tender)),
        ("filter.tenderLineId", StoreOwned(K::TenderLine)),
        ("filter.tenderSupplierId", StoreOwned(K::TenderSupplier)),
    ]),
    ("Queries.tenderSupplierDocuments", &[
        ("tenderId", StoreOwned(K::Tender)),
        ("tenderSupplierId", StoreOwned(K::TenderSupplier)),
    ]),
    ("Queries.tenderSuppliers", &[
        ("tenderId", StoreOwned(K::Tender)),
    ]),
    // The supplier's name id: the store's tenders are the ones listed
    ("Queries.supplierTenderQuotes", &[
        ("supplierId", Shared),
    ]),
    ("TenderNode.documents", &[
        ("tenderSupplierId", StoreOwned(K::TenderSupplier)),
        ("tenderQuoteId", StoreOwned(K::TenderQuote)),
    ]),
    ("Mutations.insertTender", &[
        ("input.id", NewRecordId),
    ]),
    ("Mutations.updateTender", &[
        ("input.id", StoreOwned(K::Tender)),
    ]),
    ("Mutations.deleteTenders", &[
        ("ids", StoreOwned(K::Tender)),
    ]),
    ("Mutations.duplicateTenders", &[
        ("ids", StoreOwned(K::Tender)),
    ]),
    ("Mutations.confirmTender", &[
        ("input.id", StoreOwned(K::Tender)),
    ]),
    ("Mutations.returnTenderToPlanning", &[
        ("input.id", StoreOwned(K::Tender)),
    ]),
    ("Mutations.markTenderAsSent", &[
        ("input.id", StoreOwned(K::Tender)),
    ]),
    ("Mutations.finaliseTender", &[
        ("input.id", StoreOwned(K::Tender)),
    ]),
    ("Mutations.uploadTenderToHsh", &[
        ("input.id", StoreOwned(K::Tender)),
    ]),
    ("Mutations.checkTenderOnHsh", &[
        ("input.id", StoreOwned(K::Tender)),
    ]),
    ("Mutations.downloadTenderQuotesFromHsh", &[
        ("input.id", StoreOwned(K::Tender)),
    ]),
    ("Mutations.updateTenderAdvertisingRoute", &[
        ("input.tenderId", StoreOwned(K::Tender)),
    ]),
    ("Mutations.updateTenderExchangeRates", &[
        ("input.tenderId", StoreOwned(K::Tender)),
        ("input.rates.currencyId", Shared),
    ]),
    ("Mutations.removeTenderDocumentVersion", &[
        ("input.id", StoreOwned(K::TenderDocumentVersion)),
    ]),
    ("Mutations.insertTenderLine", &[
        ("input.id", NewRecordId),
        ("input.tenderId", StoreOwned(K::Tender)),
        ("input.itemId", Shared),
    ]),
    ("Mutations.importTenderLines", &[
        ("input.tenderId", StoreOwned(K::Tender)),
        ("input.lines.id", NewRecordId),
        ("input.lines.itemId", Shared),
    ]),
    ("Mutations.updateTenderLine", &[
        ("input.id", StoreOwned(K::TenderLine)),
    ]),
    ("Mutations.deleteTenderLines", &[
        ("ids", StoreOwned(K::TenderLine)),
    ]),
    ("Mutations.moveTenderLines", &[
        ("input.tenderId", StoreOwned(K::Tender)),
        ("input.ids", StoreOwned(K::TenderLine)),
    ]),
    ("Mutations.insertTenderSuppliers", &[
        ("input.tenderId", StoreOwned(K::Tender)),
        ("input.suppliers.id", NewRecordId),
        ("input.suppliers.nameId", Shared),
    ]),
    ("Mutations.updateTenderSupplier", &[
        ("input.id", StoreOwned(K::TenderSupplier)),
    ]),
    ("Mutations.deleteTenderSuppliers", &[
        ("ids", StoreOwned(K::TenderSupplier)),
    ]),
    ("Mutations.updateTenderQuote", &[
        ("input.id", StoreOwned(K::TenderQuote)),
        ("input.currencyId", Shared),
    ]),
    ("Mutations.deleteTenderQuote", &[
        ("input.id", StoreOwned(K::TenderQuote)),
    ]),
    ("Mutations.evaluateTenderQuote", &[
        ("input.tenderId", StoreOwned(K::Tender)),
        ("input.id", StoreOwned(K::TenderQuote)),
    ]),
    ("Mutations.updateTenderLineEvaluation", &[
        ("input.tenderId", StoreOwned(K::Tender)),
        ("input.id", StoreOwned(K::TenderLine)),
    ]),
    // Central records, edited one at a time on a central server that owns its central data
    ("CentralAbbreviationMutations.deleteAbbreviation", &[
        ("id", Shared),
    ]),
    ("CentralAbbreviationMutations.insertAbbreviation", &[
        ("input.id", NewRecordId),
    ]),
    ("CentralAbbreviationMutations.updateAbbreviation", &[
        ("input.id", Shared),
    ]),
    ("CentralCurrencyMutations.insertCurrency", &[
        ("input.id", NewRecordId),
    ]),
    ("CentralCurrencyMutations.updateCurrency", &[
        ("input.id", Shared),
    ]),
    ("CentralDiagnosisMutations.deleteDiagnosis", &[
        ("id", Shared),
    ]),
    ("CentralDiagnosisMutations.insertDiagnosis", &[
        ("input.id", NewRecordId),
    ]),
    ("CentralDiagnosisMutations.updateDiagnosis", &[
        ("input.id", Shared),
    ]),
    ("CentralItemCategoryMutations.assignItemCategory", &[
        ("input.categoryId", Shared),
        ("input.itemId", Shared),
    ]),
    ("CentralItemCategoryMutations.insertCategory", &[
        ("input.id", NewRecordId),
        ("input.parentId", Shared),
    ]),
    ("CentralItemCategoryMutations.unassignItemCategory", &[
        ("input.categoryId", Shared),
        ("input.itemId", Shared),
    ]),
    ("CentralItemCategoryMutations.updateCategory", &[
        ("input.id", Shared),
        ("input.parentId", Shared),
    ]),
    ("CentralItemDirectionMutations.deleteItemDirection", &[
        ("id", Shared),
    ]),
    ("CentralItemDirectionMutations.insertItemDirection", &[
        ("input.id", NewRecordId),
        ("input.itemId", Shared),
    ]),
    ("CentralItemDirectionMutations.updateItemDirection", &[
        ("input.id", Shared),
    ]),
    ("CentralItemDirectionQueries.itemDirections", &[
        ("itemId", Shared),
    ]),
    ("CentralItemMutations.insertItem", &[
        ("input.id", NewRecordId),
        ("input.restrictedLocationTypeId", Shared),
        ("input.unitId", Shared),
    ]),
    ("CentralItemMutations.updateItem", &[
        ("input.id", Shared),
        ("input.restrictedLocationTypeId", Shared),
        ("input.unitId", Shared),
    ]),
    ("CentralItemQueries.item", &[
        ("id", Shared),
    ]),
    ("CentralItemStoreJoinMutations.deleteItemStoreJoin", &[
        ("id", Exempt(CENTRAL_RECORDS)),
    ]),
    ("CentralItemStoreJoinMutations.insertItemStoreJoin", &[
        ("input.defaultLocationId", Exempt(ITEM_STORE_LOCATION)),
        ("input.id", NewRecordId),
        ("input.itemId", Shared),
        ("input.storeId", Exempt(CENTRAL_RECORDS)),
    ]),
    ("CentralItemStoreJoinMutations.updateItemStoreJoin", &[
        ("input.defaultLocationId", Exempt(ITEM_STORE_LOCATION)),
        ("input.id", Exempt(CENTRAL_RECORDS)),
    ]),
    ("CentralItemStoreJoinQueries.itemStoreJoins", &[
        ("itemId", Shared),
    ]),
    ("CentralItemWarningMutations.insertItemWarningJoin", &[
        ("input.id", NewRecordId),
        ("input.itemId", Shared),
        ("input.warningId", Shared),
    ]),
    ("CentralItemWarningMutations.insertWarning", &[
        ("input.id", NewRecordId),
    ]),
    ("CentralItemWarningMutations.updateItemWarningJoin", &[
        ("input.id", Shared),
    ]),
    ("CentralItemWarningMutations.updateWarning", &[
        ("input.id", Shared),
    ]),
    ("CentralLocationTypeMutations.deleteLocationType", &[
        ("id", Shared),
    ]),
    ("CentralLocationTypeMutations.insertLocationType", &[
        ("input.id", NewRecordId),
    ]),
    ("CentralLocationTypeMutations.updateLocationType", &[
        ("input.id", Shared),
    ]),
    ("CentralMasterListMutations.deleteMasterListLine", &[
        ("input.id", Shared),
    ]),
    ("CentralMasterListMutations.deleteMasterListNameJoin", &[
        ("input.id", Shared),
    ]),
    ("CentralMasterListMutations.insertMasterList", &[
        ("input.id", NewRecordId),
    ]),
    ("CentralMasterListMutations.insertMasterListLine", &[
        ("input.id", NewRecordId),
        ("input.itemId", Shared),
        ("input.masterListId", Shared),
    ]),
    ("CentralMasterListMutations.insertMasterListNameJoin", &[
        ("input.id", NewRecordId),
        ("input.masterListId", Shared),
        ("input.nameId", Shared),
    ]),
    ("CentralMasterListMutations.updateMasterList", &[
        ("input.id", Shared),
    ]),
    ("CentralMasterListMutations.updateMasterListLine", &[
        ("input.id", Shared),
    ]),
    ("CentralMasterListQueries.masterList", &[
        ("id", Shared),
    ]),
    ("CentralMasterListQueries.masterListLines", &[
        ("masterListId", Shared),
    ]),
    ("CentralMasterListQueries.masterListNameJoins", &[
        ("masterListId", Shared),
    ]),
    ("CentralNameMutations.deleteName", &[
        ("id", Shared),
    ]),
    ("CentralNameMutations.deleteNameStoreJoin", &[
        ("id", Exempt(CENTRAL_RECORDS)),
    ]),
    ("CentralNameMutations.insertName", &[
        ("input.currencyId", Shared),
        ("input.id", NewRecordId),
        ("input.supplyingStoreId", Exempt(CENTRAL_RECORDS)),
    ]),
    ("CentralNameMutations.insertNameStoreJoin", &[
        ("input.id", NewRecordId),
        ("input.nameId", Shared),
        ("input.storeId", Exempt(CENTRAL_RECORDS)),
    ]),
    ("CentralNameMutations.setNameVisibility", &[
        ("input.nameId", Shared),
        ("input.storeIds", Exempt(CENTRAL_RECORDS)),
    ]),
    ("CentralNameMutations.updateName", &[
        ("input.currencyId", Shared),
        ("input.id", Shared),
        ("input.supplyingStoreId", Exempt(CENTRAL_RECORDS)),
    ]),
    ("CentralNameMutations.updateNameStoreJoin", &[
        ("input.id", Exempt(CENTRAL_RECORDS)),
    ]),
    ("CentralNameQueries.name", &[
        ("id", Shared),
    ]),
    ("CentralNameQueries.nameStores", &[
        ("nameId", Shared),
    ]),
    ("CentralReasonOptionMutations.insertReasonOption", &[
        ("input.id", NewRecordId),
    ]),
    ("CentralReasonOptionMutations.updateReasonOption", &[
        ("input.id", Shared),
    ]),
    ("CentralStoreMutations.insertStore", &[
        ("input.id", NewRecordId),
        ("input.nameId", NewRecordId),
        ("input.siteId", Shared),
        ("input.supplyingStoreId", Exempt(CENTRAL_RECORDS)),
    ]),
    ("CentralStoreMutations.updateStore", &[
        ("input.id", Shared),
        ("input.siteId", Shared),
        ("input.supplyingStoreId", Exempt(CENTRAL_RECORDS)),
    ]),
    ("CentralStorePreferenceMutations.updateStorePreferences", &[
        ("input.storeId", Exempt(CENTRAL_RECORDS)),
    ]),
    ("CentralStorePreferenceQueries.storePreferences", &[
        ("forStoreId", Exempt(CENTRAL_RECORDS)),
    ]),
    ("CentralStoreQueries.store", &[
        ("id", Shared),
    ]),
    ("CentralUnitMutations.insertUnit", &[
        ("input.id", NewRecordId),
    ]),
    ("CentralUnitMutations.updateUnit", &[
        ("input.id", Shared),
    ]),
    ("CentralUserMutations.deleteUser", &[
        ("input.id", Shared),
    ]),
    ("CentralUserMutations.grantUserStoreAccess", &[
        ("input.storeId", Exempt(CENTRAL_RECORDS)),
        ("input.userId", Shared),
    ]),
    ("CentralUserMutations.insertUser", &[
        ("input.id", NewRecordId),
    ]),
    ("CentralUserMutations.revokeUserStoreAccess", &[
        ("input.storeId", Exempt(CENTRAL_RECORDS)),
        ("input.userId", Shared),
    ]),
    ("CentralUserMutations.setUserDefaultStore", &[
        ("input.storeId", Exempt(CENTRAL_RECORDS)),
        ("input.userId", Shared),
    ]),
    ("CentralUserMutations.setUserPassword", &[
        ("input.id", Shared),
    ]),
    ("CentralUserMutations.setUserStorePermissions", &[
        ("input.storeId", Exempt(CENTRAL_RECORDS)),
        ("input.userId", Shared),
    ]),
    ("CentralUserMutations.updateUser", &[
        ("input.id", Shared),
    ]),
    ("CentralUserQueries.user", &[
        ("id", Shared),
    ]),
    ("CentralUserQueries.users", &[
        ("filter.storeId", Exempt(CENTRAL_RECORDS)),
    ]),
    ("CentralVVMStatusMutations.insertVvmStatus", &[
        ("input.id", NewRecordId),
        ("input.reasonId", Shared),
    ]),
    ("CentralVVMStatusMutations.updateVvmStatus", &[
        ("input.id", Shared),
        ("input.reasonId", Shared),
    ]),
];

/// `StoreOwned` ids that no test here executes yet, with the kind of record each names. Each
/// one is a call nobody has checked refuses store B's record. Remove an entry when its call is
/// added to [`EXECUTED`]; never add one: a new store-owned id gets an executed case instead.
#[rustfmt::skip]
const NOT_YET_EXECUTED: &[(&str, &str, Kind)] = &[
    ("Queries.invoice", "id", K::Invoice),
    ("Queries.stocktake", "id", K::Stocktake),
    ("Queries.stocktakeLines", "stocktakeId", K::Stocktake),
    ("Queries.items", "filter.notInRecord.id", K::Record),
    ("Queries.requisitionLineChart", "requestRequisitionLineId", K::RequisitionLine),
    ("Queries.requisitionLineForecastPreview", "input.requisitionId", K::Requisition),
    ("Queries.responseRequisitionStats", "requisitionLineId", K::RequisitionLine),
    ("Queries.generateSupplierReturnLines", "input.returnId", K::Invoice),
    ("Queries.generateCustomerReturnLines", "input.existingLinesInput.returnId", K::Invoice),
    ("Queries.requisition", "id", K::Requisition),
    ("Queries.generateReport", "dataId", K::Record),
    ("Queries.generateReportDefinition", "dataId", K::Record),
    ("Queries.prescriptionRequest", "id", K::PrescriptionRequest),
    ("Queries.stockRelocation", "id", K::StockRelocation),
    ("Queries.stockRelocationDraftLines", "input.fromLocationId", K::Location),
    ("Queries.repack", "invoiceId", K::Invoice),
    ("Queries.repacksByStockLine", "stockLineId", K::StockLine),
    ("Queries.rAndRForm", "rnrFormId", K::RnRForm),
    ("Queries.purchaseOrder", "id", K::PurchaseOrder),
    ("Queries.purchaseOrderLine", "id", K::PurchaseOrderLine),
    ("Mutations.updateOutboundShipment", "input.id", K::Invoice),
    ("Mutations.updateOutboundShipmentName", "input.id", K::Invoice),
    ("Mutations.deleteOutboundShipment", "id", K::Invoice),
    ("Mutations.duplicateOutboundShipment", "id", K::Invoice),
    ("Mutations.insertInboundShipment", "input.requisitionId", K::Requisition),
    ("Mutations.insertInboundShipment", "input.purchaseOrderId", K::PurchaseOrder),
    ("Mutations.insertInboundShipmentExternal", "input.requisitionId", K::Requisition),
    ("Mutations.updateInboundShipment", "input.id", K::Invoice),
    ("Mutations.updateInboundShipmentExternal", "input.id", K::Invoice),
    ("Mutations.deleteInboundShipment", "input.id", K::Invoice),
    ("Mutations.duplicateInboundShipment", "id", K::Invoice),
    ("Mutations.deleteInboundShipmentExternal", "input.id", K::Invoice),
    ("Mutations.addToOutboundShipmentFromMasterList", "input.shipmentId", K::Invoice),
    ("Mutations.addToInboundShipmentFromMasterList", "input.shipmentId", K::Invoice),
    ("Mutations.updatePrescription", "input.id", K::Invoice),
    ("Mutations.deletePrescription", "id", K::Invoice),
    ("Mutations.insertSupplierReturn", "input.inboundShipmentId", K::Invoice),
    ("Mutations.updateSupplierReturn", "input.id", K::Invoice),
    ("Mutations.updateSupplierReturnOtherParty", "input.id", K::Invoice),
    ("Mutations.updateSupplierReturnLines", "input.supplierReturnId", K::Invoice),
    ("Mutations.updateSupplierReturnLines", "input.supplierReturnLines.id", K::InvoiceLine),
    ("Mutations.deleteSupplierReturn", "id", K::Invoice),
    ("Mutations.insertCustomerReturn", "input.outboundShipmentId", K::Invoice),
    ("Mutations.updateCustomerReturn", "input.id", K::Invoice),
    ("Mutations.updateCustomerReturnLines", "input.customerReturnId", K::Invoice),
    ("Mutations.updateCustomerReturnLines", "input.customerReturnLines.id", K::InvoiceLine),
    ("Mutations.deleteCustomerReturn", "id", K::Invoice),
    ("Mutations.insertOutboundShipmentLine", "input.invoiceId", K::Invoice),
    ("Mutations.updateOutboundShipmentLine", "input.id", K::InvoiceLine),
    ("Mutations.deleteOutboundShipmentLine", "input.id", K::InvoiceLine),
    ("Mutations.insertOutboundShipmentServiceLine", "input.invoiceId", K::Invoice),
    ("Mutations.updateOutboundShipmentServiceLine", "input.id", K::InvoiceLine),
    ("Mutations.deleteOutboundShipmentServiceLine", "input.id", K::InvoiceLine),
    ("Mutations.insertOutboundShipmentUnallocatedLine", "input.invoiceId", K::Invoice),
    ("Mutations.updateOutboundShipmentUnallocatedLine", "input.id", K::InvoiceLine),
    ("Mutations.deleteOutboundShipmentUnallocatedLine", "input.id", K::InvoiceLine),
    ("Mutations.allocateOutboundShipmentUnallocatedLine", "lineId", K::InvoiceLine),
    ("Mutations.saveOutboundShipmentItemLines", "input.invoiceId", K::Invoice),
    ("Mutations.saveOutboundShipmentItemLines", "input.lines.id", K::InvoiceLine),
    ("Mutations.saveOutboundShipmentItemLines", "input.lines.stockLineId", K::StockLine),
    ("Mutations.savePrescriptionItemLines", "input.invoiceId", K::Invoice),
    ("Mutations.savePrescriptionItemLines", "input.lines.id", K::InvoiceLine),
    ("Mutations.savePrescriptionItemLines", "input.lines.stockLineId", K::StockLine),
    ("Mutations.insertInboundShipmentLine", "input.invoiceId", K::Invoice),
    ("Mutations.insertInboundShipmentLine", "input.location", K::Location),
    ("Mutations.insertInboundShipmentExternalLine", "input.invoiceId", K::Invoice),
    ("Mutations.insertInboundShipmentExternalLine", "input.location", K::Location),
    ("Mutations.insertInboundShipmentExternalLine", "input.purchaseOrderLineId", K::PurchaseOrderLine),
    ("Mutations.updateInboundShipmentLine", "input.id", K::InvoiceLine),
    ("Mutations.updateInboundShipmentLine", "input.location", K::Location),
    ("Mutations.updateInboundShipmentExternalLine", "input.id", K::InvoiceLine),
    ("Mutations.updateInboundShipmentExternalLine", "input.location", K::Location),
    ("Mutations.deleteInboundShipmentLine", "input.id", K::InvoiceLine),
    ("Mutations.deleteInboundShipmentExternalLine", "input.id", K::InvoiceLine),
    ("Mutations.insertInboundShipmentServiceLine", "input.invoiceId", K::Invoice),
    ("Mutations.insertInboundShipmentExternalServiceLine", "input.invoiceId", K::Invoice),
    ("Mutations.updateInboundShipmentServiceLine", "input.id", K::InvoiceLine),
    ("Mutations.updateInboundShipmentExternalServiceLine", "input.id", K::InvoiceLine),
    ("Mutations.deleteInboundShipmentServiceLine", "input.id", K::InvoiceLine),
    ("Mutations.deleteInboundShipmentExternalServiceLine", "input.id", K::InvoiceLine),
    ("Mutations.insertPrescriptionLine", "input.invoiceId", K::Invoice),
    ("Mutations.updatePrescriptionLine", "input.id", K::InvoiceLine),
    ("Mutations.deletePrescriptionLine", "input.id", K::InvoiceLine),
    ("Mutations.insertStocktake", "input.locationId", K::Location),
    ("Mutations.updateStocktake", "input.id", K::Stocktake),
    ("Mutations.deleteStocktake", "input.id", K::Stocktake),
    ("Mutations.insertStocktakeLine", "input.stocktakeId", K::Stocktake),
    ("Mutations.insertStocktakeLine", "input.stockLineId", K::StockLine),
    ("Mutations.insertStocktakeLine", "input.location", K::Location),
    ("Mutations.updateStocktakeLine", "input.id", K::StocktakeLine),
    ("Mutations.updateStocktakeLine", "input.location", K::Location),
    ("Mutations.deleteStocktakeLine", "input.id", K::StocktakeLine),
    ("Mutations.batchInboundShipment", "input.insertInboundShipments.requisitionId", K::Requisition),
    ("Mutations.batchInboundShipment", "input.insertInboundShipments.purchaseOrderId", K::PurchaseOrder),
    ("Mutations.batchInboundShipment", "input.insertInboundShipmentLines.invoiceId", K::Invoice),
    ("Mutations.batchInboundShipment", "input.insertInboundShipmentLines.location", K::Location),
    ("Mutations.batchInboundShipment", "input.insertInboundShipmentLines.purchaseOrderLineId", K::PurchaseOrderLine),
    ("Mutations.batchInboundShipment", "input.insertFromInternalOrderLines.invoiceId", K::Invoice),
    ("Mutations.batchInboundShipment", "input.insertFromInternalOrderLines.requisitionLineId", K::RequisitionLine),
    ("Mutations.batchInboundShipment", "input.updateInboundShipmentLines.id", K::InvoiceLine),
    ("Mutations.batchInboundShipment", "input.updateInboundShipmentLines.location", K::Location),
    ("Mutations.batchInboundShipment", "input.deleteInboundShipmentLines.id", K::InvoiceLine),
    ("Mutations.batchInboundShipment", "input.insertInboundShipmentServiceLines.invoiceId", K::Invoice),
    ("Mutations.batchInboundShipment", "input.updateInboundShipmentServiceLines.id", K::InvoiceLine),
    ("Mutations.batchInboundShipment", "input.deleteInboundShipmentServiceLines.id", K::InvoiceLine),
    ("Mutations.batchInboundShipment", "input.updateInboundShipments.id", K::Invoice),
    ("Mutations.batchInboundShipment", "input.deleteInboundShipments.id", K::Invoice),
    ("Mutations.batchInboundShipmentExternal", "input.insertInboundShipments.requisitionId", K::Requisition),
    ("Mutations.batchInboundShipmentExternal", "input.insertInboundShipments.purchaseOrderId", K::PurchaseOrder),
    ("Mutations.batchInboundShipmentExternal", "input.insertInboundShipmentLines.invoiceId", K::Invoice),
    ("Mutations.batchInboundShipmentExternal", "input.insertInboundShipmentLines.location", K::Location),
    ("Mutations.batchInboundShipmentExternal", "input.insertInboundShipmentLines.purchaseOrderLineId", K::PurchaseOrderLine),
    ("Mutations.batchInboundShipmentExternal", "input.insertFromInternalOrderLines.invoiceId", K::Invoice),
    ("Mutations.batchInboundShipmentExternal", "input.insertFromInternalOrderLines.requisitionLineId", K::RequisitionLine),
    ("Mutations.batchInboundShipmentExternal", "input.updateInboundShipmentLines.id", K::InvoiceLine),
    ("Mutations.batchInboundShipmentExternal", "input.updateInboundShipmentLines.location", K::Location),
    ("Mutations.batchInboundShipmentExternal", "input.deleteInboundShipmentLines.id", K::InvoiceLine),
    ("Mutations.batchInboundShipmentExternal", "input.insertInboundShipmentServiceLines.invoiceId", K::Invoice),
    ("Mutations.batchInboundShipmentExternal", "input.updateInboundShipmentServiceLines.id", K::InvoiceLine),
    ("Mutations.batchInboundShipmentExternal", "input.deleteInboundShipmentServiceLines.id", K::InvoiceLine),
    ("Mutations.batchInboundShipmentExternal", "input.updateInboundShipments.id", K::Invoice),
    ("Mutations.batchInboundShipmentExternal", "input.deleteInboundShipments.id", K::Invoice),
    ("Mutations.batchOutboundShipment", "input.insertOutboundShipmentLines.invoiceId", K::Invoice),
    ("Mutations.batchOutboundShipment", "input.insertOutboundShipmentLines.stockLineId", K::StockLine),
    ("Mutations.batchOutboundShipment", "input.updateOutboundShipmentLines.id", K::InvoiceLine),
    ("Mutations.batchOutboundShipment", "input.updateOutboundShipmentLines.stockLineId", K::StockLine),
    ("Mutations.batchOutboundShipment", "input.deleteOutboundShipmentLines.id", K::InvoiceLine),
    ("Mutations.batchOutboundShipment", "input.insertOutboundShipmentServiceLines.invoiceId", K::Invoice),
    ("Mutations.batchOutboundShipment", "input.updateOutboundShipmentServiceLines.id", K::InvoiceLine),
    ("Mutations.batchOutboundShipment", "input.deleteOutboundShipmentServiceLines.id", K::InvoiceLine),
    ("Mutations.batchOutboundShipment", "input.insertOutboundShipmentUnallocatedLines.invoiceId", K::Invoice),
    ("Mutations.batchOutboundShipment", "input.updateOutboundShipmentUnallocatedLines.id", K::InvoiceLine),
    ("Mutations.batchOutboundShipment", "input.deleteOutboundShipmentUnallocatedLines.id", K::InvoiceLine),
    ("Mutations.batchOutboundShipment", "input.allocatedOutboundShipmentUnallocatedLines", K::InvoiceLine),
    ("Mutations.batchOutboundShipment", "input.updateOutboundShipments.id", K::Invoice),
    ("Mutations.batchOutboundShipment", "input.deleteOutboundShipments", K::Invoice),
    ("Mutations.batchRequestRequisition", "input.insertRequestRequisitionLines.requisitionId", K::Requisition),
    ("Mutations.batchRequestRequisition", "input.updateRequestRequisitionLines.id", K::RequisitionLine),
    ("Mutations.batchRequestRequisition", "input.deleteRequestRequisitionLines.id", K::RequisitionLine),
    ("Mutations.batchRequestRequisition", "input.updateRequestRequisitions.id", K::Requisition),
    ("Mutations.batchRequestRequisition", "input.deleteRequestRequisitions.id", K::Requisition),
    ("Mutations.batchResponseRequisition", "input.deleteResponseRequisitionLines.id", K::RequisitionLine),
    ("Mutations.batchResponseRequisition", "input.deleteResponseRequisitions.id", K::Requisition),
    ("Mutations.batchStocktake", "input.insertStocktakes.locationId", K::Location),
    ("Mutations.batchStocktake", "input.insertStocktakeLines.stocktakeId", K::Stocktake),
    ("Mutations.batchStocktake", "input.insertStocktakeLines.stockLineId", K::StockLine),
    ("Mutations.batchStocktake", "input.insertStocktakeLines.location", K::Location),
    ("Mutations.batchStocktake", "input.updateStocktakeLines.id", K::StocktakeLine),
    ("Mutations.batchStocktake", "input.updateStocktakeLines.location", K::Location),
    ("Mutations.batchStocktake", "input.deleteStocktakeLines.id", K::StocktakeLine),
    ("Mutations.batchStocktake", "input.updateStocktakes.id", K::Stocktake),
    ("Mutations.batchStocktake", "input.deleteStocktakes.id", K::Stocktake),
    ("Mutations.batchPrescription", "input.insertPrescriptionLines.invoiceId", K::Invoice),
    ("Mutations.batchPrescription", "input.insertPrescriptionLines.stockLineId", K::StockLine),
    ("Mutations.batchPrescription", "input.updatePrescriptionLines.id", K::InvoiceLine),
    ("Mutations.batchPrescription", "input.updatePrescriptionLines.stockLineId", K::StockLine),
    ("Mutations.batchPrescription", "input.deletePrescriptionLines.id", K::InvoiceLine),
    ("Mutations.batchPrescription", "input.setPrescribedQuantity.invoiceId", K::Invoice),
    ("Mutations.batchPrescription", "input.updatePrescriptions.id", K::Invoice),
    ("Mutations.batchPrescription", "input.deletePrescriptions", K::Invoice),
    ("Mutations.updateRequestRequisition", "input.id", K::Requisition),
    ("Mutations.deleteRequestRequisition", "input.id", K::Requisition),
    ("Mutations.useSuggestedQuantity", "input.requestRequisitionId", K::Requisition),
    ("Mutations.addFromMasterList", "input.requestRequisitionId", K::Requisition),
    ("Mutations.responseAddFromMasterList", "input.responseRequisitionId", K::Requisition),
    ("Mutations.updateResponseRequisition", "input.id", K::Requisition),
    ("Mutations.deleteResponseRequisition", "input.id", K::Requisition),
    ("Mutations.supplyRequestedQuantity", "input.responseRequisitionId", K::Requisition),
    ("Mutations.createRequisitionShipment", "input.responseRequisitionId", K::Requisition),
    ("Mutations.updateIndicatorValue", "input.id", K::IndicatorValue),
    ("Mutations.insertRequestRequisitionLine", "input.requisitionId", K::Requisition),
    ("Mutations.updateRequestRequisitionLine", "input.id", K::RequisitionLine),
    ("Mutations.deleteRequestRequisitionLine", "input.id", K::RequisitionLine),
    ("Mutations.refreshAncillaryItems", "input.requisitionId", K::Requisition),
    ("Mutations.insertResponseRequisitionLine", "input.requisitionId", K::Requisition),
    ("Mutations.updateResponseRequisitionLine", "input.id", K::RequisitionLine),
    ("Mutations.deleteResponseRequisitionLine", "input.id", K::RequisitionLine),
    ("Mutations.insertStockLine", "input.location", K::Location),
    ("Mutations.updateStockLine", "input.id", K::StockLine),
    ("Mutations.updateStockLine", "input.location", K::Location),
    ("Mutations.updatePrescriptionRequest", "input.id", K::PrescriptionRequest),
    ("Mutations.deletePrescriptionRequest", "id", K::PrescriptionRequest),
    ("Mutations.upsertPrescriptionRequestLine", "input.id", K::PrescriptionRequestLine),
    ("Mutations.upsertPrescriptionRequestLine", "input.prescriptionRequestId", K::PrescriptionRequest),
    ("Mutations.deletePrescriptionRequestLine", "id", K::PrescriptionRequestLine),
    ("Mutations.batchPrescriptionRequest", "input.deletePrescriptionRequests", K::PrescriptionRequest),
    ("Mutations.batchPrescriptionRequest", "input.deletePrescriptionRequestLines", K::PrescriptionRequestLine),
    ("Mutations.batchStockRelocationLine", "input.upsert.stockLineId", K::StockLine),
    ("Mutations.batchStockRelocationLine", "input.delete", K::StockRelocationLine),
    ("Mutations.insertRepack", "input.stockLineId", K::StockLine),
    ("Mutations.updateRnrForm", "input.id", K::RnRForm),
    ("Mutations.updateRnrForm", "input.lines.id", K::RnRFormLine),
    ("Mutations.finaliseRnrForm", "input.id", K::RnRForm),
    ("Mutations.deleteRnrForm", "input.id", K::RnRForm),
    ("Mutations.insertVaccination", "input.stockLineId", K::StockLine),
    ("Mutations.updateVaccination", "input.stockLineId", K::StockLine),
    ("Mutations.insertPluginData", "input.storeId", K::Store),
    ("Mutations.updatePluginData", "input.id", K::PluginData),
    ("Mutations.updatePluginData", "input.storeId", K::Store),
    ("Mutations.deletePluginData", "id", K::PluginData),
    ("Mutations.createInventoryAdjustment", "input.stockLineId", K::StockLine),
    ("ItemNode.stats", "storeId", K::Store),
    ("ItemNode.availableBatches", "storeId", K::Store),
    ("ItemNode.availableStockOnHand", "storeId", K::Store),
    ("ItemNode.stockOnHand", "storeId", K::Store),
    ("ItemNode.masterLists", "storeId", K::Store),
    ("ItemNode.itemStoreProperties", "storeId", K::Store),
    ("ItemNode.programs", "storeId", K::Store),
    ("IndicatorLineNode.customerIndicatorInfo", "storeId", K::Store),
    ("IndicatorColumnNode.value", "storeId", K::Store),
];

/// The most entries [`NOT_YET_EXECUTED`] may have. Lower it as entries are removed.
const NOT_YET_EXECUTED_MAX: usize = 210;

#[derive(Debug, Clone, Copy)]
enum Expect {
    /// Refused, with this text somewhere in the refusal (the error's type or details)
    Refused(&'static str),
    /// Answered with nothing: an empty list or connector
    Empty,
}

/// A call made as a store A user, naming store B's record by the id argument `arg` of
/// `field`. `@name` in the query is replaced by the mock record's id (see [`mock_ids`]).
struct Case {
    field: &'static str,
    arg: &'static str,
    query: &'static str,
    expect: Expect,
}

/// The ids `@name` stands for in [`EXECUTED`]'s queries: `b_…` is store B's, `a_…` store A's.
fn mock_ids() -> Vec<(&'static str, String)> {
    vec![
        (
            "@b_tender_document_version",
            mock_store_b_tender_document_version().id,
        ),
        ("@b_tender_supplier", mock_store_b_tender_supplier().id),
        ("@b_tender_quote", mock_store_b_tender_quote().id),
        ("@b_tender_line", mock_store_b_tender_line().id),
        ("@b_tender", mock_store_b_tender().id),
        (
            "@a_tender_in_evaluation",
            mock_store_a_tender_in_evaluation().id,
        ),
        ("@a_tender", mock_store_a_tender().id),
        (
            "@b_prescription_service_line",
            mock_store_b_prescription_service_line().id,
        ),
        ("@b_prescription", mock_store_b_prescription().id),
        ("@b_location", mock_location_in_another_store().id),
        ("@b_sensor", mock_sensor_in_another_store().id),
        ("@b_breach", mock_temperature_breach_2().id),
        ("@b_order_line", mock_store_b_purchase_order_line().id),
        ("@b_order", mock_purchase_order_d().id),
        ("@b_requisition", mock_store_b_response_requisition().id),
        (
            "@b_relocation_line",
            mock_store_b_stock_relocation_line().id,
        ),
        ("@b_relocation", mock_store_b_stock_relocation().id),
        ("@b_asset", mock_store_b_asset().id),
        ("@b_stock_line", mock_item_b_stock_line_a().id),
        (
            "@b_outbound_line",
            mock_outbound_shipment_a_invoice_lines()[0].id.clone(),
        ),
        ("@b_store", mock_store_b().id),
        ("@b_vvm_log", mock_store_b_vvm_status_log().id),
        ("@a_relocation", mock_store_a_stock_relocation().id),
        ("@a_sensor", mock_sensor_1().id),
        ("@a_asset", mock_asset_b().id),
        ("@a_shipment", mock_inbound_shipment_c().id),
        ("@a_location", mock_location_1().id),
        ("@a_stock_line", mock_stock_line_a().id),
        // `…_line` before the id it starts with, as tokens are replaced in order
        ("@a_outbound_line", mock_store_a_outbound_shipment_line().id),
        ("@a_outbound", mock_outbound_shipment_e().id),
        (
            "@a_prescription_line",
            mock_prescription_a_invoice_line_a().id,
        ),
        ("@a_prescription", mock_prescription_a().id),
        ("@a_supplier_return", mock_supplier_return_a().id),
        ("@vvm_status", mock_vvm_status_a().id),
        ("@item_a", mock_item_a().id),
    ]
}

/// The `StoreOwned` ids this test calls with store B's record, from store A.
#[rustfmt::skip]
const EXECUTED: &[Case] = &[
    Case {
        field: "Queries.draftStockOutLines",
        arg: "invoiceId",
        query: r#"query { draftStockOutLines(storeId: "store_a", itemId: "@item_a", invoiceId: "@b_prescription") { __typename } }"#,
        expect: Expect::Refused("Invoice not found"),
    },
    Case {
        field: "Mutations.updateLocation",
        arg: "input.id",
        query: r#"mutation { updateLocation(storeId: "store_a", input: { id: "@b_location" }) { __typename ... on UpdateLocationError { error { __typename } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Mutations.deleteLocation",
        arg: "input.id",
        query: r#"mutation { deleteLocation(storeId: "store_a", input: { id: "@b_location" }) { __typename ... on DeleteLocationError { error { __typename } } } }"#,
        expect: Expect::Refused("LocationDoesNotExist"),
    },
    Case {
        field: "Mutations.updateSensor",
        arg: "input.id",
        query: r#"mutation { updateSensor(storeId: "store_a", input: { id: "@b_sensor" }) { __typename ... on UpdateSensorError { error { __typename } } } }"#,
        expect: Expect::Refused("SensorDoesNotExist"),
    },
    Case {
        field: "Mutations.updateSensor",
        arg: "input.locationId",
        query: r#"mutation { updateSensor(storeId: "store_a", input: { id: "@a_sensor", locationId: { value: "@b_location" } }) { __typename ... on UpdateSensorError { error { __typename } } } }"#,
        expect: Expect::Refused("LocationDoesNotExist"),
    },
    Case {
        field: "Mutations.updateTemperatureBreach",
        arg: "input.id",
        query: r#"mutation { updateTemperatureBreach(storeId: "store_a", input: { id: "@b_breach", unacknowledged: false, comment: "Checked" }) { __typename } }"#,
        expect: Expect::Refused("TemperatureBreachDoesNotExist"),
    },
    Case {
        field: "Mutations.updatePurchaseOrder",
        arg: "input.id",
        query: r#"mutation { updatePurchaseOrder(storeId: "store_a", input: { id: "@b_order" }) { __typename ... on UpdatePurchaseOrderError { error { __typename } } } }"#,
        expect: Expect::Refused("PurchaseOrderDoesNotExist"),
    },
    Case {
        field: "Mutations.deletePurchaseOrder",
        arg: "id",
        query: r#"mutation { deletePurchaseOrder(storeId: "store_a", id: "@b_order") { __typename ... on DeletePurchaseOrderError { error { __typename } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Mutations.deletePurchaseOrderLines",
        arg: "ids",
        query: r#"mutation { deletePurchaseOrderLines(storeId: "store_a", ids: ["@b_order_line"]) { id response { __typename ... on DeletePurchaseOrderLineError { error { __typename } } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Mutations.updatePurchaseOrderLine",
        arg: "input.id",
        query: r#"mutation { updatePurchaseOrderLine(storeId: "store_a", input: { id: "@b_order_line" }) { __typename ... on UpdatePurchaseOrderLineError { error { __typename } } } }"#,
        expect: Expect::Refused("PurchaseOrderLineNotFound"),
    },
    Case {
        field: "Mutations.insertPurchaseOrderLine",
        arg: "input.purchaseOrderId",
        query: r#"mutation { insertPurchaseOrderLine(storeId: "store_a", input: { id: "new_purchase_order_line", purchaseOrderId: "@b_order", itemIdOrCode: "@item_a" }) { __typename ... on InsertPurchaseOrderLineError { error { __typename } } } }"#,
        expect: Expect::Refused("ForeignKeyError"),
    },
    Case {
        field: "Mutations.addToPurchaseOrderFromMasterList",
        arg: "input.purchaseOrderId",
        query: r#"mutation { addToPurchaseOrderFromMasterList(storeId: "store_a", input: { purchaseOrderId: "@b_order", masterListId: "master_list_filter_test" }) { __typename ... on AddToPurchaseOrderFromMasterListError { error { __typename } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Mutations.insertInboundShipmentExternal",
        arg: "input.purchaseOrderId",
        query: r#"mutation { insertInboundShipmentExternal(storeId: "store_a", input: { id: "new_inbound_shipment", otherPartyId: "name_store_b", purchaseOrderId: "@b_order" }) { __typename ... on InsertInboundShipmentError { error { __typename } } } }"#,
        expect: Expect::Refused("PurchaseOrderDoesNotExist"),
    },
    Case {
        field: "Mutations.insertInboundShipmentLine",
        arg: "input.purchaseOrderLineId",
        query: r#"mutation { insertInboundShipmentLine(storeId: "store_a", input: { id: "new_inbound_line", invoiceId: "@a_shipment", itemId: "@item_a", packSize: 1, costPricePerPack: 0, sellPricePerPack: 0, numberOfPacks: 1, purchaseOrderLineId: "@b_order_line" }) { __typename ... on InsertInboundShipmentLineError { error { __typename } } } }"#,
        expect: Expect::Refused("PurchaseOrderLineNotFromLinkedOrder"),
    },
    Case {
        field: "Mutations.insertRequestFromResponseRequisition",
        arg: "input.responseRequisitionId",
        query: r#"mutation { insertRequestFromResponseRequisition(storeId: "store_a", input: { id: "new_request_requisition", responseRequisitionId: "@b_requisition", otherPartyId: "name_store_b" }) { __typename ... on InsertFromResponseRequisitionError { error { __typename } } } }"#,
        expect: Expect::Refused("NotThisStoreRequisition"),
    },
    Case {
        field: "Mutations.batchStockRelocationLine",
        arg: "input.upsert.id",
        query: r#"mutation { batchStockRelocationLine(storeId: "store_a", input: { upsert: [{ id: "@b_relocation_line", stockRelocationId: "@a_relocation", stockLineId: "@a_stock_line", numberOfPacks: 1 }] }) { upsert { id response { __typename ... on UpsertStockRelocationLineError { error { __typename } } } } } }"#,
        expect: Expect::Refused("LineBelongsToAnotherRelocation"),
    },
    Case {
        field: "Mutations.batchStockRelocationLine",
        arg: "input.upsert.stockRelocationId",
        query: r#"mutation { batchStockRelocationLine(storeId: "store_a", input: { upsert: [{ id: "new_relocation_line", stockRelocationId: "@b_relocation", stockLineId: "@a_stock_line", numberOfPacks: 1 }] }) { upsert { id response { __typename ... on UpsertStockRelocationLineError { error { __typename } } } } } }"#,
        expect: Expect::Refused("StockRelocationDoesNotExist"),
    },
    Case {
        field: "Mutations.batchStockRelocationLine",
        arg: "input.upsert.destinationLocationId",
        query: r#"mutation { batchStockRelocationLine(storeId: "store_a", input: { upsert: [{ id: "new_relocation_line", stockRelocationId: "@a_relocation", stockLineId: "@a_stock_line", numberOfPacks: 1, destinationLocationId: "@b_location" }] }) { upsert { id response { __typename ... on UpsertStockRelocationLineError { error { __typename } } } } } }"#,
        expect: Expect::Refused("DestinationLocationDoesNotExist"),
    },
    Case {
        field: "Mutations.updateStockRelocation",
        arg: "input.id",
        query: r#"mutation { updateStockRelocation(storeId: "store_a", input: { id: "@b_relocation" }) { __typename ... on UpdateStockRelocationError { error { __typename } } } }"#,
        expect: Expect::Refused("StockRelocationDoesNotExist"),
    },
    Case {
        field: "Mutations.deleteStockRelocation",
        arg: "input.id",
        query: r#"mutation { deleteStockRelocation(storeId: "store_a", input: { id: "@b_relocation" }) { __typename } }"#,
        expect: Expect::Refused("RelocationDoesNotExist"),
    },
    Case {
        field: "Mutations.deleteStockRelocations",
        arg: "ids",
        query: r#"mutation { deleteStockRelocations(storeId: "store_a", ids: ["@b_relocation"]) { __typename } }"#,
        expect: Expect::Refused("RelocationDoesNotExist"),
    },
    Case {
        field: "Mutations.insertRepack",
        arg: "input.newLocationId",
        query: r#"mutation { insertRepack(storeId: "store_a", input: { stockLineId: "@a_stock_line", numberOfPacks: 2, newPackSize: 2, newLocationId: "@b_location" }) { __typename ... on InsertRepackError { error { __typename } } } }"#,
        expect: Expect::Refused("LocationDoesNotExist"),
    },
    Case {
        field: "Queries.stockRelocationDraftLines",
        arg: "input.stockRelocationLineId",
        query: r#"query { stockRelocationDraftLines(storeId: "store_a", input: { stockRelocationLineId: "@b_relocation_line" }) { id stockLineId } }"#,
        expect: Expect::Empty,
    },
    Case {
        field: "Queries.generateCustomerReturnLines",
        arg: "input.outboundShipmentLineIds",
        query: r#"query { generateCustomerReturnLines(storeId: "store_a", input: { outboundShipmentLineIds: ["@b_outbound_line"] }) { __typename ... on GeneratedCustomerReturnLineConnector { totalCount nodes { id } } } }"#,
        expect: Expect::Empty,
    },
    Case {
        field: "Queries.generateSupplierReturnLines",
        arg: "input.stockLineIds",
        query: r#"query { generateSupplierReturnLines(storeId: "store_a", input: { stockLineIds: ["@b_stock_line"] }) { __typename ... on SupplierReturnLineConnector { totalCount nodes { id } } } }"#,
        expect: Expect::Empty,
    },
    Case {
        field: "Mutations.insertAssetLog",
        arg: "input.assetId",
        query: r#"mutation { insertAssetLog(storeId: "store_a", input: { id: "new_asset_log", assetId: "@b_asset", status: FUNCTIONING }) { __typename ... on InsertAssetLogError { error { __typename } } } }"#,
        expect: Expect::Refused("AssetDoesNotExist"),
    },
    Case {
        field: "Mutations.updateAsset",
        arg: "input.id",
        query: r#"mutation { updateAsset(storeId: "store_a", input: { id: "@b_asset" }) { __typename ... on UpdateAssetError { error { __typename } } } }"#,
        expect: Expect::Refused("AssetDoesNotExist"),
    },
    Case {
        field: "Mutations.deleteAsset",
        arg: "assetId",
        query: r#"mutation { deleteAsset(storeId: "store_a", assetId: "@b_asset") { __typename ... on DeleteAssetError { error { __typename } } } }"#,
        expect: Expect::Refused("AssetDoesNotExist"),
    },
    Case {
        field: "Mutations.insertAsset",
        arg: "input.storeId",
        query: r#"mutation { insertAsset(storeId: "store_a", input: { id: "new_asset", assetNumber: "new_asset", storeId: "@b_store" }) { __typename ... on InsertAssetError { error { __typename } } } }"#,
        expect: Expect::Refused("AssetDoesNotBelongToCurrentStore"),
    },
    Case {
        field: "Mutations.updateAsset",
        arg: "input.storeId",
        query: r#"mutation { updateAsset(storeId: "store_a", input: { id: "@a_asset", storeId: { value: "@b_store" } }) { __typename ... on UpdateAssetError { error { __typename } } } }"#,
        expect: Expect::Refused("AssetDoesNotBelongToCurrentStore"),
    },
    Case {
        field: "Mutations.updateAsset",
        arg: "input.locationIds",
        query: r#"mutation { updateAsset(storeId: "store_a", input: { id: "@a_asset", locationIds: ["@b_location"] }) { __typename ... on UpdateAssetError { error { __typename } } } }"#,
        expect: Expect::Refused("LocationDoesNotBelongToCurrentStore"),
    },
    Case {
        field: "Queries.getVvmStatusLogByStockLine",
        arg: "stockLineId",
        query: r#"query { getVvmStatusLogByStockLine(storeId: "store_a", stockLineId: "@b_stock_line") { __typename ... on VvmstatusLogConnector { nodes { id } } } }"#,
        expect: Expect::Empty,
    },
    Case {
        field: "Mutations.insertVvmStatusLog",
        arg: "input.stockLineId",
        query: r#"mutation { insertVvmStatusLog(storeId: "store_a", input: { id: "new_vvm_status_log", statusId: "@vvm_status", stockLineId: "@b_stock_line" }) { __typename } }"#,
        expect: Expect::Refused("StockLineDoesNotExist"),
    },
    Case {
        field: "Mutations.updateVvmStatusLog",
        arg: "input.id",
        query: r#"mutation { updateVvmStatusLog(storeId: "store_a", input: { id: "@b_vvm_log", comment: "changed" }) { __typename } }"#,
        expect: Expect::Refused("VVMStatusLogDoesNotExist"),
    },
    Case {
        field: "Mutations.insertOutboundShipmentLine",
        arg: "input.stockLineId",
        query: r#"mutation { insertOutboundShipmentLine(storeId: "store_a", input: { id: "new_outbound_line", invoiceId: "@a_outbound", stockLineId: "@b_stock_line", numberOfPacks: 1 }) { __typename ... on InsertOutboundShipmentLineError { error { __typename ... on ForeignKeyError { key } } } } }"#,
        expect: Expect::Refused(r#""key":"stockLineId""#),
    },
    Case {
        field: "Mutations.updateOutboundShipmentLine",
        arg: "input.stockLineId",
        query: r#"mutation { updateOutboundShipmentLine(storeId: "store_a", input: { id: "@a_outbound_line", stockLineId: "@b_stock_line" }) { __typename ... on UpdateOutboundShipmentLineError { error { __typename ... on ForeignKeyError { key } } } } }"#,
        expect: Expect::Refused(r#""key":"stockLineId""#),
    },
    Case {
        field: "Mutations.insertPrescriptionLine",
        arg: "input.stockLineId",
        query: r#"mutation { insertPrescriptionLine(storeId: "store_a", input: { id: "new_prescription_line", invoiceId: "@a_prescription", stockLineId: "@b_stock_line", numberOfPacks: 1 }) { __typename ... on InsertPrescriptionLineError { error { __typename ... on ForeignKeyError { key } } } } }"#,
        expect: Expect::Refused(r#""key":"stockLineId""#),
    },
    Case {
        field: "Mutations.updatePrescriptionLine",
        arg: "input.stockLineId",
        query: r#"mutation { updatePrescriptionLine(storeId: "store_a", input: { id: "@a_prescription_line", stockLineId: "@b_stock_line" }) { __typename ... on UpdatePrescriptionLineError { error { __typename ... on ForeignKeyError { key } } } } }"#,
        expect: Expect::Refused(r#""key":"stockLineId""#),
    },
    Case {
        field: "Mutations.insertSupplierReturn",
        arg: "input.supplierReturnLines.stockLineId",
        query: r#"mutation { insertSupplierReturn(storeId: "store_a", input: { id: "new_supplier_return", supplierId: "name_a", supplierReturnLines: [{ id: "new_supplier_return_line", stockLineId: "@b_stock_line", numberOfPacksToReturn: 1 }] }) { __typename ... on InsertSupplierReturnError { error { __typename } } } }"#,
        expect: Expect::Refused("StockLineNotFound"),
    },
    Case {
        field: "Mutations.updateSupplierReturnLines",
        arg: "input.supplierReturnLines.stockLineId",
        query: r#"mutation { updateSupplierReturnLines(storeId: "store_a", input: { supplierReturnId: "@a_supplier_return", supplierReturnLines: [{ id: "new_supplier_return_line", stockLineId: "@b_stock_line", numberOfPacksToReturn: 1 }] }) { __typename } }"#,
        expect: Expect::Refused("StockLineNotFound"),
    },
    Case {
        field: "Mutations.insertPrescriptionServiceLine",
        arg: "input.invoiceId",
        query: r#"mutation { insertPrescriptionServiceLine(storeId: "store_a", input: { id: "new_prescription_service_line", invoiceId: "@b_prescription", totalBeforeTax: 1 }) { __typename ... on InsertPrescriptionServiceLineError { error { __typename } } } }"#,
        expect: Expect::Refused("NotThisStoreInvoice"),
    },
    Case {
        field: "Mutations.updatePrescriptionServiceLine",
        arg: "input.id",
        query: r#"mutation { updatePrescriptionServiceLine(storeId: "store_a", input: { id: "@b_prescription_service_line", totalBeforeTax: 2 }) { __typename ... on UpdatePrescriptionServiceLineError { error { __typename } } } }"#,
        expect: Expect::Refused("NotThisStoreInvoice"),
    },
    Case {
        field: "Mutations.deletePrescriptionServiceLine",
        arg: "input.id",
        query: r#"mutation { deletePrescriptionServiceLine(storeId: "store_a", input: { id: "@b_prescription_service_line" }) { __typename ... on DeletePrescriptionServiceLineError { error { __typename } } } }"#,
        expect: Expect::Refused("NotThisStoreInvoice"),
    },
    Case {
        field: "Mutations.batchPrescription",
        arg: "input.insertPrescriptionServiceLines.invoiceId",
        query: r#"mutation { batchPrescription(storeId: "store_a", input: { insertPrescriptionServiceLines: [{ id: "new_prescription_service_line", invoiceId: "@b_prescription", totalBeforeTax: 1 }] }) { insertPrescriptionServiceLines { id response { __typename ... on InsertPrescriptionServiceLineError { error { __typename } } } } } }"#,
        expect: Expect::Refused("NotThisStoreInvoice"),
    },
    Case {
        field: "Mutations.batchPrescription",
        arg: "input.updatePrescriptionServiceLines.id",
        query: r#"mutation { batchPrescription(storeId: "store_a", input: { updatePrescriptionServiceLines: [{ id: "@b_prescription_service_line", totalBeforeTax: 2 }] }) { updatePrescriptionServiceLines { id response { __typename ... on UpdatePrescriptionServiceLineError { error { __typename } } } } } }"#,
        expect: Expect::Refused("NotThisStoreInvoice"),
    },
    Case {
        field: "Mutations.batchPrescription",
        arg: "input.deletePrescriptionServiceLines.id",
        query: r#"mutation { batchPrescription(storeId: "store_a", input: { deletePrescriptionServiceLines: [{ id: "@b_prescription_service_line" }] }) { deletePrescriptionServiceLines { id response { __typename ... on DeletePrescriptionServiceLineError { error { __typename } } } } } }"#,
        expect: Expect::Refused("NotThisStoreInvoice"),
    },
];

/// The `StoreOwned` ids of tenders and their parts, which only a central server holds: called,
/// like [`EXECUTED`], as a store A user with store B's record, but on a central server.
#[rustfmt::skip]
const EXECUTED_ON_CENTRAL: &[Case] = &[
    Case {
        field: "Queries.tender",
        arg: "id",
        query: r#"query { tender(storeId: "store_a", id: "@b_tender") { __typename ... on NodeError { error { __typename description } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Queries.tenderConfirmPermission",
        arg: "tenderId",
        query: r#"query { tenderConfirmPermission(storeId: "store_a", tenderId: "@b_tender") { __typename ... on NodeError { error { __typename description } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Queries.tenderEstimatedCosts",
        arg: "input.tenderId",
        query: r#"query { tenderEstimatedCosts(storeId: "store_a", input: { tenderId: "@b_tender", basis: ESTIMATED_PRICE }) { __typename ... on NodeError { error { __typename description } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Queries.tenderEvaluationLine",
        arg: "tenderId",
        query: r#"query { tenderEvaluationLine(storeId: "store_a", tenderId: "@b_tender", tenderLineId: "@b_tender_line") { __typename ... on NodeError { error { __typename description } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Queries.tenderEvaluationLine",
        arg: "tenderLineId",
        query: r#"query { tenderEvaluationLine(storeId: "store_a", tenderId: "@a_tender", tenderLineId: "@b_tender_line") { __typename ... on NodeError { error { __typename description } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Queries.tenderEvaluationLines",
        arg: "tenderId",
        query: r#"query { tenderEvaluationLines(storeId: "store_a", tenderId: "@b_tender") { __typename ... on NodeError { error { __typename description } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Queries.tenderExchangeRates",
        arg: "tenderId",
        query: r#"query { tenderExchangeRates(storeId: "store_a", tenderId: "@b_tender") { __typename ... on NodeError { error { __typename description } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Queries.tenderInvitableSuppliers",
        arg: "tenderId",
        query: r#"query { tenderInvitableSuppliers(storeId: "store_a", tenderId: "@b_tender") { __typename ... on NodeError { error { __typename description } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Queries.tenderLines",
        arg: "tenderId",
        query: r#"query { tenderLines(storeId: "store_a", tenderId: "@b_tender") { __typename ... on NodeError { error { __typename description } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Queries.tenderQuotes",
        arg: "tenderId",
        query: r#"query { tenderQuotes(storeId: "store_a", tenderId: "@b_tender") { __typename ... on NodeError { error { __typename description } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Queries.tenderQuotes",
        arg: "filter.tenderLineId",
        query: r#"query { tenderQuotes(storeId: "store_a", tenderId: "@a_tender", filter: { tenderLineId: "@b_tender_line" }) { __typename ... on NodeError { error { __typename description } } ... on TenderQuoteConnector { nodes { id } } } }"#,
        expect: Expect::Empty,
    },
    Case {
        field: "Queries.tenderQuotes",
        arg: "filter.tenderSupplierId",
        query: r#"query { tenderQuotes(storeId: "store_a", tenderId: "@a_tender", filter: { tenderSupplierId: "@b_tender_supplier" }) { __typename ... on NodeError { error { __typename description } } ... on TenderQuoteConnector { nodes { id } } } }"#,
        expect: Expect::Empty,
    },
    Case {
        field: "Queries.tenderSupplierDocuments",
        arg: "tenderId",
        query: r#"query { tenderSupplierDocuments(storeId: "store_a", tenderId: "@b_tender", tenderSupplierId: "@b_tender_supplier") { __typename ... on NodeError { error { __typename description } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Queries.tenderSupplierDocuments",
        arg: "tenderSupplierId",
        query: r#"query { tenderSupplierDocuments(storeId: "store_a", tenderId: "@a_tender", tenderSupplierId: "@b_tender_supplier") { __typename ... on NodeError { error { __typename description } } ... on TenderDocumentConnector { nodes { id } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Queries.tenderSuppliers",
        arg: "tenderId",
        query: r#"query { tenderSuppliers(storeId: "store_a", tenderId: "@b_tender") { __typename ... on NodeError { error { __typename description } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "TenderNode.documents",
        arg: "tenderSupplierId",
        query: r#"query { documents: tender(storeId: "store_a", id: "@a_tender") { __typename ... on NodeError { error { __typename description } } ... on TenderNode { documents(tenderSupplierId: "@b_tender_supplier") { id } } } }"#,
        expect: Expect::Empty,
    },
    Case {
        field: "TenderNode.documents",
        arg: "tenderQuoteId",
        query: r#"query { documents: tender(storeId: "store_a", id: "@a_tender") { __typename ... on NodeError { error { __typename description } } ... on TenderNode { documents(tenderQuoteId: "@b_tender_quote") { id } } } }"#,
        expect: Expect::Empty,
    },
    Case {
        field: "Mutations.updateTender",
        arg: "input.id",
        query: r#"mutation { updateTender(storeId: "store_a", input: { id: "@b_tender", notes: { value: "changed" } }) { __typename ... on UpdateTenderError { error { __typename } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Mutations.deleteTenders",
        arg: "ids",
        query: r#"mutation { deleteTenders(storeId: "store_a", ids: ["@b_tender"]) { id response { __typename ... on DeleteTenderError { error { __typename } } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Mutations.duplicateTenders",
        arg: "ids",
        query: r#"mutation { duplicateTenders(storeId: "store_a", ids: ["@b_tender"]) { id response { __typename ... on DuplicateTenderError { error { __typename } } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Mutations.confirmTender",
        arg: "input.id",
        query: r#"mutation { confirmTender(storeId: "store_a", input: { id: "@b_tender" }) { __typename ... on ConfirmTenderError { error { __typename } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Mutations.returnTenderToPlanning",
        arg: "input.id",
        query: r#"mutation { returnTenderToPlanning(storeId: "store_a", input: { id: "@b_tender" }) { __typename ... on ReturnTenderToPlanningError { error { __typename } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Mutations.markTenderAsSent",
        arg: "input.id",
        query: r#"mutation { markTenderAsSent(storeId: "store_a", input: { id: "@b_tender" }) { __typename ... on MarkTenderAsSentError { error { __typename } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Mutations.finaliseTender",
        arg: "input.id",
        query: r#"mutation { finaliseTender(storeId: "store_a", input: { id: "@b_tender", reason: WITHDRAWN }) { __typename ... on FinaliseTenderError { error { __typename } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Mutations.uploadTenderToHsh",
        arg: "input.id",
        query: r#"mutation { uploadTenderToHsh(storeId: "store_a", input: { id: "@b_tender" }) { __typename ... on UploadTenderToHshError { error { __typename } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Mutations.checkTenderOnHsh",
        arg: "input.id",
        query: r#"mutation { checkTenderOnHsh(storeId: "store_a", input: { id: "@b_tender" }) { __typename ... on CheckTenderOnHshError { error { __typename } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Mutations.downloadTenderQuotesFromHsh",
        arg: "input.id",
        query: r#"mutation { downloadTenderQuotesFromHsh(storeId: "store_a", input: { id: "@b_tender" }) { __typename ... on DownloadTenderQuotesFromHshError { error { __typename } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Mutations.updateTenderAdvertisingRoute",
        arg: "input.tenderId",
        query: r#"mutation { updateTenderAdvertisingRoute(storeId: "store_a", input: { tenderId: "@b_tender", advertisingRoute: OTHER }) { __typename ... on UpdateTenderAdvertisingRouteError { error { __typename } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Mutations.updateTenderExchangeRates",
        arg: "input.tenderId",
        query: r#"mutation { updateTenderExchangeRates(storeId: "store_a", input: { tenderId: "@b_tender", rates: [{ currencyId: "currency_a", rate: 1, rateDate: "2024-01-01" }] }) { __typename ... on UpdateTenderExchangeRatesError { error { __typename } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Mutations.removeTenderDocumentVersion",
        arg: "input.id",
        query: r#"mutation { removeTenderDocumentVersion(storeId: "store_a", input: { id: "@b_tender_document_version" }) { __typename ... on RemoveTenderDocumentVersionError { error { __typename } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Mutations.insertTenderLine",
        arg: "input.tenderId",
        query: r#"mutation { insertTenderLine(storeId: "store_a", input: { id: "new_tender_line", tenderId: "@b_tender", itemId: "@item_a" }) { __typename ... on InsertTenderLineError { error { __typename } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Mutations.importTenderLines",
        arg: "input.tenderId",
        query: r#"mutation { importTenderLines(storeId: "store_a", input: { tenderId: "@b_tender", fileName: "lines.csv", lines: [{ id: "new_tender_line", itemId: "@item_a" }] }) { __typename ... on ImportTenderLinesError { error { __typename } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Mutations.updateTenderLine",
        arg: "input.id",
        query: r#"mutation { updateTenderLine(storeId: "store_a", input: { id: "@b_tender_line", supplyConditions: { value: "changed" } }) { __typename ... on UpdateTenderLineError { error { __typename } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Mutations.deleteTenderLines",
        arg: "ids",
        query: r#"mutation { deleteTenderLines(storeId: "store_a", ids: ["@b_tender_line"]) { id response { __typename ... on DeleteTenderLineError { error { __typename } } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Mutations.moveTenderLines",
        arg: "input.tenderId",
        query: r#"mutation { moveTenderLines(storeId: "store_a", input: { tenderId: "@b_tender", ids: ["@b_tender_line"], lineNumber: 1 }) { __typename ... on MoveTenderLinesError { error { __typename } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Mutations.moveTenderLines",
        arg: "input.ids",
        query: r#"mutation { moveTenderLines(storeId: "store_a", input: { tenderId: "@a_tender", ids: ["@b_tender_line"], lineNumber: 1 }) { __typename ... on MoveTenderLinesError { error { __typename } } } }"#,
        expect: Expect::Refused("TenderLineNotOnTender"),
    },
    Case {
        field: "Mutations.insertTenderSuppliers",
        arg: "input.tenderId",
        query: r#"mutation { insertTenderSuppliers(storeId: "store_a", input: { tenderId: "@b_tender", suppliers: [{ id: "new_tender_supplier", nameId: "name_a" }] }) { __typename ... on InsertTenderSuppliersError { error { __typename } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Mutations.updateTenderSupplier",
        arg: "input.id",
        query: r#"mutation { updateTenderSupplier(storeId: "store_a", input: { id: "@b_tender_supplier", notes: { value: "changed" } }) { __typename ... on UpdateTenderSupplierError { error { __typename } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Mutations.deleteTenderSuppliers",
        arg: "ids",
        query: r#"mutation { deleteTenderSuppliers(storeId: "store_a", ids: ["@b_tender_supplier"]) { id response { __typename ... on DeleteTenderSupplierError { error { __typename } } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Mutations.updateTenderQuote",
        arg: "input.id",
        query: r#"mutation { updateTenderQuote(storeId: "store_a", input: { id: "@b_tender_quote", supplierComment: { value: "changed" }, reason: "changed" }) { __typename ... on UpdateTenderQuoteError { error { __typename } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Mutations.deleteTenderQuote",
        arg: "input.id",
        query: r#"mutation { deleteTenderQuote(storeId: "store_a", input: { id: "@b_tender_quote", reason: "changed" }) { __typename ... on DeleteTenderQuoteError { error { __typename } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Mutations.evaluateTenderQuote",
        arg: "input.tenderId",
        query: r#"mutation { evaluateTenderQuote(storeId: "store_a", input: { tenderId: "@b_tender", id: "@b_tender_quote", isPreferred: true }) { __typename ... on EvaluateTenderQuoteError { error { __typename } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Mutations.evaluateTenderQuote",
        arg: "input.id",
        query: r#"mutation { evaluateTenderQuote(storeId: "store_a", input: { tenderId: "@a_tender_in_evaluation", id: "@b_tender_quote", isPreferred: true }) { __typename ... on EvaluateTenderQuoteError { error { __typename } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Mutations.updateTenderLineEvaluation",
        arg: "input.tenderId",
        query: r#"mutation { updateTenderLineEvaluation(storeId: "store_a", input: { tenderId: "@b_tender", id: "@b_tender_line", returnToCostOrder: true }) { __typename ... on UpdateTenderLineEvaluationError { error { __typename } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
    Case {
        field: "Mutations.updateTenderLineEvaluation",
        arg: "input.id",
        query: r#"mutation { updateTenderLineEvaluation(storeId: "store_a", input: { tenderId: "@a_tender_in_evaluation", id: "@b_tender_line", returnToCostOrder: true }) { __typename ... on UpdateTenderLineEvaluationError { error { __typename } } } }"#,
        expect: Expect::Refused("RecordNotFound"),
    },
];

/// The schema's type definitions, by name.
struct SchemaTypes(HashMap<String, TypeKind>);

impl SchemaTypes {
    /// The type a field or argument holds, through any lists.
    fn named(ty: &Type) -> String {
        match &ty.base {
            BaseType::Named(name) => name.to_string(),
            BaseType::List(inner) => Self::named(inner),
        }
    }

    fn is_scalar(&self, name: &str) -> bool {
        matches!(self.0.get(name), None | Some(TypeKind::Scalar))
    }

    /// Whether an argument (or, `in_input`, an input object's field) is a record id.
    fn is_id(&self, name: &str, ty: &Type, in_input: bool) -> bool {
        let is_id_name =
            name == "id" || name == "ids" || name.ends_with("Id") || name.ends_with("Ids");
        let type_name = Self::named(ty);
        if type_name == "NullableStringUpdate" {
            return is_id_name || name == "location";
        }
        let string_list =
            matches!(&ty.base, BaseType::List(inner) if Self::named(inner) == "String");
        if in_input && string_list && (name.starts_with("delete") || name.starts_with("allocated"))
        {
            return true;
        }
        is_id_name && self.is_scalar(&type_name)
    }

    /// The id fields of the input object `type_name`, at `path`, and of the inputs it holds.
    fn walk_input(
        &self,
        owner: &str,
        path: &str,
        type_name: &str,
        found: &mut BTreeSet<(String, String)>,
    ) {
        self.walk_input_from(owner, path, type_name, &mut Vec::new(), found);
    }

    fn walk_input_from(
        &self,
        owner: &str,
        path: &str,
        type_name: &str,
        seen: &mut Vec<String>,
        found: &mut BTreeSet<(String, String)>,
    ) {
        let Some(TypeKind::InputObject(input)) = self.0.get(type_name) else {
            return;
        };
        if type_name == "NullableStringUpdate" || seen.iter().any(|s| s == type_name) {
            return;
        }
        seen.push(type_name.to_string());
        for field in &input.fields {
            let field = &field.node;
            let path = format!("{path}.{}", field.name.node);
            if self.is_id(&field.name.node, &field.ty.node, true) {
                found.insert((owner.to_string(), path));
            } else {
                let field_type = Self::named(&field.ty.node);
                self.walk_input_from(owner, &path, &field_type, seen, found);
            }
        }
        seen.pop();
    }
}

/// Every id argument in the operational schema, as (`Type.field`, argument path).
fn schema_id_arguments() -> BTreeSet<(String, String)> {
    let document = parse_schema(operational_schema_sdl()).expect("the schema parses");
    let mut types = HashMap::new();
    let (mut query, mut mutation) = ("Query".to_string(), "Mutation".to_string());
    for definition in document.definitions {
        match definition {
            TypeSystemDefinition::Type(definition) => {
                let definition = definition.node;
                types.insert(definition.name.node.to_string(), definition.kind);
            }
            TypeSystemDefinition::Schema(schema) => {
                if let Some(name) = &schema.node.query {
                    query = name.node.to_string();
                }
                if let Some(name) = &schema.node.mutation {
                    mutation = name.node.to_string();
                }
            }
            TypeSystemDefinition::Directive(_) => {}
        }
    }
    let types = SchemaTypes(types);

    let mut implementers: HashMap<String, Vec<String>> = HashMap::new();
    for (name, kind) in &types.0 {
        if let TypeKind::Object(object) = kind {
            for interface in &object.implements {
                implementers
                    .entry(interface.node.to_string())
                    .or_default()
                    .push(name.clone());
            }
        }
    }

    // Every output type an operation reaches, with the arguments of each of its fields
    let mut found = BTreeSet::new();
    let mut queue = VecDeque::from([query.clone(), mutation.clone()]);
    let mut visited = HashSet::new();
    while let Some(type_name) = queue.pop_front() {
        if !visited.insert(type_name.clone()) {
            continue;
        }
        let fields = match types.0.get(&type_name) {
            Some(TypeKind::Object(object)) => &object.fields,
            Some(TypeKind::Interface(interface)) => {
                queue.extend(implementers.get(&type_name).cloned().unwrap_or_default());
                &interface.fields
            }
            Some(TypeKind::Union(union)) => {
                queue.extend(union.members.iter().map(|member| member.node.to_string()));
                continue;
            }
            _ => continue,
        };
        let is_operation = type_name == query
            || type_name == mutation
            || type_name.ends_with("Queries")
            || type_name.ends_with("Mutations");
        for field in fields {
            let field = &field.node;
            let owner = format!("{type_name}.{}", field.name.node);
            for argument in &field.arguments {
                let argument = &argument.node;
                let name = argument.name.node.as_str();
                if is_operation && name == "storeId" {
                    continue;
                }
                if types.is_id(name, &argument.ty.node, false) {
                    found.insert((owner.clone(), name.to_string()));
                } else {
                    let argument_type = SchemaTypes::named(&argument.ty.node);
                    types.walk_input(&owner, name, &argument_type, &mut found);
                }
            }
            queue.push_back(SchemaTypes::named(&field.ty.node));
        }
    }
    found
}

fn classification() -> BTreeMap<(String, String), Class> {
    let mut classes = BTreeMap::new();
    for (field, arguments) in CLASSIFICATION {
        for (argument, class) in *arguments {
            let previous = classes.insert((field.to_string(), argument.to_string()), *class);
            assert!(previous.is_none(), "{field} {argument} is classified twice");
        }
    }
    classes
}

#[test]
fn every_id_argument_is_classified() {
    let in_schema = schema_id_arguments();
    let classes = classification();

    let unclassified: Vec<_> = in_schema
        .iter()
        .filter(|key| !classes.contains_key(*key))
        .map(|(field, argument)| format!("    {field} {argument}"))
        .collect();
    assert!(
        unclassified.is_empty(),
        "These id arguments aren't classified. Add each to CLASSIFICATION in \
         server/graphql/tests/cross_store.rs: StoreOwned(kind) if it names a store's record \
         (then execute it, in EXECUTED), Shared, NewRecordId or Exempt(reason):\n{}",
        unclassified.join("\n")
    );

    let gone: Vec<_> = classes
        .keys()
        .filter(|key| !in_schema.contains(*key))
        .map(|(field, argument)| format!("    {field} {argument}"))
        .collect();
    assert!(
        gone.is_empty(),
        "These classified id arguments are no longer in the schema; remove them:\n{}",
        gone.join("\n")
    );
}

#[test]
fn not_yet_executed_only_shrinks() {
    let classes = classification();
    let executed: BTreeSet<(String, String)> = EXECUTED
        .iter()
        .chain(EXECUTED_ON_CENTRAL)
        .map(|case| (case.field.to_string(), case.arg.to_string()))
        .collect();

    for case in EXECUTED.iter().chain(EXECUTED_ON_CENTRAL) {
        let key = (case.field.to_string(), case.arg.to_string());
        assert!(
            matches!(classes.get(&key), Some(StoreOwned(_))),
            "EXECUTED has {} {}, which isn't classified StoreOwned",
            case.field,
            case.arg
        );
    }

    let mut backlog = BTreeSet::new();
    for (field, argument, kind) in NOT_YET_EXECUTED {
        let key = (field.to_string(), argument.to_string());
        assert!(
            !executed.contains(&key),
            "{field} {argument} is executed now: remove it from NOT_YET_EXECUTED"
        );
        assert_eq!(
            classes.get(&key),
            Some(&StoreOwned(*kind)),
            "NOT_YET_EXECUTED has {field} {argument} as StoreOwned({kind:?}); CLASSIFICATION \
             doesn't, or it's no longer in the schema"
        );
        assert!(
            backlog.insert(key),
            "{field} {argument} is in NOT_YET_EXECUTED twice"
        );
    }

    let missing: Vec<_> = classes
        .iter()
        .filter(|(key, class)| {
            matches!(class, StoreOwned(_)) && !executed.contains(*key) && !backlog.contains(*key)
        })
        .map(|((field, argument), _)| format!("    {field} {argument}"))
        .collect();
    assert!(
        missing.is_empty(),
        "These StoreOwned ids are neither executed nor in NOT_YET_EXECUTED. Add a case to \
         EXECUTED for each:\n{}",
        missing.join("\n")
    );

    assert!(
        NOT_YET_EXECUTED.len() <= NOT_YET_EXECUTED_MAX,
        "NOT_YET_EXECUTED has {} entries, more than NOT_YET_EXECUTED_MAX ({}): it may only \
         shrink. Execute the new store-owned id instead",
        NOT_YET_EXECUTED.len(),
        NOT_YET_EXECUTED_MAX
    );
}

/// The refusal in a response: resolver errors (validation errors have no `path`, and don't
/// count), or a result whose `__typename` ends in `Error`.
fn refusal(response: &Value) -> Option<String> {
    if let Some(errors) = response["errors"].as_array().filter(|e| !e.is_empty()) {
        return errors
            .iter()
            .all(|error| error.get("path").is_some())
            .then(|| response["errors"].to_string());
    }
    fn has_error_type(value: &Value) -> bool {
        match value {
            Value::Object(map) => map.iter().any(|(key, value)| {
                (key == "__typename" && value.as_str().is_some_and(|t| t.ends_with("Error")))
                    || has_error_type(value)
            }),
            Value::Array(values) => values.iter().any(has_error_type),
            _ => false,
        }
    }
    has_error_type(&response["data"]).then(|| response["data"].to_string())
}

/// Whether a result holds nothing: no list with anything in it, and no count above zero.
fn is_empty(value: &Value) -> bool {
    match value {
        Value::Null => true,
        Value::Array(values) => values.is_empty(),
        Value::Object(map) => map.iter().all(|(key, value)| match key.as_str() {
            "__typename" => true,
            "totalCount" => value.as_u64() == Some(0),
            _ => is_empty(value),
        }),
        _ => false,
    }
}

#[actix_rt::test]
async fn store_owned_ids_refuse_another_store() {
    let (_, connection, _, settings) = setup_graphql_test_with_data(
        Queries::new(),
        Mutations::new(),
        "graphql_cross_store_ids",
        MockDataInserts::all(),
        mock_cross_store_data(),
    )
    .await;
    // Stock relocations aren't in MockData
    let relocations = StockRelocationRowRepository::new(&connection);
    relocations
        .upsert_one(&mock_store_a_stock_relocation())
        .unwrap();
    relocations
        .upsert_one(&mock_store_b_stock_relocation())
        .unwrap();
    StockRelocationLineRowRepository::new(&connection)
        .upsert_one(&mock_store_b_stock_relocation_line())
        .unwrap();
    // Nor are VVM status logs; store A's line is inserted here, as it isn't store B's
    VVMStatusLogRowRepository::new(&connection)
        .upsert_one(&mock_store_b_vvm_status_log())
        .unwrap();
    InvoiceLineRowRepository::new(&connection)
        .upsert_one(&mock_store_a_outbound_shipment_line())
        .unwrap();

    // Nor are tenders and their parts
    insert_tenders(&connection);

    let mut failures = run_cases(&settings, EXECUTED).await;
    // Tenders are run by central stores, so their cases run on a central server
    test_util_set_is_central_server(true);
    failures.extend(run_cases(&settings, EXECUTED_ON_CENTRAL).await);
    assert!(
        failures.is_empty(),
        "Store A reached store B's record:\n{}",
        failures.join("\n")
    );
}

/// Inserts store A's tenders and store B's tender with a line, an invited supplier, a quote and
/// their documents, which `MockData` doesn't hold.
fn insert_tenders(connection: &StorageConnection) {
    let tenders = TenderRowRepository::new(connection);
    tenders.upsert_one(&mock_store_a_tender()).unwrap();
    tenders
        .upsert_one(&mock_store_a_tender_in_evaluation())
        .unwrap();
    tenders.upsert_one(&mock_store_b_tender()).unwrap();
    TenderLineRowRepository::new(connection)
        .upsert_one(&mock_store_b_tender_line())
        .unwrap();
    TenderSupplierRowRepository::new(connection)
        .upsert_one(&mock_store_b_tender_supplier())
        .unwrap();
    TenderQuoteRowRepository::new(connection)
        .upsert_one(&mock_store_b_tender_quote())
        .unwrap();
    TenderDocumentRowRepository::new(connection)
        .upsert_one(&mock_store_b_tender_document())
        .unwrap();
    let documents = TenderDocumentRowRepository::new(connection);
    documents
        .upsert_one(&mock_store_b_tender_quote_document())
        .unwrap();
    let versions = TenderDocumentVersionRowRepository::new(connection);
    versions
        .upsert_one(&mock_store_b_tender_document_version())
        .unwrap();
    versions
        .upsert_one(&mock_store_b_tender_quote_document_version())
        .unwrap();
    // Supplier and quote documents are shown only to a user who can view suppliers' quotes,
    // so the signed-in user (`dummy_user`, as access control is off) can in store A: an empty
    // list of them is then down to the store, not the permission.
    UserAccountRowRepository::new(connection)
        .upsert_one(&UserAccountRow {
            id: "dummy_user".to_string(),
            username: "dummy_user".to_string(),
            ..Default::default()
        })
        .unwrap();
    UserPermissionRowRepository::new(connection)
        .upsert_one(&UserPermissionRow {
            id: "dummy_user_tender_quote_query".to_string(),
            user_id: "dummy_user".to_string(),
            store_id: Some(mock_store_a().id),
            permission: PermissionType::TenderQuoteQuery,
            context_id: None,
        })
        .unwrap();
}

/// Runs each case as a store A user, and describes the ones that reached store B's record.
async fn run_cases(
    settings: &TestGraphqlSettings<Queries, Mutations>,
    cases: &[Case],
) -> Vec<String> {
    let ids = mock_ids();
    let mut failures = Vec::new();
    for case in cases {
        let mut query = case.query.to_string();
        for (token, id) in &ids {
            query = query.replace(token, id);
        }
        assert!(
            !query.contains('@'),
            "{}: unknown @id in {query}",
            case.field
        );
        // run_test_gql_query puts the query in a JSON string as it is
        let response = run_test_gql_query(settings, &query.replace('"', "\\\""), &None, None).await;

        let field = case.field.split('.').next_back().unwrap();
        let passed = match case.expect {
            Expect::Refused(text) => refusal(&response).is_some_and(|r| r.contains(text)),
            Expect::Empty => response.get("errors").is_none() && is_empty(&response["data"][field]),
        };
        if !passed {
            failures.push(format!(
                "{} {} ({:?}):\n    {}",
                case.field, case.arg, case.expect, response
            ));
        }
    }
    failures
}
