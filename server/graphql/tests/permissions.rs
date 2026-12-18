use std::sync::{Arc, Mutex};

use async_graphql::MergedObject;
use graphql_asset::property::AssetPropertiesQueries;
use graphql_asset_catalogue::AssetCatalogueQueries;
use graphql_cold_chain::{ColdChainMutations, ColdChainQueries};
use graphql_core::test_helpers::{setup_graphql_test, setup_graphql_test_with_data};
use repository::{
    InvoiceRow, InvoiceType, PermissionType, StorageConnectionManager, UserPermissionRow,
    UserPermissionRowRepository,
    mock::{
        MockData, MockDataInserts, mock_asset_b, mock_inbound_shipment_a, mock_item_b, mock_name_a,
        mock_outbound_shipment_a, mock_prescription_a, mock_purchase_order_a, mock_store_a,
        mock_store_b, mock_supplier_return_a,
    },
};
use service::{
    auth::{
        AuthError, AuthService, AuthServiceTrait, Resource, ResourceAccessRequest, ValidatedUser,
    },
    auth_data::AuthData,
    service_provider::{ServiceContext, ServiceProvider},
};

use graphql_batch_mutations::BatchMutations;
use graphql_common_medicine::{CommonMedicineMutations, CommonMedicineQueries};
use graphql_general::{GeneralMutations, GeneralQueries};
use graphql_invoice::{InvoiceMutations, InvoiceQueries};
use graphql_invoice_line::{InvoiceLineMutations, InvoiceLineQueries};
use graphql_location::{LocationMutations, LocationQueries};
use graphql_reports::ReportQueries;
use graphql_requisition::{RequisitionMutations, RequisitionQueries};
use graphql_requisition_line::RequisitionLineMutations;
use graphql_stocktake::{StocktakeMutations, StocktakeQueries};
use graphql_stocktake_line::StocktakeLineMutations;
use graphql_vaccine_course::VaccineCourseQueries;

// TODO for some reason Rust complained when using the Full{Query|Mutation} definition from
// lib.rs. As a workaround these defs are copied here. Hopefully this should be possible but I
// gave up on this for now.
#[derive(MergedObject, Default, Clone)]
pub struct FullQuery(
    pub InvoiceQueries,
    pub InvoiceLineQueries,
    pub LocationQueries,
    pub ColdChainQueries,
    pub StocktakeQueries,
    pub GeneralQueries,
    pub RequisitionQueries,
    pub ReportQueries,
    pub CommonMedicineQueries,
    pub AssetCatalogueQueries,
    pub AssetPropertiesQueries,
    pub VaccineCourseQueries,
);

#[derive(MergedObject, Default, Clone)]
pub struct FullMutation(
    pub InvoiceMutations,
    pub InvoiceLineMutations,
    pub LocationMutations,
    pub ColdChainMutations,
    pub StocktakeMutations,
    pub StocktakeLineMutations,
    pub BatchMutations,
    pub RequisitionMutations,
    pub RequisitionLineMutations,
    pub GeneralMutations,
    pub CommonMedicineMutations,
);

pub fn full_query() -> FullQuery {
    FullQuery(
        InvoiceQueries,
        InvoiceLineQueries,
        LocationQueries,
        ColdChainQueries,
        StocktakeQueries,
        GeneralQueries,
        RequisitionQueries,
        ReportQueries,
        CommonMedicineQueries,
        AssetCatalogueQueries,
        AssetPropertiesQueries,
        VaccineCourseQueries,
    )
}

pub fn full_mutation() -> FullMutation {
    FullMutation(
        InvoiceMutations,
        InvoiceLineMutations,
        LocationMutations,
        ColdChainMutations,
        StocktakeMutations,
        StocktakeLineMutations,
        BatchMutations,
        RequisitionMutations,
        RequisitionLineMutations,
        GeneralMutations,
        CommonMedicineMutations,
    )
}

#[derive(Clone)]
pub struct TestService {
    expected: ResourceAccessRequest,
    actual: Arc<Mutex<Option<ResourceAccessRequest>>>,
}

struct TestData {
    name: &'static str,
    query: &'static str,
    expected: ResourceAccessRequest,
}

