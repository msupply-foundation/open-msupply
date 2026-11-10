use std::collections::{HashMap, HashSet};

use repository::PermissionType;

#[derive(Clone)]
pub enum Permissions {
    CreatePurchaseOrders,
    ViewPurchaseOrders,
    EditPurchaseOrders,
    DeletePurchaseOrders,
    UserCannotViewPrices,
    FinaliseCustomerInvoices,
    ViewCostPriceOnBuild,
    ViewBillOfMaterials,
    EditBillOfMaterials,
    FinalizeBuilds,
    EditDeleteQuotes,
    LogOnInStoreMode,
    LogOnInDispensaryMode,
    ManageDrugInteractionGroups,
    ViewAndPrintLabels,
    EnterInventoryAdjustments,
    CanEditCommentsOnFinalizedInvoices,
    EditItemNamesCodesAndUnits,
    SeePricingOnItemInputForm,
    ViewDDDInformation,
    CreateNewQuotes,
    ManageReports,
    RevertReportsToOriginal,
    EditNameCodes,
    EditNameCategories,
    ViewGoodsReceived,
    EditPurchaseOrderPricing,
    EditUnitsList,
    ConfirmPurchaseOrders,
    PrintDuplicatesOnCustomerInvoice,
    EnterWebPasswordsForNames,
    EditAndCreateWebMessages,
    EditInventoryAdjustments,
    CreateCustomerSupplierManufacturerNames,
    ViewCustomerSupplierManufacturerNames,
    FinalisePurchaseOrders,
    CreateSupplierInvoices,
    ViewSupplierInvoices,
    CreateNewItems,
    CreateEditBackorders,
    CreateCustomerInvoices,
    ViewCustomerInvoices,
    AddEditGoodsReceived,
    ManageTenders,
    AddPatients,
    ViewPatients,
    /// not used
    EditRemoteData,
    ChooseDispensaryModeByDefaultOnLogIn,
    CreateRepacksOrSplitStock,
    AddEditDepartments,
    EditRepacks,
    BuildItems,
    EditBuildItems,
    MakeCashPayments,
    ReceiveCash,
    ImportSupplierInvoices,
    CreateEditPatientEvents,
    CreateEditTenders,
    TransferGoodsBetweenStores,
    DuplicateSupplierCustomerInvoices,
    DuplicatePurchaseOrder,
    EditPatientDetails,
    ViewReports,
    AddEditCurrencies,
    AddEditReminders,
    AddEditMiscLabels,
    AddEditAbbreviations,
    AddEditWarnings,
    AddEditPrescribers,
    AddEditTransactionCategories,
    AddEditContacts,
    MergePrescribers,
    /// bandana 080115 user permission set for  Admin tab
    AddEditUsers,
    SendEmail,
    ViewLog,
    Spare,
    ViewEditPreferences,
    FinaliseMultipleInvoices,
    MergeTwoItems,
    ExportImport,
    AddEditNameGroups,
    ManageLocations,
    ManageItemAccess,
    ModifySellAndCostPricesOfExistingStock,
    ViewItems,
    FinaliseSupplierInvoices,
    FinaliseStockTransfers,
    FinaliseRepacks,
    FinaliseGoodsReceived,
    FinaliseInventoryAdjustments,
    EditNameChargeCode,
    CancelFinalisedInvoices,
    MakeItemInActive,
    EditUserFieldsOnFinalisedInvoices,
    Spare2,
    UpdatePackSizeCostAndSellPrice,
    ViewAssets,
    UploadTenderDocument,
    DownloadTenderDocument,
    DeleteTenderDocument,
    UploadQuoteDocument,
    DownloadQuoteDocument,
    DeleteQuoteDocument,
    UploadBatchDocument,
    DownloadBatchDocument,
    DeleteBatchDocument,
    AddStocktakeLines,
    /// ViewStocktakeLines has been removed from mSupply
    /// ViewStocktakeLines,
    EditStocktakeLines,
    DeleteStocktakeLines,
    CreateStocktake,
    DeleteStocktake,
    UpdateMasterCode,
    MergeNames,
    EditAndDeleteRemindersAssignedToMe,
    CreateNewStores,
    EditStoreDetails,
    ViewInventoryAdjustments,
    EditCustomerInvoices,
    EditSupplierInvoices,
    EditItems,
    EditCustomerSupplierManufacturerNames,
    ChangeInvoiceCategoryOnFinalisedInvoice,
    CustomerStockTakesShowInternalAnalysisColumnsByDefault,
    DuplicateItems,
    EditStocktakeDates,
    BackupDataFile,
    EditVisibilityInStores,
    DeleteItems,
    DeleteNames,
    ChangeTransportationDatesOnFinalisedInvoice,
    AuthorisePurchaseOrders,
    AddEditAssets,
    AddAssetsViaDataMatrix,
    SetupAssets,
    AuthoriseCustomerInvoices,
    AuthoriseSupplierInvoices,
    AuthoriseGoodsReceived,
    /// via the website
    ModifyQuotesEnteredByTheSupplier,
    PrintPurchaseOrders,
    EditItemDefaultPrice,
    AddImportCustomerBudgets,
    EditDeleteCustomerBudgets,
    ConsolidateStock,
    EditStock,
    EditPaymentNoteField,
    CreateAndEditCustomStockFieldValues,
    AddEditRegistrations,
    ChangeRegistrationStatus,
    AddEditMasterList,
    ViewRequisitions,
    CreateAndEditRequisitions,
    AdministerFinalisedReportTypeRequisitions,
    ViewStock,
    AccessServerAdministration,
    CanEditAuthorisers,
    CloneDatabase,
    CanEditInsuranceProviders,
    CreateCashTransactions,
    CanEditPeriodsPeriodSchedules,
    CanAddAndEditOptions,
    CanAddAndEditInsurancePolicies,
    CanViewAndEditSupplierHubDetails,
    ReturnStockFromCustomerInvoices,
    ReturnStockFromSupplierInvoices,
    CreateSupplierCredits,
    CreateCustomerInvoicesFromRequisitions,
    AddEditSyncSites,
    ViewAndEditVaccineVialMonitorStatus,
    ViewAndEditTemperatureBreachConfiguration,
    OverwriteTotalAmountInPrescriptions,
    ViewSensorDetails,
    EditSensorLocation,
    EditStoreCredentials,
    ChangeAssetStatus,
    AddEditVaccinators,
    HISAddPatients,
    HISEditPatientsInfo,
    HISCreateEncounters,
    HISMovePatients,
    HISDischargePatients,
    HISCreateWards,
    HISCreateBeds,
    HISEditWardDetail,
    HISEditBedDetail,
    HISCreateICDCodes,
    HISEditICDCodes,
    HISMergePatients,
    HISAddEncounterDiseases,
    HISEditEncounterDiseases,
    HISAddProcedure,
    ConfirmInternalOrderSent,
    ColdChainApi,
    EditCentralData,
    /// Legacy 205, "Restrict to prescriptions" (msupply 655443ac, #18622).
    /// A RESTRICTION, not a grant — see the mapping below.
    RestrictToPrescriptions,
}