fn resource_mapping_query_test_data() -> Vec<TestData> {
    vec![
        TestData {
            name: "assetCatalogueItem",
            query: r#"query Query {
                  assetCatalogueItem(id: "") { __typename }
                }"#,
            expected: ResourceAccessRequest {
                resource: Resource::QueryAsset,
                store_id: None,
                require_central_standalone: false,
            },
        },
        TestData {
            name: "assetProperties",
            query: r#"query Query {
                  assetProperties { __typename }
                }"#,
            expected: ResourceAccessRequest {
                resource: Resource::QueryAsset,
                store_id: None,
                require_central_standalone: false,
            },
        },
        TestData {
            name: "vaccineCourse",
            query: r#"query Query {
                  vaccineCourse(id: "") { __typename }
                }"#,
            expected: ResourceAccessRequest {
                resource: Resource::QueryVaccineCourse,
                store_id: None,
                require_central_standalone: false,
            },
        },
        TestData {
            name: "vaccineCourseDose",
            query: r#"query Query {
                  vaccineCourseDose(id: "") { __typename }
                }"#,
            expected: ResourceAccessRequest {
                resource: Resource::QueryVaccineCourse,
                store_id: None,
                require_central_standalone: false,
            },
        },
        TestData {
            name: "commonMedicines",
            query: r#"query Query {
                  commonMedicines(storeId: "") {
                    itemId
                  }
                }"#,
            expected: ResourceAccessRequest {
                resource: Resource::QueryCommonMedicines,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            // Without a type, store access is checked before the invoice is looked up (#2603);
            // test_graphql_permissions_by_invoice covers the checks after it.
            name: "invoice",
            query: r#"query Query {
                  invoice(id: "", storeId: "") {
                    ... on InvoiceNode {
                      id
                    }
                  }
                }"#,
            expected: ResourceAccessRequest {
                resource: Resource::StoreAccess,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "invoiceByNumber",
            query: r#"query Query {
                  invoiceByNumber(invoiceNumber: 10, storeId: "", type: OUTBOUND_SHIPMENT) {
                    ... on InvoiceNode {
                      id
                    }
                  }
                }"#,
            expected: ResourceAccessRequest {
                resource: Resource::QueryOutboundShipment,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "outboundShipmentCounts",
            query: r#"query Query {
                outboundShipmentCounts(storeId: "") {
                  notShipped
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::QueryOutboundShipment,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "inboundShipmentCounts",
            query: r#"query Query {
                inboundShipmentCounts(storeId: "") {
                  notDelivered
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::QueryInboundShipment,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "inboundShipmentExternalCounts",
            query: r#"query Query {
                inboundShipmentExternalCounts(storeId: "") {
                  notDelivered
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::QueryInboundShipmentExternal,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "invoiceCounts",
            query: r#"query Query {
                invoiceCounts(storeId: "") {
                  outbound {
                    notShipped
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::InvoiceCount,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "invoices",
            query: r#"query Query {
                invoices(storeId: "") {
                  ... on InvoiceConnector {
                    nodes {
                      id
                    }
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::QueryInvoice,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "items",
            query: r#"query Query {
                items(storeId: "") {
                  ... on ItemConnector {
                    nodes {
                      id
                    }
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::QueryItems,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "locations",
            query: r#"query Query {
                locations(storeId: "") {
                  ... on LocationConnector {
                    nodes {
                      id
                    }
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::QueryLocation,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "sensors",
            query: r#"query Query {
              sensors(storeId: "") {
                ... on SensorConnector {
                  nodes {
                    id
                  }
                }
              }
            }"#,
            expected: ResourceAccessRequest {
                resource: Resource::QuerySensor,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "masterLists",
            query: r#"query Query {
                masterLists(storeId: "") {
                  ... on MasterListConnector {
                    nodes {
                      id
                    }
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::QueryMasterList,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "names",
            query: r#"query Query {
                names(storeId: "") {
                  ... on NameConnector {
                    nodes {
                      id
                    }
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::QueryName,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "printReport",
            query: r#"query Query {
                generateReport(dataId: "", reportId: "", storeId: "") {
                  ... on PrintReportNode {
                    __typename
                    fileId
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::Report,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "reports",
            query: r#"query Query {
                reports(storeId: "", userLanguage: "") {
                  ... on ReportConnector {
                    nodes {
                      id
                    }
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::Report,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "syncSettings",
            query: r#"query Query {
                  syncSettings { 
                    __typename
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::ServerAdmin,
                store_id: None,
                require_central_standalone: false,
            },
        },
        TestData {
            name: "stockLineLedgerDiscrepancies",
            query: r#"query Query {
                  stockLineLedgerDiscrepancies
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::ServerAdmin,
                store_id: None,
                require_central_standalone: false,
            },
        },
        TestData {
            name: "requisition",
            query: r#"query Query {
                requisition(id: "", storeId: "") {
                  ... on RequisitionNode {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::QueryRequisition,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "requisitionByNumber",
            query: r#"query Query {
                requisitionByNumber(requisitionNumber: 10, storeId: "", type: REQUEST) {
                  ... on RequisitionNode {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::QueryRequisition,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "requisitionLineChart",
            query: r#"query Query {
                requisitionLineChart(requestRequisitionLineId: "", storeId: "") {
                  ... on ItemChartNode {
                    calculationDate
                    consumptionHistory {
                      totalCount
                    }
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::RequisitionChart,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "requisitions",
            query: r#"query Query {
                  requisitions(storeId: "") {
                    ... on RequisitionConnector {
                      nodes {
                        id
                      }
                    }
                  }
                }"#,
            expected: ResourceAccessRequest {
                resource: Resource::QueryRequisition,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "stockCounts",
            query: r#"query Query {
                stockCounts(storeId: "") {
                  expiringSoon
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::StockCount,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "stocktake",
            query: r#"query Query {
                stocktake(id: "", storeId: "") {
                  ... on StocktakeNode {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::QueryStocktake,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "stocktakeByNumber",
            query: r#"query Query {
                stocktakeByNumber(stocktakeNumber: 10, storeId: "") {
                  ... on StocktakeNode {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::QueryStocktake,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "stocktakes",
            query: r#"query Query {
                stocktakes(storeId: "") {
                  ... on StocktakeConnector {
                    nodes {
                      id
                    }
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::QueryStocktake,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "stores",
            query: r#"query Query {
                stores {
                  ... on StoreConnector {
                    nodes {
                      id
                    }
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::QueryStore,
                store_id: None,
                require_central_standalone: false,
            },
        },
        TestData {
            name: "stores",
            query: r#"query Query {
              stores {
                ... on StoreConnector {
                  nodes {
                    id
                  }
                }
              }
            }"#,
            expected: ResourceAccessRequest {
                resource: Resource::QueryStore,
                store_id: None,
                require_central_standalone: false,
            },
        },
    ]
}

fn resource_mapping_mutation_test_data() -> Vec<TestData> {
    vec![
        // OMS-REG-DIS-12.237, .238: the dispensing records permission at the
        // store, at the store's own site (auth.rs maps the resource)
        TestData {
            name: "replaceCommonMedicines",
            query: r#"mutation Mutation {
                  replaceCommonMedicines(storeId: "", input: []) {
                    __typename
                  }
                }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateCommonMedicines,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "addFromMasterList",
            query: r#"mutation Mutation {
                  addFromMasterList(input: {requestRequisitionId: "", masterListId: ""}, storeId: "") {
                    ... on RequisitionLineConnector {
                      nodes {
                        id
                      }
                    }
                  }
                }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateRequisition,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "allocateOutboundShipmentUnallocatedLine",
            query: r#"mutation Mutation {
                  allocateOutboundShipmentUnallocatedLine(lineId: "", storeId: "") {
                    ... on AllocateOutboundShipmentUnallocatedLineError {
                      __typename
                      error {
                        description
                      }
                    }
                  }
                }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateOutboundShipment,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "batchInboundShipment",
            query: r#"mutation Mutation {
                batchInboundShipment(storeId: "", input: {}) {
                  updateInboundShipments {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateInboundShipment,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "batchOutboundShipment",
            query: r#"mutation Mutation {
                  batchOutboundShipment(input: {}, storeId: "") {
                    updateOutboundShipments {
                      id
                    }
                  }
                }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateOutboundShipment,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "batchRequestRequisition",
            query: r#"mutation Mutation {
                  batchRequestRequisition(input: {}, storeId: "") {
                    updateRequestRequisitions {
                      id
                    }
                  }
                }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateRequisition,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "batchStocktake",
            query: r#"mutation Mutation {
                  batchStocktake(input: {}, storeId: "") {
                    updateStocktakes {
                      id
                    }
                  }
                }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateStocktake,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "createRequisitionShipment",
            query: r#"mutation Mutation {
                createRequisitionShipment(input: {responseRequisitionId: ""}, storeId: "") {
                  ... on InvoiceNode {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::CreateOutboundShipmentFromRequisition,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "deleteInboundShipment",
            query: r#"mutation Mutation {
                deleteInboundShipment(input: {id: ""}, storeId: "") {
                  ... on DeleteResponse {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateInboundShipment,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "deleteInboundShipmentLine",
            query: r#"mutation Mutation {
                deleteInboundShipmentLine(input: {id: ""}, storeId: "") {
                  ... on DeleteResponse {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateInboundShipment,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "deleteInboundShipmentExternalLine",
            query: r#"mutation Mutation {
                deleteInboundShipmentExternalLine(input: {id: ""}, storeId: "") {
                  ... on DeleteResponse {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateInboundShipmentExternal,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "deleteInboundShipmentServiceLine",
            query: r#"mutation Mutation {
                deleteInboundShipmentServiceLine(input: {id: ""}, storeId: "") {
                  ... on DeleteResponse {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateInboundShipment,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "deleteInboundShipmentExternalServiceLine",
            query: r#"mutation Mutation {
                deleteInboundShipmentExternalServiceLine(input: {id: ""}, storeId: "") {
                  ... on DeleteResponse {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateInboundShipmentExternal,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "deleteInboundShipmentServiceLine",
            query: r#"mutation Mutation {
                deleteLocation(input: {id: ""}, storeId: "") {
                  ... on DeleteResponse {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateLocation,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "deleteOutboundShipment",
            query: r#"mutation Mutation {
                deleteOutboundShipment(id: "", storeId: "") {
                  ... on DeleteResponse {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateOutboundShipment,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "deleteOutboundShipmentLine",
            query: r#"mutation Mutation {
                deleteOutboundShipmentLine(input: {id: ""}, storeId: "") {
                  ... on DeleteResponse {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateOutboundShipment,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "deleteOutboundShipmentServiceLine",
            query: r#"mutation Mutation {
                  deleteOutboundShipmentServiceLine(input: {id: ""}, storeId: "") {
                    ... on DeleteResponse {
                      id
                    }
                  }
                }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateOutboundShipment,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "deleteOutboundShipmentUnallocatedLine",
            query: r#"mutation Mutation {
                deleteOutboundShipmentUnallocatedLine(input: {id: ""}, storeId: "") {
                  ... on DeleteResponse {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateOutboundShipment,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "deleteRequestRequisition",
            query: r#"mutation Mutation {
                deleteRequestRequisition(input: {id: ""}, storeId: "") {
                  ... on DeleteResponse {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateRequisition,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "deleteRequestRequisitionLine",
            query: r#"mutation Mutation {
                deleteRequestRequisitionLine(input: {id: ""}, storeId: "") {
                  ... on DeleteResponse {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateRequisition,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "deleteStocktake",
            query: r#"mutation Mutation {
                deleteStocktake(input: {id: ""}, storeId: "") {
                  ... on DeleteResponse {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateStocktake,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "deleteStocktakeLine",
            query: r#"mutation Mutation {
                deleteStocktakeLine(input: {id: ""}, storeId: "") {
                  ... on DeleteResponse {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateStocktake,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "insertInboundShipment",
            query: r#"mutation Mutation {
                insertInboundShipment(input: {id: "", otherPartyId: ""}, storeId: "") {
                  ... on InvoiceNode {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateInboundShipment,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "insertInboundShipmentLine",
            query: r#"mutation Mutation {
                insertInboundShipmentLine(input: {id: "", invoiceId: "", itemId: "", packSize: 10, costPricePerPack: 1.5, sellPricePerPack: 1.5, numberOfPacks: 10, totalBeforeTax: 1.5}, storeId: "") {
                  ... on InvoiceLineNode {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateInboundShipment,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "insertInboundShipmentExternalLine",
            query: r#"mutation Mutation {
                insertInboundShipmentExternalLine(input: {id: "", invoiceId: "", itemId: "", packSize: 10, costPricePerPack: 1.5, sellPricePerPack: 1.5, numberOfPacks: 10, totalBeforeTax: 1.5}, storeId: "") {
                  ... on InvoiceLineNode {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateInboundShipmentExternal,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "insertInboundShipmentServiceLine",
            query: r#"mutation Mutation {
                insertInboundShipmentServiceLine(input: {id: "", invoiceId: "", totalBeforeTax: 1.5}, storeId: "") {
                  ... on InvoiceLineNode {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateInboundShipment,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "insertInboundShipmentExternalServiceLine",
            query: r#"mutation Mutation {
                insertInboundShipmentExternalServiceLine(input: {id: "", invoiceId: "", totalBeforeTax: 1.5}, storeId: "") {
                  ... on InvoiceLineNode {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateInboundShipmentExternal,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "insertLocation",
            query: r#"mutation Mutation {
                insertLocation(input: {id: "", code: ""}, storeId: "") {
                  ... on LocationNode {
                    id
                    name
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateLocation,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "insertOutboundShipment",
            query: r#"mutation Mutation {
                insertOutboundShipment(input: {id: "", otherPartyId: ""}, storeId: "") {
                  ... on InvoiceNode {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateOutboundShipment,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "insertOutboundShipmentLine",
            query: r#"mutation Mutation {
                insertOutboundShipmentLine(input: {id: "", invoiceId: "", stockLineId: "", numberOfPacks: 10}, storeId: "") {
                  ... on InvoiceLineNode {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateOutboundShipment,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "insertPrescriptionServiceLine",
            query: r#"mutation Mutation {
              insertPrescriptionServiceLine(input: {id: "", invoiceId: "", totalBeforeTax: 1.5}, storeId: "") {
                ... on InvoiceLineNode {
                  id
                }
              }
            }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutatePrescription,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "updatePrescriptionServiceLine",
            query: r#"mutation Mutation {
                updatePrescriptionServiceLine(input: {id: ""}, storeId: "") {
                  ... on InvoiceLineNode {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutatePrescription,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "deletePrescriptionServiceLine",
            query: r#"mutation Mutation {
                  deletePrescriptionServiceLine(input: {id: ""}, storeId: "") {
                    ... on DeleteResponse {
                      id
                    }
                  }
                }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutatePrescription,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "insertOutboundShipmentServiceLine",
            query: r#"mutation Mutation {
              insertOutboundShipmentServiceLine(input: {id: "", invoiceId: "", totalBeforeTax: 1.5}, storeId: "") {
                ... on InvoiceLineNode {
                  id
                }
              }
            }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateOutboundShipment,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "insertOutboundShipmentUnallocatedLine",
            query: r#"mutation Mutation {
                insertOutboundShipmentUnallocatedLine(input: {id: "", invoiceId: "", itemId: "", quantity: 10}, storeId: "") {
                  ... on InvoiceLineNode {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateOutboundShipment,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "insertRequestRequisition",
            query: r#"mutation Mutation {
                insertRequestRequisition(input: {id: "", otherPartyId: "", maxMonthsOfStock: 1.5, minMonthsOfStock: 1.5}, storeId: "") {
                  ... on RequisitionNode {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateRequisition,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "insertRequestRequisitionLine",
            query: r#"mutation Mutation {
                insertRequestRequisitionLine(input: {id: "", itemId: "", requisitionId: ""}, storeId: "") {
                  ... on RequisitionLineNode {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateRequisition,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "insertStocktake",
            query: r#"mutation Mutation {
                insertStocktake(input: {id: "", isInitialStocktake: false}, storeId: "") {
                  ... on StocktakeNode {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateStocktake,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "insertStocktakeLine",
            query: r#"mutation Mutation {
                insertStocktakeLine(input: {id: "", stocktakeId: ""}, storeId: "") {
                  ... on StocktakeLineNode {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateStocktake,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "supplyRequestedQuantity",
            query: r#"mutation Mutation {
                supplyRequestedQuantity(input: {responseRequisitionId: ""}, storeId: "") {
                  ... on RequisitionLineConnector {
                    nodes {
                      id
                    }
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateRequisition,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "updateInboundShipment",
            query: r#"mutation Mutation {
                updateInboundShipment(input: {id: ""}, storeId: "") {
                  ... on InvoiceNode {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateInboundShipment,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "updateInboundShipmentLine",
            query: r#"mutation Mutation {
                updateInboundShipmentLine(input: {id: ""}, storeId: "") {
                  ... on InvoiceLineNode {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateInboundShipment,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "updateInboundShipmentExternalLine",
            query: r#"mutation Mutation {
                updateInboundShipmentExternalLine(input: {id: ""}, storeId: "") {
                  ... on InvoiceLineNode {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateInboundShipmentExternal,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "updateInboundShipmentServiceLine",
            query: r#"mutation Mutation {
                updateInboundShipmentServiceLine(input: {id: ""}, storeId: "") {
                  ... on InvoiceLineNode {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateInboundShipment,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "updateInboundShipmentExternalServiceLine",
            query: r#"mutation Mutation {
                updateInboundShipmentExternalServiceLine(input: {id: ""}, storeId: "") {
                  ... on InvoiceLineNode {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateInboundShipmentExternal,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "updateLocation",
            query: r#"mutation Mutation {
                updateLocation(input: {id: ""}, storeId: "") {
                  ... on LocationNode {
                    id
                    name
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateLocation,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "updateSensor",
            query: r#"mutation Mutation {
              updateSensor(input: {id: ""}, storeId: "") {
                ... on SensorNode {
                  id
                  name
                }
              }
            }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateSensor,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "updateOutboundShipment",
            query: r#"mutation Mutation {
                updateOutboundShipment(input: {id: ""}, storeId: "") {
                  ... on InvoiceNode {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateOutboundShipment,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "updateOutboundShipmentLine",
            query: r#"mutation Mutation {
                updateOutboundShipmentLine(input: {id: ""}, storeId: "") {
                  ... on InvoiceLineNode {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateOutboundShipment,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "updateOutboundShipmentServiceLine",
            query: r#"mutation Mutation {
                updateOutboundShipmentServiceLine(input: {id: ""}, storeId: "") {
                  ... on InvoiceLineNode {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateOutboundShipment,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "updateOutboundShipmentUnallocatedLine",
            query: r#"mutation Mutation {
                updateOutboundShipmentUnallocatedLine(input: {id: "", quantity: 10}, storeId: "") {
                  ... on InvoiceLineNode {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateOutboundShipment,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "updateRequestRequisition",
            query: r#"mutation Mutation {
                  updateRequestRequisition(input: {id: ""}, storeId: "") {
                    ... on RequisitionNode {
                      id
                    }
                  }
                }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateRequisition,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "updateRequestRequisitionLine",
            query: r#"mutation Mutation {
                updateRequestRequisitionLine(input: {id: ""}, storeId: "") {
                  ... on RequisitionLineNode {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateRequisition,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "updateResponseRequisition",
            query: r#"mutation Mutation {
                updateResponseRequisition(input: {id: ""}, storeId: "") {
                  ... on RequisitionNode {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateRequisition,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "updateResponseRequisitionLine",
            query: r#"mutation Mutation {
                updateResponseRequisitionLine(input: {id: ""}, storeId: "") {
                  ... on RequisitionLineNode {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateRequisition,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "updateSyncSettings",
            query: r#"mutation Mutation {
                  updateSyncSettings(input: {url: "test", username: "user", password: "", intervalSeconds: 10}) {
                    __typename
                }
            }"#,
            expected: ResourceAccessRequest {
                resource: Resource::ServerAdmin,
                store_id: None,
                require_central_standalone: false,
            },
        },
        TestData {
            name: "updateStocktake",
            query: r#"mutation Mutation {
                updateStocktake(input: {id: ""}, storeId: "") {
                  ... on StocktakeNode {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateStocktake,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "updateStocktakeLine",
            query: r#"mutation Mutation {
                updateStocktakeLine(input: {id: ""}, storeId: "") {
                  ... on StocktakeLineNode {
                    id
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateStocktake,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
        TestData {
            name: "updateStocktakeLine",
            query: r#"mutation Mutation {
                useSuggestedQuantity(input: {requestRequisitionId: ""}, storeId: "") {
                  ... on RequisitionLineConnector {
                    nodes {
                      id
                    }
                  }
                }
              }"#,
            expected: ResourceAccessRequest {
                resource: Resource::MutateRequisition,
                store_id: Some("some".to_string()),
                require_central_standalone: false,
            },
        },
    ]
}
impl TestService {
    fn new(expected: ResourceAccessRequest) -> Self {
        TestService {
            expected,
            actual: Arc::new(Mutex::new(None)),
        }
    }

    /// Test if service has been called with the expecting parameters
    fn error(&self) -> Option<String> {
        let actual = self.actual.lock().unwrap();
        match actual.as_ref() {
            Some(actual) => {
                if self.expected.resource != actual.resource
                    || self.expected.store_id.is_some() != actual.store_id.is_some()
                {
                    Some(format!(
                        "Expected: resource == {:?} && store_id.is_some() == {}; Actual: resource == {:?} && store_id.is_some() == {}",
                        &self.expected.resource,
                        self.expected.store_id.is_some(),
                        actual.resource,
                        actual.store_id.is_some()
                    ))
                } else {
                    None
                }
            }
            None => Some("Validation service hasn't been called".to_string()),
        }
    }
}

impl AuthServiceTrait for TestService {
    fn validate(
        &self,
        _: &ServiceContext,
        _: &AuthData,
        _: &Option<String>,
        _: &Option<String>,
        resource_request: &ResourceAccessRequest,
    ) -> Result<ValidatedUser, AuthError> {
        let mut actual = self.actual.lock().unwrap();
        *actual = Some(resource_request.clone());
        // we collected the info we needed just abort the request:
        Err(AuthError::InternalError(
            "Just abort the request".to_string(),
        ))
    }
}

fn service_provider(
    test_service: &TestService,
    connection_manager: &StorageConnectionManager,
) -> ServiceProvider {
    let mut service_provider = ServiceProvider::new(connection_manager.clone());
    service_provider.validation_service = Box::new(test_service.clone());
    service_provider
}

/// Test that all endpoints use the correct resource validation
#[actix_rt::test]
async fn test_graphql_permissions_resource_mapping() {
    let (_, _, connection_manager, settings) = setup_graphql_test(
        full_query(),
        full_mutation(),
        "test_graphql_permissions_resource_mapping",
        MockDataInserts::none(),
    )
    .await;

    for data in resource_mapping_mutation_test_data()
        .into_iter()
        .chain(resource_mapping_query_test_data().into_iter())
    {
        let test_service = TestService::new(data.expected);
        let result = graphql_core::test_helpers::run_test_gql_query(
            &settings,
            // escape query quotes
            &data.query.replace('\"', "\\\""),
            &None,
            Some(service_provider(&test_service, &connection_manager)),
        )
        .await;

        // we expect an error, but other errors need to be investigated separately
        if !format!("{result}").contains("Just abort the request") {
            panic!("Unexpected error in: {} - {}", data.name, result);
        }

        assert_eq!(
            None,
            test_service.error(),
            "Permission error in: {}",
            data.name
        );
    }
}

#[derive(MergedObject, Default, Clone)]
struct AssetTestQuery(
    graphql_asset::AssetQueries,
    graphql_asset::logs::AssetLogQueries,
);

#[derive(MergedObject, Default, Clone)]
struct AssetTestMutation(
    graphql_asset::AssetMutations,
    graphql_asset::logs::AssetLogMutations,
);

/// OMS-REG-CCE-06.54 (#2522): "Change asset status" alone lets a user record a status or a
/// temperature mapping entry, and not add, edit or delete equipment. A user with neither it
/// nor "Add / edit assets" can't record one either (OMS-REG-CCE-06.49). Checked against
/// real permission rows.
#[actix_rt::test]
async fn test_graphql_permissions_asset_status_only() {
    let permission = |permission: PermissionType| UserPermissionRow {
        id: format!("dummy_user_{permission:?}"),
        user_id: "dummy_user".to_string(),
        store_id: Some(mock_store_a().id),
        permission,
        context_id: None,
    };
    let (_, connection, connection_manager, settings) = setup_graphql_test_with_data(
        AssetTestQuery::default(),
        AssetTestMutation::default(),
        "test_graphql_permissions_asset_status_only",
        MockDataInserts::all(),
        MockData {
            user_permissions: vec![
                permission(PermissionType::StoreAccess),
                permission(PermissionType::AssetQuery),
                permission(PermissionType::AssetStatusMutate),
            ],
            ..Default::default()
        },
    )
    .await;

    let run = |query: String| {
        let settings = &settings;
        let mut service_provider = ServiceProvider::new(connection_manager.clone());
        service_provider.validation_service = Box::new(RealPermissions);
        async move {
            graphql_core::test_helpers::run_test_gql_query(
                settings,
                &query.replace('\"', "\\\""),
                &None,
                Some(service_provider),
            )
            .await
        }
    };
    // On store_a's own equipment, so the entry is saved and the reply is the new entry
    let insert_log = |log_id: &str, fields: &str| {
        format!(
            r#"mutation {{
                  insertAssetLog(storeId: "store_a", input: {{ id: "{log_id}", assetId: "{asset_id}", {fields} }}) {{
                    __typename
                  }}
                }}"#,
            asset_id = mock_asset_b().id,
        )
    };
    let forbidden = |result: &serde_json::Value| result["errors"][0]["message"] == "Forbidden";

    for (log_id, fields) in [
        ("status_log", "type: STATUS_UPDATE, status: FUNCTIONING"),
        ("mapping_log", "type: TEMPERATURE_MAPPING"),
    ] {
        let result = run(insert_log(log_id, fields)).await;
        assert_eq!(
            result["data"]["insertAssetLog"]["__typename"], "AssetLogNode",
            "{log_id} wasn't recorded: {result}"
        );
    }

    for (name, query) in [
        (
            "insertAsset",
            r#"mutation { insertAsset(storeId: "store_a", input: { id: "new_asset" }) { __typename } }"#,
        ),
        (
            "updateAsset",
            r#"mutation { updateAsset(storeId: "store_a", input: { id: "some_asset" }) { __typename } }"#,
        ),
        (
            "deleteAsset",
            r#"mutation { deleteAsset(storeId: "store_a", assetId: "some_asset") { __typename } }"#,
        ),
    ] {
        let result = run(query.to_string()).await;
        assert!(forbidden(&result), "{name} wasn't refused: {result}");
    }

    // Without "Change asset status" (and without "Add / edit assets")
    UserPermissionRowRepository::new(&connection)
        .delete(&permission(PermissionType::AssetStatusMutate).id)
        .unwrap();
    let result = run(insert_log(
        "refused_log",
        "type: STATUS_UPDATE, status: FUNCTIONING",
    ))
    .await;
    assert!(forbidden(&result), "{result}");
}

/// The real permission check, as `dummy_user` with access control on. Test requests run with
/// access control off, which lets a missing permission through.
#[derive(Clone)]
struct RealPermissions;

impl AuthServiceTrait for RealPermissions {
    fn validate(
        &self,
        context: &ServiceContext,
        auth_data: &AuthData,
        auth_token: &Option<String>,
        _: &Option<String>,
        resource_request: &ResourceAccessRequest,
    ) -> Result<ValidatedUser, AuthError> {
        let auth_data = AuthData {
            session_store: auth_data.session_store.clone(),
            cookie_suffix: auth_data.cookie_suffix.clone(),
            no_ssl: auth_data.no_ssl,
            debug_no_access_control: false,
        };
        AuthService::new().validate(
            context,
            &auth_data,
            auth_token,
            &Some("dummy_user".to_string()),
            resource_request,
        )
    }
}

/// What reading an invoice's lines, or an invoice without a type, needs (#2603), checked
/// against real permission rows rather than the first permission asked for, so every check
/// in the resolver is reached.
#[actix_rt::test]
async fn test_graphql_permissions_by_invoice() {
    // Two kinds of invoice the mock data doesn't have: an inbound shipment from a purchase
    // order, and a repack.
    let po_inbound = InvoiceRow {
        id: "po_inbound_shipment".to_string(),
        store_id: mock_store_a().id,
        name_id: mock_name_a().id,
        r#type: InvoiceType::InboundShipment,
        purchase_order_id: Some(mock_purchase_order_a().id),
        ..Default::default()
    };
    let outbound_a = InvoiceRow {
        id: "outbound_store_a".to_string(),
        store_id: mock_store_a().id,
        name_id: mock_name_a().id,
        r#type: InvoiceType::OutboundShipment,
        ..Default::default()
    };
    let repack = InvoiceRow {
        id: "repack_a".to_string(),
        store_id: mock_store_a().id,
        name_id: mock_name_a().id,
        r#type: InvoiceType::Repack,
        ..Default::default()
    };
    // In store_a only: inbound shipments (not from a purchase order), supplier returns and
    // stock. Not outbound shipments, prescriptions, customer returns or external inbound
    // shipments, and nothing in store_b.
    let permission = |permission: PermissionType| UserPermissionRow {
        id: format!("dummy_user_{permission:?}"),
        user_id: "dummy_user".to_string(),
        store_id: Some(mock_store_a().id),
        permission,
        context_id: None,
    };
    let (_, _, connection_manager, settings) = setup_graphql_test_with_data(
        full_query(),
        full_mutation(),
        "test_graphql_permissions_by_invoice",
        MockDataInserts::all(),
        MockData {
            invoices: vec![po_inbound, repack, outbound_a],
            user_permissions: vec![
                permission(PermissionType::StoreAccess),
                permission(PermissionType::InboundShipmentQuery),
                permission(PermissionType::SupplierReturnQuery),
                permission(PermissionType::StockLineQuery),
            ],
            ..Default::default()
        },
    )
    .await;
    assert_eq!(mock_supplier_return_a().store_id, "store_a");
    assert_eq!(mock_prescription_a().store_id, "store_a");
    assert_eq!(mock_inbound_shipment_a().store_id, "store_a");
    assert_eq!(mock_outbound_shipment_a().store_id, "store_b");

    let lines = |store_id: &str, filter: &str| {
        format!(
            r#"query Query {{
                  invoiceLines(storeId: "{store_id}", filter: {{ {filter} }}) {{
                    ... on InvoiceLineConnector {{ totalCount }}
                  }}
                }}"#
        )
    };
    let by_id =
        |store_id: &str, id: &str| lines(store_id, &format!(r#"invoiceId: {{ equalTo: "{id}" }}"#));
    let by_type = |invoice_type: &str| {
        lines(
            "store_a",
            &format!("invoiceType: {{ equalTo: {invoice_type} }}"),
        )
    };
    let invoice = |store_id: &str, id: &str| {
        format!(
            r#"query Query {{
                  invoice(storeId: "{store_id}", id: "{id}") {{
                    ... on InvoiceNode {{ id }}
                  }}
                }}"#
        )
    };
    let run = |query: String| {
        let settings = &settings;
        let mut service_provider = ServiceProvider::new(connection_manager.clone());
        service_provider.validation_service = Box::new(RealPermissions);
        async move {
            graphql_core::test_helpers::run_test_gql_query(
                settings,
                &query.replace('\"', "\\\""),
                &None,
                Some(service_provider),
            )
            .await
        }
    };

    let allowed = [
        (
            "lines of a supplier return",
            by_id("store_a", &mock_supplier_return_a().id),
        ),
        (
            "lines of a non-PO inbound shipment",
            by_id("store_a", &mock_inbound_shipment_a().id),
        ),
        ("lines of a repack", by_id("store_a", "repack_a")),
        (
            "lines of the supplier return type",
            by_type("SUPPLIER_RETURN"),
        ),
        ("lines of the repack type", by_type("REPACK")),
        (
            "a supplier return without a type",
            invoice("store_a", &mock_supplier_return_a().id),
        ),
        (
            "an inbound shipment without a type",
            invoice("store_a", &mock_inbound_shipment_a().id),
        ),
        ("a repack without a type", invoice("store_a", "repack_a")),
    ];
    for (name, query) in allowed {
        let result = run(query).await;
        assert!(
            result.get("errors").is_none(),
            "{name} was refused: {result}"
        );
    }

    let refused = [
        (
            "lines of a prescription",
            by_id("store_a", &mock_prescription_a().id),
        ),
        (
            "lines of a purchase order's inbound shipment",
            by_id("store_a", "po_inbound_shipment"),
        ),
        // The inbound type includes shipments from purchase orders, so it needs View external
        // inbound shipments too: the second check the resolver makes.
        (
            "lines of the inbound shipment type",
            by_type("INBOUND_SHIPMENT"),
        ),
        (
            "lines without a filter",
            lines("store_a", r#"itemId: { equalTo: "item_a" }"#),
        ),
        (
            "a prescription without a type",
            invoice("store_a", &mock_prescription_a().id),
        ),
        (
            "a purchase order's inbound shipment without a type",
            invoice("store_a", "po_inbound_shipment"),
        ),
    ];
    for (name, query) in refused {
        let result = run(query).await;
        assert_eq!(
            result["errors"][0]["message"], "Forbidden",
            "{name} wasn't refused: {result}"
        );
    }

    // Without access to the store, the refusal is the same whether the invoice exists there
    // or not, so it doesn't show what's in a store the user can't see.
    let existing_id = mock_outbound_shipment_a().id;
    for (existing, missing) in [
        (
            by_id("store_b", &existing_id),
            by_id("store_b", "no_such_invoice"),
        ),
        (
            invoice("store_b", &existing_id),
            invoice("store_b", "no_such_invoice"),
        ),
    ] {
        let existing = run(existing).await;
        let missing = run(missing).await;
        assert_eq!(existing["errors"][0]["message"], "Forbidden", "{existing}");
        assert_eq!(existing["errors"], missing["errors"]);
    }

    // draftStockOutLines only reads a line's batches, so it needs the permission to view the
    // invoice it's given, by the invoice's own kind, not to edit outbound shipments (#2454).
    let draft = |store_id: &str, invoice_id: &str| {
        format!(
            r#"query Query {{
                  draftStockOutLines(storeId: "{store_id}", itemId: "item_a", invoiceId: "{invoice_id}") {{
                    draftLines {{ id }}
                  }}
                }}"#
        )
    };
    let refused_for = |result: &serde_json::Value| {
        assert_eq!(result["errors"][0]["message"], "Forbidden", "{result}");
        result["errors"][0]["extensions"]["details"]
            .as_str()
            .unwrap_or_default()
            .to_string()
    };

    // A supplier return needs View supplier returns, which the user has, not the outbound
    // permission, which they don't.
    let result = run(draft("store_a", &mock_supplier_return_a().id)).await;
    assert_ne!(
        result["errors"][0]["message"], "Forbidden",
        "a supplier return's batches were refused: {result}"
    );

    for (name, invoice_id, permission) in [
        (
            "an outbound shipment",
            "outbound_store_a",
            "OutboundShipmentQuery",
        ),
        (
            "a prescription",
            mock_prescription_a().id.as_str(),
            "PrescriptionQuery",
        ),
    ] {
        let details = refused_for(&run(draft("store_a", invoice_id)).await);
        assert!(
            details.contains(permission) && !details.contains("Mutate"),
            "{name} should need {permission}: {details}"
        );
    }

    // An invoice from another store is treated as an ID that doesn't exist here, so the
    // refusal doesn't show what kind of record it is.
    let other_store = run(draft("store_a", &mock_outbound_shipment_a().id)).await;
    let missing = run(draft("store_a", "no_such_invoice")).await;
    refused_for(&other_store);
    assert_eq!(other_store["errors"], missing["errors"]);

    // Without access to the store, store access is checked first, so the refusal is the same
    // whether the invoice exists there or not.
    let existing = run(draft("store_b", &mock_outbound_shipment_a().id)).await;
    let missing = run(draft("store_b", "no_such_invoice")).await;
    refused_for(&existing);
    assert_eq!(existing["errors"], missing["errors"]);
}

/// A user who can view an outbound shipment but not edit it opens a line read-only, so they
/// get the batches the shipment issued, not the store's other stock of the item with its
/// quantities and prices. That's for picking from, which needs the edit permission (#2454).
#[actix_rt::test]
async fn test_graphql_draft_stock_out_lines_view_only_gets_issued_batches() {
    let permission = |permission: PermissionType| UserPermissionRow {
        id: format!("dummy_user_{permission:?}"),
        user_id: "dummy_user".to_string(),
        store_id: Some(mock_store_b().id),
        permission,
        context_id: None,
    };
    let (_, connection, connection_manager, settings) = setup_graphql_test_with_data(
        full_query(),
        full_mutation(),
        "test_graphql_draft_stock_out_lines_view_only_gets_issued_batches",
        MockDataInserts::all(),
        MockData {
            user_permissions: vec![
                permission(PermissionType::StoreAccess),
                permission(PermissionType::OutboundShipmentQuery),
            ],
            ..Default::default()
        },
    )
    .await;

    // The shipment has one line for item_b, and store_b has another batch of it available.
    let query = format!(
        r#"query Query {{
              draftStockOutLines(storeId: "{}", itemId: "{}", invoiceId: "{}") {{
                draftLines {{ stockLineId numberOfPacks }}
              }}
            }}"#,
        mock_store_b().id,
        mock_item_b().id,
        mock_outbound_shipment_a().id
    );
    let run = || {
        let mut service_provider = ServiceProvider::new(connection_manager.clone());
        service_provider.validation_service = Box::new(RealPermissions);
        let query = query.replace('\"', "\\\"");
        let settings = &settings;
        async move {
            graphql_core::test_helpers::run_test_gql_query(
                settings,
                &query,
                &None,
                Some(service_provider),
            )
            .await
        }
    };
    let draft_lines = |result: &serde_json::Value| {
        result["data"]["draftStockOutLines"]["draftLines"]
            .as_array()
            .unwrap_or_else(|| panic!("no draft lines: {result}"))
            .clone()
    };

    let view_only = draft_lines(&run().await);
    assert_eq!(view_only.len(), 1, "{view_only:?}");
    assert!(view_only[0]["numberOfPacks"].as_f64().unwrap() > 0.0);

    // With the edit permission, the other available batch is offered too
    UserPermissionRowRepository::new(&connection)
        .upsert_one(&permission(PermissionType::OutboundShipmentMutate))
        .unwrap();
    let editor = draft_lines(&run().await);
    assert_eq!(editor.len(), 2, "{editor:?}");
    assert_eq!(editor[0], view_only[0]);
}