pub fn permission_mapping() -> HashMap<i16, Permissions> {
    HashMap::from([
        (1, Permissions::CreatePurchaseOrders),
        (2, Permissions::ViewPurchaseOrders),
        (3, Permissions::EditPurchaseOrders),
        (4, Permissions::DeletePurchaseOrders),
        (5, Permissions::UserCannotViewPrices),
        (6, Permissions::FinaliseCustomerInvoices),
        (7, Permissions::ViewCostPriceOnBuild),
        (8, Permissions::ViewBillOfMaterials),
        (9, Permissions::EditBillOfMaterials),
        (10, Permissions::FinalizeBuilds),
        (11, Permissions::EditDeleteQuotes),
        (12, Permissions::LogOnInStoreMode),
        (13, Permissions::LogOnInDispensaryMode),
        (14, Permissions::ManageDrugInteractionGroups),
        (15, Permissions::ViewAndPrintLabels),
        (16, Permissions::EnterInventoryAdjustments),
        (17, Permissions::CanEditCommentsOnFinalizedInvoices),
        (18, Permissions::EditItemNamesCodesAndUnits),
        (19, Permissions::SeePricingOnItemInputForm),
        (20, Permissions::ViewDDDInformation),
        (21, Permissions::CreateNewQuotes),
        (22, Permissions::ManageReports),
        (23, Permissions::RevertReportsToOriginal),
        (24, Permissions::EditNameCodes),
        (25, Permissions::EditNameCategories),
        (26, Permissions::ViewGoodsReceived),
        (27, Permissions::EditPurchaseOrderPricing),
        (28, Permissions::EditUnitsList),
        (29, Permissions::ConfirmPurchaseOrders),
        (31, Permissions::PrintDuplicatesOnCustomerInvoice),
        (32, Permissions::EnterWebPasswordsForNames),
        (33, Permissions::EditAndCreateWebMessages),
        (34, Permissions::EditInventoryAdjustments),
        (35, Permissions::CreateCustomerSupplierManufacturerNames),
        (36, Permissions::ViewCustomerSupplierManufacturerNames),
        (37, Permissions::FinalisePurchaseOrders),
        (38, Permissions::CreateSupplierInvoices),
        (39, Permissions::ViewSupplierInvoices),
        (40, Permissions::CreateNewItems),
        (41, Permissions::CreateEditBackorders),
        (42, Permissions::CreateCustomerInvoices),
        (43, Permissions::ViewCustomerInvoices),
        (44, Permissions::AddEditGoodsReceived),
        (45, Permissions::ManageTenders),
        (46, Permissions::AddPatients),
        (47, Permissions::EditRemoteData),
        (48, Permissions::ChooseDispensaryModeByDefaultOnLogIn),
        (49, Permissions::CreateRepacksOrSplitStock),
        (50, Permissions::AddEditDepartments),
        (51, Permissions::EditRepacks),
        (52, Permissions::BuildItems),
        (53, Permissions::EditBuildItems),
        (54, Permissions::MakeCashPayments),
        (55, Permissions::ReceiveCash),
        (56, Permissions::ImportSupplierInvoices),
        (57, Permissions::CreateEditPatientEvents),
        (58, Permissions::CreateEditTenders),
        (59, Permissions::TransferGoodsBetweenStores),
        (60, Permissions::DuplicateSupplierCustomerInvoices),
        (61, Permissions::DuplicatePurchaseOrder),
        (62, Permissions::EditPatientDetails),
        (63, Permissions::ViewReports),
        (64, Permissions::AddEditCurrencies),
        (65, Permissions::AddEditReminders),
        (66, Permissions::AddEditMiscLabels),
        (67, Permissions::AddEditAbbreviations),
        (68, Permissions::AddEditWarnings),
        (69, Permissions::AddEditPrescribers),
        (70, Permissions::AddEditTransactionCategories),
        (71, Permissions::AddEditContacts),
        (72, Permissions::MergePrescribers),
        (73, Permissions::AddEditUsers),
        (74, Permissions::SendEmail),
        (76, Permissions::ViewLog),
        (78, Permissions::Spare),
        (79, Permissions::ViewEditPreferences),
        (80, Permissions::FinaliseMultipleInvoices),
        (81, Permissions::MergeTwoItems),
        (82, Permissions::ExportImport),
        (83, Permissions::AddEditNameGroups),
        (84, Permissions::ManageLocations),
        (85, Permissions::ManageItemAccess),
        (86, Permissions::ModifySellAndCostPricesOfExistingStock),
        (87, Permissions::ViewItems),
        (88, Permissions::FinaliseSupplierInvoices),
        (89, Permissions::FinaliseStockTransfers),
        (90, Permissions::FinaliseRepacks),
        (91, Permissions::FinaliseGoodsReceived),
        (92, Permissions::FinaliseInventoryAdjustments),
        (93, Permissions::EditNameChargeCode),
        (94, Permissions::CancelFinalisedInvoices),
        (95, Permissions::MakeItemInActive),
        (96, Permissions::EditUserFieldsOnFinalisedInvoices),
        (97, Permissions::Spare2),
        (98, Permissions::UpdatePackSizeCostAndSellPrice),
        (99, Permissions::ViewAssets),
        (100, Permissions::UploadTenderDocument),
        (101, Permissions::DownloadTenderDocument),
        (102, Permissions::DeleteTenderDocument),
        (103, Permissions::UploadQuoteDocument),
        (104, Permissions::DownloadQuoteDocument),
        (105, Permissions::DeleteQuoteDocument),
        (106, Permissions::UploadBatchDocument),
        (107, Permissions::DownloadBatchDocument),
        (108, Permissions::DeleteBatchDocument),
        (109, Permissions::AddStocktakeLines),
        // ViewStocktakeLines has been removed from mSupply UI
        // (110, Permissions::ViewStocktakeLines),
        (111, Permissions::EditStocktakeLines),
        (112, Permissions::DeleteStocktakeLines),
        (113, Permissions::CreateStocktake),
        (114, Permissions::DeleteStocktake),
        (115, Permissions::UpdateMasterCode),
        (116, Permissions::MergeNames),
        (117, Permissions::EditAndDeleteRemindersAssignedToMe),
        (118, Permissions::CreateNewStores),
        (119, Permissions::EditStoreDetails),
        (120, Permissions::ViewInventoryAdjustments),
        (121, Permissions::EditCustomerInvoices),
        (122, Permissions::EditSupplierInvoices),
        (123, Permissions::EditItems),
        (124, Permissions::EditCustomerSupplierManufacturerNames),
        (125, Permissions::ChangeInvoiceCategoryOnFinalisedInvoice),
        (
            126,
            Permissions::CustomerStockTakesShowInternalAnalysisColumnsByDefault,
        ),
        (127, Permissions::DuplicateItems),
        (128, Permissions::EditStocktakeDates),
        (129, Permissions::BackupDataFile),
        (130, Permissions::EditVisibilityInStores),
        (131, Permissions::DeleteItems),
        (132, Permissions::DeleteNames),
        (
            133,
            Permissions::ChangeTransportationDatesOnFinalisedInvoice,
        ),
        (134, Permissions::AuthorisePurchaseOrders),
        (135, Permissions::AddEditAssets),
        (136, Permissions::SetupAssets),
        (137, Permissions::AuthoriseCustomerInvoices),
        (138, Permissions::AuthoriseSupplierInvoices),
        (139, Permissions::AuthoriseGoodsReceived),
        (140, Permissions::ModifyQuotesEnteredByTheSupplier),
        (141, Permissions::PrintPurchaseOrders),
        (142, Permissions::EditItemDefaultPrice),
        (143, Permissions::AddImportCustomerBudgets),
        (144, Permissions::EditDeleteCustomerBudgets),
        (146, Permissions::ConsolidateStock),
        (147, Permissions::EditStock),
        (148, Permissions::EditPaymentNoteField),
        (149, Permissions::CreateAndEditCustomStockFieldValues),
        (150, Permissions::AddEditRegistrations),
        (151, Permissions::ChangeRegistrationStatus),
        (152, Permissions::AddEditMasterList),
        (153, Permissions::ViewRequisitions),
        (154, Permissions::CreateAndEditRequisitions),
        (155, Permissions::AdministerFinalisedReportTypeRequisitions),
        (156, Permissions::ViewStock),
        (157, Permissions::AccessServerAdministration),
        (158, Permissions::CanEditAuthorisers),
        (160, Permissions::CloneDatabase),
        (161, Permissions::CanEditInsuranceProviders),
        (162, Permissions::CreateCashTransactions),
        (163, Permissions::CanEditPeriodsPeriodSchedules),
        (164, Permissions::CanAddAndEditOptions),
        (165, Permissions::ReturnStockFromCustomerInvoices),
        (166, Permissions::CanAddAndEditInsurancePolicies),
        (167, Permissions::CanViewAndEditSupplierHubDetails),
        (168, Permissions::ReturnStockFromSupplierInvoices),
        (169, Permissions::CreateSupplierCredits),
        (170, Permissions::CreateCustomerInvoicesFromRequisitions),
        (171, Permissions::AddEditSyncSites),
        (172, Permissions::ViewAndEditVaccineVialMonitorStatus),
        (173, Permissions::ViewAndEditTemperatureBreachConfiguration),
        (174, Permissions::OverwriteTotalAmountInPrescriptions),
        (175, Permissions::ViewSensorDetails),
        (176, Permissions::EditSensorLocation),
        (177, Permissions::EditStoreCredentials),
        (178, Permissions::ChangeAssetStatus),
        (179, Permissions::AddEditVaccinators),
        (190, Permissions::ViewPatients),
        (200, Permissions::ConfirmInternalOrderSent),
        (201, Permissions::ColdChainApi),
        (202, Permissions::EditCentralData),
        (203, Permissions::AddAssetsViaDataMatrix),
        (205, Permissions::RestrictToPrescriptions),
        (501, Permissions::HISAddPatients),
        (502, Permissions::HISEditPatientsInfo),
        (503, Permissions::HISCreateEncounters),
        (504, Permissions::HISMovePatients),
        (505, Permissions::HISDischargePatients),
        (506, Permissions::HISCreateWards),
        (507, Permissions::HISCreateBeds),
        (508, Permissions::HISEditWardDetail),
        (509, Permissions::HISEditBedDetail),
        (510, Permissions::HISCreateICDCodes),
        (511, Permissions::HISEditICDCodes),
        (512, Permissions::HISMergePatients),
        (513, Permissions::HISAddEncounterDiseases),
        (514, Permissions::HISEditEncounterDiseases),
        (515, Permissions::HISAddProcedure),
    ])
}

pub fn map_api_permissions(permissions: Vec<bool>) -> Vec<Permissions> {
    let mut output = Vec::new();
    let mapping = permission_mapping();
    for (i, has_per) in permissions.iter().enumerate() {
        if !has_per {
            continue;
        }
        if let Some(permission) = mapping.get(&((i + 1) as i16)) {
            output.push(permission.clone())
        }
    }
    output
}

/// The tender permissions every user is given in every store while their 4D mapping is
/// provisional (spec/procurement/data.md, "While the permissions are provisional"). `LogQuery`
/// isn't among them: it opens every log in the app, not only a tender's.
pub const PROVISIONAL_TENDER_PERMISSIONS: [PermissionType; 6] = [
    PermissionType::TenderQuery,
    PermissionType::TenderMutate,
    PermissionType::TenderConfirm,
    PermissionType::TenderQuoteQuery,
    PermissionType::TenderQuoteMutate,
    PermissionType::TenderContractQuery,
];

pub fn permissions_to_domain(permissions: Vec<Permissions>) -> HashSet<PermissionType> {
    // TO-DO: replace this stand-in with the agreed 4D mapping of the tender permissions before
    // tenders are in a release. A release that gives every user the tender permissions is a
    // blocker (spec/procurement/data.md, "While the permissions are provisional").
    let mut output = HashSet::from(PROVISIONAL_TENDER_PERMISSIONS);
    for per in permissions {
        match per {
            // admin
            Permissions::AccessServerAdministration => {
                output.insert(PermissionType::ServerAdmin);
            }
            // location
            Permissions::ManageLocations => {
                output.insert(PermissionType::LocationMutate);
            }
            // sensor
            Permissions::EditSensorLocation => {
                output.insert(PermissionType::SensorMutate);
            }
            Permissions::ViewSensorDetails => {
                output.insert(PermissionType::SensorQuery);
            }
            // stock line
            // stock line & stocktake lines
            Permissions::ViewStock => {
                output.insert(PermissionType::StockLineQuery);
                output.insert(PermissionType::StocktakeQuery);
            }
            Permissions::EditStock => {
                output.insert(PermissionType::StockLineMutate);
            }
            Permissions::CreateRepacksOrSplitStock => {
                output.insert(PermissionType::CreateRepack);
            }
            // stocktake
            Permissions::CreateStocktake => {
                output.insert(PermissionType::StocktakeMutate);
            }
            Permissions::DeleteStocktake => {
                output.insert(PermissionType::StocktakeMutate);
            }
            Permissions::AddStocktakeLines => {
                output.insert(PermissionType::StocktakeMutate);
            }
            Permissions::EditStocktakeLines => {
                output.insert(PermissionType::StocktakeMutate);
            }
            Permissions::DeleteStocktakeLines => {
                output.insert(PermissionType::StocktakeMutate);
            }
            // inventory adjustments
            Permissions::EnterInventoryAdjustments => {
                output.insert(PermissionType::InventoryAdjustmentMutate);
            }
            // customer invoices
            Permissions::ViewCustomerInvoices => {
                output.insert(PermissionType::OutboundShipmentQuery);
                output.insert(PermissionType::CustomerReturnQuery);
                output.insert(PermissionType::PrescriptionQuery);
            }
            Permissions::CreateCustomerInvoices => {
                output.insert(PermissionType::OutboundShipmentMutate);
                output.insert(PermissionType::PrescriptionMutate);
            }
            Permissions::EditCustomerInvoices => {
                output.insert(PermissionType::OutboundShipmentMutate);
                output.insert(PermissionType::PrescriptionMutate);
            }
            // supplier invoices
            Permissions::ViewSupplierInvoices => {
                output.insert(PermissionType::InboundShipmentQuery);
                output.insert(PermissionType::SupplierReturnQuery);
            }
            Permissions::EditSupplierInvoices => {
                output.insert(PermissionType::InboundShipmentMutate);
            }
            Permissions::CreateSupplierInvoices => {
                output.insert(PermissionType::InboundShipmentMutate);
            }
            // returns
            Permissions::ReturnStockFromSupplierInvoices => {
                output.insert(PermissionType::SupplierReturnMutate);
            }
            Permissions::ReturnStockFromCustomerInvoices => {
                output.insert(PermissionType::CustomerReturnMutate);
            }
            // requisitions
            Permissions::ViewRequisitions => {
                output.insert(PermissionType::RequisitionQuery);
                output.insert(PermissionType::RnrFormQuery);
            }
            Permissions::CreateAndEditRequisitions => {
                output.insert(PermissionType::RequisitionMutate);
                output.insert(PermissionType::RnrFormMutate);
            }
            Permissions::ConfirmInternalOrderSent => {
                output.insert(PermissionType::RequisitionSend);
            }
            Permissions::CreateCustomerInvoicesFromRequisitions => {
                output.insert(PermissionType::RequisitionCreateOutboundShipment);
            }
            // purchase orders
            Permissions::ViewPurchaseOrders => {
                output.insert(PermissionType::PurchaseOrderQuery);
            }
            Permissions::EditPurchaseOrders => {
                output.insert(PermissionType::PurchaseOrderMutate);
            }
            Permissions::AuthorisePurchaseOrders => {
                output.insert(PermissionType::PurchaseOrderAuthorise);
            }
            Permissions::FinalisePurchaseOrders => {
                output.insert(PermissionType::PurchaseOrderFinalise);
            }
            // goods received
            Permissions::ViewGoodsReceived => {
                output.insert(PermissionType::InboundShipmentExternalQuery);
            }
            Permissions::AddEditGoodsReceived => {
                output.insert(PermissionType::InboundShipmentExternalMutate);
            }
            Permissions::FinaliseGoodsReceived => {
                output.insert(PermissionType::InboundShipmentExternalVerify);
            }
            Permissions::AuthoriseGoodsReceived => {
                output.insert(PermissionType::InboundShipmentExternalAuthorise);
            }
            // reports
            Permissions::ViewReports => {
                output.insert(PermissionType::Report);
            }
            // log
            Permissions::ViewLog => {
                output.insert(PermissionType::LogQuery);
            }
            // patient
            Permissions::AddPatients => {
                output.insert(PermissionType::PatientMutate);
            }
            Permissions::EditPatientDetails => {
                output.insert(PermissionType::PatientMutate);
            }
            Permissions::ViewPatients => {
                output.insert(PermissionType::PatientQuery);
            }
            // items
            Permissions::EditItems => {
                output.insert(PermissionType::ItemMutate);
            }
            Permissions::EditItemNamesCodesAndUnits => {
                output.insert(PermissionType::ItemNamesCodesAndUnitsMutate);
            }
            // cold chain
            Permissions::ColdChainApi => {
                output.insert(PermissionType::ColdChainApi);
            }
            // assets
            Permissions::ViewAssets => {
                output.insert(PermissionType::AssetQuery);
            }
            Permissions::AddEditAssets => {
                output.insert(PermissionType::AssetMutate);
            }
            Permissions::AddAssetsViaDataMatrix => {
                output.insert(PermissionType::AssetMutateViaDataMatrix);
            }
            Permissions::SetupAssets => {
                output.insert(PermissionType::AssetCatalogueItemMutate);
            }
            Permissions::ChangeAssetStatus => {
                output.insert(PermissionType::AssetStatusMutate);
            }
            Permissions::EditCustomerSupplierManufacturerNames => {
                output.insert(PermissionType::NamePropertiesMutate);
            }
            Permissions::EditCentralData => {
                output.insert(PermissionType::EditCentralData);
            }
            Permissions::ViewAndEditVaccineVialMonitorStatus => {
                output.insert(PermissionType::ViewAndEditVvmStatus);
            }
            Permissions::AddEditPrescribers => {
                output.insert(PermissionType::MutateClinician);
            }
            Permissions::CancelFinalisedInvoices => {
                output.insert(PermissionType::CancelFinalisedInvoices);
            }
            Permissions::FinaliseSupplierInvoices => {
                output.insert(PermissionType::InboundShipmentVerify);
            }
            // Slot 205, "Restrict to prescriptions" — the prescriber's
            // vertical (spec/prescription-requests). Legacy phrased it as a
            // restriction because it had no way to say "may prescribe"; here it
            // is read as the grant it always meant, and a prescriber's cut-down
            // navigation follows from the permissions they are NOT given rather
            // than from one that takes capability away.
            //
            // It keeps its own slot rather than borrowing 13
            // (`LogOnInDispensaryMode`), which is ticked for ordinary dispensary
            // staff: prescribing and dispensing are separate jobs, and a site
            // may grant either without the other.
            Permissions::RestrictToPrescriptions => {
                output.insert(PermissionType::PrescriptionRequestQuery);
                output.insert(PermissionType::PrescriptionRequestMutate);
            }
            //
            // Remaining `Permissions` variants are legacy mSupply permissions
            // with no equivalent in open mSupply's `PermissionType` — e.g. they
            // gate features that don't exist here (builds, tenders, drug
            // interaction groups, currencies, etc.), are UI-only toggles, or
            // are marked deprecated. Anything unmapped is intentionally
            // ignored rather than granted.
            _ => continue,
        }
    }
    output
}

#[cfg(test)]
mod test {
    use super::*;

    /// spec/procurement/data.md § while the permissions are provisional: every user gets the
    /// six tender permissions whatever 4D sends, and never the log permission with them.
    #[test]
    fn provisional_tender_permissions_are_always_given_without_log_query() {
        // The login, offline login and user-store-permission sync read the constant, so naming the
        // six here is what fails when one is dropped from it.
        let mut named = vec![
            PermissionType::TenderQuery,
            PermissionType::TenderMutate,
            PermissionType::TenderConfirm,
            PermissionType::TenderQuoteQuery,
            PermissionType::TenderQuoteMutate,
            PermissionType::TenderContractQuery,
        ];
        let mut provisional = PROVISIONAL_TENDER_PERMISSIONS.to_vec();
        named.sort_by_key(|permission| format!("{permission:?}"));
        provisional.sort_by_key(|permission| format!("{permission:?}"));
        assert_eq!(provisional, named);

        let granted = permissions_to_domain(Vec::new());
        for permission in PROVISIONAL_TENDER_PERMISSIONS {
            assert!(
                granted.contains(&permission),
                "{permission:?} must be given"
            );
        }
        assert_eq!(granted.len(), PROVISIONAL_TENDER_PERMISSIONS.len());
        assert!(!granted.contains(&PermissionType::LogQuery));

        let granted = permissions_to_domain(map_api_permissions(vec![true; 10]));
        for permission in PROVISIONAL_TENDER_PERMISSIONS {
            assert!(
                granted.contains(&permission),
                "{permission:?} must be given"
            );
        }
    }

    /// spec/prescription-requests § permissions.
    ///
    /// Legacy slot 205 ("Restrict to prescriptions", msupply 655443ac) is the
    /// only way the prescription-request permissions can reach a site from
    /// central, and it grants BOTH halves: legacy has one tick for the whole
    /// job, so a prescriber who can open the list can also write to it.
    ///
    /// The "nothing else does" half matters as much: a slot quietly standing in
    /// for 205 would hand the prescriber's vertical to ordinary dispensary
    /// staff on upgrade.
    #[test]
    fn legacy_205_grants_the_prescription_request_pair_and_nothing_else_does() {
        // The wire is a bool per slot, 1-indexed, so 205 sits at index 204
        let mut payload = vec![false; 205];
        payload[204] = true;
        let granted = permissions_to_domain(map_api_permissions(payload));

        assert!(
            granted.contains(&PermissionType::PrescriptionRequestQuery)
                && granted.contains(&PermissionType::PrescriptionRequestMutate),
            "legacy 205 must grant both prescription-request permissions"
        );

        for slot in 1..=600usize {
            if slot == 205 {
                continue;
            }
            let mut payload = vec![false; slot];
            payload[slot - 1] = true;
            let granted = permissions_to_domain(map_api_permissions(payload));
            assert!(
                !granted.contains(&PermissionType::PrescriptionRequestQuery)
                    && !granted.contains(&PermissionType::PrescriptionRequestMutate),
                "legacy {} must not grant the prescription-request permissions",
                slot
            );
        }
    }
}
