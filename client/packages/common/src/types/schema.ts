export type Maybe<T> = T | null;
export type InputMaybe<T> = Maybe<T>;
export type Exact<T extends { [key: string]: unknown }> = {
  [K in keyof T]: T[K];
};
export type MakeOptional<T, K extends keyof T> = Omit<T, K> & {
  [SubKey in K]?: Maybe<T[SubKey]>;
};
export type MakeMaybe<T, K extends keyof T> = Omit<T, K> & {
  [SubKey in K]: Maybe<T[SubKey]>;
};
export type MakeEmpty<
  T extends { [key: string]: unknown },
  K extends keyof T,
> = { [_ in K]?: never };
export type Incremental<T> =
  | T
  | {
      [P in keyof T]?: P extends ' $fragmentName' | '__typename' ? T[P] : never;
    };
/** All built-in and custom scalars, mapped to their actual values */
export type Scalars = {
  ID: { input: string; output: string };
  String: { input: string; output: string };
  Boolean: { input: boolean; output: boolean };
  Int: { input: number; output: number };
  Float: { input: number; output: number };
  /**
   * Implement the DateTime<Utc> scalar
   *
   * The input/output is a string in RFC3339 format.
   */
  DateTime: { input: string; output: string };
  /** A scalar that can represent any JSON value. */
  JSON: { input: any; output: any };
  /** A scalar that can represent any JSON Object value. */
  JSONObject: { input: any; output: any };
  /**
   * ISO 8601 calendar date without timezone.
   * Format: %Y-%m-%d
   *
   * # Examples
   *
   * * `1994-11-13`
   * * `2000-02-24`
   */
  NaiveDate: { input: string; output: string };
  /**
   * ISO 8601 combined date and time without timezone.
   *
   * # Examples
   *
   * * `2015-07-01T08:59:60.123`,
   */
  NaiveDateTime: { input: string; output: string };
};

export type AbbreviationFilterInput = {
  id?: InputMaybe<EqualFilterStringInput>;
  text?: InputMaybe<StringFilterInput>;
};

export type AbbreviationNode = {
  __typename: 'AbbreviationNode';
  expansion: Scalars['String']['output'];
  id: Scalars['String']['output'];
  text: Scalars['String']['output'];
};

export type AccountBlocked = AuthTokenErrorInterface & {
  __typename: 'AccountBlocked';
  description: Scalars['String']['output'];
  timeoutRemaining: Scalars['Int']['output'];
};

export type ActiveEncounterEventFilterInput = {
  data?: InputMaybe<StringFilterInput>;
  /**
   * Only include events that are for the current encounter, i.e. have matching encounter type
   * and matching encounter name of the current encounter. If not set all events with matching
   * encounter type are returned.
   */
  isCurrentEncounter?: InputMaybe<Scalars['Boolean']['input']>;
  type?: InputMaybe<EqualFilterStringInput>;
};

export type ActivityLogConnector = {
  __typename: 'ActivityLogConnector';
  nodes: Array<ActivityLogNode>;
  totalCount: Scalars['Int']['output'];
};

export type ActivityLogFilterInput = {
  id?: InputMaybe<EqualFilterStringInput>;
  /** true: only the high-risk events; false: none of them */
  isHighRisk?: InputMaybe<Scalars['Boolean']['input']>;
  recordId?: InputMaybe<EqualFilterStringInput>;
  storeId?: InputMaybe<EqualFilterStringInput>;
  type?: InputMaybe<EqualFilterActivityLogTypeInput>;
  userId?: InputMaybe<EqualFilterStringInput>;
};

export type ActivityLogNode = {
  __typename: 'ActivityLogNode';
  datetime: Scalars['DateTime']['output'];
  from?: Maybe<Scalars['String']['output']>;
  id: Scalars['String']['output'];
  /** Whether the event is high risk, which depends only on the event */
  isHighRisk: Scalars['Boolean']['output'];
  recordId?: Maybe<Scalars['String']['output']>;
  store?: Maybe<StoreNode>;
  storeId?: Maybe<Scalars['String']['output']>;
  to?: Maybe<Scalars['String']['output']>;
  type: ActivityLogNodeType;
  user?: Maybe<UserNode>;
};

export enum ActivityLogNodeType {
  AssetCatalogueItemCreated = 'ASSET_CATALOGUE_ITEM_CREATED',
  AssetCatalogueItemPropertyCreated = 'ASSET_CATALOGUE_ITEM_PROPERTY_CREATED',
  AssetCreated = 'ASSET_CREATED',
  AssetDeleted = 'ASSET_DELETED',
  AssetLogCreated = 'ASSET_LOG_CREATED',
  AssetLogReasonCreated = 'ASSET_LOG_REASON_CREATED',
  AssetLogReasonDeleted = 'ASSET_LOG_REASON_DELETED',
  AssetPropertyCreated = 'ASSET_PROPERTY_CREATED',
  AssetUpdated = 'ASSET_UPDATED',
  BundledItemCreated = 'BUNDLED_ITEM_CREATED',
  BundledItemDeleted = 'BUNDLED_ITEM_DELETED',
  BundledItemUpdated = 'BUNDLED_ITEM_UPDATED',
  DemographicIndicatorCreated = 'DEMOGRAPHIC_INDICATOR_CREATED',
  DemographicIndicatorUpdated = 'DEMOGRAPHIC_INDICATOR_UPDATED',
  DemographicProjectionCreated = 'DEMOGRAPHIC_PROJECTION_CREATED',
  DemographicProjectionUpdated = 'DEMOGRAPHIC_PROJECTION_UPDATED',
  InventoryAdjustment = 'INVENTORY_ADJUSTMENT',
  InvoiceCreated = 'INVOICE_CREATED',
  InvoiceDateBackdated = 'INVOICE_DATE_BACKDATED',
  InvoiceDeleted = 'INVOICE_DELETED',
  InvoiceNumberAllocated = 'INVOICE_NUMBER_ALLOCATED',
  InvoiceReceivedQtyUpdated = 'INVOICE_RECEIVED_QTY_UPDATED',
  InvoiceStatusAllocated = 'INVOICE_STATUS_ALLOCATED',
  InvoiceStatusCancelled = 'INVOICE_STATUS_CANCELLED',
  InvoiceStatusDelivered = 'INVOICE_STATUS_DELIVERED',
  InvoiceStatusPicked = 'INVOICE_STATUS_PICKED',
  InvoiceStatusReceived = 'INVOICE_STATUS_RECEIVED',
  InvoiceStatusShipped = 'INVOICE_STATUS_SHIPPED',
  InvoiceStatusVerified = 'INVOICE_STATUS_VERIFIED',
  ItemVariantCreated = 'ITEM_VARIANT_CREATED',
  ItemVariantDeleted = 'ITEM_VARIANT_DELETED',
  ItemVariantUpdated = 'ITEM_VARIANT_UPDATED',
  ItemVariantUpdatedName = 'ITEM_VARIANT_UPDATED_NAME',
  ItemVariantUpdateDosePerUnit = 'ITEM_VARIANT_UPDATE_DOSE_PER_UNIT',
  ItemVariantUpdateLocationType = 'ITEM_VARIANT_UPDATE_LOCATION_TYPE',
  ItemVariantUpdateManufacturer = 'ITEM_VARIANT_UPDATE_MANUFACTURER',
  ItemVariantUpdateVvmType = 'ITEM_VARIANT_UPDATE_VVM_TYPE',
  LabelPrinterSettingsUpdated = 'LABEL_PRINTER_SETTINGS_UPDATED',
  PackagingVariantCreated = 'PACKAGING_VARIANT_CREATED',
  PackagingVariantDeleted = 'PACKAGING_VARIANT_DELETED',
  PackagingVariantUpdated = 'PACKAGING_VARIANT_UPDATED',
  PatientCreated = 'PATIENT_CREATED',
  PatientUpdated = 'PATIENT_UPDATED',
  PrescriptionCreated = 'PRESCRIPTION_CREATED',
  PrescriptionDeleted = 'PRESCRIPTION_DELETED',
  PrescriptionRequestCreated = 'PRESCRIPTION_REQUEST_CREATED',
  PrescriptionRequestDeleted = 'PRESCRIPTION_REQUEST_DELETED',
  PrescriptionRequestDispensed = 'PRESCRIPTION_REQUEST_DISPENSED',
  PrescriptionRequestReadyToDispense = 'PRESCRIPTION_REQUEST_READY_TO_DISPENSE',
  PrescriptionRequestUpdated = 'PRESCRIPTION_REQUEST_UPDATED',
  PrescriptionStatusCancelled = 'PRESCRIPTION_STATUS_CANCELLED',
  PrescriptionStatusPicked = 'PRESCRIPTION_STATUS_PICKED',
  PrescriptionStatusVerified = 'PRESCRIPTION_STATUS_VERIFIED',
  ProgramCreated = 'PROGRAM_CREATED',
  ProgramUpdated = 'PROGRAM_UPDATED',
  PurchaseOrderCancelled = 'PURCHASE_ORDER_CANCELLED',
  PurchaseOrderConfirmed = 'PURCHASE_ORDER_CONFIRMED',
  PurchaseOrderCreated = 'PURCHASE_ORDER_CREATED',
  PurchaseOrderDeleted = 'PURCHASE_ORDER_DELETED',
  PurchaseOrderFinalised = 'PURCHASE_ORDER_FINALISED',
  PurchaseOrderLineCreated = 'PURCHASE_ORDER_LINE_CREATED',
  PurchaseOrderLineDeleted = 'PURCHASE_ORDER_LINE_DELETED',
  PurchaseOrderLineStatusChangedFromSentToNew = 'PURCHASE_ORDER_LINE_STATUS_CHANGED_FROM_SENT_TO_NEW',
  PurchaseOrderLineStatusClosed = 'PURCHASE_ORDER_LINE_STATUS_CLOSED',
  PurchaseOrderLineUpdated = 'PURCHASE_ORDER_LINE_UPDATED',
  PurchaseOrderRequestApproval = 'PURCHASE_ORDER_REQUEST_APPROVAL',
  PurchaseOrderSent = 'PURCHASE_ORDER_SENT',
  PurchaseOrderStatusChangedFromSentToConfirmed = 'PURCHASE_ORDER_STATUS_CHANGED_FROM_SENT_TO_CONFIRMED',
  PurchaseOrderUnauthorised = 'PURCHASE_ORDER_UNAUTHORISED',
  QuantityForLineHasBeenSetToZero = 'QUANTITY_FOR_LINE_HAS_BEEN_SET_TO_ZERO',
  Repack = 'REPACK',
  RequisitionApproved = 'REQUISITION_APPROVED',
  RequisitionCreated = 'REQUISITION_CREATED',
  RequisitionDeleted = 'REQUISITION_DELETED',
  RequisitionNumberAllocated = 'REQUISITION_NUMBER_ALLOCATED',
  RequisitionStatusFinalised = 'REQUISITION_STATUS_FINALISED',
  RequisitionStatusSent = 'REQUISITION_STATUS_SENT',
  RnrFormCreated = 'RNR_FORM_CREATED',
  RnrFormDeleted = 'RNR_FORM_DELETED',
  RnrFormFinalised = 'RNR_FORM_FINALISED',
  RnrFormUpdated = 'RNR_FORM_UPDATED',
  SensorLocationChanged = 'SENSOR_LOCATION_CHANGED',
  StocktakeCreated = 'STOCKTAKE_CREATED',
  StocktakeDeleted = 'STOCKTAKE_DELETED',
  StocktakeEdited = 'STOCKTAKE_EDITED',
  StocktakeStatusFinalised = 'STOCKTAKE_STATUS_FINALISED',
  StockBatchChange = 'STOCK_BATCH_CHANGE',
  StockCampaignChange = 'STOCK_CAMPAIGN_CHANGE',
  StockCostPriceChange = 'STOCK_COST_PRICE_CHANGE',
  StockExpiryDateChange = 'STOCK_EXPIRY_DATE_CHANGE',
  StockLineEdit = 'STOCK_LINE_EDIT',
  StockLocationChange = 'STOCK_LOCATION_CHANGE',
  StockOffHold = 'STOCK_OFF_HOLD',
  StockOnHold = 'STOCK_ON_HOLD',
  StockSellPriceChange = 'STOCK_SELL_PRICE_CHANGE',
  TenderAdvertised = 'TENDER_ADVERTISED',
  TenderAdvertisingRouteChanged = 'TENDER_ADVERTISING_ROUTE_CHANGED',
  TenderClosingDateChangedOnHsh = 'TENDER_CLOSING_DATE_CHANGED_ON_HSH',
  TenderConfirmed = 'TENDER_CONFIRMED',
  TenderCreated = 'TENDER_CREATED',
  TenderDeleted = 'TENDER_DELETED',
  TenderDetailsChanged = 'TENDER_DETAILS_CHANGED',
  TenderDocumentVersionRemoved = 'TENDER_DOCUMENT_VERSION_REMOVED',
  TenderDocumentVersionUploaded = 'TENDER_DOCUMENT_VERSION_UPLOADED',
  TenderEvaluation = 'TENDER_EVALUATION',
  TenderExchangeRatesConfirmed = 'TENDER_EXCHANGE_RATES_CONFIRMED',
  TenderFinalised = 'TENDER_FINALISED',
  TenderLinesImported = 'TENDER_LINES_IMPORTED',
  TenderLinesMoved = 'TENDER_LINES_MOVED',
  TenderLineAdded = 'TENDER_LINE_ADDED',
  TenderLineChanged = 'TENDER_LINE_CHANGED',
  TenderLineDeleted = 'TENDER_LINE_DELETED',
  TenderLineEvaluationChanged = 'TENDER_LINE_EVALUATION_CHANGED',
  TenderNegotiationAndAward = 'TENDER_NEGOTIATION_AND_AWARD',
  TenderPublishedOnHsh = 'TENDER_PUBLISHED_ON_HSH',
  TenderQuotesDownloadedFromHsh = 'TENDER_QUOTES_DOWNLOADED_FROM_HSH',
  TenderQuotesLoaded = 'TENDER_QUOTES_LOADED',
  TenderQuotesReplaced = 'TENDER_QUOTES_REPLACED',
  TenderQuoteChanged = 'TENDER_QUOTE_CHANGED',
  TenderQuoteDeleted = 'TENDER_QUOTE_DELETED',
  TenderQuoteEvaluated = 'TENDER_QUOTE_EVALUATED',
  TenderResponsesReceived = 'TENDER_RESPONSES_RECEIVED',
  TenderReturnedToPlanning = 'TENDER_RETURNED_TO_PLANNING',
  TenderSupplierAdded = 'TENDER_SUPPLIER_ADDED',
  TenderSupplierRemoved = 'TENDER_SUPPLIER_REMOVED',
  TenderSupplierUpdated = 'TENDER_SUPPLIER_UPDATED',
  TenderUploadedToHsh = 'TENDER_UPLOADED_TO_HSH',
  UserLoggedIn = 'USER_LOGGED_IN',
  VaccinationCreated = 'VACCINATION_CREATED',
  VaccinationDeleted = 'VACCINATION_DELETED',
  VaccinationUpdated = 'VACCINATION_UPDATED',
  VaccineCourseCreated = 'VACCINE_COURSE_CREATED',
  VaccineCourseUpdated = 'VACCINE_COURSE_UPDATED',
  VolumePerPackChanged = 'VOLUME_PER_PACK_CHANGED',
  VvmStatusLogUpdated = 'VVM_STATUS_LOG_UPDATED',
}

export type ActivityLogResponse = ActivityLogConnector;

export enum ActivityLogSortFieldInput {
  ActivityLogType = 'activityLogType',
  Id = 'id',
  RecordId = 'recordId',
  UserId = 'userId',
}

export type ActivityLogSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: ActivityLogSortFieldInput;
};

/**
 * A line whose month already has real consumption for its item: the estimate is
 * added on top of it
 */
export type ActualConsumptionOverlapNode = {
  __typename: 'ActualConsumptionOverlapNode';
  actualQuantity: Scalars['Float']['output'];
  /** Index into the input lines */
  line: Scalars['Int']['output'];
};

export type AddFromMasterListError = {
  __typename: 'AddFromMasterListError';
  error: AddFromMasterListErrorInterface;
};

export type AddFromMasterListErrorInterface = {
  description: Scalars['String']['output'];
};

export type AddFromMasterListInput = {
  masterListId: Scalars['String']['input'];
  requestRequisitionId: Scalars['String']['input'];
};

export type AddFromMasterListResponse =
  | AddFromMasterListError
  | RequisitionLineConnector;

export type AddToInboundShipmentFromMasterListError = {
  __typename: 'AddToInboundShipmentFromMasterListError';
  error: AddToInboundShipmentFromMasterListErrorInterface;
};

export type AddToInboundShipmentFromMasterListErrorInterface = {
  description: Scalars['String']['output'];
};

export type AddToInboundShipmentFromMasterListResponse =
  | AddToInboundShipmentFromMasterListError
  | InvoiceLineConnector;

export type AddToOutboundShipmentFromMasterListError = {
  __typename: 'AddToOutboundShipmentFromMasterListError';
  error: AddToOutboundShipmentFromMasterListErrorInterface;
};

export type AddToOutboundShipmentFromMasterListErrorInterface = {
  description: Scalars['String']['output'];
};

export type AddToOutboundShipmentFromMasterListResponse =
  | AddToOutboundShipmentFromMasterListError
  | InvoiceLineConnector;

export type AddToPurchaseOrderFromMasterListError = {
  __typename: 'AddToPurchaseOrderFromMasterListError';
  error: AddToPurchaseOrderFromMasterListErrorInterface;
};

export type AddToPurchaseOrderFromMasterListErrorInterface = {
  description: Scalars['String']['output'];
};

export type AddToPurchaseOrderFromMasterListInput = {
  masterListId: Scalars['String']['input'];
  purchaseOrderId: Scalars['String']['input'];
};

export type AddToPurchaseOrderFromMasterListResponse =
  | AddToPurchaseOrderFromMasterListError
  | PurchaseOrderLineConnector;

export type AddToShipmentFromMasterListInput = {
  masterListId: Scalars['String']['input'];
  shipmentId: Scalars['String']['input'];
};

export type AdjustmentReasonNotProvided =
  InsertInventoryAdjustmentErrorInterface &
    InsertStockLineErrorInterface &
    InsertStocktakeLineErrorInterface &
    UpdateStocktakeLineErrorInterface & {
      __typename: 'AdjustmentReasonNotProvided';
      description: Scalars['String']['output'];
    };

export type AdjustmentReasonNotValid = InsertStocktakeLineErrorInterface &
  UpdateStocktakeLineErrorInterface & {
    __typename: 'AdjustmentReasonNotValid';
    description: Scalars['String']['output'];
  };

export enum AdjustmentTypeInput {
  Addition = 'ADDITION',
  Reduction = 'REDUCTION',
}

export type AdminPasswordRequired = InitialiseAsCentralServerErrorInterface & {
  __typename: 'AdminPasswordRequired';
  description: Scalars['String']['output'];
};

export type AdminUserCreationFailed =
  InitialiseAsCentralServerErrorInterface & {
    __typename: 'AdminUserCreationFailed';
    description: Scalars['String']['output'];
  };

export type AdminUsernameRequired = InitialiseAsCentralServerErrorInterface & {
  __typename: 'AdminUsernameRequired';
  description: Scalars['String']['output'];
};

export type AdvertisingRouteLocked =
  UpdateTenderAdvertisingRouteErrorInterface & {
    __typename: 'AdvertisingRouteLocked';
    description: Scalars['String']['output'];
  };

export type AllStoreDataDescription = {
  __typename: 'AllStoreDataDescription';
  storeName: Scalars['String']['output'];
};

export type AllocateOutboundShipmentUnallocatedLineError = {
  __typename: 'AllocateOutboundShipmentUnallocatedLineError';
  error: AllocateOutboundShipmentUnallocatedLineErrorInterface;
};

export type AllocateOutboundShipmentUnallocatedLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type AllocateOutboundShipmentUnallocatedLineNode = {
  __typename: 'AllocateOutboundShipmentUnallocatedLineNode';
  deletes: Array<DeleteResponse>;
  inserts: InvoiceLineConnector;
  issuedExpiringSoonStockLines: StockLineConnector;
  skippedExpiredStockLines: StockLineConnector;
  skippedOnHoldStockLines: StockLineConnector;
  /**
   * Batches of a different campaign than the shipment's (or any campaign,
   * on a shipment with none).
   */
  skippedOtherCampaignStockLines: StockLineConnector;
  skippedUnusableVvmStatusLines: StockLineConnector;
  updates: InvoiceLineConnector;
};

export type AllocateOutboundShipmentUnallocatedLineResponse =
  | AllocateOutboundShipmentUnallocatedLineError
  | AllocateOutboundShipmentUnallocatedLineNode;

export type AllocateOutboundShipmentUnallocatedLineResponseWithId = {
  __typename: 'AllocateOutboundShipmentUnallocatedLineResponseWithId';
  id: Scalars['String']['output'];
  response: AllocateOutboundShipmentUnallocatedLineResponse;
};

export type AllocateProgramNumberInput = {
  numberName: Scalars['String']['input'];
};

export type AllocateProgramNumberResponse = NumberNode;

export type AlreadyInitialised = InitialiseAsCentralServerErrorInterface & {
  __typename: 'AlreadyInitialised';
  description: Scalars['String']['output'];
};

export type AmcForecastNode = {
  __typename: 'AmcForecastNode';
  averageMonthlyConsumption: Scalars['Float']['output'];
};

export type AncillaryCycleDetected = UpsertAncillaryItemErrorInterface & {
  __typename: 'AncillaryCycleDetected';
  description: Scalars['String']['output'];
};

export type AncillaryDeltaNode = {
  __typename: 'AncillaryDeltaNode';
  /**
   * Current quantity on the existing requisition line. `None` for items that
   * don't yet have a line (i.e. entries in `toAdd`).
   */
  currentQuantity?: Maybe<Scalars['Float']['output']>;
  item: ItemNode;
  itemId: Scalars['String']['output'];
  requiredQuantity: Scalars['Float']['output'];
};

export type AncillaryItemMutations = {
  __typename: 'AncillaryItemMutations';
  deleteAncillaryItem: DeleteAncillaryItemResponse;
  /** Sets an item's own wastage rate (%) as an ancillary supply */
  setSupplyWastageRate: SetSupplyWastageRateResponse;
  upsertAncillaryItem: UpsertAncillaryItemResponse;
};

export type AncillaryItemMutationsDeleteAncillaryItemArgs = {
  input: DeleteAncillaryItemInput;
  storeId: Scalars['String']['input'];
};

export type AncillaryItemMutationsSetSupplyWastageRateArgs = {
  input: SetSupplyWastageRateInput;
  storeId: Scalars['String']['input'];
};

export type AncillaryItemMutationsUpsertAncillaryItemArgs = {
  input: UpsertAncillaryItemInput;
  storeId: Scalars['String']['input'];
};

export type AncillaryItemNode = {
  __typename: 'AncillaryItemNode';
  /** The ancillary item — the item to be added to the order as a supply for the principal. */
  ancillaryItem?: Maybe<ItemNode>;
  ancillaryItemId: Scalars['String']['output'];
  /** Right-hand side of the stored `x:y` ratio (ancillary count). */
  ancillaryQuantity: Scalars['Float']['output'];
  /** Ordered against the principal's quantity net of its wastage rate */
  excludePrincipalWastage: Scalars['Boolean']['output'];
  id: Scalars['String']['output'];
  /** The principal item — the item this ancillary supply should be ordered alongside. */
  item?: Maybe<ItemNode>;
  itemId: Scalars['String']['output'];
  /** Left-hand side of the stored `x:y` ratio (principal count). */
  itemQuantity: Scalars['Float']['output'];
};

export type AncillaryMaxDepthExceeded = UpsertAncillaryItemErrorInterface & {
  __typename: 'AncillaryMaxDepthExceeded';
  actual: Scalars['Int']['output'];
  description: Scalars['String']['output'];
  max: Scalars['Int']['output'];
};

export type AncillaryRatioForecastNode = {
  __typename: 'AncillaryRatioForecastNode';
  /** One per principal line on the order */
  principals: Array<AncillaryRatioPrincipalNode>;
};

export type AncillaryRatioPrincipalNode = {
  __typename: 'AncillaryRatioPrincipalNode';
  ancillaryQuantity: Scalars['Float']['output'];
  item?: Maybe<ItemNode>;
  itemId: Scalars['String']['output'];
  /**
   * The configured ratio: `itemQuantity` principal units to `ancillaryQuantity`
   * ancillary units, as on `AncillaryItemNode`
   */
  itemQuantity: Scalars['Float']['output'];
  /** This principal's share of the line's monthly demand */
  monthlyConsumption: Scalars['Float']['output'];
  /** The ancillary's own wastage rate (%) as a supply, added on top of the ratio; 0 when none */
  ownWastageRate: Scalars['Float']['output'];
  /** The principal line's monthly demand */
  principalMonthlyConsumption: Scalars['Float']['output'];
  /** The principal's monthly demand net of the deducted wastage */
  principalUsableConsumption: Scalars['Float']['output'];
  /** The principal's wastage rate (%) deducted before the ratio applies; 0 when none */
  wastageRate: Scalars['Float']['output'];
};

/**
 * Whether a request requisition has outstanding ancillary-item work to do.
 * `NeedsAdd` takes priority over `NeedsUpdate`: once the user has added the
 * missing lines, any remaining stale quantities surface as `NeedsUpdate`.
 */
export enum AncillaryStateNode {
  NeedsAdd = 'NEEDS_ADD',
  NeedsUpdate = 'NEEDS_UPDATE',
  None = 'NONE',
}

export type AncillaryStateResponse = {
  __typename: 'AncillaryStateResponse';
  /** Number of ancillary items in the banner-worthy state. Zero when state is `None`. */
  count: Scalars['Int']['output'];
  state: AncillaryStateNode;
  /**
   * Items missing from the requisition that need to be added. Always populated
   * from the underlying plan, regardless of `state` — the client can show the
   * full breakdown even when the banner-relevant state is `NeedsUpdate`.
   */
  toAdd: Array<AncillaryDeltaNode>;
  /** Items present on the requisition with stale quantities. */
  toUpdate: Array<AncillaryDeltaNode>;
};

export enum ApplyToLinesInput {
  AssignIfNone = 'ASSIGN_IF_NONE',
  AssignToAll = 'ASSIGN_TO_ALL',
  None = 'NONE',
  UpdateExistingDonor = 'UPDATE_EXISTING_DONOR',
}

export type AssetCatalogueItemConnector = {
  __typename: 'AssetCatalogueItemConnector';
  nodes: Array<AssetCatalogueItemNode>;
  totalCount: Scalars['Int']['output'];
};

export type AssetCatalogueItemFilterInput = {
  category?: InputMaybe<StringFilterInput>;
  categoryId?: InputMaybe<EqualFilterStringInput>;
  class?: InputMaybe<StringFilterInput>;
  classId?: InputMaybe<EqualFilterStringInput>;
  code?: InputMaybe<StringFilterInput>;
  id?: InputMaybe<EqualFilterStringInput>;
  manufacturer?: InputMaybe<StringFilterInput>;
  model?: InputMaybe<StringFilterInput>;
  search?: InputMaybe<StringFilterInput>;
  subCatalogue?: InputMaybe<StringFilterInput>;
  type?: InputMaybe<StringFilterInput>;
  typeId?: InputMaybe<EqualFilterStringInput>;
};

export type AssetCatalogueItemNode = {
  __typename: 'AssetCatalogueItemNode';
  assetCategory?: Maybe<AssetCategoryNode>;
  assetCategoryId: Scalars['String']['output'];
  assetClass?: Maybe<AssetClassNode>;
  assetClassId: Scalars['String']['output'];
  assetType?: Maybe<AssetTypeNode>;
  assetTypeId: Scalars['String']['output'];
  code: Scalars['String']['output'];
  id: Scalars['String']['output'];
  manufacturer?: Maybe<Scalars['String']['output']>;
  model: Scalars['String']['output'];
  properties: Scalars['String']['output'];
  subCatalogue: Scalars['String']['output'];
};

export type AssetCatalogueItemResponse = AssetCatalogueItemNode | NodeError;

export enum AssetCatalogueItemSortFieldInput {
  Catalogue = 'catalogue',
  Code = 'code',
  Manufacturer = 'manufacturer',
  Model = 'model',
}

export type AssetCatalogueItemSortInput = {
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  key: AssetCatalogueItemSortFieldInput;
};

export type AssetCatalogueItemsResponse = AssetCatalogueItemConnector;

export type AssetCatalogueMutations = {
  __typename: 'AssetCatalogueMutations';
  deleteAssetCatalogueItem: DeleteAssetCatalogueItemResponse;
  insertAssetCatalogueItem: InsertAssetCatalogueItemResponse;
};

export type AssetCatalogueMutationsDeleteAssetCatalogueItemArgs = {
  assetCatalogueItemId: Scalars['String']['input'];
};

export type AssetCatalogueMutationsInsertAssetCatalogueItemArgs = {
  input: InsertAssetCatalogueItemInput;
  storeId: Scalars['String']['input'];
};

export type AssetCategoriesResponse = AssetCategoryConnector;

export type AssetCategoryConnector = {
  __typename: 'AssetCategoryConnector';
  nodes: Array<AssetCategoryNode>;
  totalCount: Scalars['Int']['output'];
};

export type AssetCategoryFilterInput = {
  classId?: InputMaybe<EqualFilterStringInput>;
  id?: InputMaybe<EqualFilterStringInput>;
  name?: InputMaybe<StringFilterInput>;
};

export type AssetCategoryNode = {
  __typename: 'AssetCategoryNode';
  classId: Scalars['String']['output'];
  id: Scalars['String']['output'];
  name: Scalars['String']['output'];
};

export type AssetCategoryResponse = AssetCategoryNode | NodeError;

export enum AssetCategorySortFieldInput {
  Name = 'name',
}

export type AssetCategorySortInput = {
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  key: AssetCategorySortFieldInput;
};

export type AssetClassConnector = {
  __typename: 'AssetClassConnector';
  nodes: Array<AssetClassNode>;
  totalCount: Scalars['Int']['output'];
};

export type AssetClassFilterInput = {
  id?: InputMaybe<EqualFilterStringInput>;
  name?: InputMaybe<StringFilterInput>;
};

export type AssetClassNode = {
  __typename: 'AssetClassNode';
  id: Scalars['String']['output'];
  name: Scalars['String']['output'];
};

export type AssetClassResponse = AssetClassNode | NodeError;

export enum AssetClassSortFieldInput {
  Name = 'name',
}

export type AssetClassSortInput = {
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  key: AssetClassSortFieldInput;
};

export type AssetClassesResponse = AssetClassConnector;

export type AssetConnector = {
  __typename: 'AssetConnector';
  nodes: Array<AssetNode>;
  totalCount: Scalars['Int']['output'];
};

export type AssetFilterInput = {
  assetNumber?: InputMaybe<StringFilterInput>;
  catalogueItemId?: InputMaybe<EqualFilterStringInput>;
  categoryId?: InputMaybe<EqualFilterStringInput>;
  classId?: InputMaybe<EqualFilterStringInput>;
  functionalStatus?: InputMaybe<EqualFilterStatusInput>;
  id?: InputMaybe<EqualFilterStringInput>;
  installationDate?: InputMaybe<DateFilterInput>;
  isNonCatalogue?: InputMaybe<Scalars['Boolean']['input']>;
  notes?: InputMaybe<StringFilterInput>;
  replacementDate?: InputMaybe<DateFilterInput>;
  serialNumber?: InputMaybe<StringFilterInput>;
  storeCodeOrName?: InputMaybe<StringFilterInput>;
  storeId?: InputMaybe<StringFilterInput>;
  typeId?: InputMaybe<EqualFilterStringInput>;
};

export type AssetLogConnector = {
  __typename: 'AssetLogConnector';
  nodes: Array<AssetLogNode>;
  totalCount: Scalars['Int']['output'];
};

export type AssetLogFilterInput = {
  assetId?: InputMaybe<EqualFilterStringInput>;
  id?: InputMaybe<EqualFilterStringInput>;
  logDatetime?: InputMaybe<DatetimeFilterInput>;
  reasonId?: InputMaybe<EqualFilterStringInput>;
  status?: InputMaybe<EqualFilterStatusInput>;
  type?: InputMaybe<EqualFilterAssetLogTypeInput>;
  user?: InputMaybe<StringFilterInput>;
};

export type AssetLogNode = {
  __typename: 'AssetLogNode';
  assetId: Scalars['String']['output'];
  comment?: Maybe<Scalars['String']['output']>;
  createdDatetime: Scalars['DateTime']['output'];
  documents: SyncFileReferenceConnector;
  id: Scalars['String']['output'];
  logDatetime: Scalars['DateTime']['output'];
  reason?: Maybe<AssetLogReasonNode>;
  status?: Maybe<AssetLogStatusNodeType>;
  type: AssetLogTypeNodeType;
  user?: Maybe<UserNode>;
};

export type AssetLogReasonConnector = {
  __typename: 'AssetLogReasonConnector';
  nodes: Array<AssetLogReasonNode>;
  totalCount: Scalars['Int']['output'];
};

export type AssetLogReasonFilterInput = {
  assetLogStatus?: InputMaybe<EqualFilterStatusInput>;
  id?: InputMaybe<EqualFilterStringInput>;
  reason?: InputMaybe<StringFilterInput>;
};

export type AssetLogReasonMutations = {
  __typename: 'AssetLogReasonMutations';
  deleteLogReason: DeleteAssetLogReasonResponse;
  insertAssetLogReason: InsertAssetLogReasonResponse;
};

export type AssetLogReasonMutationsDeleteLogReasonArgs = {
  reasonId: Scalars['String']['input'];
};

export type AssetLogReasonMutationsInsertAssetLogReasonArgs = {
  input: InsertAssetLogReasonInput;
};

export type AssetLogReasonNode = {
  __typename: 'AssetLogReasonNode';
  assetLogStatus: AssetLogStatusNodeType;
  commentsRequired: Scalars['Boolean']['output'];
  id: Scalars['String']['output'];
  reason: Scalars['String']['output'];
};

export enum AssetLogReasonSortFieldInput {
  Status = 'status',
}

export type AssetLogReasonSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: AssetLogReasonSortFieldInput;
};

export type AssetLogReasonsResponse = AssetLogReasonConnector;

export enum AssetLogSortFieldInput {
  LogDatetime = 'logDatetime',
  Status = 'status',
}

export type AssetLogSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: AssetLogSortFieldInput;
};

export enum AssetLogStatusNodeType {
  Decommissioned = 'DECOMMISSIONED',
  Functioning = 'FUNCTIONING',
  FunctioningButNeedsAttention = 'FUNCTIONING_BUT_NEEDS_ATTENTION',
  NotFunctioning = 'NOT_FUNCTIONING',
  NotInstalled = 'NOT_INSTALLED',
  NotInUse = 'NOT_IN_USE',
  Unserviceable = 'UNSERVICEABLE',
}

export enum AssetLogTypeNodeType {
  StatusUpdate = 'STATUS_UPDATE',
  TemperatureMapping = 'TEMPERATURE_MAPPING',
}

export type AssetLogsResponse = AssetLogConnector;

export type AssetNode = {
  __typename: 'AssetNode';
  assetCategory?: Maybe<AssetCategoryNode>;
  assetClass?: Maybe<AssetClassNode>;
  assetNumber?: Maybe<Scalars['String']['output']>;
  assetType?: Maybe<AssetTypeNode>;
  /** Returns a JSON string of the asset catalogue properties e.g {"property_key": "value"} */
  catalogProperties?: Maybe<Scalars['String']['output']>;
  catalogueItem?: Maybe<AssetCatalogueItemNode>;
  catalogueItemId?: Maybe<Scalars['String']['output']>;
  createdDatetime: Scalars['DateTime']['output'];
  documents: SyncFileReferenceConnector;
  donor?: Maybe<NameNode>;
  donorNameId?: Maybe<Scalars['String']['output']>;
  id: Scalars['String']['output'];
  installationDate?: Maybe<Scalars['NaiveDate']['output']>;
  locations: LocationConnector;
  lockedFields: LockedAssetFieldsNode;
  modifiedDatetime: Scalars['DateTime']['output'];
  needsReplacement?: Maybe<Scalars['Boolean']['output']>;
  notes?: Maybe<Scalars['String']['output']>;
  /** Returns a JSON string of the asset properties (defined on the asset itself) e.g {"property_key": "value"} */
  properties: Scalars['String']['output'];
  replacementDate?: Maybe<Scalars['NaiveDate']['output']>;
  serialNumber?: Maybe<Scalars['String']['output']>;
  statusLog?: Maybe<AssetLogNode>;
  store?: Maybe<StoreNode>;
  storeId?: Maybe<Scalars['String']['output']>;
  warrantyEnd?: Maybe<Scalars['NaiveDate']['output']>;
  warrantyStart?: Maybe<Scalars['NaiveDate']['output']>;
};

export type AssetNodeDonorArgs = {
  storeId: Scalars['String']['input'];
};

export type AssetParseResponse = AssetNode | ScannedDataParseError;

export type AssetPropertiesResponse = AssetPropertyConnector;

export type AssetPropertyConnector = {
  __typename: 'AssetPropertyConnector';
  nodes: Array<AssetPropertyNode>;
  totalCount: Scalars['Int']['output'];
};

export type AssetPropertyFilterInput = {
  assetCategoryId?: InputMaybe<EqualFilterStringInput>;
  assetClassId?: InputMaybe<EqualFilterStringInput>;
  assetTypeId?: InputMaybe<EqualFilterStringInput>;
  id?: InputMaybe<EqualFilterStringInput>;
  key?: InputMaybe<EqualFilterStringInput>;
  name?: InputMaybe<StringFilterInput>;
};

export type AssetPropertyNode = {
  __typename: 'AssetPropertyNode';
  allowedValues?: Maybe<Scalars['String']['output']>;
  assetCategoryId?: Maybe<Scalars['String']['output']>;
  assetClassId?: Maybe<Scalars['String']['output']>;
  assetTypeId?: Maybe<Scalars['String']['output']>;
  id: Scalars['String']['output'];
  key: Scalars['String']['output'];
  name: Scalars['String']['output'];
  valueType: PropertyNodeValueType;
};

export enum AssetSortFieldInput {
  AssetNumber = 'assetNumber',
  InstallationDate = 'installationDate',
  ModifiedDatetime = 'modifiedDatetime',
  Notes = 'notes',
  ReplacementDate = 'replacementDate',
  SerialNumber = 'serialNumber',
  Store = 'store',
}

export type AssetSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: AssetSortFieldInput;
};

export type AssetTypeConnector = {
  __typename: 'AssetTypeConnector';
  nodes: Array<AssetTypeNode>;
  totalCount: Scalars['Int']['output'];
};

export type AssetTypeFilterInput = {
  categoryId?: InputMaybe<EqualFilterStringInput>;
  id?: InputMaybe<EqualFilterStringInput>;
  name?: InputMaybe<StringFilterInput>;
};

export type AssetTypeNode = {
  __typename: 'AssetTypeNode';
  categoryId: Scalars['String']['output'];
  id: Scalars['String']['output'];
  name: Scalars['String']['output'];
};

export type AssetTypeResponse = AssetTypeNode | NodeError;

export enum AssetTypeSortFieldInput {
  Name = 'name',
}

export type AssetTypeSortInput = {
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  key: AssetTypeSortFieldInput;
};

export type AssetTypesResponse = AssetTypeConnector;

export type AssetsResponse = AssetConnector;

export type AssignStoresToSiteInput = {
  siteId: Scalars['Int']['input'];
  storeIds: Array<Scalars['String']['input']>;
};

export type AssignStoresToSiteNode = {
  __typename: 'AssignStoresToSiteNode';
  siteId: Scalars['Int']['output'];
  storeIds: Array<Scalars['String']['output']>;
};

export type AuthToken = {
  __typename: 'AuthToken';
  /** When the session expires, as a unix timestamp [s]. */
  expiryDate: Scalars['Int']['output'];
  /**
   * **Deprecated** — there is no longer a separate refresh token. Returned as a duplicate of
   * `token` purely so existing integrations that read this field don't break.
   */
  refresh: Scalars['String']['output'];
  /**
   * **Deprecated** — there is no longer a separate refresh-token expiry. Returned as a
   * duplicate of `expiry_date` purely so existing integrations that read this field don't
   * break.
   */
  refreshExpiryDate: Scalars['Int']['output'];
  /**
   * Bearer token. Web clients ignore this — the browser sends the HttpOnly `session_{port}`
   * cookie automatically. Kept in the response for backwards-compatible API integrations
   * (e.g. Sage) that pass it as `Authorization: Bearer`.
   */
  token: Scalars['String']['output'];
  /**
   * The authenticated user, in the same shape as the `me` query. Lets clients fetch user
   * details (stores, permissions, language, auth timing durations, ...) in the same round
   * trip as the login itself.
   */
  user: UserNode;
};

export type AuthTokenError = {
  __typename: 'AuthTokenError';
  error: AuthTokenErrorInterface;
};

export type AuthTokenErrorInterface = {
  description: Scalars['String']['output'];
};

export type AuthTokenResponse = AuthToken | AuthTokenError;

export type AvailableVolumeAtLocationTypeNode = {
  __typename: 'AvailableVolumeAtLocationTypeNode';
  availableVolume: Scalars['Float']['output'];
  itemVolumePerUnit: Scalars['Float']['output'];
  locationType: LocationTypeNode;
};

export type BackdatingInput = {
  inventoryAdjustmentsEnabled: Scalars['Boolean']['input'];
  maxDays: Scalars['Int']['input'];
  shipmentsEnabled: Scalars['Boolean']['input'];
};

export type BackdatingNode = {
  __typename: 'BackdatingNode';
  inventoryAdjustmentsEnabled: Scalars['Boolean']['output'];
  maxDays: Scalars['Int']['output'];
  shipmentsEnabled: Scalars['Boolean']['output'];
};

export type BarcodeMatchNode = {
  __typename: 'BarcodeMatchNode';
  /** The barcode as people read it */
  barcode: Scalars['String']['output'];
  /** The packaging variant's id, or the proposal's */
  id: Scalars['String']['output'];
  itemId: Scalars['String']['output'];
  /**
   * The item variant to put on the line, for a confirmed barcode. It may be
   * auto-created, so not in the item's variant list.
   */
  itemVariantId?: Maybe<Scalars['String']['output']>;
  manufacturerId?: Maybe<Scalars['String']['output']>;
  packSize?: Maybe<Scalars['Float']['output']>;
  /** For a confirmed barcode */
  packagingVariantId?: Maybe<Scalars['String']['output']>;
  status: BarcodeStatusNode;
  /** The barcode in its standard form with its scheme */
  value: Scalars['String']['output'];
};

export type BarcodeMutations = {
  __typename: 'BarcodeMutations';
  /**
   * Confirms a store's proposal, so the barcode reaches every site. With no
   * packaging variant or item variant given, it goes on the item's auto-created
   * variant for the proposal's manufacturer.
   */
  confirmBarcodeProposal: BarcodeNode;
  /**
   * Removes the barcode from a packaging variant, everywhere. `id` is the
   * packaging variant's. The removal is remembered, so the barcode isn't
   * auto-confirmed for the item again. An auto-created variant left with no
   * barcode is deleted; confirming the barcode again brings it back.
   */
  deleteBarcode: DeleteResponse;
  /**
   * Confirms a barcode for an item without a proposal. Confirming one the item
   * already has returns it.
   */
  insertBarcode: BarcodeNode;
};

export type BarcodeMutationsConfirmBarcodeProposalArgs = {
  id: Scalars['String']['input'];
  itemVariantId?: InputMaybe<Scalars['String']['input']>;
  packagingVariantId?: InputMaybe<Scalars['String']['input']>;
  storeId: Scalars['String']['input'];
};

export type BarcodeMutationsDeleteBarcodeArgs = {
  id: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type BarcodeMutationsInsertBarcodeArgs = {
  input: InsertConfirmedBarcodeInput;
  storeId: Scalars['String']['input'];
};

export type BarcodeNode = {
  __typename: 'BarcodeNode';
  /** The barcode as people read it, e.g. `9506682101352` */
  barcode: Scalars['String']['output'];
  /**
   * The barcode as people read it. Use `barcode`.
   * @deprecated Use `barcode`
   */
  gtin: Scalars['String']['output'];
  /** The packaging variant's id */
  id: Scalars['String']['output'];
  /** The barcode is on a variant central created only to hold barcodes */
  isAutoCreated: Scalars['Boolean']['output'];
  itemId: Scalars['String']['output'];
  itemVariantId?: Maybe<Scalars['String']['output']>;
  manufacturerId?: Maybe<Scalars['String']['output']>;
  packSize?: Maybe<Scalars['Float']['output']>;
  packagingVariantId?: Maybe<Scalars['String']['output']>;
  /**
   * Barcodes no longer have a parent; always null. Kept so older clients
   * that still ask for it keep working.
   * @deprecated Barcodes no longer have a parent
   */
  parentId?: Maybe<Scalars['String']['output']>;
  /**
   * The barcode in its standard form with its scheme, e.g.
   * `gtin:09506682101352`. Matches the `barcode` of lines and stock lines.
   */
  value: Scalars['String']['output'];
};

export type BarcodeProposalNode = {
  __typename: 'BarcodeProposalNode';
  /** The barcode as people read it */
  barcode: Scalars['String']['output'];
  createdDatetime: Scalars['DateTime']['output'];
  id: Scalars['String']['output'];
  itemId: Scalars['String']['output'];
  manufacturerId?: Maybe<Scalars['String']['output']>;
  packSize?: Maybe<Scalars['Float']['output']>;
  store?: Maybe<StoreNode>;
  /** The store that proposed it */
  storeId: Scalars['String']['output'];
  updatedDatetime: Scalars['DateTime']['output'];
  userId: Scalars['String']['output'];
  /** The barcode in its standard form with its scheme */
  value: Scalars['String']['output'];
};

export type BarcodeResponse = BarcodeNode | NodeError;

export enum BarcodeStatusNode {
  /** Confirmed on central, shared by every site */
  Confirmed = 'CONFIRMED',
  /** Learned on this site, not confirmed yet */
  Proposed = 'PROPOSED',
}

export type BatchInboundShipmentInput = {
  continueOnError?: InputMaybe<Scalars['Boolean']['input']>;
  deleteInboundShipmentLines?: InputMaybe<
    Array<DeleteInboundShipmentLineInput>
  >;
  deleteInboundShipmentServiceLines?: InputMaybe<
    Array<DeleteInboundShipmentServiceLineInput>
  >;
  deleteInboundShipments?: InputMaybe<Array<DeleteInboundShipmentInput>>;
  insertFromInternalOrderLines?: InputMaybe<
    Array<InsertInboundShipmentLineFromInternalOrderLineInput>
  >;
  insertInboundShipmentLines?: InputMaybe<
    Array<InsertInboundShipmentLineInput>
  >;
  insertInboundShipmentServiceLines?: InputMaybe<
    Array<InsertInboundShipmentServiceLineInput>
  >;
  insertInboundShipments?: InputMaybe<Array<InsertInboundShipmentInput>>;
  updateInboundShipmentLines?: InputMaybe<
    Array<UpdateInboundShipmentLineInput>
  >;
  updateInboundShipmentServiceLines?: InputMaybe<
    Array<UpdateInboundShipmentServiceLineInput>
  >;
  updateInboundShipments?: InputMaybe<Array<UpdateInboundShipmentInput>>;
};

export type BatchInboundShipmentResponse = {
  __typename: 'BatchInboundShipmentResponse';
  deleteInboundShipmentLines?: Maybe<
    Array<DeleteInboundShipmentLineResponseWithId>
  >;
  deleteInboundShipmentServiceLines?: Maybe<
    Array<DeleteInboundShipmentServiceLineResponseWithId>
  >;
  deleteInboundShipments?: Maybe<Array<DeleteInboundShipmentResponseWithId>>;
  insertFromInternalOrderLines?: Maybe<
    Array<InsertInboundShipmentLineFromInternalOrderLineResponseWithId>
  >;
  insertInboundShipmentLines?: Maybe<
    Array<InsertInboundShipmentLineResponseWithId>
  >;
  insertInboundShipmentServiceLines?: Maybe<
    Array<InsertInboundShipmentServiceLineResponseWithId>
  >;
  insertInboundShipments?: Maybe<Array<InsertInboundShipmentResponseWithId>>;
  updateInboundShipmentLines?: Maybe<
    Array<UpdateInboundShipmentLineResponseWithId>
  >;
  updateInboundShipmentServiceLines?: Maybe<
    Array<UpdateInboundShipmentServiceLineResponseWithId>
  >;
  updateInboundShipments?: Maybe<Array<UpdateInboundShipmentResponseWithId>>;
};

export type BatchIsReserved = DeleteInboundShipmentLineErrorInterface &
  UpdateInboundShipmentLineErrorInterface & {
    __typename: 'BatchIsReserved';
    description: Scalars['String']['output'];
  };

export type BatchOutboundShipmentInput = {
  allocatedOutboundShipmentUnallocatedLines?: InputMaybe<
    Array<Scalars['String']['input']>
  >;
  continueOnError?: InputMaybe<Scalars['Boolean']['input']>;
  deleteOutboundShipmentLines?: InputMaybe<
    Array<DeleteOutboundShipmentLineInput>
  >;
  deleteOutboundShipmentServiceLines?: InputMaybe<
    Array<DeleteOutboundShipmentServiceLineInput>
  >;
  deleteOutboundShipmentUnallocatedLines?: InputMaybe<
    Array<DeleteOutboundShipmentUnallocatedLineInput>
  >;
  deleteOutboundShipments?: InputMaybe<Array<Scalars['String']['input']>>;
  insertOutboundShipmentLines?: InputMaybe<
    Array<InsertOutboundShipmentLineInput>
  >;
  insertOutboundShipmentServiceLines?: InputMaybe<
    Array<InsertOutboundShipmentServiceLineInput>
  >;
  insertOutboundShipmentUnallocatedLines?: InputMaybe<
    Array<InsertOutboundShipmentUnallocatedLineInput>
  >;
  insertOutboundShipments?: InputMaybe<Array<InsertOutboundShipmentInput>>;
  updateOutboundShipmentLines?: InputMaybe<
    Array<UpdateOutboundShipmentLineInput>
  >;
  updateOutboundShipmentServiceLines?: InputMaybe<
    Array<UpdateOutboundShipmentServiceLineInput>
  >;
  updateOutboundShipmentUnallocatedLines?: InputMaybe<
    Array<UpdateOutboundShipmentUnallocatedLineInput>
  >;
  updateOutboundShipments?: InputMaybe<Array<UpdateOutboundShipmentInput>>;
};

export type BatchOutboundShipmentResponse = {
  __typename: 'BatchOutboundShipmentResponse';
  allocateOutboundShipmentUnallocatedLines?: Maybe<
    Array<AllocateOutboundShipmentUnallocatedLineResponseWithId>
  >;
  deleteOutboundShipmentLines?: Maybe<
    Array<DeleteOutboundShipmentLineResponseWithId>
  >;
  deleteOutboundShipmentServiceLines?: Maybe<
    Array<DeleteOutboundShipmentServiceLineResponseWithId>
  >;
  deleteOutboundShipmentUnallocatedLines?: Maybe<
    Array<DeleteOutboundShipmentUnallocatedLineResponseWithId>
  >;
  deleteOutboundShipments?: Maybe<Array<DeleteOutboundShipmentResponseWithId>>;
  insertOutboundShipmentLines?: Maybe<
    Array<InsertOutboundShipmentLineResponseWithId>
  >;
  insertOutboundShipmentServiceLines?: Maybe<
    Array<InsertOutboundShipmentServiceLineResponseWithId>
  >;
  insertOutboundShipmentUnallocatedLines?: Maybe<
    Array<InsertOutboundShipmentUnallocatedLineResponseWithId>
  >;
  insertOutboundShipments?: Maybe<Array<InsertOutboundShipmentResponseWithId>>;
  updateOutboundShipmentLines?: Maybe<
    Array<UpdateOutboundShipmentLineResponseWithId>
  >;
  updateOutboundShipmentServiceLines?: Maybe<
    Array<UpdateOutboundShipmentServiceLineResponseWithId>
  >;
  updateOutboundShipmentUnallocatedLines?: Maybe<
    Array<UpdateOutboundShipmentUnallocatedLineResponseWithId>
  >;
  updateOutboundShipments?: Maybe<Array<UpdateOutboundShipmentResponseWithId>>;
};

export type BatchPrescriptionInput = {
  continueOnError?: InputMaybe<Scalars['Boolean']['input']>;
  deletePrescriptionLines?: InputMaybe<Array<DeletePrescriptionLineInput>>;
  deletePrescriptionServiceLines?: InputMaybe<
    Array<DeletePrescriptionServiceLineInput>
  >;
  deletePrescriptions?: InputMaybe<Array<Scalars['String']['input']>>;
  insertPrescriptionLines?: InputMaybe<Array<InsertPrescriptionLineInput>>;
  /**
   * Run after the stock lines and before updatePrescriptions, so a status
   * change in the same batch sees them
   */
  insertPrescriptionServiceLines?: InputMaybe<
    Array<InsertPrescriptionServiceLineInput>
  >;
  insertPrescriptions?: InputMaybe<Array<InsertPrescriptionInput>>;
  setPrescribedQuantity?: InputMaybe<Array<SetPrescribedQuantityInput>>;
  updatePrescriptionLines?: InputMaybe<Array<UpdatePrescriptionLineInput>>;
  updatePrescriptionServiceLines?: InputMaybe<
    Array<UpdatePrescriptionServiceLineInput>
  >;
  updatePrescriptions?: InputMaybe<Array<UpdatePrescriptionInput>>;
};

export type BatchPrescriptionRequestInput = {
  continueOnError?: InputMaybe<Scalars['Boolean']['input']>;
  deletePrescriptionRequestLines?: InputMaybe<
    Array<Scalars['String']['input']>
  >;
  deletePrescriptionRequests?: InputMaybe<Array<Scalars['String']['input']>>;
};

export type BatchPrescriptionRequestResponse = {
  __typename: 'BatchPrescriptionRequestResponse';
  deletePrescriptionRequestLines?: Maybe<
    Array<DeletePrescriptionRequestLineResponseWithId>
  >;
  deletePrescriptionRequests?: Maybe<
    Array<DeletePrescriptionRequestResponseWithId>
  >;
};

export type BatchPrescriptionResponse = {
  __typename: 'BatchPrescriptionResponse';
  deletePrescriptionLines?: Maybe<Array<DeletePrescriptionLineResponseWithId>>;
  deletePrescriptionServiceLines?: Maybe<
    Array<DeletePrescriptionServiceLineResponseWithId>
  >;
  deletePrescriptions?: Maybe<Array<DeletePrescriptionResponseWithId>>;
  insertPrescriptionLines?: Maybe<Array<InsertPrescriptionLineResponseWithId>>;
  insertPrescriptionServiceLines?: Maybe<
    Array<InsertPrescriptionServiceLineResponseWithId>
  >;
  insertPrescriptions?: Maybe<Array<InsertPrescriptionResponseWithId>>;
  setPrescribedQuantity?: Maybe<Array<SetPrescribedQuantityWithId>>;
  updatePrescriptionLines?: Maybe<Array<UpdatePrescriptionLineResponseWithId>>;
  updatePrescriptionServiceLines?: Maybe<
    Array<UpdatePrescriptionServiceLineResponseWithId>
  >;
  updatePrescriptions?: Maybe<Array<UpdatePrescriptionResponseWithId>>;
};

export type BatchRequestRequisitionInput = {
  continueOnError?: InputMaybe<Scalars['Boolean']['input']>;
  deleteRequestRequisitionLines?: InputMaybe<
    Array<DeleteRequestRequisitionLineInput>
  >;
  deleteRequestRequisitions?: InputMaybe<Array<DeleteRequestRequisitionInput>>;
  insertRequestRequisitionLines?: InputMaybe<
    Array<InsertRequestRequisitionLineInput>
  >;
  insertRequestRequisitions?: InputMaybe<Array<InsertRequestRequisitionInput>>;
  updateRequestRequisitionLines?: InputMaybe<
    Array<UpdateRequestRequisitionLineInput>
  >;
  updateRequestRequisitions?: InputMaybe<Array<UpdateRequestRequisitionInput>>;
};

export type BatchRequestRequisitionResponse = {
  __typename: 'BatchRequestRequisitionResponse';
  deleteRequestRequisitionLines?: Maybe<
    Array<DeleteRequestRequisitionLineResponseWithId>
  >;
  deleteRequestRequisitions?: Maybe<
    Array<DeleteRequestRequisitionResponseWithId>
  >;
  insertRequestRequisitionLines?: Maybe<
    Array<InsertRequestRequisitionLineResponseWithId>
  >;
  insertRequestRequisitions?: Maybe<
    Array<InsertRequestRequisitionResponseWithId>
  >;
  updateRequestRequisitionLines?: Maybe<
    Array<UpdateRequestRequisitionLineResponseWithId>
  >;
  updateRequestRequisitions?: Maybe<
    Array<UpdateRequestRequisitionResponseWithId>
  >;
};

export type BatchResponseRequisitionInput = {
  continueOnError?: InputMaybe<Scalars['Boolean']['input']>;
  deleteResponseRequisitionLines?: InputMaybe<
    Array<DeleteResponseRequisitionLineInput>
  >;
  deleteResponseRequisitions?: InputMaybe<
    Array<DeleteResponseRequisitionInput>
  >;
};

export type BatchResponseRequisitionResponse = {
  __typename: 'BatchResponseRequisitionResponse';
  deleteResponseRequisitionLines?: Maybe<
    Array<DeleteResponseRequisitionLineResponseWithId>
  >;
  deleteResponseRequisitions?: Maybe<
    Array<DeleteResponseRequisitionResponseWithId>
  >;
};

export type BatchStockRelocationLineInput = {
  continueOnError?: InputMaybe<Scalars['Boolean']['input']>;
  delete?: InputMaybe<Array<Scalars['String']['input']>>;
  upsert?: InputMaybe<Array<UpsertStockRelocationLineInput>>;
};

export type BatchStockRelocationLineResponse = {
  __typename: 'BatchStockRelocationLineResponse';
  delete?: Maybe<Array<DeleteStockRelocationLineResponseWithId>>;
  upsert?: Maybe<Array<UpsertStockRelocationLineResponseWithId>>;
};

export type BatchStocktakeInput = {
  continueOnError?: InputMaybe<Scalars['Boolean']['input']>;
  deleteStocktakeLines?: InputMaybe<Array<DeleteStocktakeLineInput>>;
  deleteStocktakes?: InputMaybe<Array<DeleteStocktakeInput>>;
  insertStocktakeLines?: InputMaybe<Array<InsertStocktakeLineInput>>;
  insertStocktakes?: InputMaybe<Array<InsertStocktakeInput>>;
  updateStocktakeLines?: InputMaybe<Array<UpdateStocktakeLineInput>>;
  updateStocktakes?: InputMaybe<Array<UpdateStocktakeInput>>;
};

export type BatchStocktakeResponse = {
  __typename: 'BatchStocktakeResponse';
  deleteStocktakeLines?: Maybe<Array<DeleteStocktakeLineResponseWithId>>;
  deleteStocktakes?: Maybe<Array<DeleteStocktakeResponseWithId>>;
  insertStocktakeLines?: Maybe<Array<InsertStocktakeLineResponseWithId>>;
  insertStocktakes?: Maybe<Array<InsertStocktakeResponseWithId>>;
  updateStocktakeLines?: Maybe<Array<UpdateStocktakeLineResponseWithId>>;
  updateStocktakes?: Maybe<Array<UpdateStocktakeResponseWithId>>;
};

/**
 * One store's edit of a global preference it may override. A null `value`
 * CLEARS the store's override, returning the store to the global value — the
 * only way back once a store has pinned its own.
 */
export type BoolStoreOverrideInput = {
  storeId: Scalars['String']['input'];
  value?: InputMaybe<Scalars['Boolean']['input']>;
};

export type BoolStorePrefInput = {
  storeId: Scalars['String']['input'];
  value: Scalars['Boolean']['input'];
};

export type BundledItemMutations = {
  __typename: 'BundledItemMutations';
  deleteBundledItem: DeleteBundledItemResponse;
  upsertBundledItem: UpsertBundledItemResponse;
};

export type BundledItemMutationsDeleteBundledItemArgs = {
  input: DeleteBundledItemInput;
  storeId: Scalars['String']['input'];
};

export type BundledItemMutationsUpsertBundledItemArgs = {
  input: UpsertBundledItemInput;
  storeId: Scalars['String']['input'];
};

export type BundledItemNode = {
  __typename: 'BundledItemNode';
  bundledItemVariant?: Maybe<ItemVariantNode>;
  bundledItemVariantId: Scalars['String']['output'];
  id: Scalars['String']['output'];
  principalItemVariant?: Maybe<ItemVariantNode>;
  principalItemVariantId: Scalars['String']['output'];
  ratio: Scalars['Float']['output'];
};

export type CampaignConnector = {
  __typename: 'CampaignConnector';
  nodes: Array<CampaignNode>;
  totalCount: Scalars['Int']['output'];
};

export type CampaignFilterInput = {
  code?: InputMaybe<StringFilterInput>;
  id?: InputMaybe<EqualFilterStringInput>;
  name?: InputMaybe<StringFilterInput>;
};

export enum CampaignKindNode {
  Campaign = 'CAMPAIGN',
  Routine = 'ROUTINE',
}

export type CampaignMutations = {
  __typename: 'CampaignMutations';
  deleteCampaign: DeleteCampaignResponse;
  deleteCampaigns: DeleteCampaignsResponse;
  upsertCampaign: UpsertCampaignResponse;
};

export type CampaignMutationsDeleteCampaignArgs = {
  input: DeleteCampaignInput;
};

export type CampaignMutationsDeleteCampaignsArgs = {
  ids: Array<Scalars['String']['input']>;
};

export type CampaignMutationsUpsertCampaignArgs = {
  input: UpsertCampaignInput;
};

export type CampaignNode = {
  __typename: 'CampaignNode';
  code: Scalars['String']['output'];
  id: Scalars['String']['output'];
  kind: CampaignKindNode;
  name: Scalars['String']['output'];
};

export enum CampaignSortFieldInput {
  Name = 'name',
}

export type CampaignSortInput = {
  /** Sort query result is sorted descending or ascending (if not provided the default is ascending) */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: CampaignSortFieldInput;
};

export type CampaignsResponse = CampaignConnector;

export type CanOnlyChangeToAllocatedWhenNoUnallocatedLines =
  UpdateErrorInterface & {
    __typename: 'CanOnlyChangeToAllocatedWhenNoUnallocatedLines';
    description: Scalars['String']['output'];
    invoiceLines: InvoiceLineConnector;
  };

export type CanOnlyChangeToPickedWhenNoUnallocatedLines =
  UpdatePrescriptionErrorInterface & {
    __typename: 'CanOnlyChangeToPickedWhenNoUnallocatedLines';
    description: Scalars['String']['output'];
    invoiceLines: InvoiceLineConnector;
  };

export type CannnotFindItemByCode = InsertPurchaseOrderLineErrorInterface & {
  __typename: 'CannnotFindItemByCode';
  description: Scalars['String']['output'];
};

export type CannotChangeStatusOfInvoiceOnHold = UpdateErrorInterface &
  UpdateInboundShipmentErrorInterface & {
    __typename: 'CannotChangeStatusOfInvoiceOnHold';
    description: Scalars['String']['output'];
  };

export type CannotChangeTargetMonthsOfStock =
  UpdateRequestRequisitionErrorInterface & {
    __typename: 'CannotChangeTargetMonthsOfStock';
    description: Scalars['String']['output'];
  };

export type CannotConfirmOwnTender = ConfirmTenderErrorInterface & {
  __typename: 'CannotConfirmOwnTender';
  description: Scalars['String']['output'];
};

export type CannotDeleteCentralSite = DeleteSiteErrorInterface & {
  __typename: 'CannotDeleteCentralSite';
  description: Scalars['String']['output'];
};

export type CannotDeleteGeneratedDispensation =
  DeletePrescriptionErrorInterface & {
    __typename: 'CannotDeleteGeneratedDispensation';
    description: Scalars['String']['output'];
  };

export type CannotDeleteInvoiceWithLines = DeleteCustomerReturnErrorInterface &
  DeleteErrorInterface &
  DeleteInboundShipmentErrorInterface &
  DeletePrescriptionErrorInterface &
  DeleteSupplierReturnErrorInterface & {
    __typename: 'CannotDeleteInvoiceWithLines';
    description: Scalars['String']['output'];
    lines: InvoiceLineConnector;
  };

export type CannotDeleteLineLinkedToShipment =
  DeleteResponseRequisitionLineErrorInterface & {
    __typename: 'CannotDeleteLineLinkedToShipment';
    description: Scalars['String']['output'];
  };

export type CannotDeletePurchaseOrder = DeletePurchaseOrderErrorInterface & {
  __typename: 'CannotDeletePurchaseOrder';
  description: Scalars['String']['output'];
};

export type CannotDeleteRequisitionWithLines =
  DeleteRequestRequisitionErrorInterface & {
    __typename: 'CannotDeleteRequisitionWithLines';
    description: Scalars['String']['output'];
  };

export type CannotEditInvoice =
  AddToInboundShipmentFromMasterListErrorInterface &
    AddToOutboundShipmentFromMasterListErrorInterface &
    DeleteCustomerReturnErrorInterface &
    DeleteErrorInterface &
    DeleteInboundShipmentErrorInterface &
    DeleteInboundShipmentLineErrorInterface &
    DeleteInboundShipmentServiceLineErrorInterface &
    DeleteOutboundShipmentLineErrorInterface &
    DeleteOutboundShipmentServiceLineErrorInterface &
    DeletePrescriptionErrorInterface &
    DeletePrescriptionLineErrorInterface &
    DeletePrescriptionServiceLineErrorInterface &
    DeleteSupplierReturnErrorInterface &
    InsertInboundShipmentLineErrorInterface &
    InsertInboundShipmentServiceLineErrorInterface &
    InsertOutboundShipmentLineErrorInterface &
    InsertOutboundShipmentServiceLineErrorInterface &
    InsertPrescriptionLineErrorInterface &
    InsertPrescriptionServiceLineErrorInterface &
    UpdateInboundShipmentErrorInterface &
    UpdateInboundShipmentLineErrorInterface &
    UpdateInboundShipmentServiceLineErrorInterface &
    UpdateOutboundShipmentLineErrorInterface &
    UpdateOutboundShipmentServiceLineErrorInterface &
    UpdatePrescriptionLineErrorInterface &
    UpdatePrescriptionServiceLineErrorInterface & {
      __typename: 'CannotEditInvoice';
      description: Scalars['String']['output'];
    };

export type CannotEditPurchaseOrder =
  AddToPurchaseOrderFromMasterListErrorInterface &
    InsertPurchaseOrderLineErrorInterface &
    PurchaseOrderLineError & {
      __typename: 'CannotEditPurchaseOrder';
      description: Scalars['String']['output'];
    };

export type CannotEditRequestedQuantity = PurchaseOrderLineError & {
  __typename: 'CannotEditRequestedQuantity';
  description: Scalars['String']['output'];
};

export type CannotEditRequisition = AddFromMasterListErrorInterface &
  CreateRequisitionShipmentErrorInterface &
  DeleteRequestRequisitionErrorInterface &
  DeleteRequestRequisitionLineErrorInterface &
  DeleteResponseRequisitionLineErrorInterface &
  InsertRequestRequisitionLineErrorInterface &
  InsertResponseRequisitionLineErrorInterface &
  RefreshAncillaryItemsErrorInterface &
  SupplyRequestedQuantityErrorInterface &
  UpdateRequestRequisitionErrorInterface &
  UpdateRequestRequisitionLineErrorInterface &
  UpdateResponseRequisitionErrorInterface &
  UpdateResponseRequisitionLineErrorInterface &
  UseSuggestedQuantityErrorInterface & {
    __typename: 'CannotEditRequisition';
    description: Scalars['String']['output'];
  };

export type CannotEditStocktake = DeleteStocktakeErrorInterface &
  DeleteStocktakeLineErrorInterface &
  InsertStocktakeLineErrorInterface &
  UpdateStocktakeErrorInterface &
  UpdateStocktakeLineErrorInterface & {
    __typename: 'CannotEditStocktake';
    description: Scalars['String']['output'];
  };

export type CannotHaveEstimatedDeliveryDateBeforeShippedDate =
  UpdateErrorInterface & {
    __typename: 'CannotHaveEstimatedDeliveryDateBeforeShippedDate';
    description: Scalars['String']['output'];
  };

export type CannotHaveFractionalPack = InsertRepackErrorInterface & {
  __typename: 'CannotHaveFractionalPack';
  description: Scalars['String']['output'];
};

export type CannotIssueInForeignCurrency = UpdateErrorInterface &
  UpdateInboundShipmentErrorInterface & {
    __typename: 'CannotIssueInForeignCurrency';
    description: Scalars['String']['output'];
  };

export type CannotReceiveWithPendingLines =
  UpdateInboundShipmentErrorInterface & {
    __typename: 'CannotReceiveWithPendingLines';
    description: Scalars['String']['output'];
  };

export type CannotReverseInvoiceStatus = UpdateErrorInterface &
  UpdateInboundShipmentErrorInterface &
  UpdatePrescriptionErrorInterface & {
    __typename: 'CannotReverseInvoiceStatus';
    description: Scalars['String']['output'];
  };

export type CentralAbbreviationConnector = {
  __typename: 'CentralAbbreviationConnector';
  nodes: Array<CentralAbbreviationNode>;
  totalCount: Scalars['Int']['output'];
};

export type CentralAbbreviationExpansionRequired =
  InsertCentralAbbreviationErrorInterface &
    UpdateCentralAbbreviationErrorInterface & {
      __typename: 'CentralAbbreviationExpansionRequired';
      description: Scalars['String']['output'];
    };

export type CentralAbbreviationMutations = {
  __typename: 'CentralAbbreviationMutations';
  /** Nothing refers to an abbreviation, so it's deleted outright. */
  deleteAbbreviation: DeleteCentralAbbreviationResponse;
  insertAbbreviation: InsertCentralAbbreviationResponse;
  updateAbbreviation: UpdateCentralAbbreviationResponse;
};

export type CentralAbbreviationMutationsDeleteAbbreviationArgs = {
  id: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type CentralAbbreviationMutationsInsertAbbreviationArgs = {
  input: InsertCentralAbbreviationInput;
  storeId: Scalars['String']['input'];
};

export type CentralAbbreviationMutationsUpdateAbbreviationArgs = {
  input: UpdateCentralAbbreviationInput;
  storeId: Scalars['String']['input'];
};

export type CentralAbbreviationNode = {
  __typename: 'CentralAbbreviationNode';
  /** What it expands to. */
  expansion: Scalars['String']['output'];
  id: Scalars['String']['output'];
  /** What's typed in directions, matched whatever its letter case. */
  text: Scalars['String']['output'];
};

export type CentralAbbreviationQueries = {
  __typename: 'CentralAbbreviationQueries';
  /** Every abbreviation. */
  abbreviations: CentralAbbreviationConnector;
};

export type CentralAbbreviationQueriesAbbreviationsArgs = {
  storeId: Scalars['String']['input'];
};

export type CentralAbbreviationTextRequired =
  InsertCentralAbbreviationErrorInterface &
    UpdateCentralAbbreviationErrorInterface & {
      __typename: 'CentralAbbreviationTextRequired';
      description: Scalars['String']['output'];
    };

export type CentralCategoryConnector = {
  __typename: 'CentralCategoryConnector';
  nodes: Array<CentralCategoryNode>;
  totalCount: Scalars['Int']['output'];
};

export type CentralCategoryDoesNotExist = CentralItemCategoryErrorInterface & {
  __typename: 'CentralCategoryDoesNotExist';
  description: Scalars['String']['output'];
};

/** Shared by `insertCategory` and `updateCategory`. */
export type CentralCategoryError = {
  __typename: 'CentralCategoryError';
  error: CentralCategoryErrorInterface;
};

export type CentralCategoryErrorInterface = {
  description: Scalars['String']['output'];
};

export type CentralCategoryNameRequired = CentralCategoryErrorInterface & {
  __typename: 'CentralCategoryNameRequired';
  description: Scalars['String']['output'];
};

export type CentralCategoryNode = {
  __typename: 'CentralCategoryNode';
  description?: Maybe<Scalars['String']['output']>;
  id: Scalars['String']['output'];
  /** A deleted category is kept, so the items in it can still name it. */
  isDeleted: Scalars['Boolean']['output'];
  name: Scalars['String']['output'];
  parentId?: Maybe<Scalars['String']['output']>;
};

export type CentralCategoryParentDoesNotExist =
  CentralCategoryErrorInterface & {
    __typename: 'CentralCategoryParentDoesNotExist';
    description: Scalars['String']['output'];
  };

export type CentralCategoryParentLoop = CentralCategoryErrorInterface & {
  __typename: 'CentralCategoryParentLoop';
  description: Scalars['String']['output'];
};

export type CentralCategoryResponse =
  | CentralCategoryError
  | CentralCategoryNode;

export type CentralCurrencyCodeInvalid = InsertCentralCurrencyErrorInterface &
  UpdateCentralCurrencyErrorInterface & {
    __typename: 'CentralCurrencyCodeInvalid';
    description: Scalars['String']['output'];
  };

export type CentralCurrencyCodeRequired = InsertCentralCurrencyErrorInterface &
  UpdateCentralCurrencyErrorInterface & {
    __typename: 'CentralCurrencyCodeRequired';
    description: Scalars['String']['output'];
  };

export type CentralCurrencyConnector = {
  __typename: 'CentralCurrencyConnector';
  nodes: Array<CentralCurrencyNode>;
  totalCount: Scalars['Int']['output'];
};

export type CentralCurrencyHomeCurrencyInUse =
  InsertCentralCurrencyErrorInterface &
    UpdateCentralCurrencyErrorInterface & {
      __typename: 'CentralCurrencyHomeCurrencyInUse';
      description: Scalars['String']['output'];
      /** The home currency that must keep the flag. */
      homeCurrencyId: Scalars['String']['output'];
    };

export type CentralCurrencyHomeCurrencyInactive =
  UpdateCentralCurrencyErrorInterface & {
    __typename: 'CentralCurrencyHomeCurrencyInactive';
    description: Scalars['String']['output'];
  };

export type CentralCurrencyHomeRateNotOne =
  InsertCentralCurrencyErrorInterface &
    UpdateCentralCurrencyErrorInterface & {
      __typename: 'CentralCurrencyHomeRateNotOne';
      description: Scalars['String']['output'];
    };

export type CentralCurrencyMutations = {
  __typename: 'CentralCurrencyMutations';
  /** Saved active. Made the home currency, it takes the flag from the one that had it. */
  insertCurrency: InsertCentralCurrencyResponse;
  /** Made the home currency, it takes the flag from the one that had it. */
  updateCurrency: UpdateCentralCurrencyResponse;
};

export type CentralCurrencyMutationsInsertCurrencyArgs = {
  input: InsertCentralCurrencyInput;
  storeId: Scalars['String']['input'];
  today?: InputMaybe<Scalars['NaiveDate']['input']>;
};

export type CentralCurrencyMutationsUpdateCurrencyArgs = {
  input: UpdateCentralCurrencyInput;
  storeId: Scalars['String']['input'];
  today?: InputMaybe<Scalars['NaiveDate']['input']>;
};

export type CentralCurrencyNoHomeCurrency =
  InsertCentralCurrencyErrorInterface &
    UpdateCentralCurrencyErrorInterface & {
      __typename: 'CentralCurrencyNoHomeCurrency';
      description: Scalars['String']['output'];
    };

export type CentralCurrencyNode = {
  __typename: 'CentralCurrencyNode';
  code: Scalars['String']['output'];
  /** When the currency last changed, in the time zone of the user who changed it. */
  dateUpdated?: Maybe<Scalars['NaiveDate']['output']>;
  id: Scalars['String']['output'];
  isActive: Scalars['Boolean']['output'];
  isHomeCurrency: Scalars['Boolean']['output'];
  /** Against the home currency, whose own rate is 1. */
  rate: Scalars['Float']['output'];
};

export type CentralCurrencyQueries = {
  __typename: 'CentralCurrencyQueries';
  /** Every currency, inactive ones too. */
  currencies: CentralCurrencyConnector;
};

export type CentralCurrencyQueriesCurrenciesArgs = {
  storeId: Scalars['String']['input'];
};

export type CentralCurrencyRateNotPositive =
  InsertCentralCurrencyErrorInterface &
    UpdateCentralCurrencyErrorInterface & {
      __typename: 'CentralCurrencyRateNotPositive';
      description: Scalars['String']['output'];
    };

export type CentralDataCannotReadFile = CentralDataImportErrorInterface & {
  __typename: 'CentralDataCannotReadFile';
  description: Scalars['String']['output'];
};

export enum CentralDataChangeNode {
  Deleted = 'DELETED',
  Inserted = 'INSERTED',
  /** Counted as updated. */
  Restored = 'RESTORED',
  Unchanged = 'UNCHANGED',
  Updated = 'UPDATED',
}

export type CentralDataErrorsFileResponse =
  | CentralDataExportNode
  | CentralDataImportError;

export type CentralDataExportCountNode = {
  __typename: 'CentralDataExportCountNode';
  matching: Scalars['Int']['output'];
  table: CentralDataTableNode;
  total: Scalars['Int']['output'];
};

export type CentralDataExportCountsNode = {
  __typename: 'CentralDataExportCountsNode';
  /** Across all tables, as for an import. */
  maxRows: Scalars['Int']['output'];
  tables: Array<CentralDataExportCountNode>;
};

export type CentralDataExportError = {
  __typename: 'CentralDataExportError';
  error: CentralDataExportErrorInterface;
};

export type CentralDataExportErrorInterface = {
  description: Scalars['String']['output'];
};

export type CentralDataExportNode = {
  __typename: 'CentralDataExportNode';
  fileId: Scalars['String']['output'];
};

export type CentralDataExportResponse =
  | CentralDataExportError
  | CentralDataExportNode;

export type CentralDataExportTableInput = {
  /** Any letter case. */
  contains?: InputMaybe<Scalars['String']['input']>;
  /** Ignored by a table with no active flag. */
  isActive?: InputMaybe<Scalars['Boolean']['input']>;
  table: CentralDataTableNode;
};

export type CentralDataFieldChangeNode = {
  __typename: 'CentralDataFieldChangeNode';
  column: Scalars['String']['output'];
  from: Scalars['String']['output'];
  to: Scalars['String']['output'];
};

export type CentralDataImportError = {
  __typename: 'CentralDataImportError';
  error: CentralDataImportErrorInterface;
};

export type CentralDataImportErrorInterface = {
  description: Scalars['String']['output'];
};

export type CentralDataImportNode = {
  __typename: 'CentralDataImportNode';
  /** The first 100; `tables` counts them all. */
  changes: Array<CentralDataRowChangeNode>;
  /** With any, nothing was applied. */
  errorCount: Scalars['Int']['output'];
  /** The first 100. */
  errors: Array<CentralDataRowErrorNode>;
  tables: Array<CentralDataTableChangesNode>;
};

export type CentralDataImportResponse =
  | CentralDataImportError
  | CentralDataImportNode;

export type CentralDataMutations = {
  __typename: 'CentralDataMutations';
  /** The upload with each row's errors in an `error` column, as a file id for /files. */
  errorsFile: CentralDataErrorsFileResponse;
  /** Returns a file id for /files. Refused over the import cap. */
  export: CentralDataExportResponse;
  /** Applies nothing if any row has an error. */
  import: CentralDataImportResponse;
};

export type CentralDataMutationsErrorsFileArgs = {
  fileId: Scalars['String']['input'];
};

export type CentralDataMutationsExportArgs = {
  tables: Array<CentralDataExportTableInput>;
};

export type CentralDataMutationsImportArgs = {
  fileId: Scalars['String']['input'];
  today?: InputMaybe<Scalars['NaiveDate']['input']>;
};

export type CentralDataQueries = {
  __typename: 'CentralDataQueries';
  exportCounts: CentralDataExportCountsNode;
  /** Writes nothing. */
  importPreview: CentralDataImportResponse;
};

export type CentralDataQueriesExportCountsArgs = {
  tables: Array<CentralDataExportTableInput>;
};

export type CentralDataQueriesImportPreviewArgs = {
  fileId: Scalars['String']['input'];
};

export type CentralDataRowChangeNode = {
  __typename: 'CentralDataRowChangeNode';
  change: CentralDataChangeNode;
  /** For an update, the columns that change. */
  fields: Array<CentralDataFieldChangeNode>;
  /** E.g. the unit's name. */
  record: Scalars['String']['output'];
  /** As Excel shows it. */
  row: Scalars['Int']['output'];
  sheet: Scalars['String']['output'];
};

export type CentralDataRowErrorNode = {
  __typename: 'CentralDataRowErrorNode';
  column?: Maybe<Scalars['String']['output']>;
  message: Scalars['String']['output'];
  /** As Excel shows it. Null on a sheet name, which has no row. */
  row?: Maybe<Scalars['Int']['output']>;
  sheet: Scalars['String']['output'];
};

export type CentralDataTableChangesNode = {
  __typename: 'CentralDataTableChangesNode';
  deleted: Scalars['Int']['output'];
  /** Heading errors included. */
  errorCount: Scalars['Int']['output'];
  inserted: Scalars['Int']['output'];
  table: CentralDataTableNode;
  unchanged: Scalars['Int']['output'];
  updated: Scalars['Int']['output'];
};

export enum CentralDataTableNode {
  Currency = 'CURRENCY',
  Item = 'ITEM',
  ItemStoreJoin = 'ITEM_STORE_JOIN',
  LocationType = 'LOCATION_TYPE',
  MasterList = 'MASTER_LIST',
  MasterListLine = 'MASTER_LIST_LINE',
  MasterListNameJoin = 'MASTER_LIST_NAME_JOIN',
  Name = 'NAME',
  NameStoreJoin = 'NAME_STORE_JOIN',
  NameTag = 'NAME_TAG',
  NameTagJoin = 'NAME_TAG_JOIN',
  Period = 'PERIOD',
  PeriodSchedule = 'PERIOD_SCHEDULE',
  ProgramRequisitionOrderType = 'PROGRAM_REQUISITION_ORDER_TYPE',
  ProgramRequisitionSettings = 'PROGRAM_REQUISITION_SETTINGS',
  Store = 'STORE',
  Unit = 'UNIT',
  User = 'USER',
  UserPermission = 'USER_PERMISSION',
  UserStoreJoin = 'USER_STORE_JOIN',
}

export type CentralDataTooManyCells = CentralDataImportErrorInterface & {
  __typename: 'CentralDataTooManyCells';
  cellCount: Scalars['Int']['output'];
  description: Scalars['String']['output'];
  maxCells: Scalars['Int']['output'];
};

export type CentralDataTooManyRows = CentralDataExportErrorInterface &
  CentralDataImportErrorInterface & {
    __typename: 'CentralDataTooManyRows';
    description: Scalars['String']['output'];
    maxRows: Scalars['Int']['output'];
    rowCount: Scalars['Int']['output'];
  };

export type CentralDataUploadExpired = CentralDataImportErrorInterface & {
  __typename: 'CentralDataUploadExpired';
  description: Scalars['String']['output'];
};

export type CentralDiagnosisCodeRequired =
  InsertCentralDiagnosisErrorInterface &
    UpdateCentralDiagnosisErrorInterface & {
      __typename: 'CentralDiagnosisCodeRequired';
      description: Scalars['String']['output'];
    };

export type CentralDiagnosisConnector = {
  __typename: 'CentralDiagnosisConnector';
  nodes: Array<CentralDiagnosisNode>;
  totalCount: Scalars['Int']['output'];
};

export type CentralDiagnosisDescriptionRequired =
  InsertCentralDiagnosisErrorInterface &
    UpdateCentralDiagnosisErrorInterface & {
      __typename: 'CentralDiagnosisDescriptionRequired';
      description: Scalars['String']['output'];
    };

export type CentralDiagnosisInUse = DeleteCentralDiagnosisErrorInterface & {
  __typename: 'CentralDiagnosisInUse';
  description: Scalars['String']['output'];
};

export type CentralDiagnosisMutations = {
  __typename: 'CentralDiagnosisMutations';
  /**
   * Refused while a prescription or prescription request refers to it: end it with
   * validTill instead.
   */
  deleteDiagnosis: DeleteCentralDiagnosisResponse;
  insertDiagnosis: InsertCentralDiagnosisResponse;
  updateDiagnosis: UpdateCentralDiagnosisResponse;
};

export type CentralDiagnosisMutationsDeleteDiagnosisArgs = {
  id: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type CentralDiagnosisMutationsInsertDiagnosisArgs = {
  input: InsertCentralDiagnosisInput;
  storeId: Scalars['String']['input'];
};

export type CentralDiagnosisMutationsUpdateDiagnosisArgs = {
  input: UpdateCentralDiagnosisInput;
  storeId: Scalars['String']['input'];
};

export type CentralDiagnosisNode = {
  __typename: 'CentralDiagnosisNode';
  code: Scalars['String']['output'];
  description: Scalars['String']['output'];
  id: Scalars['String']['output'];
  notes?: Maybe<Scalars['String']['output']>;
  /** Chosen on prescriptions until this date (not on it); none for no end. */
  validTill?: Maybe<Scalars['NaiveDate']['output']>;
};

export type CentralDiagnosisQueries = {
  __typename: 'CentralDiagnosisQueries';
  /** Every diagnosis, past its validTill or not. */
  diagnoses: CentralDiagnosisConnector;
};

export type CentralDiagnosisQueriesDiagnosesArgs = {
  storeId: Scalars['String']['input'];
};

export type CentralGeneralMutations = {
  __typename: 'CentralGeneralMutations';
  configureNameProperties: ConfigureNamePropertiesResponse;
  /**
   * Turn maintenance mode on or off. On pauses sync, the sync API and processors and signs out
   * every user who is not a server admin. Off is refused while OMS central's own sync buffer
   * has records left to integrate.
   */
  setMaintenanceMode: SetMaintenanceModeResponse;
  /**
   * Pause or resume the transfer and general processors. Resuming triggers each one so the
   * backlog is picked up. Returns the new state.
   */
  setProcessorsPaused: ProcessorsPausedNode;
  /**
   * Pause or resume the v6/v7 sync API remote sites sync through, e.g. during central maintenance.
   * Returns the new state.
   */
  setSyncApiPaused: SyncApiPausedNode;
};

export type CentralGeneralMutationsConfigureNamePropertiesArgs = {
  input: Array<ConfigureNamePropertyInput>;
};

export type CentralGeneralMutationsSetMaintenanceModeArgs = {
  on: Scalars['Boolean']['input'];
};

export type CentralGeneralMutationsSetProcessorsPausedArgs = {
  paused: Scalars['Boolean']['input'];
};

export type CentralGeneralMutationsSetSyncApiPausedArgs = {
  paused: Scalars['Boolean']['input'];
};

export type CentralItemAlreadyHasWarning =
  CentralItemWarningJoinErrorInterface & {
    __typename: 'CentralItemAlreadyHasWarning';
    description: Scalars['String']['output'];
  };

export type CentralItemCategoryError = {
  __typename: 'CentralItemCategoryError';
  error: CentralItemCategoryErrorInterface;
};

export type CentralItemCategoryErrorInterface = {
  description: Scalars['String']['output'];
};

export type CentralItemCategoryInput = {
  categoryId: Scalars['String']['input'];
  itemId: Scalars['String']['input'];
};

export type CentralItemCategoryJoinNode = {
  __typename: 'CentralItemCategoryJoinNode';
  categoryId: Scalars['String']['output'];
  id: Scalars['String']['output'];
  /** `true` once the item is taken out of the category. */
  isDeleted: Scalars['Boolean']['output'];
  itemId: Scalars['String']['output'];
};

export type CentralItemCategoryMutations = {
  __typename: 'CentralItemCategoryMutations';
  /** Puts the item in the category; nothing changes if it's already in it. */
  assignItemCategory: CentralItemCategoryResponse;
  insertCategory: CentralCategoryResponse;
  /** Takes the item out of the category. The join is kept, marked deleted. */
  unassignItemCategory: CentralItemCategoryResponse;
  /** There's no delete: `isDeleted` marks the category deleted. */
  updateCategory: CentralCategoryResponse;
};

export type CentralItemCategoryMutationsAssignItemCategoryArgs = {
  input: CentralItemCategoryInput;
  storeId: Scalars['String']['input'];
};

export type CentralItemCategoryMutationsInsertCategoryArgs = {
  input: InsertCentralCategoryInput;
  storeId: Scalars['String']['input'];
};

export type CentralItemCategoryMutationsUnassignItemCategoryArgs = {
  input: CentralItemCategoryInput;
  storeId: Scalars['String']['input'];
};

export type CentralItemCategoryMutationsUpdateCategoryArgs = {
  input: UpdateCentralCategoryInput;
  storeId: Scalars['String']['input'];
};

export type CentralItemCategoryQueries = {
  __typename: 'CentralItemCategoryQueries';
  /** Every category, deleted ones too, by name. */
  categories: CentralCategoryConnector;
};

export type CentralItemCategoryQueriesCategoriesArgs = {
  storeId: Scalars['String']['input'];
};

export type CentralItemCategoryResponse =
  | CentralItemCategoryError
  | CentralItemCategoryJoinNode;

export type CentralItemCodeRequired = CentralItemErrorInterface & {
  __typename: 'CentralItemCodeRequired';
  description: Scalars['String']['output'];
};

export type CentralItemConnector = {
  __typename: 'CentralItemConnector';
  nodes: Array<CentralItemNode>;
  /** How many items match the filter, on every page. */
  totalCount: Scalars['Int']['output'];
};

export type CentralItemDefaultPackSizeBelowOne = CentralItemErrorInterface & {
  __typename: 'CentralItemDefaultPackSizeBelowOne';
  description: Scalars['String']['output'];
};

export type CentralItemDirectionConnector = {
  __typename: 'CentralItemDirectionConnector';
  nodes: Array<CentralItemDirectionNode>;
  totalCount: Scalars['Int']['output'];
};

/** Shared by `insertItemDirection`, `updateItemDirection` and `deleteItemDirection`. */
export type CentralItemDirectionError = {
  __typename: 'CentralItemDirectionError';
  error: CentralItemDirectionErrorInterface;
};

export type CentralItemDirectionErrorInterface = {
  description: Scalars['String']['output'];
};

export type CentralItemDirectionMutations = {
  __typename: 'CentralItemDirectionMutations';
  /** Deletes the direction outright, on remote sites too. */
  deleteItemDirection: DeleteCentralItemDirectionResponse;
  insertItemDirection: CentralItemDirectionResponse;
  updateItemDirection: CentralItemDirectionResponse;
};

export type CentralItemDirectionMutationsDeleteItemDirectionArgs = {
  id: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type CentralItemDirectionMutationsInsertItemDirectionArgs = {
  input: InsertCentralItemDirectionInput;
  storeId: Scalars['String']['input'];
};

export type CentralItemDirectionMutationsUpdateItemDirectionArgs = {
  input: UpdateCentralItemDirectionInput;
  storeId: Scalars['String']['input'];
};

export type CentralItemDirectionNode = {
  __typename: 'CentralItemDirectionNode';
  directions: Scalars['String']['output'];
  id: Scalars['String']['output'];
  itemId: Scalars['String']['output'];
  /** Where it sorts in the item's list, lowest first. */
  priority: Scalars['Int']['output'];
};

export type CentralItemDirectionQueries = {
  __typename: 'CentralItemDirectionQueries';
  /** The item's directions, by priority. The item node lists them too. */
  itemDirections: CentralItemDirectionConnector;
};

export type CentralItemDirectionQueriesItemDirectionsArgs = {
  itemId: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type CentralItemDirectionResponse =
  | CentralItemDirectionError
  | CentralItemDirectionNode;

export type CentralItemDirectionTextRequired =
  CentralItemDirectionErrorInterface & {
    __typename: 'CentralItemDirectionTextRequired';
    description: Scalars['String']['output'];
  };

export type CentralItemDoesNotExist = CentralItemCategoryErrorInterface &
  CentralItemDirectionErrorInterface &
  CentralItemStoreJoinErrorInterface &
  CentralItemWarningJoinErrorInterface & {
    __typename: 'CentralItemDoesNotExist';
    description: Scalars['String']['output'];
  };

export type CentralItemDosesOnNonVaccine = CentralItemErrorInterface & {
  __typename: 'CentralItemDosesOnNonVaccine';
  description: Scalars['String']['output'];
};

/** Shared by `insertItem` and `updateItem`: each gives only the members its comment names. */
export type CentralItemError = {
  __typename: 'CentralItemError';
  error: CentralItemErrorInterface;
};

export type CentralItemErrorInterface = {
  description: Scalars['String']['output'];
};

export type CentralItemFilterInput = {
  /** Part of the code or the name, in any letter case. */
  codeOrName?: InputMaybe<Scalars['String']['input']>;
  /** Left out, inactive items are listed too. */
  isActive?: InputMaybe<Scalars['Boolean']['input']>;
  type?: InputMaybe<ItemNodeType>;
};

/**
 * The item is on an open document that brings it in, so it must stay active until that's
 * finished or the item is taken off it.
 */
export type CentralItemHasOpenStockIn = CentralItemErrorInterface & {
  __typename: 'CentralItemHasOpenStockIn';
  description: Scalars['String']['output'];
  /** The code of the store the document is in. */
  storeCode: Scalars['String']['output'];
};

export type CentralItemMutations = {
  __typename: 'CentralItemMutations';
  insertItem: InsertCentralItemResponse;
  /** There's no delete: an item is made inactive. */
  updateItem: UpdateCentralItemResponse;
};

export type CentralItemMutationsInsertItemArgs = {
  input: InsertCentralItemInput;
  storeId: Scalars['String']['input'];
};

export type CentralItemMutationsUpdateItemArgs = {
  input: UpdateCentralItemInput;
  storeId: Scalars['String']['input'];
};

export type CentralItemNameRequired = CentralItemErrorInterface & {
  __typename: 'CentralItemNameRequired';
  description: Scalars['String']['output'];
};

export type CentralItemNegativeVaccineDoses = CentralItemErrorInterface & {
  __typename: 'CentralItemNegativeVaccineDoses';
  description: Scalars['String']['output'];
};

export type CentralItemNegativeVolumePerPack = CentralItemErrorInterface & {
  __typename: 'CentralItemNegativeVolumePerPack';
  description: Scalars['String']['output'];
};

export type CentralItemNode = {
  __typename: 'CentralItemNode';
  /** The categories the item is in, deleted categories too, by name. */
  categories: Array<CentralCategoryNode>;
  code: Scalars['String']['output'];
  defaultPackSize: Scalars['Float']['output'];
  /** By priority, lowest first. */
  directions: Array<CentralItemDirectionNode>;
  id: Scalars['String']['output'];
  isActive: Scalars['Boolean']['output'];
  isVaccine: Scalars['Boolean']['output'];
  name: Scalars['String']['output'];
  restrictedLocationTypeId?: Maybe<Scalars['String']['output']>;
  strength?: Maybe<Scalars['String']['output']>;
  /** Set when the item is added; it can't change. */
  type: ItemNodeType;
  unit?: Maybe<CentralUnitNode>;
  unitId?: Maybe<Scalars['String']['output']>;
  universalCode?: Maybe<Scalars['String']['output']>;
  vaccineDoses: Scalars['Int']['output'];
  venCategory: VenCategoryType;
  volumePerPack: Scalars['Float']['output'];
  /** Priority warnings first, then by code. */
  warnings: Array<CentralItemWarningNode>;
};

export type CentralItemQueries = {
  __typename: 'CentralItemQueries';
  /** The item with `id`, active or not; `null` when there's none. */
  item?: Maybe<CentralItemNode>;
  /**
   * A page of every item, inactive ones too, not narrowed to what a store sees. By code unless
   * `sort` says otherwise.
   */
  items: CentralItemConnector;
};

export type CentralItemQueriesItemArgs = {
  id: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type CentralItemQueriesItemsArgs = {
  filter?: InputMaybe<CentralItemFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<CentralItemSortInput>;
  storeId: Scalars['String']['input'];
};

export enum CentralItemSortFieldInput {
  Code = 'code',
  Name = 'name',
}

export type CentralItemSortInput = {
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  key: CentralItemSortFieldInput;
};

export type CentralItemStoreDoesNotExist =
  CentralItemStoreJoinErrorInterface & {
    __typename: 'CentralItemStoreDoesNotExist';
    description: Scalars['String']['output'];
  };

export type CentralItemStoreJoinConnector = {
  __typename: 'CentralItemStoreJoinConnector';
  nodes: Array<CentralItemStoreJoinNode>;
  totalCount: Scalars['Int']['output'];
};

export type CentralItemStoreJoinDuplicate =
  CentralItemStoreJoinErrorInterface & {
    __typename: 'CentralItemStoreJoinDuplicate';
    description: Scalars['String']['output'];
  };

/** Shared by `insertItemStoreJoin`, `updateItemStoreJoin` and `deleteItemStoreJoin`. */
export type CentralItemStoreJoinError = {
  __typename: 'CentralItemStoreJoinError';
  error: CentralItemStoreJoinErrorInterface;
};

export type CentralItemStoreJoinErrorInterface = {
  description: Scalars['String']['output'];
};

export type CentralItemStoreJoinLocationInAnotherStore =
  CentralItemStoreJoinErrorInterface & {
    __typename: 'CentralItemStoreJoinLocationInAnotherStore';
    description: Scalars['String']['output'];
  };

export type CentralItemStoreJoinMutations = {
  __typename: 'CentralItemStoreJoinMutations';
  /** Deletes the store's settings for the item, on the store's site too. */
  deleteItemStoreJoin: DeleteCentralItemStoreJoinResponse;
  insertItemStoreJoin: CentralItemStoreJoinResponse;
  updateItemStoreJoin: CentralItemStoreJoinResponse;
};

export type CentralItemStoreJoinMutationsDeleteItemStoreJoinArgs = {
  id: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type CentralItemStoreJoinMutationsInsertItemStoreJoinArgs = {
  input: InsertCentralItemStoreJoinInput;
  storeId: Scalars['String']['input'];
};

export type CentralItemStoreJoinMutationsUpdateItemStoreJoinArgs = {
  input: UpdateCentralItemStoreJoinInput;
  storeId: Scalars['String']['input'];
};

export type CentralItemStoreJoinNegativePrice =
  CentralItemStoreJoinErrorInterface & {
    __typename: 'CentralItemStoreJoinNegativePrice';
    description: Scalars['String']['output'];
  };

export type CentralItemStoreJoinNode = {
  __typename: 'CentralItemStoreJoinNode';
  defaultLocationCode?: Maybe<Scalars['String']['output']>;
  defaultLocationId?: Maybe<Scalars['String']['output']>;
  defaultSellPricePerPack: Scalars['Float']['output'];
  id: Scalars['String']['output'];
  ignoreForOrders: Scalars['Boolean']['output'];
  itemId: Scalars['String']['output'];
  margin: Scalars['Float']['output'];
  storeCode?: Maybe<Scalars['String']['output']>;
  storeId: Scalars['String']['output'];
  storeName?: Maybe<Scalars['String']['output']>;
};

export type CentralItemStoreJoinQueries = {
  __typename: 'CentralItemStoreJoinQueries';
  /** The item's settings in every store that has any. */
  itemStoreJoins: CentralItemStoreJoinConnector;
};

export type CentralItemStoreJoinQueriesItemStoreJoinsArgs = {
  itemId: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type CentralItemStoreJoinResponse =
  | CentralItemStoreJoinError
  | CentralItemStoreJoinNode;

/** Shared by `insertItemWarningJoin` and `updateItemWarningJoin`. */
export type CentralItemWarningJoinError = {
  __typename: 'CentralItemWarningJoinError';
  error: CentralItemWarningJoinErrorInterface;
};

export type CentralItemWarningJoinErrorInterface = {
  description: Scalars['String']['output'];
};

export type CentralItemWarningJoinNode = {
  __typename: 'CentralItemWarningJoinNode';
  id: Scalars['String']['output'];
  itemId: Scalars['String']['output'];
  priority: Scalars['Boolean']['output'];
  warningId: Scalars['String']['output'];
};

export type CentralItemWarningJoinResponse =
  | CentralItemWarningJoinError
  | CentralItemWarningJoinNode;

export type CentralItemWarningMutations = {
  __typename: 'CentralItemWarningMutations';
  insertItemWarningJoin: CentralItemWarningJoinResponse;
  insertWarning: CentralWarningResponse;
  /** There's no delete yet: remote sites can't apply one. */
  updateItemWarningJoin: CentralItemWarningJoinResponse;
  /** There's no delete yet: remote sites can't apply one. */
  updateWarning: CentralWarningResponse;
};

export type CentralItemWarningMutationsInsertItemWarningJoinArgs = {
  input: InsertCentralItemWarningJoinInput;
  storeId: Scalars['String']['input'];
};

export type CentralItemWarningMutationsInsertWarningArgs = {
  input: InsertCentralWarningInput;
  storeId: Scalars['String']['input'];
};

export type CentralItemWarningMutationsUpdateItemWarningJoinArgs = {
  input: UpdateCentralItemWarningJoinInput;
  storeId: Scalars['String']['input'];
};

export type CentralItemWarningMutationsUpdateWarningArgs = {
  input: UpdateCentralWarningInput;
  storeId: Scalars['String']['input'];
};

export type CentralItemWarningNode = {
  __typename: 'CentralItemWarningNode';
  /** The join's id, for `updateItemWarningJoin`. */
  id: Scalars['String']['output'];
  itemId: Scalars['String']['output'];
  /** A priority warning is shown first. */
  priority: Scalars['Boolean']['output'];
  warning: CentralWarningNode;
  warningId: Scalars['String']['output'];
};

export type CentralItemWarningQueries = {
  __typename: 'CentralItemWarningQueries';
  /** Every warning, by code. */
  warnings: CentralWarningConnector;
};

export type CentralItemWarningQueriesWarningsArgs = {
  storeId: Scalars['String']['input'];
};

export type CentralLocationDoesNotExist = CentralItemStoreJoinErrorInterface & {
  __typename: 'CentralLocationDoesNotExist';
  description: Scalars['String']['output'];
};

export type CentralLocationTypeCodeRequired =
  InsertCentralLocationTypeErrorInterface &
    UpdateCentralLocationTypeErrorInterface & {
      __typename: 'CentralLocationTypeCodeRequired';
      description: Scalars['String']['output'];
    };

export type CentralLocationTypeConnector = {
  __typename: 'CentralLocationTypeConnector';
  nodes: Array<CentralLocationTypeNode>;
  totalCount: Scalars['Int']['output'];
};

export type CentralLocationTypeDoesNotExist = CentralItemErrorInterface & {
  __typename: 'CentralLocationTypeDoesNotExist';
  description: Scalars['String']['output'];
};

export type CentralLocationTypeInUse =
  DeleteCentralLocationTypeErrorInterface & {
    __typename: 'CentralLocationTypeInUse';
    description: Scalars['String']['output'];
  };

export type CentralLocationTypeMaxBelowMin =
  InsertCentralLocationTypeErrorInterface &
    UpdateCentralLocationTypeErrorInterface & {
      __typename: 'CentralLocationTypeMaxBelowMin';
      description: Scalars['String']['output'];
    };

export type CentralLocationTypeMutations = {
  __typename: 'CentralLocationTypeMutations';
  /** Refused while a location, item, item variant or requisition line refers to it. */
  deleteLocationType: DeleteCentralLocationTypeResponse;
  insertLocationType: InsertCentralLocationTypeResponse;
  updateLocationType: UpdateCentralLocationTypeResponse;
};

export type CentralLocationTypeMutationsDeleteLocationTypeArgs = {
  id: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type CentralLocationTypeMutationsInsertLocationTypeArgs = {
  input: InsertCentralLocationTypeInput;
  storeId: Scalars['String']['input'];
};

export type CentralLocationTypeMutationsUpdateLocationTypeArgs = {
  input: UpdateCentralLocationTypeInput;
  storeId: Scalars['String']['input'];
};

export type CentralLocationTypeNameRequired =
  InsertCentralLocationTypeErrorInterface &
    UpdateCentralLocationTypeErrorInterface & {
      __typename: 'CentralLocationTypeNameRequired';
      description: Scalars['String']['output'];
    };

export type CentralLocationTypeNode = {
  __typename: 'CentralLocationTypeNode';
  code: Scalars['String']['output'];
  id: Scalars['String']['output'];
  /** In degrees Celsius. */
  maxTemperature: Scalars['Float']['output'];
  /** In degrees Celsius. */
  minTemperature: Scalars['Float']['output'];
  name: Scalars['String']['output'];
};

export type CentralLocationTypeQueries = {
  __typename: 'CentralLocationTypeQueries';
  /** Every location type. */
  locationTypes: CentralLocationTypeConnector;
};

export type CentralLocationTypeQueriesLocationTypesArgs = {
  storeId: Scalars['String']['input'];
};

export type CentralMasterListConnector = {
  __typename: 'CentralMasterListConnector';
  nodes: Array<CentralMasterListNode>;
  totalCount: Scalars['Int']['output'];
};

export type CentralMasterListDefaultPriceListTaken =
  InsertCentralMasterListErrorInterface &
    UpdateCentralMasterListErrorInterface & {
      __typename: 'CentralMasterListDefaultPriceListTaken';
      description: Scalars['String']['output'];
      /** The list that is. */
      otherId: Scalars['String']['output'];
    };

export type CentralMasterListDiscountOutOfRange =
  InsertCentralMasterListErrorInterface &
    UpdateCentralMasterListErrorInterface & {
      __typename: 'CentralMasterListDiscountOutOfRange';
      description: Scalars['String']['output'];
    };

export type CentralMasterListFilterInput = {
  isActive?: InputMaybe<Scalars['Boolean']['input']>;
  /** Part of the name or code, in any letter case. */
  text?: InputMaybe<Scalars['String']['input']>;
};

export type CentralMasterListLineConnector = {
  __typename: 'CentralMasterListLineConnector';
  nodes: Array<CentralMasterListLineNode>;
  totalCount: Scalars['Int']['output'];
};

export type CentralMasterListLineDuplicate =
  InsertCentralMasterListLineErrorInterface & {
    __typename: 'CentralMasterListLineDuplicate';
    description: Scalars['String']['output'];
    otherId: Scalars['String']['output'];
  };

export type CentralMasterListLineFilterInput = {
  /** Part of the item's code or name, in any letter case. */
  itemCodeOrName?: InputMaybe<Scalars['String']['input']>;
};

export type CentralMasterListLineNegativePrice =
  InsertCentralMasterListLineErrorInterface &
    UpdateCentralMasterListLineErrorInterface & {
      __typename: 'CentralMasterListLineNegativePrice';
      description: Scalars['String']['output'];
    };

export type CentralMasterListLineNode = {
  __typename: 'CentralMasterListLineNode';
  id: Scalars['String']['output'];
  itemCode: Scalars['String']['output'];
  itemId: Scalars['String']['output'];
  itemName: Scalars['String']['output'];
  masterListId: Scalars['String']['output'];
  pricePerUnit?: Maybe<Scalars['Float']['output']>;
  /** The item's unit's name, if it has one. */
  unit?: Maybe<Scalars['String']['output']>;
};

export enum CentralMasterListLineSortFieldInput {
  /** The item's code. */
  Code = 'code',
  /** The item's name. */
  Name = 'name',
}

export type CentralMasterListLineSortInput = {
  /** Ascending if left out. */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  key: CentralMasterListLineSortFieldInput;
};

export type CentralMasterListMutations = {
  __typename: 'CentralMasterListMutations';
  deleteMasterListLine: DeleteCentralMasterListLineResponse;
  deleteMasterListNameJoin: DeleteCentralMasterListNameJoinResponse;
  insertMasterList: InsertCentralMasterListResponse;
  insertMasterListLine: InsertCentralMasterListLineResponse;
  insertMasterListNameJoin: InsertCentralMasterListNameJoinResponse;
  updateMasterList: UpdateCentralMasterListResponse;
  updateMasterListLine: UpdateCentralMasterListLineResponse;
};

export type CentralMasterListMutationsDeleteMasterListLineArgs = {
  input: DeleteCentralMasterListLineInput;
  storeId: Scalars['String']['input'];
};

export type CentralMasterListMutationsDeleteMasterListNameJoinArgs = {
  input: DeleteCentralMasterListNameJoinInput;
  storeId: Scalars['String']['input'];
};

export type CentralMasterListMutationsInsertMasterListArgs = {
  input: InsertCentralMasterListInput;
  storeId: Scalars['String']['input'];
};

export type CentralMasterListMutationsInsertMasterListLineArgs = {
  input: InsertCentralMasterListLineInput;
  storeId: Scalars['String']['input'];
};

export type CentralMasterListMutationsInsertMasterListNameJoinArgs = {
  input: InsertCentralMasterListNameJoinInput;
  storeId: Scalars['String']['input'];
};

export type CentralMasterListMutationsUpdateMasterListArgs = {
  input: UpdateCentralMasterListInput;
  storeId: Scalars['String']['input'];
};

export type CentralMasterListMutationsUpdateMasterListLineArgs = {
  input: UpdateCentralMasterListLineInput;
  storeId: Scalars['String']['input'];
};

export type CentralMasterListNameDeleted =
  InsertCentralMasterListNameJoinErrorInterface & {
    __typename: 'CentralMasterListNameDeleted';
    description: Scalars['String']['output'];
  };

export type CentralMasterListNameIsPatient =
  DeleteCentralMasterListNameJoinErrorInterface &
    InsertCentralMasterListNameJoinErrorInterface & {
      __typename: 'CentralMasterListNameIsPatient';
      description: Scalars['String']['output'];
    };

export type CentralMasterListNameIsSystemName =
  DeleteCentralMasterListNameJoinErrorInterface &
    InsertCentralMasterListNameJoinErrorInterface & {
      __typename: 'CentralMasterListNameIsSystemName';
      description: Scalars['String']['output'];
    };

export type CentralMasterListNameJoinConnector = {
  __typename: 'CentralMasterListNameJoinConnector';
  nodes: Array<CentralMasterListNameJoinNode>;
  totalCount: Scalars['Int']['output'];
};

export type CentralMasterListNameJoinDuplicate =
  InsertCentralMasterListNameJoinErrorInterface & {
    __typename: 'CentralMasterListNameJoinDuplicate';
    description: Scalars['String']['output'];
    otherId: Scalars['String']['output'];
  };

export type CentralMasterListNameJoinNode = {
  __typename: 'CentralMasterListNameJoinNode';
  id: Scalars['String']['output'];
  /** Whether the name is a store's. */
  isStore: Scalars['Boolean']['output'];
  masterListId: Scalars['String']['output'];
  nameCode: Scalars['String']['output'];
  nameId: Scalars['String']['output'];
  nameName: Scalars['String']['output'];
  storeCode?: Maybe<Scalars['String']['output']>;
  storeId?: Maybe<Scalars['String']['output']>;
};

export type CentralMasterListNameNotFound =
  InsertCentralMasterListNameJoinErrorInterface & {
    __typename: 'CentralMasterListNameNotFound';
    description: Scalars['String']['output'];
  };

export type CentralMasterListNameRequired =
  InsertCentralMasterListErrorInterface &
    UpdateCentralMasterListErrorInterface & {
      __typename: 'CentralMasterListNameRequired';
      description: Scalars['String']['output'];
    };

export type CentralMasterListNode = {
  __typename: 'CentralMasterListNode';
  /** Blank for none. */
  code: Scalars['String']['output'];
  description: Scalars['String']['output'];
  discountPercentage?: Maybe<Scalars['Float']['output']>;
  id: Scalars['String']['output'];
  isActive: Scalars['Boolean']['output'];
  /** Where an item's default price is read from. Only one list is. */
  isDefaultPriceList: Scalars['Boolean']['output'];
  /** Whether the list is a program's. Its program fields aren't edited here. */
  isProgram: Scalars['Boolean']['output'];
  /** How many items are on it. */
  lineCount: Scalars['Int']['output'];
  name: Scalars['String']['output'];
  /** How many names it's given to. */
  nameCount: Scalars['Int']['output'];
};

export type CentralMasterListNotFound =
  InsertCentralMasterListLineErrorInterface &
    InsertCentralMasterListNameJoinErrorInterface & {
      __typename: 'CentralMasterListNotFound';
      description: Scalars['String']['output'];
    };

export type CentralMasterListProtected =
  DeleteCentralMasterListLineErrorInterface &
    DeleteCentralMasterListNameJoinErrorInterface &
    InsertCentralMasterListLineErrorInterface &
    InsertCentralMasterListNameJoinErrorInterface &
    UpdateCentralMasterListErrorInterface & {
      __typename: 'CentralMasterListProtected';
      description: Scalars['String']['output'];
    };

export type CentralMasterListQueries = {
  __typename: 'CentralMasterListQueries';
  masterList?: Maybe<CentralMasterListNode>;
  /** A page of the items on a master list, by item name unless `sort` says otherwise. */
  masterListLines: CentralMasterListLineConnector;
  /** Every name a master list is given to, by name. */
  masterListNameJoins: CentralMasterListNameJoinConnector;
  /** Every master list, inactive ones too, by name. */
  masterLists: CentralMasterListConnector;
};

export type CentralMasterListQueriesMasterListArgs = {
  id: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type CentralMasterListQueriesMasterListLinesArgs = {
  filter?: InputMaybe<CentralMasterListLineFilterInput>;
  masterListId: Scalars['String']['input'];
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<CentralMasterListLineSortInput>;
  storeId: Scalars['String']['input'];
};

export type CentralMasterListQueriesMasterListNameJoinsArgs = {
  masterListId: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type CentralMasterListQueriesMasterListsArgs = {
  filter?: InputMaybe<CentralMasterListFilterInput>;
  storeId: Scalars['String']['input'];
};

export type CentralNameCodeRequired = InsertCentralNameErrorInterface &
  UpdateCentralNameErrorInterface & {
    __typename: 'CentralNameCodeRequired';
    description: Scalars['String']['output'];
  };

export type CentralNameConnector = {
  __typename: 'CentralNameConnector';
  nodes: Array<CentralNameNode>;
  totalCount: Scalars['Int']['output'];
};

export type CentralNameCurrencyNotFound = InsertCentralNameErrorInterface &
  UpdateCentralNameErrorInterface & {
    __typename: 'CentralNameCurrencyNotFound';
    description: Scalars['String']['output'];
  };

export type CentralNameDeleted = CentralNameStoreJoinErrorInterface & {
  __typename: 'CentralNameDeleted';
  description: Scalars['String']['output'];
};

export type CentralNameFilterInput = {
  isCustomer?: InputMaybe<Scalars['Boolean']['input']>;
  isDeleted?: InputMaybe<Scalars['Boolean']['input']>;
  isDonor?: InputMaybe<Scalars['Boolean']['input']>;
  isManufacturer?: InputMaybe<Scalars['Boolean']['input']>;
  /** Whether the name is a store's. */
  isStore?: InputMaybe<Scalars['Boolean']['input']>;
  isSupplier?: InputMaybe<Scalars['Boolean']['input']>;
  /** Code or name contains. */
  search?: InputMaybe<Scalars['String']['input']>;
};

export type CentralNameFreightFactorBelowMinimum =
  InsertCentralNameErrorInterface &
    UpdateCentralNameErrorInterface & {
      __typename: 'CentralNameFreightFactorBelowMinimum';
      description: Scalars['String']['output'];
    };

export type CentralNameInUse = DeleteCentralNameErrorInterface & {
  __typename: 'CentralNameInUse';
  description: Scalars['String']['output'];
};

export type CentralNameInvalidCustomData = InsertCentralNameErrorInterface &
  UpdateCentralNameErrorInterface & {
    __typename: 'CentralNameInvalidCustomData';
    description: Scalars['String']['output'];
  };

export type CentralNameIsStore = UpdateCentralNameErrorInterface & {
  __typename: 'CentralNameIsStore';
  description: Scalars['String']['output'];
};

export type CentralNameMutations = {
  __typename: 'CentralNameMutations';
  /** Marks the name deleted, so what refers to it still finds it. */
  deleteName: DeleteCentralNameResponse;
  /** The store no longer sees the name. */
  deleteNameStoreJoin: DeleteCentralNameStoreJoinResponse;
  insertName: InsertCentralNameResponse;
  /** Lets one more store see the name. */
  insertNameStoreJoin: SaveCentralNameStoreJoinResponse;
  /**
   * Adds and removes joins so exactly `storeIds` see the name. A join added takes the name's
   * customer and supplier flags; one kept keeps its own.
   */
  setNameVisibility: SetCentralNameVisibilityResponse;
  updateName: UpdateCentralNameResponse;
  /** Changes whether the store sees the name as a customer, a supplier, or both. */
  updateNameStoreJoin: SaveCentralNameStoreJoinResponse;
};

export type CentralNameMutationsDeleteNameArgs = {
  id: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type CentralNameMutationsDeleteNameStoreJoinArgs = {
  id: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type CentralNameMutationsInsertNameArgs = {
  input: InsertCentralNameInput;
  storeId: Scalars['String']['input'];
};

export type CentralNameMutationsInsertNameStoreJoinArgs = {
  input: InsertCentralNameStoreJoinInput;
  storeId: Scalars['String']['input'];
};

export type CentralNameMutationsSetNameVisibilityArgs = {
  input: SetCentralNameVisibilityInput;
  storeId: Scalars['String']['input'];
};

export type CentralNameMutationsUpdateNameArgs = {
  input: UpdateCentralNameInput;
  storeId: Scalars['String']['input'];
};

export type CentralNameMutationsUpdateNameStoreJoinArgs = {
  input: UpdateCentralNameStoreJoinInput;
  storeId: Scalars['String']['input'];
};

export type CentralNameNameRequired = InsertCentralNameErrorInterface &
  UpdateCentralNameErrorInterface & {
    __typename: 'CentralNameNameRequired';
    description: Scalars['String']['output'];
  };

export type CentralNameNode = {
  __typename: 'CentralNameNode';
  address1?: Maybe<Scalars['String']['output']>;
  address2?: Maybe<Scalars['String']['output']>;
  chargeCode?: Maybe<Scalars['String']['output']>;
  code: Scalars['String']['output'];
  comment?: Maybe<Scalars['String']['output']>;
  country?: Maybe<Scalars['String']['output']>;
  createdDatetime?: Maybe<Scalars['NaiveDateTime']['output']>;
  currencyId?: Maybe<Scalars['String']['output']>;
  /** JSON text. */
  customData?: Maybe<Scalars['String']['output']>;
  /** Set on a deleted name. */
  deletedDatetime?: Maybe<Scalars['NaiveDateTime']['output']>;
  email?: Maybe<Scalars['String']['output']>;
  freightFactor?: Maybe<Scalars['Float']['output']>;
  hshCode?: Maybe<Scalars['String']['output']>;
  hshName?: Maybe<Scalars['String']['output']>;
  id: Scalars['String']['output'];
  isCustomer: Scalars['Boolean']['output'];
  isDonor: Scalars['Boolean']['output'];
  isManufacturer: Scalars['Boolean']['output'];
  /** Whether the name is a store's. Its code, name and type are then changed with the store. */
  isStore: Scalars['Boolean']['output'];
  isSupplier: Scalars['Boolean']['output'];
  margin?: Maybe<Scalars['Float']['output']>;
  name: Scalars['String']['output'];
  onHold: Scalars['Boolean']['output'];
  phone?: Maybe<Scalars['String']['output']>;
  /** How many stores see the name. */
  storeCount: Scalars['Int']['output'];
  /** The store this is the name of. */
  storeId?: Maybe<Scalars['String']['output']>;
  /** The store a store's requisitions to this name go to. */
  supplyingStoreId?: Maybe<Scalars['String']['output']>;
  type: CentralNameType;
  website?: Maybe<Scalars['String']['output']>;
};

export type CentralNameProtected = CentralNameStoreJoinErrorInterface &
  DeleteCentralNameErrorInterface &
  InsertCentralNameErrorInterface &
  UpdateCentralNameErrorInterface & {
    __typename: 'CentralNameProtected';
    description: Scalars['String']['output'];
  };

export type CentralNameQueries = {
  __typename: 'CentralNameQueries';
  /** `null` for a patient, a system name or an id not saved. */
  name?: Maybe<CentralNameNode>;
  /** The stores that see the name, by store code. */
  nameStores: CentralNameStoreJoinConnector;
  /**
   * A page of customers, suppliers, manufacturers and donors, deleted ones too. Never patients
   * or system names.
   */
  names: CentralNameConnector;
};

export type CentralNameQueriesNameArgs = {
  id: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type CentralNameQueriesNameStoresArgs = {
  nameId: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type CentralNameQueriesNamesArgs = {
  filter?: InputMaybe<CentralNameFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<CentralNameSortInput>;
  storeId: Scalars['String']['input'];
};

export enum CentralNameSortFieldInput {
  Code = 'code',
  Name = 'name',
}

export type CentralNameSortInput = {
  /** Ascending when left out. */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  key: CentralNameSortFieldInput;
};

export type CentralNameStoreJoinConnector = {
  __typename: 'CentralNameStoreJoinConnector';
  nodes: Array<CentralNameStoreJoinNode>;
  totalCount: Scalars['Int']['output'];
};

export type CentralNameStoreJoinDuplicate =
  CentralNameStoreJoinErrorInterface & {
    __typename: 'CentralNameStoreJoinDuplicate';
    description: Scalars['String']['output'];
  };

export type CentralNameStoreJoinError = {
  __typename: 'CentralNameStoreJoinError';
  error: CentralNameStoreJoinErrorInterface;
};

/**
 * The errors of every mutation of which stores see a name. `RecordNotFound` is the name for
 * `setNameVisibility` and `insertNameStoreJoin`, and the join for the others.
 */
export type CentralNameStoreJoinErrorInterface = {
  description: Scalars['String']['output'];
};

export type CentralNameStoreJoinNode = {
  __typename: 'CentralNameStoreJoinNode';
  /** The join's id. */
  id: Scalars['String']['output'];
  nameId: Scalars['String']['output'];
  /** Whether the store sees the name as a customer. */
  nameIsCustomer: Scalars['Boolean']['output'];
  /** Whether the store sees the name as a supplier. */
  nameIsSupplier: Scalars['Boolean']['output'];
  storeCode: Scalars['String']['output'];
  storeId: Scalars['String']['output'];
  storeName: Scalars['String']['output'];
};

export type CentralNameStoreType = InsertCentralNameErrorInterface &
  UpdateCentralNameErrorInterface & {
    __typename: 'CentralNameStoreType';
    description: Scalars['String']['output'];
  };

export type CentralNameStoresNotFound = CentralNameStoreJoinErrorInterface & {
  __typename: 'CentralNameStoresNotFound';
  description: Scalars['String']['output'];
  storeIds: Array<Scalars['String']['output']>;
};

export type CentralNameSupplyingStoreNotFound =
  InsertCentralNameErrorInterface &
    UpdateCentralNameErrorInterface & {
      __typename: 'CentralNameSupplyingStoreNotFound';
      description: Scalars['String']['output'];
    };

/** Every type a name may have here: a patient is never one. */
export enum CentralNameType {
  Build = 'BUILD',
  Facility = 'FACILITY',
  Invad = 'INVAD',
  Others = 'OTHERS',
  Repack = 'REPACK',
  /** A store's name, added and renamed with its store. */
  Store = 'STORE',
}

export type CentralPatientNode = {
  __typename: 'CentralPatientNode';
  /** Not filled by legacy mSupply or an older central */
  address1?: Maybe<Scalars['String']['output']>;
  code: Scalars['String']['output'];
  code2?: Maybe<Scalars['String']['output']>;
  dateOfBirth?: Maybe<Scalars['NaiveDate']['output']>;
  firstName: Scalars['String']['output'];
  gender?: Maybe<GenderTypeNode>;
  id: Scalars['String']['output'];
  isDeceased: Scalars['Boolean']['output'];
  lastName: Scalars['String']['output'];
  /** Not filled by legacy mSupply or an older central */
  nextOfKinName?: Maybe<Scalars['String']['output']>;
  phone?: Maybe<Scalars['String']['output']>;
};

export type CentralPatientSearchConnector = {
  __typename: 'CentralPatientSearchConnector';
  nodes: Array<CentralPatientNode>;
  totalCount: Scalars['Int']['output'];
};

export type CentralPatientSearchError = {
  __typename: 'CentralPatientSearchError';
  error: CentralPatientSearchErrorInterface;
};

export type CentralPatientSearchErrorInterface = {
  description: Scalars['String']['output'];
};

export type CentralPatientSearchInput = {
  /**
   * Patient code: the start of the code or code 2, ignoring case. Exactly
   * the code on legacy mSupply.
   */
  code?: InputMaybe<Scalars['String']['input']>;
  /** An exact date of birth */
  dateOfBirth?: InputMaybe<Scalars['NaiveDate']['input']>;
  /** The earliest date of birth, for a year or a month (not on legacy mSupply) */
  dateOfBirthFrom?: InputMaybe<Scalars['NaiveDate']['input']>;
  /** The latest date of birth, for a year or a month (not on legacy mSupply) */
  dateOfBirthTo?: InputMaybe<Scalars['NaiveDate']['input']>;
  /**
   * Max number of returned patients, in name order. There's no total: ask
   * for one more than you show to know whether there are more. Not on
   * legacy mSupply, which returns every match.
   */
  first?: InputMaybe<Scalars['Int']['input']>;
  firstName?: InputMaybe<Scalars['String']['input']>;
  lastName?: InputMaybe<Scalars['String']['input']>;
  /** First returned patient is at this position in the name order */
  offset?: InputMaybe<Scalars['Int']['input']>;
};

export type CentralPatientSearchResponse =
  | CentralPatientSearchConnector
  | CentralPatientSearchError;

export type CentralPluginMutations = {
  __typename: 'CentralPluginMutations';
  /**
   * `programs` chooses the program for each of a form plugin's program keys
   * (a key left out keeps the program it is already bound to); `takeOver`
   * names document types whose existing entry, installed by no plugin, the
   * plugin may take over; `blankOldUi` names taken-over types whose form
   * on sites still running the old client may go blank, because the type
   * carries no legacy UI schema (refused otherwise).
   */
  installUploadedPlugin: PluginInfoNode;
  uninstallPlugin: UninstallPluginNode;
};

export type CentralPluginMutationsInstallUploadedPluginArgs = {
  blankOldUi?: InputMaybe<Array<Scalars['String']['input']>>;
  fileId: Scalars['String']['input'];
  programs?: InputMaybe<Array<PluginProgramInput>>;
  takeOver?: InputMaybe<Array<Scalars['String']['input']>>;
};

export type CentralPluginMutationsUninstallPluginArgs = {
  id: Scalars['String']['input'];
};

export type CentralPluginQueries = {
  __typename: 'CentralPluginQueries';
  installedPlugins: InstalledPluginConnector;
  uploadedPluginInfo: UploadedPluginInfoResponse;
};

export type CentralPluginQueriesUploadedPluginInfoArgs = {
  fileId: Scalars['String']['input'];
};

export type CentralReasonOptionConnector = {
  __typename: 'CentralReasonOptionConnector';
  nodes: Array<CentralReasonOptionNode>;
  totalCount: Scalars['Int']['output'];
};

export type CentralReasonOptionMutations = {
  __typename: 'CentralReasonOptionMutations';
  insertReasonOption: InsertCentralReasonOptionResponse;
  updateReasonOption: UpdateCentralReasonOptionResponse;
};

export type CentralReasonOptionMutationsInsertReasonOptionArgs = {
  input: InsertCentralReasonOptionInput;
  storeId: Scalars['String']['input'];
};

export type CentralReasonOptionMutationsUpdateReasonOptionArgs = {
  input: UpdateCentralReasonOptionInput;
  storeId: Scalars['String']['input'];
};

export type CentralReasonOptionNode = {
  __typename: 'CentralReasonOptionNode';
  id: Scalars['String']['output'];
  isActive: Scalars['Boolean']['output'];
  reason: Scalars['String']['output'];
  type: ReasonOptionNodeType;
};

export type CentralReasonOptionQueries = {
  __typename: 'CentralReasonOptionQueries';
  /** Every reason, inactive ones too. */
  reasonOptions: CentralReasonOptionConnector;
};

export type CentralReasonOptionQueriesReasonOptionsArgs = {
  storeId: Scalars['String']['input'];
};

export type CentralReasonOptionReasonRequired =
  InsertCentralReasonOptionErrorInterface &
    UpdateCentralReasonOptionErrorInterface & {
      __typename: 'CentralReasonOptionReasonRequired';
      description: Scalars['String']['output'];
    };

export type CentralReportMutations = {
  __typename: 'CentralReportMutations';
  installUploadedReports: Array<Scalars['String']['output']>;
  updateReport: UpdateReportNode;
};

export type CentralReportMutationsInstallUploadedReportsArgs = {
  fileId: Scalars['String']['input'];
};

export type CentralReportMutationsUpdateReportArgs = {
  input: UpdateReportInput;
};

export type CentralServerMutationNode = {
  __typename: 'CentralServerMutationNode';
  abbreviation: CentralAbbreviationMutations;
  ancillaryItem: AncillaryItemMutations;
  assetCatalogue: AssetCatalogueMutations;
  barcode: BarcodeMutations;
  bundledItem: BundledItemMutations;
  campaign: CampaignMutations;
  centralData: CentralDataMutations;
  currency: CentralCurrencyMutations;
  customField: CustomFieldMutations;
  demographic: DemographicMutations;
  diagnosis: CentralDiagnosisMutations;
  general: CentralGeneralMutations;
  helpDocument: HelpDocumentMutations;
  hsh: HshCentralMutations;
  item: CentralItemMutations;
  itemCategory: CentralItemCategoryMutations;
  itemDirection: CentralItemDirectionMutations;
  itemStoreJoin: CentralItemStoreJoinMutations;
  itemVariant: ItemVariantMutations;
  itemWarning: CentralItemWarningMutations;
  locationType: CentralLocationTypeMutations;
  logReason: AssetLogReasonMutations;
  masterList: CentralMasterListMutations;
  name: CentralNameMutations;
  plugins: CentralPluginMutations;
  preferences: PreferenceMutations;
  reasonOption: CentralReasonOptionMutations;
  reports: CentralReportMutations;
  site: CentralSiteMutations;
  store: CentralStoreMutations;
  storePreference: CentralStorePreferenceMutations;
  unit: CentralUnitMutations;
  user: CentralUserMutations;
  vaccineCourse: VaccineCourseMutations;
  vvmStatus: CentralVvmStatusMutations;
};

export type CentralServerNoAnswer = CentralPatientSearchErrorInterface & {
  __typename: 'CentralServerNoAnswer';
  description: Scalars['String']['output'];
};

export type CentralServerQueryNode = {
  __typename: 'CentralServerQueryNode';
  abbreviation: CentralAbbreviationQueries;
  centralData: CentralDataQueries;
  currency: CentralCurrencyQueries;
  customField: CustomFieldConfigQueries;
  diagnosis: CentralDiagnosisQueries;
  hsh: HshCentralQueries;
  item: CentralItemQueries;
  itemCategory: CentralItemCategoryQueries;
  itemDirection: CentralItemDirectionQueries;
  itemStoreJoin: CentralItemStoreJoinQueries;
  itemWarning: CentralItemWarningQueries;
  locationType: CentralLocationTypeQueries;
  masterList: CentralMasterListQueries;
  name: CentralNameQueries;
  plugin: CentralPluginQueries;
  reasonOption: CentralReasonOptionQueries;
  site: CentralSiteQueries;
  store: CentralStoreQueries;
  storePreference: CentralStorePreferenceQueries;
  syncMessage: SyncMessageQueries;
  unit: CentralUnitQueries;
  user: CentralUserQueries;
  vvmStatus: CentralVvmStatusQueries;
};

export type CentralSiteMutations = {
  __typename: 'CentralSiteMutations';
  assignStoresToSite: AssignStoresToSiteNode;
  clearSiteHardwareId: ClearSiteHardwareIdNode;
  clearSiteToken: ClearSiteTokenNode;
  deleteSite: DeleteSiteResponse;
  setSiteMultiDevice: SetSiteMultiDeviceNode;
  upsertSite: UpsertSiteResponse;
};

export type CentralSiteMutationsAssignStoresToSiteArgs = {
  input: AssignStoresToSiteInput;
};

export type CentralSiteMutationsClearSiteHardwareIdArgs = {
  siteId: Scalars['Int']['input'];
};

export type CentralSiteMutationsClearSiteTokenArgs = {
  siteId: Scalars['Int']['input'];
};

export type CentralSiteMutationsDeleteSiteArgs = {
  siteId: Scalars['Int']['input'];
};

export type CentralSiteMutationsSetSiteMultiDeviceArgs = {
  isMultiDevice: Scalars['Boolean']['input'];
  siteId: Scalars['Int']['input'];
};

export type CentralSiteMutationsUpsertSiteArgs = {
  input: UpsertSiteInput;
};

export type CentralSiteQueries = {
  __typename: 'CentralSiteQueries';
  sites: SitesResponse;
};

export type CentralSiteQueriesSitesArgs = {
  filter?: InputMaybe<SiteFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<SiteSortInput>>;
};

export type CentralStoreCodeRequired = InsertCentralStoreErrorInterface &
  UpdateCentralStoreErrorInterface & {
    __typename: 'CentralStoreCodeRequired';
    description: Scalars['String']['output'];
  };

export type CentralStoreCodeReserved = InsertCentralStoreErrorInterface &
  UpdateCentralStoreErrorInterface & {
    __typename: 'CentralStoreCodeReserved';
    description: Scalars['String']['output'];
  };

export type CentralStoreConnector = {
  __typename: 'CentralStoreConnector';
  nodes: Array<CentralStoreNode>;
  totalCount: Scalars['Int']['output'];
};

export type CentralStoreDoesNotExist = CentralUserStoreAccessErrorInterface &
  SetCentralUserStorePermissionsErrorInterface & {
    __typename: 'CentralStoreDoesNotExist';
    description: Scalars['String']['output'];
  };

export type CentralStoreLocksOutSelf = UpdateCentralStoreErrorInterface & {
  __typename: 'CentralStoreLocksOutSelf';
  description: Scalars['String']['output'];
};

export enum CentralStoreMode {
  Dispensary = 'DISPENSARY',
  Store = 'STORE',
}

export type CentralStoreMutations = {
  __typename: 'CentralStoreMutations';
  /** Adds the store and its name, which the store sees. */
  insertStore: InsertCentralStoreResponse;
  /** A store is never deleted, as remote sites can't apply it: it's disabled. */
  updateStore: UpdateCentralStoreResponse;
};

export type CentralStoreMutationsInsertStoreArgs = {
  input: InsertCentralStoreInput;
  storeId: Scalars['String']['input'];
};

export type CentralStoreMutationsUpdateStoreArgs = {
  input: UpdateCentralStoreInput;
  storeId: Scalars['String']['input'];
};

export type CentralStoreNameAlreadyExists = InsertCentralStoreErrorInterface & {
  __typename: 'CentralStoreNameAlreadyExists';
  description: Scalars['String']['output'];
};

export type CentralStoreNameRequired = InsertCentralStoreErrorInterface &
  UpdateCentralStoreErrorInterface & {
    __typename: 'CentralStoreNameRequired';
    description: Scalars['String']['output'];
  };

export type CentralStoreNode = {
  __typename: 'CentralStoreNode';
  /** The store's code, which its name has too. */
  code: Scalars['String']['output'];
  createdDate?: Maybe<Scalars['NaiveDate']['output']>;
  id: Scalars['String']['output'];
  isDisabled: Scalars['Boolean']['output'];
  /** The store's name row's name. */
  name: Scalars['String']['output'];
  /** The store's name row, which `name { name(id) }` shows and edits. */
  nameId: Scalars['String']['output'];
  siteId: Scalars['Int']['output'];
  /** `null` for a site not on this server. */
  siteName?: Maybe<Scalars['String']['output']>;
  storeMode: CentralStoreMode;
  /** `null` when the supplying store isn't on this server. */
  supplyingStoreCode?: Maybe<Scalars['String']['output']>;
  /** The store this store's requisitions go to, as its name gives it. */
  supplyingStoreId?: Maybe<Scalars['String']['output']>;
  supplyingStoreName?: Maybe<Scalars['String']['output']>;
};

export type CentralStoreOnAnotherSite = CentralUserStoreAccessErrorInterface &
  SetCentralUserStorePermissionsErrorInterface & {
    __typename: 'CentralStoreOnAnotherSite';
    description: Scalars['String']['output'];
  };

export type CentralStorePreferenceLookBackBelowOne =
  UpdateCentralStorePreferencesErrorInterface & {
    __typename: 'CentralStorePreferenceLookBackBelowOne';
    description: Scalars['String']['output'];
  };

export enum CentralStorePreferenceMonthsField {
  MonthsItemsExpire = 'MONTHS_ITEMS_EXPIRE',
  MonthsLeadTime = 'MONTHS_LEAD_TIME',
  MonthsOverstock = 'MONTHS_OVERSTOCK',
  MonthsUnderstock = 'MONTHS_UNDERSTOCK',
  StocktakeFrequency = 'STOCKTAKE_FREQUENCY',
}

export type CentralStorePreferenceMonthsNegative =
  UpdateCentralStorePreferencesErrorInterface & {
    __typename: 'CentralStorePreferenceMonthsNegative';
    description: Scalars['String']['output'];
    field: CentralStorePreferenceMonthsField;
  };

export type CentralStorePreferenceMutations = {
  __typename: 'CentralStorePreferenceMutations';
  updateStorePreferences: UpdateCentralStorePreferencesResponse;
};

export type CentralStorePreferenceMutationsUpdateStorePreferencesArgs = {
  input: UpdateCentralStorePreferencesInput;
  storeId: Scalars['String']['input'];
};

export type CentralStorePreferenceNode = {
  __typename: 'CentralStorePreferenceNode';
  editPrescribedQuantityOnPrescription: Scalars['Boolean']['output'];
  extraFieldsInRequisition: Scalars['Boolean']['output'];
  issueInForeignCurrency: Scalars['Boolean']['output'];
  keepRequisitionLinesWithZeroRequestedQuantityOnFinalised: Scalars['Boolean']['output'];
  manuallyLinkInternalOrderToInboundShipment: Scalars['Boolean']['output'];
  /** Months the average monthly consumption looks back over: 1 or more. */
  monthlyConsumptionLookBackPeriod: Scalars['Float']['output'];
  monthsItemsExpire: Scalars['Float']['output'];
  monthsLeadTime: Scalars['Float']['output'];
  monthsOverstock: Scalars['Float']['output'];
  monthsUnderstock: Scalars['Float']['output'];
  omProgramModule: Scalars['Boolean']['output'];
  packToOne: Scalars['Boolean']['output'];
  requestRequisitionRequiresAuthorisation: Scalars['Boolean']['output'];
  responseRequisitionRequiresAuthorisation: Scalars['Boolean']['output'];
  stocktakeFrequency: Scalars['Float']['output'];
  storeId: Scalars['String']['output'];
  useConsumptionAndStockFromCustomersForInternalOrders: Scalars['Boolean']['output'];
  vaccineModule: Scalars['Boolean']['output'];
};

export type CentralStorePreferenceQueries = {
  __typename: 'CentralStorePreferenceQueries';
  /**
   * The preferences of the store `forStoreId`, the defaults if it has none saved. `null` for
   * a store not on this server.
   */
  storePreferences?: Maybe<CentralStorePreferenceNode>;
};

export type CentralStorePreferenceQueriesStorePreferencesArgs = {
  forStoreId: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type CentralStoreQueries = {
  __typename: 'CentralStoreQueries';
  store?: Maybe<CentralStoreNode>;
  /** Every store, disabled ones too, by code. */
  stores: CentralStoreConnector;
};

export type CentralStoreQueriesStoreArgs = {
  id: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type CentralStoreQueriesStoresArgs = {
  storeId: Scalars['String']['input'];
};

export type CentralStoreSiteNotFound = InsertCentralStoreErrorInterface &
  UpdateCentralStoreErrorInterface & {
    __typename: 'CentralStoreSiteNotFound';
    description: Scalars['String']['output'];
  };

export type CentralStoreSuppliesItself = InsertCentralStoreErrorInterface &
  UpdateCentralStoreErrorInterface & {
    __typename: 'CentralStoreSuppliesItself';
    description: Scalars['String']['output'];
  };

export type CentralStoreSupplyingStoreNotFound =
  InsertCentralStoreErrorInterface &
    UpdateCentralStoreErrorInterface & {
      __typename: 'CentralStoreSupplyingStoreNotFound';
      description: Scalars['String']['output'];
    };

export type CentralSyncRequired = AuthTokenErrorInterface & {
  __typename: 'CentralSyncRequired';
  description: Scalars['String']['output'];
};

export type CentralUnitConnector = {
  __typename: 'CentralUnitConnector';
  nodes: Array<CentralUnitNode>;
  totalCount: Scalars['Int']['output'];
};

export type CentralUnitDoesNotExist = CentralItemErrorInterface & {
  __typename: 'CentralUnitDoesNotExist';
  description: Scalars['String']['output'];
};

export type CentralUnitMutations = {
  __typename: 'CentralUnitMutations';
  insertUnit: InsertCentralUnitResponse;
  updateUnit: UpdateCentralUnitResponse;
};

export type CentralUnitMutationsInsertUnitArgs = {
  input: InsertCentralUnitInput;
  storeId: Scalars['String']['input'];
};

export type CentralUnitMutationsUpdateUnitArgs = {
  input: UpdateCentralUnitInput;
  storeId: Scalars['String']['input'];
};

export type CentralUnitNameRequired = InsertCentralUnitErrorInterface &
  UpdateCentralUnitErrorInterface & {
    __typename: 'CentralUnitNameRequired';
    description: Scalars['String']['output'];
  };

export type CentralUnitNode = {
  __typename: 'CentralUnitNode';
  description?: Maybe<Scalars['String']['output']>;
  id: Scalars['String']['output'];
  /** Where the unit sorts in lists, lowest first. */
  index: Scalars['Int']['output'];
  isActive: Scalars['Boolean']['output'];
  /** How many items, active or not, have the unit. One count per unit: units are few. */
  itemCount: Scalars['Int']['output'];
  name: Scalars['String']['output'];
};

export type CentralUnitQueries = {
  __typename: 'CentralUnitQueries';
  /** Every unit, inactive ones too. */
  units: CentralUnitConnector;
};

export type CentralUnitQueriesUnitsArgs = {
  storeId: Scalars['String']['input'];
};

export type CentralUserAlreadyHasStore =
  CentralUserStoreAccessErrorInterface & {
    __typename: 'CentralUserAlreadyHasStore';
    description: Scalars['String']['output'];
  };

export type CentralUserConnector = {
  __typename: 'CentralUserConnector';
  nodes: Array<CentralUserNode>;
  totalCount: Scalars['Int']['output'];
};

export type CentralUserDoesNotHaveStore = CentralUserStoreAccessErrorInterface &
  SetCentralUserStorePermissionsErrorInterface & {
    __typename: 'CentralUserDoesNotHaveStore';
    description: Scalars['String']['output'];
  };

export type CentralUserFilterInput = {
  isActive?: InputMaybe<Scalars['Boolean']['input']>;
  /** In the username, first name or last name, in any letter case. */
  search?: InputMaybe<Scalars['String']['input']>;
  /** Users who can log in to this store. */
  storeId?: InputMaybe<Scalars['String']['input']>;
};

/** What a save would do to the saving user's own access. */
export type CentralUserLocksOutSelf = CentralUserStoreAccessErrorInterface &
  SaveCentralUserErrorInterface &
  SetCentralUserStorePermissionsErrorInterface & {
    __typename: 'CentralUserLocksOutSelf';
    description: Scalars['String']['output'];
  };

export type CentralUserMutations = {
  __typename: 'CentralUserMutations';
  /**
   * Marks the user deleted: they stay on what refers to them, but can't log in and are no
   * longer listed. Making them inactive is the usual way to remove a user.
   */
  deleteUser: DeleteCentralUserResponse;
  /** Lets the user log in to the store. */
  grantUserStoreAccess: CentralUserStoreAccessResponse;
  insertUser: SaveCentralUserResponse;
  /** Takes the store away. The user's other permissions there are kept. */
  revokeUserStoreAccess: CentralUserStoreAccessResponse;
  /** Makes the store the user's default, and their others not. */
  setUserDefaultStore: CentralUserStoreAccessResponse;
  /** Ends the user's open sessions, but the caller's own when they set their own password. */
  setUserPassword: SaveCentralUserResponse;
  /** Replaces the user's permissions in the store with the ones given. */
  setUserStorePermissions: SetCentralUserStorePermissionsResponse;
  updateUser: SaveCentralUserResponse;
};

export type CentralUserMutationsDeleteUserArgs = {
  input: DeleteCentralUserInput;
  storeId: Scalars['String']['input'];
};

export type CentralUserMutationsGrantUserStoreAccessArgs = {
  input: GrantCentralUserStoreAccessInput;
  storeId: Scalars['String']['input'];
};

export type CentralUserMutationsInsertUserArgs = {
  input: InsertCentralUserInput;
  storeId: Scalars['String']['input'];
};

export type CentralUserMutationsRevokeUserStoreAccessArgs = {
  input: CentralUserStoreInput;
  storeId: Scalars['String']['input'];
};

export type CentralUserMutationsSetUserDefaultStoreArgs = {
  input: CentralUserStoreInput;
  storeId: Scalars['String']['input'];
};

export type CentralUserMutationsSetUserPasswordArgs = {
  input: SetCentralUserPasswordInput;
  storeId: Scalars['String']['input'];
};

export type CentralUserMutationsSetUserStorePermissionsArgs = {
  input: SetCentralUserStorePermissionsInput;
  storeId: Scalars['String']['input'];
};

export type CentralUserMutationsUpdateUserArgs = {
  input: UpdateCentralUserInput;
  storeId: Scalars['String']['input'];
};

export type CentralUserNode = {
  __typename: 'CentralUserNode';
  email?: Maybe<Scalars['String']['output']>;
  firstName?: Maybe<Scalars['String']['output']>;
  id: Scalars['String']['output'];
  /** An inactive user can't log in. */
  isActive: Scalars['Boolean']['output'];
  /**
   * The server needs this user, so they can't be changed, deleted or lose stores or
   * permissions here. They can be given more, and their password can be set.
   */
  isProtected: Scalars['Boolean']['output'];
  jobTitle?: Maybe<Scalars['String']['output']>;
  language: LanguageTypeNode;
  lastName?: Maybe<Scalars['String']['output']>;
  phoneNumber?: Maybe<Scalars['String']['output']>;
  /** The stores the user can log in to, by store code. */
  stores: Array<CentralUserStoreNode>;
  username: Scalars['String']['output'];
};

export type CentralUserPasswordRequired = SaveCentralUserErrorInterface & {
  __typename: 'CentralUserPasswordRequired';
  description: Scalars['String']['output'];
};

export type CentralUserProtected = CentralUserStoreAccessErrorInterface &
  SaveCentralUserErrorInterface &
  SetCentralUserStorePermissionsErrorInterface & {
    __typename: 'CentralUserProtected';
    description: Scalars['String']['output'];
  };

export type CentralUserQueries = {
  __typename: 'CentralUserQueries';
  /** Every permission `setUserStorePermissions` can give. */
  permissionTypes: Array<UserPermission>;
  /** `null` for a user never saved, or deleted. */
  user?: Maybe<CentralUserNode>;
  /**
   * Users, inactive ones too: not deleted users, nor the users the server records its own
   * work as. By username unless `sort` says otherwise.
   */
  users: CentralUserConnector;
};

export type CentralUserQueriesPermissionTypesArgs = {
  storeId: Scalars['String']['input'];
};

export type CentralUserQueriesUserArgs = {
  id: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type CentralUserQueriesUsersArgs = {
  filter?: InputMaybe<CentralUserFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<CentralUserSortInput>;
  storeId: Scalars['String']['input'];
};

export enum CentralUserSortFieldInput {
  /** Last name, then first name, then username. */
  Name = 'name',
  Username = 'username',
}

export type CentralUserSortInput = {
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  key: CentralUserSortFieldInput;
};

export type CentralUserStoreAccessError = {
  __typename: 'CentralUserStoreAccessError';
  error: CentralUserStoreAccessErrorInterface;
};

export type CentralUserStoreAccessErrorInterface = {
  description: Scalars['String']['output'];
};

export type CentralUserStoreAccessResponse =
  | CentralUserNode
  | CentralUserStoreAccessError;

export type CentralUserStoreInput = {
  storeId: Scalars['String']['input'];
  userId: Scalars['String']['input'];
};

export type CentralUserStoreNode = {
  __typename: 'CentralUserStoreNode';
  code: Scalars['String']['output'];
  isDefault: Scalars['Boolean']['output'];
  name: Scalars['String']['output'];
  /**
   * The user's permissions in the store, but store access, which having the store is, and
   * those in a program.
   */
  permissions: Array<UserPermission>;
  storeId: Scalars['String']['output'];
};

export type CentralUsernamePadded = SaveCentralUserErrorInterface & {
  __typename: 'CentralUsernamePadded';
  description: Scalars['String']['output'];
};

export type CentralUsernameRequired = SaveCentralUserErrorInterface & {
  __typename: 'CentralUsernameRequired';
  description: Scalars['String']['output'];
};

export type CentralVvmStatusCodeRequired =
  InsertCentralVvmStatusErrorInterface &
    UpdateCentralVvmStatusErrorInterface & {
      __typename: 'CentralVVMStatusCodeRequired';
      description: Scalars['String']['output'];
    };

export type CentralVvmStatusConnector = {
  __typename: 'CentralVVMStatusConnector';
  nodes: Array<CentralVvmStatusNode>;
  totalCount: Scalars['Int']['output'];
};

export type CentralVvmStatusDescriptionRequired =
  InsertCentralVvmStatusErrorInterface &
    UpdateCentralVvmStatusErrorInterface & {
      __typename: 'CentralVVMStatusDescriptionRequired';
      description: Scalars['String']['output'];
    };

export type CentralVvmStatusMutations = {
  __typename: 'CentralVVMStatusMutations';
  insertVvmStatus: InsertCentralVvmStatusResponse;
  updateVvmStatus: UpdateCentralVvmStatusResponse;
};

export type CentralVvmStatusMutationsInsertVvmStatusArgs = {
  input: InsertCentralVvmStatusInput;
  storeId: Scalars['String']['input'];
};

export type CentralVvmStatusMutationsUpdateVvmStatusArgs = {
  input: UpdateCentralVvmStatusInput;
  storeId: Scalars['String']['input'];
};

export type CentralVvmStatusNode = {
  __typename: 'CentralVVMStatusNode';
  code: Scalars['String']['output'];
  description: Scalars['String']['output'];
  id: Scalars['String']['output'];
  isActive: Scalars['Boolean']['output'];
  /** The order stock is picked in, lowest first (legacy mSupply's `level`). */
  priority: Scalars['Int']['output'];
  /** The reason recorded when stock reaches this status. */
  reasonId?: Maybe<Scalars['String']['output']>;
  /** Stock with this status can't be used. */
  unusable: Scalars['Boolean']['output'];
};

export type CentralVvmStatusQueries = {
  __typename: 'CentralVVMStatusQueries';
  /** Every VVM status, inactive ones too. */
  vvmStatuses: CentralVvmStatusConnector;
};

export type CentralVvmStatusQueriesVvmStatusesArgs = {
  storeId: Scalars['String']['input'];
};

export type CentralVvmStatusReasonNotFound =
  InsertCentralVvmStatusErrorInterface &
    UpdateCentralVvmStatusErrorInterface & {
      __typename: 'CentralVVMStatusReasonNotFound';
      description: Scalars['String']['output'];
    };

export type CentralWarningConnector = {
  __typename: 'CentralWarningConnector';
  nodes: Array<CentralWarningNode>;
  totalCount: Scalars['Int']['output'];
};

export type CentralWarningDoesNotExist =
  CentralItemWarningJoinErrorInterface & {
    __typename: 'CentralWarningDoesNotExist';
    description: Scalars['String']['output'];
  };

/** Shared by `insertWarning` and `updateWarning`. */
export type CentralWarningError = {
  __typename: 'CentralWarningError';
  error: CentralWarningErrorInterface;
};

export type CentralWarningErrorInterface = {
  description: Scalars['String']['output'];
};

export type CentralWarningNode = {
  __typename: 'CentralWarningNode';
  code: Scalars['String']['output'];
  id: Scalars['String']['output'];
  warningText: Scalars['String']['output'];
};

export type CentralWarningResponse = CentralWarningError | CentralWarningNode;

export type CentralWarningTextRequired = CentralWarningErrorInterface & {
  __typename: 'CentralWarningTextRequired';
  description: Scalars['String']['output'];
};

export type CheckTenderOnHshError = {
  __typename: 'CheckTenderOnHshError';
  error: CheckTenderOnHshErrorInterface;
};

export type CheckTenderOnHshErrorInterface = {
  description: Scalars['String']['output'];
};

export type CheckTenderOnHshInput = {
  id: Scalars['String']['input'];
};

export type CheckTenderOnHshResponse =
  | CheckTenderOnHshError
  | TenderHshCheckNode;

export type ClearSiteHardwareIdNode = {
  __typename: 'ClearSiteHardwareIdNode';
  id: Scalars['Int']['output'];
};

export type ClearSiteTokenNode = {
  __typename: 'ClearSiteTokenNode';
  id: Scalars['Int']['output'];
};

export type ClinicianConnector = {
  __typename: 'ClinicianConnector';
  nodes: Array<ClinicianNode>;
  totalCount: Scalars['Int']['output'];
};

export type ClinicianFilterInput = {
  address1?: InputMaybe<StringFilterInput>;
  address2?: InputMaybe<StringFilterInput>;
  code?: InputMaybe<StringFilterInput>;
  email?: InputMaybe<StringFilterInput>;
  firstName?: InputMaybe<StringFilterInput>;
  id?: InputMaybe<EqualFilterStringInput>;
  initials?: InputMaybe<StringFilterInput>;
  isActive?: InputMaybe<Scalars['Boolean']['input']>;
  lastName?: InputMaybe<StringFilterInput>;
  mobile?: InputMaybe<StringFilterInput>;
  phone?: InputMaybe<StringFilterInput>;
};

export type ClinicianNode = {
  __typename: 'ClinicianNode';
  address1?: Maybe<Scalars['String']['output']>;
  address2?: Maybe<Scalars['String']['output']>;
  code: Scalars['String']['output'];
  email?: Maybe<Scalars['String']['output']>;
  firstName?: Maybe<Scalars['String']['output']>;
  gender?: Maybe<GenderTypeNode>;
  id: Scalars['String']['output'];
  initials: Scalars['String']['output'];
  lastName: Scalars['String']['output'];
  mobile?: Maybe<Scalars['String']['output']>;
  phone?: Maybe<Scalars['String']['output']>;
};

export enum ClinicianSortFieldInput {
  Address1 = 'address1',
  Address2 = 'address2',
  Code = 'code',
  Email = 'email',
  FirstName = 'firstName',
  Initials = 'initials',
  LastName = 'lastName',
  Mobile = 'mobile',
  Phone = 'phone',
}

export type ClinicianSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: ClinicianSortFieldInput;
};

export type CliniciansResponse = ClinicianConnector;

export type CodeRequired = UpsertSiteErrorInterface & {
  __typename: 'CodeRequired';
  description: Scalars['String']['output'];
};

export type CommonMedicineInput = {
  /**
   * Up to three amounts, in the item's own unit; empty for a card that asks
   * for the amount
   */
  amounts: Array<Scalars['Float']['input']>;
  itemId: Scalars['String']['input'];
};

export type CommonMedicineNode = {
  __typename: 'CommonMedicineNode';
  /**
   * The one-press amounts, in the item's own unit. Empty when the card asks
   * for the amount instead.
   */
  amounts: Array<Scalars['Float']['output']>;
  itemId: Scalars['String']['output'];
};

export type ConfigureNamePropertiesResponse = Success;

export type ConfigureNamePropertyInput = {
  allowedValues?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['String']['input'];
  key: Scalars['String']['input'];
  name: Scalars['String']['input'];
  propertyId: Scalars['String']['input'];
  remoteEditable: Scalars['Boolean']['input'];
  valueType: PropertyNodeValueType;
};

export type ConfirmTenderError = {
  __typename: 'ConfirmTenderError';
  error: ConfirmTenderErrorInterface;
};

export type ConfirmTenderErrorInterface = {
  description: Scalars['String']['output'];
};

export type ConfirmTenderInput = {
  id: Scalars['String']['input'];
};

export type ConfirmTenderNotInPlanning = ConfirmTenderErrorInterface & {
  __typename: 'ConfirmTenderNotInPlanning';
  description: Scalars['String']['output'];
};

export type ConfirmTenderResponse = ConfirmTenderError | TenderNode;

export type ConnectionError = CentralPatientSearchErrorInterface &
  LinkPatientPatientToStoreErrorInterface & {
    __typename: 'ConnectionError';
    description: Scalars['String']['output'];
  };

export type ConsumptionEstimateLineErrorNode = {
  __typename: 'ConsumptionEstimateLineErrorNode';
  /** Index into the input lines */
  line: Scalars['Int']['output'];
  /** For `REPEATED_MONTH`: the earlier line with the same item and month */
  otherLine?: Maybe<Scalars['Int']['output']>;
  problem: ConsumptionEstimateLineProblem;
};

export type ConsumptionEstimateLineInput = {
  itemIdOrCode: Scalars['String']['input'];
  /** Any day in the month: the estimate is for the whole calendar month */
  month: Scalars['NaiveDate']['input'];
  /** In units */
  quantity: Scalars['Float']['input'];
};

export enum ConsumptionEstimateLineProblem {
  InvalidQuantity = 'INVALID_QUANTITY',
  ItemNotFound = 'ITEM_NOT_FOUND',
  /** This month or later: only finished months can have an estimate */
  MonthNotFinished = 'MONTH_NOT_FINISHED',
  /** The same item and month as an earlier line */
  RepeatedMonth = 'REPEATED_MONTH',
}

/** Nothing is saved when any line has a problem */
export type ConsumptionEstimateLinesError = {
  __typename: 'ConsumptionEstimateLinesError';
  errors: Array<ConsumptionEstimateLineErrorNode>;
  /**
   * As on a successful response: the cleared items whose estimates would be
   * removed once the lines are fixed
   */
  removedItems: Array<Scalars['Int']['output']>;
};

export type ConsumptionEstimateNode = {
  __typename: 'ConsumptionEstimateNode';
  item: ItemNode;
  itemId: Scalars['String']['output'];
  /** The first day of the month the estimate is for */
  month: Scalars['NaiveDate']['output'];
  /** In units */
  quantity: Scalars['Float']['output'];
};

export type ConsumptionEstimateTemplateItemNode = {
  __typename: 'ConsumptionEstimateTemplateItemNode';
  code: Scalars['String']['output'];
  name: Scalars['String']['output'];
};

export type ConsumptionEstimatesNode = {
  __typename: 'ConsumptionEstimatesNode';
  /** The store's AMC look-back period: how many months of estimates count */
  amcLookBackMonths: Scalars['Float']['output'];
  estimates: Array<ConsumptionEstimateNode>;
  /**
   * The store is on another site that has been set up and syncs over v5/v6,
   * which estimates (synced over v7 only) don't reach
   */
  siteSyncsOverV5V6: Scalars['Boolean']['output'];
  /**
   * The active stock items visible in the store, by name: the rows of a blank
   * upload template. Only resolved when asked for, as there can be thousands.
   */
  templateItems: Array<ConsumptionEstimateTemplateItemNode>;
};

export type ConsumptionHistoryConnector = {
  __typename: 'ConsumptionHistoryConnector';
  nodes: Array<ConsumptionHistoryNode>;
  totalCount: Scalars['Int']['output'];
};

export type ConsumptionHistoryNode = {
  __typename: 'ConsumptionHistoryNode';
  averageMonthlyConsumption: Scalars['Int']['output'];
  consumption: Scalars['Int']['output'];
  date: Scalars['NaiveDate']['output'];
  isCurrent: Scalars['Boolean']['output'];
  isHistoric: Scalars['Boolean']['output'];
};

export type ConsumptionOptionsInput = {
  /** Defaults to store preference amc_lookback_months */
  amcLookbackMonths?: InputMaybe<Scalars['Float']['input']>;
  /** Defaults to 12 */
  numberOfDataPoints?: InputMaybe<Scalars['Int']['input']>;
};

export type ContactConnector = {
  __typename: 'ContactConnector';
  nodes: Array<ContactNode>;
};

export enum ContactFormNodeType {
  Feedback = 'FEEDBACK',
  Support = 'SUPPORT',
}

export type ContactNode = {
  __typename: 'ContactNode';
  address1?: Maybe<Scalars['String']['output']>;
  address2?: Maybe<Scalars['String']['output']>;
  category1?: Maybe<Scalars['String']['output']>;
  category2?: Maybe<Scalars['String']['output']>;
  category3?: Maybe<Scalars['String']['output']>;
  comment?: Maybe<Scalars['String']['output']>;
  country?: Maybe<Scalars['String']['output']>;
  email?: Maybe<Scalars['String']['output']>;
  firstName: Scalars['String']['output'];
  id: Scalars['String']['output'];
  lastName: Scalars['String']['output'];
  phone?: Maybe<Scalars['String']['output']>;
  position?: Maybe<Scalars['String']['output']>;
};

export type ContactTraceConnector = {
  __typename: 'ContactTraceConnector';
  nodes: Array<ContactTraceNode>;
  totalCount: Scalars['Int']['output'];
};

export type ContactTraceFilterInput = {
  contactPatientId?: InputMaybe<EqualFilterStringInput>;
  contactTraceId?: InputMaybe<StringFilterInput>;
  dateOfBirth?: InputMaybe<DateFilterInput>;
  datetime?: InputMaybe<DatetimeFilterInput>;
  documentName?: InputMaybe<StringFilterInput>;
  firstName?: InputMaybe<StringFilterInput>;
  gender?: InputMaybe<EqualFilterGenderType>;
  id?: InputMaybe<EqualFilterStringInput>;
  lastName?: InputMaybe<StringFilterInput>;
  patientId?: InputMaybe<EqualFilterStringInput>;
  programId?: InputMaybe<EqualFilterStringInput>;
  type?: InputMaybe<StringFilterInput>;
};

export type ContactTraceNode = {
  __typename: 'ContactTraceNode';
  age?: Maybe<Scalars['Int']['output']>;
  contactPatient?: Maybe<PatientNode>;
  contactPatientId?: Maybe<Scalars['String']['output']>;
  contactTraceId?: Maybe<Scalars['String']['output']>;
  dateOfBirth?: Maybe<Scalars['NaiveDate']['output']>;
  datetime: Scalars['DateTime']['output'];
  /** The encounter document */
  document: DocumentNode;
  documentId: Scalars['String']['output'];
  firstName?: Maybe<Scalars['String']['output']>;
  gender?: Maybe<GenderTypeNode>;
  id: Scalars['String']['output'];
  lastName?: Maybe<Scalars['String']['output']>;
  patient: PatientNode;
  patientId: Scalars['String']['output'];
  program: ProgramNode;
  /** Returns the matching program enrolment for the root patient of this contact trace */
  programEnrolment?: Maybe<ProgramEnrolmentNode>;
  programId: Scalars['String']['output'];
  /** Relationship between the patient and the contact, e.g. mother, next of kin, etc. */
  relationship?: Maybe<Scalars['String']['output']>;
  storeId?: Maybe<Scalars['String']['output']>;
};

export type ContactTraceResponse = ContactTraceConnector;

export enum ContactTraceSortFieldInput {
  ContactTraceId = 'contactTraceId',
  DateOfBirth = 'dateOfBirth',
  Datetime = 'datetime',
  FirstName = 'firstName',
  Gender = 'gender',
  LastName = 'lastName',
  PatientId = 'patientId',
  ProgramId = 'programId',
}

export type ContactTraceSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: ContactTraceSortFieldInput;
};

export type ContactsResponse = ContactConnector;

export type ContractEndDateNeedsContractEndDateTerm =
  UpdateTenderErrorInterface & {
    __typename: 'ContractEndDateNeedsContractEndDateTerm';
    description: Scalars['String']['output'];
  };

export type ContractPeriodNeedsContractPeriodTerm =
  UpdateTenderErrorInterface & {
    __typename: 'ContractPeriodNeedsContractPeriodTerm';
    description: Scalars['String']['output'];
  };

export type CreateInventoryAdjustmentError = {
  __typename: 'CreateInventoryAdjustmentError';
  error: InsertInventoryAdjustmentErrorInterface;
};

export type CreateInventoryAdjustmentInput = {
  adjustment: Scalars['Float']['input'];
  adjustmentType: AdjustmentTypeInput;
  backdatedDatetime?: InputMaybe<Scalars['DateTime']['input']>;
  /** @deprecated Since 2.8.0. Use reason_option_id */
  inventoryAdjustmentReasonId?: InputMaybe<Scalars['String']['input']>;
  reasonOptionId?: InputMaybe<Scalars['String']['input']>;
  stockLineId: Scalars['String']['input'];
};

export type CreateInventoryAdjustmentResponse =
  | CreateInventoryAdjustmentError
  | InvoiceNode;

export type CreateRequisitionShipmentError = {
  __typename: 'CreateRequisitionShipmentError';
  error: CreateRequisitionShipmentErrorInterface;
};

export type CreateRequisitionShipmentErrorInterface = {
  description: Scalars['String']['output'];
};

export type CreateRequisitionShipmentInput = {
  responseRequisitionId: Scalars['String']['input'];
};

export type CreateRequisitionShipmentResponse =
  | CreateRequisitionShipmentError
  | InvoiceNode;

export type CurrenciesResponse = CurrencyConnector;

export type CurrencyConnector = {
  __typename: 'CurrencyConnector';
  nodes: Array<CurrencyNode>;
  totalCount: Scalars['Int']['output'];
};

export type CurrencyFilterInput = {
  id?: InputMaybe<EqualFilterStringInput>;
  isActive?: InputMaybe<Scalars['Boolean']['input']>;
  isHomeCurrency?: InputMaybe<Scalars['Boolean']['input']>;
};

export type CurrencyNode = {
  __typename: 'CurrencyNode';
  code: Scalars['String']['output'];
  dateUpdated?: Maybe<Scalars['NaiveDate']['output']>;
  id: Scalars['String']['output'];
  isHomeCurrency: Scalars['Boolean']['output'];
  rate: Scalars['Float']['output'];
};

export enum CurrencySortFieldInput {
  CurrencyCode = 'currencyCode',
  Id = 'id',
  IsHomeCurrency = 'isHomeCurrency',
}

export type CurrencySortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: CurrencySortFieldInput;
};

export type CustomFieldConfigQueries = {
  __typename: 'CustomFieldConfigQueries';
  /**
   * Admin/config read of a scope's custom fields, **including `HIDDEN`**
   * ones — unlike the display `customFields` query, which filters hidden
   * fields out. Drives the "Configure property visibility" admin page.
   * Central-server only.
   */
  customFieldScopeConfig: CustomFieldsResponse;
};

export type CustomFieldConfigQueriesCustomFieldScopeConfigArgs = {
  scope: Scalars['String']['input'];
};

export type CustomFieldConnector = {
  __typename: 'CustomFieldConnector';
  nodes: Array<CustomFieldNode>;
  totalCount: Scalars['Int']['output'];
};

export type CustomFieldFilterInput = {
  id?: InputMaybe<EqualFilterStringInput>;
  key?: InputMaybe<EqualFilterStringInput>;
  /**
   * Restricts to custom_fields shown on this scope
   * (`custom_field_scope.display_mode != HIDDEN`). Use e.g.
   * `{ equalTo: "customer" }` or `{ equalTo: "supplier" }` to fetch the
   * definitions that drive the matching name list views / modal. When a
   * single `equalTo` scope is given, each returned node carries its
   * `displayMode` for that scope.
   */
  scope?: InputMaybe<EqualFilterStringInput>;
};

export type CustomFieldMutations = {
  __typename: 'CustomFieldMutations';
  /**
   * Update the display mode (HIDDEN / VISIBLE / PROMINENT) of custom fields
   * on a single scope. Only updates existing scope mappings (every
   * field/scope pair is seeded from sync). Central-server only.
   */
  updateScopes: CustomFieldsResponse;
};

export type CustomFieldMutationsUpdateScopesArgs = {
  input: UpdateCustomFieldScopesInput;
};

export type CustomFieldNode = {
  __typename: 'CustomFieldNode';
  /**
   * How prominently this custom_field is shown on the queried scope
   * (`null` when the query wasn't scoped to a single `scope`). Clients
   * promote `PROMINENT` custom_fields to the record's primary surface, e.g. the
   * invoice detail-view toolbar.
   */
  displayMode?: Maybe<CustomFieldNodeDisplayMode>;
  id: Scalars['String']['output'];
  key: Scalars['String']['output'];
  kind: CustomFieldNodeKind;
  name: Scalars['String']['output'];
  /**
   * Options for OPTION- and MULTI_OPTION-type custom_fields. Empty list for
   * any other value type. Resolved via dataloader so a list of N
   * custom_fields triggers a single batched lookup.
   */
  options: Array<CustomFieldOptionNode>;
  valueType: CustomFieldNodeValueType;
};

export enum CustomFieldNodeDisplayMode {
  /** Not shown on this scope. */
  Hidden = 'HIDDEN',
  /**
   * A mode configured on a newer central that this site doesn't yet recognise
   * (the repository enum's `Other(String)` catch-all). Mapped manually rather
   * than via `#[graphql(remote)]` because the GraphQL enum can't carry the
   * captured string payload. Treated as non-hidden (shown) on read.
   */
  Other = 'OTHER',
  /**
   * Visible, and additionally promoted to the scope's primary surface (e.g.
   * the invoice detail-view toolbar).
   */
  Prominent = 'PROMINENT',
  /** Shown wherever the scope lists its custom_fields (e.g. the CustomFields tab). */
  Visible = 'VISIBLE',
}

export enum CustomFieldNodeKind {
  /**
   * Authored by open-mSupply in code and shipped as a deployment default.
   * Provenance only — nothing on the surface branches on it; the deployment
   * configures its display mode like any other definition.
   */
  Builtin = 'BUILTIN',
  /** Synced from legacy mSupply. */
  Legacy = 'LEGACY',
  /** Configured natively in open-mSupply. */
  Standard = 'STANDARD',
}

export enum CustomFieldNodeValueType {
  Boolean = 'BOOLEAN',
  Date = 'DATE',
  Integer = 'INTEGER',
  /** Several options at once — the record's value is an ARRAY of option ids. */
  MultiOption = 'MULTI_OPTION',
  Option = 'OPTION',
  Real = 'REAL',
  Text = 'TEXT',
}

export type CustomFieldOptionNode = {
  __typename: 'CustomFieldOptionNode';
  customFieldId: Scalars['String']['output'];
  /**
   * Set when the option has been deleted. A deleted option is still returned
   * so a record that already holds it renders its **name** rather than a raw
   * id — clients resolve values against the whole list and must filter on
   * this field when building a picker, so a deleted option can be read but
   * not newly selected.
   */
  deletedDatetime?: Maybe<Scalars['DateTime']['output']>;
  id: Scalars['String']['output'];
  key: Scalars['String']['output'];
  name: Scalars['String']['output'];
  parentOptionId?: Maybe<Scalars['String']['output']>;
};

export type CustomFieldsResponse = CustomFieldConnector;

export type CustomerIndicatorInformationNode = {
  __typename: 'CustomerIndicatorInformationNode';
  customer: NameNode;
  /** Datetime should be null if no columns found */
  datetime?: Maybe<Scalars['DateTime']['output']>;
  id: Scalars['String']['output'];
  indicatorInformation: Array<RequisitionIndicatorInformationNode>;
};

export type CustomerIndicatorInformationNodeCustomerArgs = {
  storeId: Scalars['String']['input'];
};

export type CustomerIsInactive = DuplicateOutboundShipmentErrorInterface & {
  __typename: 'CustomerIsInactive';
  description: Scalars['String']['output'];
};

export type CustomerProgramRequisitionSettingNode = {
  __typename: 'CustomerProgramRequisitionSettingNode';
  customerNameId: Scalars['String']['output'];
  programSettings: Array<ProgramSettingNode>;
};

export type CustomerReturnInput = {
  customerId: Scalars['String']['input'];
  customerReturnLines: Array<CustomerReturnLineInput>;
  id: Scalars['String']['input'];
  outboundShipmentId?: InputMaybe<Scalars['String']['input']>;
  theirReference?: InputMaybe<Scalars['String']['input']>;
};

export type CustomerReturnLineInput = {
  batch?: InputMaybe<Scalars['String']['input']>;
  expiryDate?: InputMaybe<Scalars['NaiveDate']['input']>;
  id: Scalars['String']['input'];
  itemId: Scalars['String']['input'];
  itemVariantId?: InputMaybe<Scalars['String']['input']>;
  note?: InputMaybe<Scalars['String']['input']>;
  numberOfPacksReturned: Scalars['Float']['input'];
  packSize: Scalars['Float']['input'];
  reasonId?: InputMaybe<Scalars['String']['input']>;
  volumePerPack?: InputMaybe<Scalars['Float']['input']>;
  vvmStatusId?: InputMaybe<Scalars['String']['input']>;
};

export type CustomerReturnLineNode = {
  __typename: 'CustomerReturnLineNode';
  batch?: Maybe<Scalars['String']['output']>;
  expiryDate?: Maybe<Scalars['NaiveDate']['output']>;
  id: Scalars['String']['output'];
  item: ItemNode;
  itemCode: Scalars['String']['output'];
  itemName: Scalars['String']['output'];
  itemVariant?: Maybe<ItemVariantNode>;
  itemVariantId?: Maybe<Scalars['String']['output']>;
  note?: Maybe<Scalars['String']['output']>;
  numberOfPacksIssued?: Maybe<Scalars['Float']['output']>;
  numberOfPacksReturned: Scalars['Float']['output'];
  packSize: Scalars['Float']['output'];
  reasonId?: Maybe<Scalars['String']['output']>;
  reasonOption?: Maybe<ReasonOptionNode>;
  stockLineId?: Maybe<Scalars['String']['output']>;
  volumePerPack: Scalars['Float']['output'];
};

export type DatabaseError = DeleteAssetCatalogueItemErrorInterface &
  DeleteAssetErrorInterface &
  DeleteAssetLogReasonErrorInterface &
  DeleteCampaignErrorInterface &
  DeleteHelpDocumentErrorInterface &
  DeleteLocationErrorInterface &
  DeleteTenderErrorInterface &
  DeleteTenderLineErrorInterface &
  DeleteTenderSupplierErrorInterface &
  DuplicateTenderErrorInterface &
  InsertAssetCatalogueItemErrorInterface &
  InsertAssetErrorInterface &
  InsertAssetLogErrorInterface &
  InsertAssetLogReasonErrorInterface &
  InsertDemographicIndicatorErrorInterface &
  InsertDemographicProjectionErrorInterface &
  InsertHelpDocumentErrorInterface &
  InsertLocationErrorInterface &
  NodeErrorInterface &
  RefreshTokenErrorInterface &
  ScannedDataParseErrorInterface &
  UpdateAssetErrorInterface &
  UpdateDemographicIndicatorErrorInterface &
  UpdateDemographicProjectionErrorInterface &
  UpdateLocationErrorInterface &
  UpdateSensorErrorInterface &
  UpsertAncillaryItemErrorInterface &
  UpsertBundledItemErrorInterface &
  UpsertCampaignErrorInterface &
  UpsertItemVariantErrorInterface & {
    __typename: 'DatabaseError';
    description: Scalars['String']['output'];
    fullError: Scalars['String']['output'];
  };

export type DatabaseSettingsNode = {
  __typename: 'DatabaseSettingsNode';
  databaseType: DatabaseType;
};

export enum DatabaseType {
  Postgres = 'POSTGRES',
  SqLite = 'SQ_LITE',
}

export type DateFilterInput = {
  afterOrEqualTo?: InputMaybe<Scalars['NaiveDate']['input']>;
  beforeOrEqualTo?: InputMaybe<Scalars['NaiveDate']['input']>;
  equalTo?: InputMaybe<Scalars['NaiveDate']['input']>;
};

export type DateRespondedBeforeDateSent = UpdateTenderSupplierErrorInterface & {
  __typename: 'DateRespondedBeforeDateSent';
  description: Scalars['String']['output'];
};

export type DateRespondedInFuture = UpdateTenderSupplierErrorInterface & {
  __typename: 'DateRespondedInFuture';
  description: Scalars['String']['output'];
};

export type DateSentInFuture = UpdateTenderSupplierErrorInterface & {
  __typename: 'DateSentInFuture';
  description: Scalars['String']['output'];
};

export type DatetimeFilterInput = {
  afterOrEqualTo?: InputMaybe<Scalars['DateTime']['input']>;
  beforeOrEqualTo?: InputMaybe<Scalars['DateTime']['input']>;
  equalTo?: InputMaybe<Scalars['DateTime']['input']>;
};

export type DeleteAncillaryItemInput = {
  id: Scalars['String']['input'];
};

export type DeleteAncillaryItemResponse = DeleteResponse;

export type DeleteAssetCatalogueItemError = {
  __typename: 'DeleteAssetCatalogueItemError';
  error: DeleteAssetCatalogueItemErrorInterface;
};

export type DeleteAssetCatalogueItemErrorInterface = {
  description: Scalars['String']['output'];
};

export type DeleteAssetCatalogueItemResponse =
  | DeleteAssetCatalogueItemError
  | DeleteResponse;

export type DeleteAssetError = {
  __typename: 'DeleteAssetError';
  error: DeleteAssetErrorInterface;
};

export type DeleteAssetErrorInterface = {
  description: Scalars['String']['output'];
};

export type DeleteAssetLogReasonError = {
  __typename: 'DeleteAssetLogReasonError';
  error: DeleteAssetLogReasonErrorInterface;
};

export type DeleteAssetLogReasonErrorInterface = {
  description: Scalars['String']['output'];
};

export type DeleteAssetLogReasonResponse =
  | DeleteAssetLogReasonError
  | DeleteResponse;

export type DeleteAssetResponse = DeleteAssetError | DeleteResponse;

export type DeleteBundledItemInput = {
  id: Scalars['String']['input'];
};

export type DeleteBundledItemResponse = DeleteResponse;

export type DeleteCampaignError = {
  __typename: 'DeleteCampaignError';
  error: DeleteCampaignErrorInterface;
};

export type DeleteCampaignErrorInterface = {
  description: Scalars['String']['output'];
};

export type DeleteCampaignInput = {
  id: Scalars['String']['input'];
};

export type DeleteCampaignResponse =
  | DeleteCampaignError
  | DeleteCampaignSuccess;

export type DeleteCampaignSuccess = {
  __typename: 'DeleteCampaignSuccess';
  id: Scalars['String']['output'];
};

export type DeleteCampaignsNode = {
  __typename: 'DeleteCampaignsNode';
  ids: Array<Scalars['String']['output']>;
};

export type DeleteCampaignsResponse = DeleteCampaignsNode;

export type DeleteCentralAbbreviationError = {
  __typename: 'DeleteCentralAbbreviationError';
  error: DeleteCentralAbbreviationErrorInterface;
};

export type DeleteCentralAbbreviationErrorInterface = {
  description: Scalars['String']['output'];
};

export type DeleteCentralAbbreviationResponse =
  | DeleteCentralAbbreviationError
  | DeleteResponse;

export type DeleteCentralDiagnosisError = {
  __typename: 'DeleteCentralDiagnosisError';
  error: DeleteCentralDiagnosisErrorInterface;
};

export type DeleteCentralDiagnosisErrorInterface = {
  description: Scalars['String']['output'];
};

export type DeleteCentralDiagnosisResponse =
  | DeleteCentralDiagnosisError
  | DeleteResponse;

export type DeleteCentralItemDirectionResponse =
  | CentralItemDirectionError
  | DeleteResponse;

export type DeleteCentralItemStoreJoinResponse =
  | CentralItemStoreJoinError
  | DeleteResponse;

export type DeleteCentralLocationTypeError = {
  __typename: 'DeleteCentralLocationTypeError';
  error: DeleteCentralLocationTypeErrorInterface;
};

export type DeleteCentralLocationTypeErrorInterface = {
  description: Scalars['String']['output'];
};

export type DeleteCentralLocationTypeResponse =
  | DeleteCentralLocationTypeError
  | DeleteResponse;

export type DeleteCentralMasterListLineError = {
  __typename: 'DeleteCentralMasterListLineError';
  error: DeleteCentralMasterListLineErrorInterface;
};

export type DeleteCentralMasterListLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type DeleteCentralMasterListLineInput = {
  id: Scalars['String']['input'];
};

export type DeleteCentralMasterListLineResponse =
  | DeleteCentralMasterListLineError
  | DeleteResponse;

export type DeleteCentralMasterListNameJoinError = {
  __typename: 'DeleteCentralMasterListNameJoinError';
  error: DeleteCentralMasterListNameJoinErrorInterface;
};

export type DeleteCentralMasterListNameJoinErrorInterface = {
  description: Scalars['String']['output'];
};

export type DeleteCentralMasterListNameJoinInput = {
  id: Scalars['String']['input'];
};

export type DeleteCentralMasterListNameJoinResponse =
  | DeleteCentralMasterListNameJoinError
  | DeleteResponse;

export type DeleteCentralNameError = {
  __typename: 'DeleteCentralNameError';
  error: DeleteCentralNameErrorInterface;
};

export type DeleteCentralNameErrorInterface = {
  description: Scalars['String']['output'];
};

export type DeleteCentralNameResponse = DeleteCentralNameError | DeleteResponse;

export type DeleteCentralNameStoreJoinResponse =
  | CentralNameStoreJoinError
  | DeleteResponse;

export type DeleteCentralUserInput = {
  id: Scalars['String']['input'];
};

export type DeleteCentralUserResponse = DeleteResponse | SaveCentralUserError;

export type DeleteCustomerReturnError = {
  __typename: 'DeleteCustomerReturnError';
  error: DeleteCustomerReturnErrorInterface;
};

export type DeleteCustomerReturnErrorInterface = {
  description: Scalars['String']['output'];
};

export type DeleteCustomerReturnResponse =
  | DeleteCustomerReturnError
  | DeleteResponse;

export type DeleteErrorInterface = {
  description: Scalars['String']['output'];
};

export type DeleteHelpDocumentError = {
  __typename: 'DeleteHelpDocumentError';
  error: DeleteHelpDocumentErrorInterface;
};

export type DeleteHelpDocumentErrorInterface = {
  description: Scalars['String']['output'];
};

export type DeleteHelpDocumentInput = {
  id: Scalars['String']['input'];
};

export type DeleteHelpDocumentResponse =
  | DeleteHelpDocumentError
  | DeleteResponse;

export type DeleteInboundShipmentError = {
  __typename: 'DeleteInboundShipmentError';
  error: DeleteInboundShipmentErrorInterface;
};

export type DeleteInboundShipmentErrorInterface = {
  description: Scalars['String']['output'];
};

export type DeleteInboundShipmentInput = {
  id: Scalars['String']['input'];
};

export type DeleteInboundShipmentLineError = {
  __typename: 'DeleteInboundShipmentLineError';
  error: DeleteInboundShipmentLineErrorInterface;
};

export type DeleteInboundShipmentLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type DeleteInboundShipmentLineInput = {
  id: Scalars['String']['input'];
};

export type DeleteInboundShipmentLineResponse =
  | DeleteInboundShipmentLineError
  | DeleteResponse;

export type DeleteInboundShipmentLineResponseWithId = {
  __typename: 'DeleteInboundShipmentLineResponseWithId';
  id: Scalars['String']['output'];
  response: DeleteInboundShipmentLineResponse;
};

export type DeleteInboundShipmentResponse =
  | DeleteInboundShipmentError
  | DeleteResponse;

export type DeleteInboundShipmentResponseWithId = {
  __typename: 'DeleteInboundShipmentResponseWithId';
  id: Scalars['String']['output'];
  response: DeleteInboundShipmentResponse;
};

export type DeleteInboundShipmentServiceLineError = {
  __typename: 'DeleteInboundShipmentServiceLineError';
  error: DeleteInboundShipmentServiceLineErrorInterface;
};

export type DeleteInboundShipmentServiceLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type DeleteInboundShipmentServiceLineInput = {
  id: Scalars['String']['input'];
};

export type DeleteInboundShipmentServiceLineResponse =
  | DeleteInboundShipmentServiceLineError
  | DeleteResponse;

export type DeleteInboundShipmentServiceLineResponseWithId = {
  __typename: 'DeleteInboundShipmentServiceLineResponseWithId';
  id: Scalars['String']['output'];
  response: DeleteInboundShipmentServiceLineResponse;
};

export type DeleteItemVariantInput = {
  id: Scalars['String']['input'];
};

export type DeleteItemVariantResponse = DeleteResponse;

export type DeleteLocationError = {
  __typename: 'DeleteLocationError';
  error: DeleteLocationErrorInterface;
};

export type DeleteLocationErrorInterface = {
  description: Scalars['String']['output'];
};

export type DeleteLocationInput = {
  id: Scalars['String']['input'];
};

export type DeleteLocationResponse = DeleteLocationError | DeleteResponse;

export type DeleteOutboundShipmentError = {
  __typename: 'DeleteOutboundShipmentError';
  error: DeleteErrorInterface;
};

export type DeleteOutboundShipmentLineError = {
  __typename: 'DeleteOutboundShipmentLineError';
  error: DeleteOutboundShipmentLineErrorInterface;
};

export type DeleteOutboundShipmentLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type DeleteOutboundShipmentLineInput = {
  id: Scalars['String']['input'];
};

export type DeleteOutboundShipmentLineResponse =
  | DeleteOutboundShipmentLineError
  | DeleteResponse;

export type DeleteOutboundShipmentLineResponseWithId = {
  __typename: 'DeleteOutboundShipmentLineResponseWithId';
  id: Scalars['String']['output'];
  response: DeleteOutboundShipmentLineResponse;
};

export type DeleteOutboundShipmentResponse =
  | DeleteOutboundShipmentError
  | DeleteResponse;

export type DeleteOutboundShipmentResponseWithId = {
  __typename: 'DeleteOutboundShipmentResponseWithId';
  id: Scalars['String']['output'];
  response: DeleteOutboundShipmentResponse;
};

export type DeleteOutboundShipmentServiceLineError = {
  __typename: 'DeleteOutboundShipmentServiceLineError';
  error: DeleteOutboundShipmentServiceLineErrorInterface;
};

export type DeleteOutboundShipmentServiceLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type DeleteOutboundShipmentServiceLineInput = {
  id: Scalars['String']['input'];
};

export type DeleteOutboundShipmentServiceLineResponse =
  | DeleteOutboundShipmentServiceLineError
  | DeleteResponse;

export type DeleteOutboundShipmentServiceLineResponseWithId = {
  __typename: 'DeleteOutboundShipmentServiceLineResponseWithId';
  id: Scalars['String']['output'];
  response: DeleteOutboundShipmentServiceLineResponse;
};

export type DeleteOutboundShipmentUnallocatedLineError = {
  __typename: 'DeleteOutboundShipmentUnallocatedLineError';
  error: DeleteOutboundShipmentUnallocatedLineErrorInterface;
};

export type DeleteOutboundShipmentUnallocatedLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type DeleteOutboundShipmentUnallocatedLineInput = {
  id: Scalars['String']['input'];
};

export type DeleteOutboundShipmentUnallocatedLineResponse =
  | DeleteOutboundShipmentUnallocatedLineError
  | DeleteResponse;

export type DeleteOutboundShipmentUnallocatedLineResponseWithId = {
  __typename: 'DeleteOutboundShipmentUnallocatedLineResponseWithId';
  id: Scalars['String']['output'];
  response: DeleteOutboundShipmentUnallocatedLineResponse;
};

export type DeletePluginDataResponse = DeleteResponse;

export type DeletePrescriptionError = {
  __typename: 'DeletePrescriptionError';
  error: DeletePrescriptionErrorInterface;
};

export type DeletePrescriptionErrorInterface = {
  description: Scalars['String']['output'];
};

export type DeletePrescriptionLineError = {
  __typename: 'DeletePrescriptionLineError';
  error: DeletePrescriptionLineErrorInterface;
};

export type DeletePrescriptionLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type DeletePrescriptionLineInput = {
  id: Scalars['String']['input'];
};

export type DeletePrescriptionLineResponse =
  | DeletePrescriptionLineError
  | DeleteResponse;

export type DeletePrescriptionLineResponseWithId = {
  __typename: 'DeletePrescriptionLineResponseWithId';
  id: Scalars['String']['output'];
  response: DeletePrescriptionLineResponse;
};

export type DeletePrescriptionRequestLineResponse = DeleteResponse;

export type DeletePrescriptionRequestLineResponseWithId = {
  __typename: 'DeletePrescriptionRequestLineResponseWithId';
  id: Scalars['String']['output'];
  response: DeletePrescriptionRequestLineResponse;
};

export type DeletePrescriptionRequestResponse = DeleteResponse;

export type DeletePrescriptionRequestResponseWithId = {
  __typename: 'DeletePrescriptionRequestResponseWithId';
  id: Scalars['String']['output'];
  response: DeletePrescriptionRequestResponse;
};

export type DeletePrescriptionResponse =
  | DeletePrescriptionError
  | DeleteResponse;

export type DeletePrescriptionResponseWithId = {
  __typename: 'DeletePrescriptionResponseWithId';
  id: Scalars['String']['output'];
  response: DeletePrescriptionResponse;
};

export type DeletePrescriptionServiceLineError = {
  __typename: 'DeletePrescriptionServiceLineError';
  error: DeletePrescriptionServiceLineErrorInterface;
};

export type DeletePrescriptionServiceLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type DeletePrescriptionServiceLineInput = {
  id: Scalars['String']['input'];
};

export type DeletePrescriptionServiceLineResponse =
  | DeletePrescriptionServiceLineError
  | DeleteResponse;

export type DeletePrescriptionServiceLineResponseWithId = {
  __typename: 'DeletePrescriptionServiceLineResponseWithId';
  id: Scalars['String']['output'];
  response: DeletePrescriptionServiceLineResponse;
};

export type DeletePurchaseOrderError = {
  __typename: 'DeletePurchaseOrderError';
  error: DeletePurchaseOrderErrorInterface;
};

export type DeletePurchaseOrderErrorInterface = {
  description: Scalars['String']['output'];
};

export type DeletePurchaseOrderLineError = {
  __typename: 'DeletePurchaseOrderLineError';
  error: DeletePurchaseOrderLineInterface;
};

export type DeletePurchaseOrderLineInterface = {
  description: Scalars['String']['output'];
};

export type DeletePurchaseOrderLineResponse =
  | DeletePurchaseOrderLineError
  | DeleteResponse;

export type DeletePurchaseOrderLineResponseWithId = {
  __typename: 'DeletePurchaseOrderLineResponseWithId';
  id: Scalars['String']['output'];
  response: DeletePurchaseOrderLineResponse;
};

export type DeletePurchaseOrderResponse =
  | DeletePurchaseOrderError
  | DeleteResponse;

export type DeleteRequestRequisitionError = {
  __typename: 'DeleteRequestRequisitionError';
  error: DeleteRequestRequisitionErrorInterface;
};

export type DeleteRequestRequisitionErrorInterface = {
  description: Scalars['String']['output'];
};

export type DeleteRequestRequisitionInput = {
  id: Scalars['String']['input'];
};

export type DeleteRequestRequisitionLineError = {
  __typename: 'DeleteRequestRequisitionLineError';
  error: DeleteRequestRequisitionLineErrorInterface;
};

export type DeleteRequestRequisitionLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type DeleteRequestRequisitionLineInput = {
  id: Scalars['String']['input'];
};

export type DeleteRequestRequisitionLineResponse =
  | DeleteRequestRequisitionLineError
  | DeleteResponse;

export type DeleteRequestRequisitionLineResponseWithId = {
  __typename: 'DeleteRequestRequisitionLineResponseWithId';
  id: Scalars['String']['output'];
  response: DeleteRequestRequisitionLineResponse;
};

export type DeleteRequestRequisitionResponse =
  | DeleteRequestRequisitionError
  | DeleteResponse;

export type DeleteRequestRequisitionResponseWithId = {
  __typename: 'DeleteRequestRequisitionResponseWithId';
  id: Scalars['String']['output'];
  response: DeleteRequestRequisitionResponse;
};

export type DeleteResponse = {
  __typename: 'DeleteResponse';
  id: Scalars['String']['output'];
};

export type DeleteResponseRequisitionError = {
  __typename: 'DeleteResponseRequisitionError';
  error: DeleteResponseRequisitionErrorInterface;
};

export type DeleteResponseRequisitionErrorInterface = {
  description: Scalars['String']['output'];
};

export type DeleteResponseRequisitionInput = {
  id: Scalars['String']['input'];
};

export type DeleteResponseRequisitionLineError = {
  __typename: 'DeleteResponseRequisitionLineError';
  error: DeleteResponseRequisitionLineErrorInterface;
};

export type DeleteResponseRequisitionLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type DeleteResponseRequisitionLineInput = {
  id: Scalars['String']['input'];
};

export type DeleteResponseRequisitionLineResponse =
  | DeleteResponse
  | DeleteResponseRequisitionLineError;

export type DeleteResponseRequisitionLineResponseWithId = {
  __typename: 'DeleteResponseRequisitionLineResponseWithId';
  id: Scalars['String']['output'];
  response: DeleteResponseRequisitionLineResponse;
};

export type DeleteResponseRequisitionResponse =
  | DeleteResponse
  | DeleteResponseRequisitionError;

export type DeleteResponseRequisitionResponseWithId = {
  __typename: 'DeleteResponseRequisitionResponseWithId';
  id: Scalars['String']['output'];
  response: DeleteResponseRequisitionResponse;
};

export type DeleteRnRFormInput = {
  id: Scalars['String']['input'];
};

export type DeleteRnRFormResponse = DeleteResponse;

export type DeleteSiteError = {
  __typename: 'DeleteSiteError';
  error: DeleteSiteErrorInterface;
};

export type DeleteSiteErrorInterface = {
  description: Scalars['String']['output'];
};

export type DeleteSiteNode = {
  __typename: 'DeleteSiteNode';
  id: Scalars['Int']['output'];
};

export type DeleteSiteResponse = DeleteSiteError | DeleteSiteNode;

export type DeleteStockRelocationInput = {
  id: Scalars['String']['input'];
};

export type DeleteStockRelocationLineResponse = DeleteResponse;

export type DeleteStockRelocationLineResponseWithId = {
  __typename: 'DeleteStockRelocationLineResponseWithId';
  id: Scalars['String']['output'];
  response: DeleteStockRelocationLineResponse;
};

export type DeleteStockRelocationResponse = DeleteResponse;

export type DeleteStockRelocationsNode = {
  __typename: 'DeleteStockRelocationsNode';
  ids: Array<Scalars['String']['output']>;
};

export type DeleteStockRelocationsResponse = DeleteStockRelocationsNode;

export type DeleteStocktakeError = {
  __typename: 'DeleteStocktakeError';
  error: DeleteStocktakeErrorInterface;
};

export type DeleteStocktakeErrorInterface = {
  description: Scalars['String']['output'];
};

export type DeleteStocktakeInput = {
  id: Scalars['String']['input'];
};

export type DeleteStocktakeLineError = {
  __typename: 'DeleteStocktakeLineError';
  error: DeleteStocktakeLineErrorInterface;
};

export type DeleteStocktakeLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type DeleteStocktakeLineInput = {
  id: Scalars['String']['input'];
};

export type DeleteStocktakeLineResponse =
  | DeleteResponse
  | DeleteStocktakeLineError;

export type DeleteStocktakeLineResponseWithId = {
  __typename: 'DeleteStocktakeLineResponseWithId';
  id: Scalars['String']['output'];
  response: DeleteStocktakeLineResponse;
};

export type DeleteStocktakeResponse = DeleteResponse | DeleteStocktakeError;

export type DeleteStocktakeResponseWithId = {
  __typename: 'DeleteStocktakeResponseWithId';
  id: Scalars['String']['output'];
  response: DeleteStocktakeResponse;
};

export type DeleteSupplierReturnError = {
  __typename: 'DeleteSupplierReturnError';
  error: DeleteSupplierReturnErrorInterface;
};

export type DeleteSupplierReturnErrorInterface = {
  description: Scalars['String']['output'];
};

export type DeleteSupplierReturnResponse =
  | DeleteResponse
  | DeleteSupplierReturnError;

export type DeleteTenderError = {
  __typename: 'DeleteTenderError';
  error: DeleteTenderErrorInterface;
};

export type DeleteTenderErrorInterface = {
  description: Scalars['String']['output'];
};

export type DeleteTenderLineError = {
  __typename: 'DeleteTenderLineError';
  error: DeleteTenderLineErrorInterface;
};

export type DeleteTenderLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type DeleteTenderLineResponse = DeleteResponse | DeleteTenderLineError;

/** One line's result in a batch */
export type DeleteTenderLineResponseWithId = {
  __typename: 'DeleteTenderLineResponseWithId';
  id: Scalars['String']['output'];
  response: DeleteTenderLineResponse;
};

export type DeleteTenderQuoteError = {
  __typename: 'DeleteTenderQuoteError';
  error: DeleteTenderQuoteErrorInterface;
};

export type DeleteTenderQuoteErrorInterface = {
  description: Scalars['String']['output'];
};

export type DeleteTenderQuoteInput = {
  id: Scalars['String']['input'];
  /** Why the quote is deleted: kept in the log */
  reason: Scalars['String']['input'];
};

export type DeleteTenderQuoteResponse = DeleteResponse | DeleteTenderQuoteError;

export type DeleteTenderResponse = DeleteResponse | DeleteTenderError;

/** One tender's result in a batch, each tender done on its own. */
export type DeleteTenderResponseWithId = {
  __typename: 'DeleteTenderResponseWithId';
  id: Scalars['String']['output'];
  response: DeleteTenderResponse;
};

export type DeleteTenderSupplierError = {
  __typename: 'DeleteTenderSupplierError';
  error: DeleteTenderSupplierErrorInterface;
};

export type DeleteTenderSupplierErrorInterface = {
  description: Scalars['String']['output'];
};

export type DeleteTenderSupplierResponse =
  | DeleteResponse
  | DeleteTenderSupplierError;

/** One invited supplier's result, each removed on its own */
export type DeleteTenderSupplierResponseWithId = {
  __typename: 'DeleteTenderSupplierResponseWithId';
  id: Scalars['String']['output'];
  response: DeleteTenderSupplierResponse;
};

export type DeleteVaccineCourseError = {
  __typename: 'DeleteVaccineCourseError';
  error: DeleteVaccineCourseErrorInterface;
};

export type DeleteVaccineCourseErrorInterface = {
  description: Scalars['String']['output'];
};

export type DeleteVaccineCourseResponse =
  | DeleteResponse
  | DeleteVaccineCourseError;

export type DemographicConnector = {
  __typename: 'DemographicConnector';
  nodes: Array<DemographicNode>;
  totalCount: Scalars['Int']['output'];
};

export type DemographicFilterInput = {
  id?: InputMaybe<EqualFilterStringInput>;
  name?: InputMaybe<StringFilterInput>;
};

export type DemographicIndicatorConnector = {
  __typename: 'DemographicIndicatorConnector';
  nodes: Array<DemographicIndicatorNode>;
  totalCount: Scalars['Int']['output'];
};

export type DemographicIndicatorFilterInput = {
  baseYear?: InputMaybe<EqualFilterNumberInput>;
  id?: InputMaybe<EqualFilterStringInput>;
  name?: InputMaybe<StringFilterInput>;
};

export type DemographicIndicatorNode = {
  __typename: 'DemographicIndicatorNode';
  basePopulation: Scalars['Int']['output'];
  baseYear: Scalars['Int']['output'];
  id: Scalars['String']['output'];
  name: Scalars['String']['output'];
  populationPercentage: Scalars['Float']['output'];
  year1Projection: Scalars['Int']['output'];
  year2Projection: Scalars['Int']['output'];
  year3Projection: Scalars['Int']['output'];
  year4Projection: Scalars['Int']['output'];
  year5Projection: Scalars['Int']['output'];
};

export enum DemographicIndicatorSortFieldInput {
  Id = 'id',
  Name = 'name',
}

export type DemographicIndicatorSortInput = {
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  key: DemographicIndicatorSortFieldInput;
};

export type DemographicIndicatorsResponse = DemographicIndicatorConnector;

export type DemographicMutations = {
  __typename: 'DemographicMutations';
  insertDemographicIndicator: InsertDemographicIndicatorResponse;
  insertDemographicProjection: InsertDemographicProjectionResponse;
  updateDemographicIndicator: UpdateDemographicIndicatorResponse;
  updateDemographicProjection: UpdateDemographicProjectionResponse;
};

export type DemographicMutationsInsertDemographicIndicatorArgs = {
  input: InsertDemographicIndicatorInput;
};

export type DemographicMutationsInsertDemographicProjectionArgs = {
  input: InsertDemographicProjectionInput;
};

export type DemographicMutationsUpdateDemographicIndicatorArgs = {
  input: UpdateDemographicIndicatorInput;
};

export type DemographicMutationsUpdateDemographicProjectionArgs = {
  input: UpdateDemographicProjectionInput;
};

export type DemographicNode = {
  __typename: 'DemographicNode';
  id: Scalars['String']['output'];
  name: Scalars['String']['output'];
  /**
   * Percentage of the store's served population this demographic represents
   * (e.g. 3.5 for under-1s). Used by population-based vaccine forecasting.
   */
  populationPercentage: Scalars['Float']['output'];
};

export type DemographicProjectionConnector = {
  __typename: 'DemographicProjectionConnector';
  nodes: Array<DemographicProjectionNode>;
  totalCount: Scalars['Int']['output'];
};

export type DemographicProjectionFilterInput = {
  baseYear?: InputMaybe<EqualFilterNumberInput>;
  id?: InputMaybe<EqualFilterStringInput>;
};

export type DemographicProjectionNode = {
  __typename: 'DemographicProjectionNode';
  baseYear: Scalars['Int']['output'];
  id: Scalars['String']['output'];
  year1: Scalars['Float']['output'];
  year2: Scalars['Float']['output'];
  year3: Scalars['Float']['output'];
  year4: Scalars['Float']['output'];
  year5: Scalars['Float']['output'];
};

export type DemographicProjectionResponse =
  | DemographicProjectionNode
  | NodeError;

export enum DemographicProjectionSortFieldInput {
  Id = 'id',
}

export type DemographicProjectionSortInput = {
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  key: DemographicProjectionSortFieldInput;
};

export type DemographicProjectionsResponse = DemographicProjectionConnector;

export enum DemographicSortFieldInput {
  Id = 'id',
  Name = 'name',
}

export type DemographicSortInput = {
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  key: DemographicSortFieldInput;
};

export type DemographicsResponse = DemographicConnector;

export type DiagnosisNode = {
  __typename: 'DiagnosisNode';
  code: Scalars['String']['output'];
  description: Scalars['String']['output'];
  id: Scalars['String']['output'];
};

export type DirectContractingIsSentByUser =
  UpdateTenderAdvertisingRouteErrorInterface & {
    __typename: 'DirectContractingIsSentByUser';
    description: Scalars['String']['output'];
  };

/** Which screen dispensing opens on (the `dispensingScreen` preference). */
export enum DispensingScreenNode {
  /** The Simple dispensing screen */
  Simple = 'SIMPLE',
  /** The dispensing list */
  Standard = 'STANDARD',
}

/**
 * One store's edit of the dispensing screen. A null `value` CLEARS the
 * store's own value, returning the store to the global value.
 */
export type DispensingScreenStoreOverrideInput = {
  storeId: Scalars['String']['input'];
  value?: InputMaybe<DispensingScreenNode>;
};

export type DisplaySettingNode = {
  __typename: 'DisplaySettingNode';
  hash: Scalars['String']['output'];
  value: Scalars['String']['output'];
};

export type DisplaySettingsHash = {
  logo: Scalars['String']['input'];
  theme: Scalars['String']['input'];
};

export type DisplaySettingsInput = {
  customLogo?: InputMaybe<Scalars['String']['input']>;
  customTheme?: InputMaybe<Scalars['String']['input']>;
};

export type DisplaySettingsNode = {
  __typename: 'DisplaySettingsNode';
  customLogo?: Maybe<DisplaySettingNode>;
  customTheme?: Maybe<DisplaySettingNode>;
};

export type DocumentConnector = {
  __typename: 'DocumentConnector';
  nodes: Array<DocumentNode>;
  totalCount: Scalars['Int']['output'];
};

export type DocumentFilterInput = {
  contextId?: InputMaybe<EqualFilterStringInput>;
  /**
   * This filter makes it possible to search the raw text json data.
   * Be beware of potential performance issues.
   */
  data?: InputMaybe<StringFilterInput>;
  datetime?: InputMaybe<DatetimeFilterInput>;
  name?: InputMaybe<StringFilterInput>;
  owner?: InputMaybe<EqualFilterStringInput>;
  type?: InputMaybe<EqualFilterStringInput>;
};

export type DocumentHistoryResponse = DocumentConnector;

export type DocumentNode = {
  __typename: 'DocumentNode';
  data: Scalars['JSON']['output'];
  documentRegistry?: Maybe<DocumentRegistryNode>;
  id: Scalars['String']['output'];
  name: Scalars['String']['output'];
  parents: Array<Scalars['String']['output']>;
  schema?: Maybe<JsonschemaNode>;
  timestamp: Scalars['DateTime']['output'];
  type: Scalars['String']['output'];
  user?: Maybe<UserNode>;
  userId: Scalars['String']['output'];
};

export enum DocumentRegistryCategoryNode {
  ContactTrace = 'CONTACT_TRACE',
  Custom = 'CUSTOM',
  Encounter = 'ENCOUNTER',
  Patient = 'PATIENT',
  ProgramEnrolment = 'PROGRAM_ENROLMENT',
}

export type DocumentRegistryConnector = {
  __typename: 'DocumentRegistryConnector';
  nodes: Array<DocumentRegistryNode>;
  totalCount: Scalars['Int']['output'];
};

export type DocumentRegistryFilterInput = {
  category?: InputMaybe<EqualFilterDocumentRegistryCategoryInput>;
  contextId?: InputMaybe<EqualFilterStringInput>;
  documentType?: InputMaybe<EqualFilterStringInput>;
  id?: InputMaybe<EqualFilterStringInput>;
};

export type DocumentRegistryNode = {
  __typename: 'DocumentRegistryNode';
  category: DocumentRegistryCategoryNode;
  contextId: Scalars['String']['output'];
  documentType: Scalars['String']['output'];
  formSchemaId: Scalars['String']['output'];
  id: Scalars['String']['output'];
  jsonSchema: Scalars['JSON']['output'];
  name?: Maybe<Scalars['String']['output']>;
  uiSchema: Scalars['JSON']['output'];
  uiSchemaType: Scalars['String']['output'];
};

export type DocumentRegistryResponse = DocumentRegistryConnector;

export enum DocumentRegistrySortFieldInput {
  DocumentType = 'documentType',
  Type = 'type',
}

export type DocumentRegistrySortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: DocumentRegistrySortFieldInput;
};

export type DocumentResponse = DocumentConnector;

export enum DocumentSortFieldInput {
  Context = 'context',
  Datetime = 'datetime',
  Name = 'name',
  Owner = 'owner',
  Type = 'type',
}

export type DocumentSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: DocumentSortFieldInput;
};

export type DocumentsForSuppliersLocked =
  RemoveTenderDocumentVersionErrorInterface & {
    __typename: 'DocumentsForSuppliersLocked';
    description: Scalars['String']['output'];
  };

export type DownloadTenderInPlanning =
  DownloadTenderQuotesFromHshErrorInterface & {
    __typename: 'DownloadTenderInPlanning';
    description: Scalars['String']['output'];
  };

export type DownloadTenderQuotesFromHshError = {
  __typename: 'DownloadTenderQuotesFromHshError';
  error: DownloadTenderQuotesFromHshErrorInterface;
};

export type DownloadTenderQuotesFromHshErrorInterface = {
  description: Scalars['String']['output'];
};

export type DownloadTenderQuotesFromHshInput = {
  id: Scalars['String']['input'];
};

export type DownloadTenderQuotesFromHshResponse =
  | DownloadTenderQuotesFromHshError
  | TenderHshDownloadNode;

export type DownloadedFromHsh = DeleteTenderQuoteErrorInterface &
  RemoveTenderDocumentVersionErrorInterface & {
    __typename: 'DownloadedFromHsh';
    description: Scalars['String']['output'];
  };

export type DraftStockOutItemData = {
  __typename: 'DraftStockOutItemData';
  draftLines: Array<DraftStockOutLineNode>;
  note?: Maybe<Scalars['String']['output']>;
  placeholderQuantity?: Maybe<Scalars['Float']['output']>;
  prescribedQuantity?: Maybe<Scalars['Float']['output']>;
};

export type DraftStockOutLineNode = {
  __typename: 'DraftStockOutLineNode';
  availablePacks: Scalars['Float']['output'];
  /** The batch's stock line barcode, as people read it */
  barcode?: Maybe<Scalars['String']['output']>;
  batch?: Maybe<Scalars['String']['output']>;
  campaign?: Maybe<CampaignNode>;
  donor?: Maybe<NameNode>;
  dosesPerUnit: Scalars['Int']['output'];
  expiryDate?: Maybe<Scalars['NaiveDate']['output']>;
  id: Scalars['String']['output'];
  inStorePacks: Scalars['Float']['output'];
  itemVariant?: Maybe<ItemVariantNode>;
  itemVariantId?: Maybe<Scalars['String']['output']>;
  location?: Maybe<LocationNode>;
  manufacturer?: Maybe<NameNode>;
  numberOfPacks: Scalars['Float']['output'];
  packSize: Scalars['Float']['output'];
  program?: Maybe<ProgramNode>;
  reasonOption?: Maybe<ReasonOptionNode>;
  receivedNumberOfPacks?: Maybe<Scalars['Float']['output']>;
  sellPricePerPack: Scalars['Float']['output'];
  stockLineId: Scalars['String']['output'];
  stockLineOnHold: Scalars['Boolean']['output'];
  /**
   * The item's supplier comment, repeated on every draft row of that item so
   * the editor can show one field and echo it back on save. Null on a batch
   * with no invoice line yet.
   */
  transferComment?: Maybe<Scalars['String']['output']>;
  volumePerPack?: Maybe<Scalars['Float']['output']>;
  vvmStatus?: Maybe<VvmstatusNode>;
  vvmStatusId?: Maybe<Scalars['String']['output']>;
};

export type DraftStockOutLineNodeDonorArgs = {
  storeId: Scalars['String']['input'];
};

export type DraftStockOutLineNodeManufacturerArgs = {
  storeId: Scalars['String']['input'];
};

export type DraftStockRelocationLineNode = {
  __typename: 'DraftStockRelocationLineNode';
  availableNumberOfPacks: Scalars['Float']['output'];
  batch?: Maybe<Scalars['String']['output']>;
  destinationLocation?: Maybe<LocationNode>;
  expiryDate?: Maybe<Scalars['NaiveDate']['output']>;
  id: Scalars['String']['output'];
  itemCode: Scalars['String']['output'];
  itemId: Scalars['String']['output'];
  itemName: Scalars['String']['output'];
  numberOfPacks?: Maybe<Scalars['Float']['output']>;
  onHold: Scalars['Boolean']['output'];
  packSize: Scalars['Float']['output'];
  restrictedLocationTypeId?: Maybe<Scalars['String']['output']>;
  sourceLocation?: Maybe<LocationNode>;
  stockLineId: Scalars['String']['output'];
  totalNumberOfPacks: Scalars['Float']['output'];
};

export type DuplicateAncillaryItem = UpsertAncillaryItemErrorInterface & {
  __typename: 'DuplicateAncillaryItem';
  description: Scalars['String']['output'];
};

export type DuplicateInboundShipmentError = {
  __typename: 'DuplicateInboundShipmentError';
  error: DuplicateInboundShipmentErrorInterface;
};

export type DuplicateInboundShipmentErrorInterface = {
  description: Scalars['String']['output'];
};

export type DuplicateInboundShipmentNode = {
  __typename: 'DuplicateInboundShipmentNode';
  invoice: InvoiceNode;
  skippedItemCount: Scalars['Int']['output'];
};

export type DuplicateInboundShipmentResponse =
  | DuplicateInboundShipmentError
  | DuplicateInboundShipmentNode;

export type DuplicateOutboundShipmentError = {
  __typename: 'DuplicateOutboundShipmentError';
  error: DuplicateOutboundShipmentErrorInterface;
};

export type DuplicateOutboundShipmentErrorInterface = {
  description: Scalars['String']['output'];
};

export type DuplicateOutboundShipmentNode = {
  __typename: 'DuplicateOutboundShipmentNode';
  invoice: InvoiceNode;
  skippedItemCount: Scalars['Int']['output'];
};

export type DuplicateOutboundShipmentResponse =
  | DuplicateOutboundShipmentError
  | DuplicateOutboundShipmentNode;

export type DuplicateTenderError = {
  __typename: 'DuplicateTenderError';
  error: DuplicateTenderErrorInterface;
};

export type DuplicateTenderErrorInterface = {
  description: Scalars['String']['output'];
};

export type DuplicateTenderResponse = DuplicateTenderError | TenderNode;

/** One tender's result in a batch, each tender done on its own. */
export type DuplicateTenderResponseWithId = {
  __typename: 'DuplicateTenderResponseWithId';
  id: Scalars['String']['output'];
  response: DuplicateTenderResponse;
};

export type EmergencyResponseRequisitionCounts = {
  __typename: 'EmergencyResponseRequisitionCounts';
  new: Scalars['Int']['output'];
};

export type EncounterConnector = {
  __typename: 'EncounterConnector';
  nodes: Array<EncounterNode>;
  totalCount: Scalars['Int']['output'];
};

export type EncounterEventFilterInput = {
  activeEndDatetime?: InputMaybe<DatetimeFilterInput>;
  activeStartDatetime?: InputMaybe<DatetimeFilterInput>;
  data?: InputMaybe<StringFilterInput>;
  datetime?: InputMaybe<DatetimeFilterInput>;
  /**
   * Only include events that are for the current encounter, i.e. have matching encounter type
   * and matching encounter name of the current encounter. If not set all events with matching
   * encounter type are returned.
   */
  isCurrentEncounter?: InputMaybe<Scalars['Boolean']['input']>;
  type?: InputMaybe<EqualFilterStringInput>;
};

export type EncounterFieldsConnector = {
  __typename: 'EncounterFieldsConnector';
  nodes: Array<EncounterFieldsNode>;
  totalCount: Scalars['Int']['output'];
};

export type EncounterFieldsInput = {
  fields: Array<Scalars['String']['input']>;
};

export type EncounterFieldsNode = {
  __typename: 'EncounterFieldsNode';
  encounter: EncounterNode;
  fields: Array<Scalars['JSON']['output']>;
};

export type EncounterFieldsResponse = EncounterFieldsConnector;

export type EncounterFilterInput = {
  clinicianId?: InputMaybe<EqualFilterStringInput>;
  createdDatetime?: InputMaybe<DatetimeFilterInput>;
  documentData?: InputMaybe<StringFilterInput>;
  documentName?: InputMaybe<EqualFilterStringInput>;
  endDatetime?: InputMaybe<DatetimeFilterInput>;
  id?: InputMaybe<EqualFilterStringInput>;
  /** Only if this filter is set encounters with status DELETED are returned */
  includeDeleted?: InputMaybe<Scalars['Boolean']['input']>;
  patient?: InputMaybe<PatientFilterInput>;
  patientId?: InputMaybe<EqualFilterStringInput>;
  programEnrolment?: InputMaybe<ProgramEnrolmentFilterInput>;
  programId?: InputMaybe<EqualFilterStringInput>;
  startDatetime?: InputMaybe<DatetimeFilterInput>;
  status?: InputMaybe<EqualFilterEncounterStatusInput>;
  type?: InputMaybe<EqualFilterStringInput>;
};

export type EncounterNode = {
  __typename: 'EncounterNode';
  activeProgramEvents: ProgramEventResponse;
  clinician?: Maybe<ClinicianNode>;
  contextId: Scalars['String']['output'];
  createdDatetime: Scalars['DateTime']['output'];
  /** The encounter document */
  document: DocumentNode;
  /**
   * The registry entry of the document's type, resolved from the row's own
   * type without loading the document.
   */
  documentRegistry?: Maybe<DocumentRegistryNode>;
  endDatetime?: Maybe<Scalars['DateTime']['output']>;
  id: Scalars['String']['output'];
  name: Scalars['String']['output'];
  patient: PatientNode;
  patientId: Scalars['String']['output'];
  previousEncounter?: Maybe<EncounterNode>;
  /** Returns the matching program enrolment for the patient of this encounter */
  programEnrolment?: Maybe<ProgramEnrolmentNode>;
  programEvents: ProgramEventResponse;
  programId: Scalars['String']['output'];
  startDatetime: Scalars['DateTime']['output'];
  status?: Maybe<EncounterNodeStatus>;
  /** Tries to suggest a date for the next encounter */
  suggestedNextEncounter?: Maybe<SuggestedNextEncounterNode>;
  type: Scalars['String']['output'];
};

export type EncounterNodeActiveProgramEventsArgs = {
  at?: InputMaybe<Scalars['DateTime']['input']>;
  filter?: InputMaybe<ActiveEncounterEventFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<ProgramEventSortInput>;
};

export type EncounterNodeProgramEventsArgs = {
  filter?: InputMaybe<EncounterEventFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<ProgramEventSortInput>;
};

export enum EncounterNodeStatus {
  Cancelled = 'CANCELLED',
  Deleted = 'DELETED',
  Pending = 'PENDING',
  Visited = 'VISITED',
}

export type EncounterResponse = EncounterConnector;

export enum EncounterSortFieldInput {
  Program = 'Program',
  Type = 'Type',
  CreatedDatetime = 'createdDatetime',
  EndDatetime = 'endDatetime',
  PatientId = 'patientId',
  StartDatetime = 'startDatetime',
  Status = 'status',
}

export type EncounterSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: EncounterSortFieldInput;
};

export type EqualFilterActivityLogTypeInput = {
  equalAny?: InputMaybe<Array<ActivityLogNodeType>>;
  equalTo?: InputMaybe<ActivityLogNodeType>;
  notEqualAll?: InputMaybe<Array<ActivityLogNodeType>>;
  notEqualTo?: InputMaybe<ActivityLogNodeType>;
};

export type EqualFilterAssetLogTypeInput = {
  equalAny?: InputMaybe<Array<AssetLogTypeNodeType>>;
  equalTo?: InputMaybe<AssetLogTypeNodeType>;
  notEqualAll?: InputMaybe<Array<AssetLogTypeNodeType>>;
  notEqualTo?: InputMaybe<AssetLogTypeNodeType>;
};

export type EqualFilterBigFloatingNumberInput = {
  equalAny?: InputMaybe<Array<Scalars['Float']['input']>>;
  equalAnyOrNull?: InputMaybe<Array<Scalars['Float']['input']>>;
  equalTo?: InputMaybe<Scalars['Float']['input']>;
  notEqualAll?: InputMaybe<Array<Scalars['Float']['input']>>;
  notEqualTo?: InputMaybe<Scalars['Float']['input']>;
};

export type EqualFilterBigNumberInput = {
  equalAny?: InputMaybe<Array<Scalars['Int']['input']>>;
  equalAnyOrNull?: InputMaybe<Array<Scalars['Int']['input']>>;
  equalTo?: InputMaybe<Scalars['Int']['input']>;
  notEqualAll?: InputMaybe<Array<Scalars['Int']['input']>>;
  notEqualTo?: InputMaybe<Scalars['Int']['input']>;
};

export type EqualFilterDocumentRegistryCategoryInput = {
  equalAny?: InputMaybe<Array<DocumentRegistryCategoryNode>>;
  equalTo?: InputMaybe<DocumentRegistryCategoryNode>;
  notEqualAll?: InputMaybe<Array<DocumentRegistryCategoryNode>>;
  notEqualTo?: InputMaybe<DocumentRegistryCategoryNode>;
};

export type EqualFilterEncounterStatusInput = {
  equalAny?: InputMaybe<Array<EncounterNodeStatus>>;
  equalTo?: InputMaybe<EncounterNodeStatus>;
  notEqualAll?: InputMaybe<Array<EncounterNodeStatus>>;
  notEqualTo?: InputMaybe<EncounterNodeStatus>;
};

export type EqualFilterGenderType = {
  equalAny?: InputMaybe<Array<GenderTypeNode>>;
  equalTo?: InputMaybe<GenderTypeNode>;
  notEqualAll?: InputMaybe<Array<GenderTypeNode>>;
  notEqualTo?: InputMaybe<GenderTypeNode>;
};

export type EqualFilterInventoryAdjustmentReasonTypeInput = {
  equalAny?: InputMaybe<Array<InventoryAdjustmentReasonNodeType>>;
  equalTo?: InputMaybe<InventoryAdjustmentReasonNodeType>;
  notEqualAll?: InputMaybe<Array<InventoryAdjustmentReasonNodeType>>;
  notEqualTo?: InputMaybe<InventoryAdjustmentReasonNodeType>;
};

export type EqualFilterInvoiceLineTypeInput = {
  equalAny?: InputMaybe<Array<InvoiceLineNodeType>>;
  equalTo?: InputMaybe<InvoiceLineNodeType>;
  notEqualAll?: InputMaybe<Array<InvoiceLineNodeType>>;
  notEqualTo?: InputMaybe<InvoiceLineNodeType>;
};

export type EqualFilterInvoiceStatusInput = {
  equalAny?: InputMaybe<Array<InvoiceNodeStatus>>;
  equalTo?: InputMaybe<InvoiceNodeStatus>;
  notEqualAll?: InputMaybe<Array<InvoiceNodeStatus>>;
  notEqualTo?: InputMaybe<InvoiceNodeStatus>;
};

export type EqualFilterInvoiceTypeInput = {
  equalAny?: InputMaybe<Array<InvoiceNodeType>>;
  equalTo?: InputMaybe<InvoiceNodeType>;
  notEqualAll?: InputMaybe<Array<InvoiceNodeType>>;
  notEqualTo?: InputMaybe<InvoiceNodeType>;
};

export type EqualFilterItemTypeInput = {
  equalAny?: InputMaybe<Array<ItemNodeType>>;
  equalTo?: InputMaybe<ItemNodeType>;
  notEqualAll?: InputMaybe<Array<ItemNodeType>>;
  notEqualTo?: InputMaybe<ItemNodeType>;
};

export type EqualFilterNumberInput = {
  equalAny?: InputMaybe<Array<Scalars['Int']['input']>>;
  equalAnyOrNull?: InputMaybe<Array<Scalars['Int']['input']>>;
  equalTo?: InputMaybe<Scalars['Int']['input']>;
  notEqualAll?: InputMaybe<Array<Scalars['Int']['input']>>;
  notEqualTo?: InputMaybe<Scalars['Int']['input']>;
};

export type EqualFilterPrescriptionRequestStatusInput = {
  equalAny?: InputMaybe<Array<PrescriptionRequestNodeStatus>>;
  equalTo?: InputMaybe<PrescriptionRequestNodeStatus>;
  notEqualAll?: InputMaybe<Array<PrescriptionRequestNodeStatus>>;
  notEqualTo?: InputMaybe<PrescriptionRequestNodeStatus>;
};

export type EqualFilterPurchaseOrderLineStatusInput = {
  equalAny?: InputMaybe<Array<PurchaseOrderLineStatusNode>>;
  equalTo?: InputMaybe<PurchaseOrderLineStatusNode>;
  notEqualAll?: InputMaybe<Array<PurchaseOrderLineStatusNode>>;
  notEqualTo?: InputMaybe<PurchaseOrderLineStatusNode>;
};

export type EqualFilterPurchaseOrderStatusInput = {
  equalAny?: InputMaybe<Array<PurchaseOrderNodeStatus>>;
  equalTo?: InputMaybe<PurchaseOrderNodeStatus>;
  notEqualAll?: InputMaybe<Array<PurchaseOrderNodeStatus>>;
  notEqualTo?: InputMaybe<PurchaseOrderNodeStatus>;
};

export type EqualFilterReasonOptionTypeInput = {
  equalAny?: InputMaybe<Array<ReasonOptionNodeType>>;
  equalTo?: InputMaybe<ReasonOptionNodeType>;
  notEqualAll?: InputMaybe<Array<ReasonOptionNodeType>>;
  notEqualTo?: InputMaybe<ReasonOptionNodeType>;
};

export type EqualFilterReportContextInput = {
  equalAny?: InputMaybe<Array<ReportContext>>;
  equalTo?: InputMaybe<ReportContext>;
  notEqualAll?: InputMaybe<Array<ReportContext>>;
  notEqualTo?: InputMaybe<ReportContext>;
};

export type EqualFilterRequisitionStatusInput = {
  equalAny?: InputMaybe<Array<RequisitionNodeStatus>>;
  equalTo?: InputMaybe<RequisitionNodeStatus>;
  notEqualAll?: InputMaybe<Array<RequisitionNodeStatus>>;
  notEqualTo?: InputMaybe<RequisitionNodeStatus>;
};

export type EqualFilterRequisitionTypeInput = {
  equalAny?: InputMaybe<Array<RequisitionNodeType>>;
  equalTo?: InputMaybe<RequisitionNodeType>;
  notEqualAll?: InputMaybe<Array<RequisitionNodeType>>;
  notEqualTo?: InputMaybe<RequisitionNodeType>;
};

export type EqualFilterSensorTypeInput = {
  equalAny?: InputMaybe<Array<SensorNodeType>>;
  equalTo?: InputMaybe<SensorNodeType>;
  notEqualAll?: InputMaybe<Array<SensorNodeType>>;
  notEqualTo?: InputMaybe<SensorNodeType>;
};

export type EqualFilterStatusInput = {
  equalAny?: InputMaybe<Array<AssetLogStatusNodeType>>;
  equalTo?: InputMaybe<AssetLogStatusNodeType>;
  notEqualAll?: InputMaybe<Array<AssetLogStatusNodeType>>;
  notEqualTo?: InputMaybe<AssetLogStatusNodeType>;
};

export type EqualFilterStockRelocationStatusInput = {
  equalAny?: InputMaybe<Array<StockRelocationNodeStatus>>;
  equalTo?: InputMaybe<StockRelocationNodeStatus>;
  notEqualAll?: InputMaybe<Array<StockRelocationNodeStatus>>;
  notEqualTo?: InputMaybe<StockRelocationNodeStatus>;
};

export type EqualFilterStocktakeStatusInput = {
  equalAny?: InputMaybe<Array<StocktakeNodeStatus>>;
  equalTo?: InputMaybe<StocktakeNodeStatus>;
  notEqualAll?: InputMaybe<Array<StocktakeNodeStatus>>;
  notEqualTo?: InputMaybe<StocktakeNodeStatus>;
};

export type EqualFilterStringInput = {
  equalAny?: InputMaybe<Array<Scalars['String']['input']>>;
  equalAnyOrNull?: InputMaybe<Array<Scalars['String']['input']>>;
  equalTo?: InputMaybe<Scalars['String']['input']>;
  notEqualAll?: InputMaybe<Array<Scalars['String']['input']>>;
  notEqualTo?: InputMaybe<Scalars['String']['input']>;
};

export type EqualFilterSyncMessageStatusInput = {
  equalAny?: InputMaybe<Array<SyncMessageNodeStatus>>;
  equalTo?: InputMaybe<SyncMessageNodeStatus>;
  notEqualTo?: InputMaybe<SyncMessageNodeStatus>;
};

export type EqualFilterTemperatureBreachRowTypeInput = {
  equalAny?: InputMaybe<Array<TemperatureBreachNodeType>>;
  equalTo?: InputMaybe<TemperatureBreachNodeType>;
  notEqualAll?: InputMaybe<Array<TemperatureBreachNodeType>>;
  notEqualTo?: InputMaybe<TemperatureBreachNodeType>;
};

export type EqualFilterTenderStatusInput = {
  equalAny?: InputMaybe<Array<TenderNodeStatus>>;
  equalTo?: InputMaybe<TenderNodeStatus>;
  notEqualAll?: InputMaybe<Array<TenderNodeStatus>>;
  notEqualTo?: InputMaybe<TenderNodeStatus>;
};

export type EqualFilterTypeInput = {
  equalAny?: InputMaybe<Array<NameNodeType>>;
  equalTo?: InputMaybe<NameNodeType>;
  notEqualAll?: InputMaybe<Array<NameNodeType>>;
  notEqualTo?: InputMaybe<NameNodeType>;
};

export type EvaluateTenderQuoteError = {
  __typename: 'EvaluateTenderQuoteError';
  error: EvaluateTenderQuoteErrorInterface;
};

export type EvaluateTenderQuoteErrorInterface = {
  description: Scalars['String']['output'];
};

/** A change to a quote's evaluation. A field left out is not changed. */
export type EvaluateTenderQuoteInput = {
  evaluationOutcome?: InputMaybe<TenderQuoteEvaluationOutcome>;
  /** A missing `value`, or blank text, clears the comment */
  evaluatorComment?: InputMaybe<NullableStringUpdate>;
  /** The quote's id */
  id: Scalars['String']['input'];
  /**
   * Marking a quote preferred also marks it acceptable, and takes the mark from the line's
   * other preferred quote
   */
  isPreferred?: InputMaybe<Scalars['Boolean']['input']>;
  /**
   * A percentage added to the quote's unit cost, or taken off it, for comparing quotes. It
   * must be more than -100. The price and totals stay as quoted
   */
  priceAdjustmentPercent?: InputMaybe<Scalars['Float']['input']>;
  /**
   * A rank given by hand, from 1 to the number of the line's acceptable quotes: the quote
   * takes the place and the quote that held it takes the quote's old one. The line is then
   * ranked by hand until it is returned to cost order. The quote must be acceptable after
   * the change
   */
  rank?: InputMaybe<Scalars['Int']['input']>;
  tenderId: Scalars['String']['input'];
};

export type EvaluateTenderQuoteResponse =
  | EvaluateTenderQuoteError
  | TenderEvaluationLineNode;

export type ExchangeRateDateAfterToday =
  UpdateTenderExchangeRatesErrorInterface & {
    __typename: 'ExchangeRateDateAfterToday';
    currencyId: Scalars['String']['output'];
    description: Scalars['String']['output'];
  };

export type ExchangeRateNotPositive =
  UpdateTenderExchangeRatesErrorInterface & {
    __typename: 'ExchangeRateNotPositive';
    currencyId: Scalars['String']['output'];
    description: Scalars['String']['output'];
  };

export type ExistingLinesInput = {
  itemId: Scalars['String']['input'];
  returnId: Scalars['String']['input'];
};

/** How this server's registry stands for a document type the bundle declares. */
export enum ExistingRegistryEntryNode {
  /** Several entries for the type: install is refused. */
  Ambiguous = 'AMBIGUOUS',
  /**
   * An entry of another category (`existingEntryCategory`) than the one
   * declared: install is refused.
   */
  CategoryMismatch = 'CATEGORY_MISMATCH',
  /** No entry: install creates one. */
  None = 'NONE',
  /** The plugin's own entry, from an earlier install. */
  Owned = 'OWNED',
  /** Another plugin's entry (`existingEntryOwner`): install is refused. */
  OwnedByAnotherPlugin = 'OWNED_BY_ANOTHER_PLUGIN',
  /** An entry no plugin installed: install needs the type named in `takeOver`. */
  Unowned = 'UNOWNED',
}

export type FailedToFetchReportData = PrintReportErrorInterface & {
  __typename: 'FailedToFetchReportData';
  description: Scalars['String']['output'];
  errors: Scalars['JSON']['output'];
};

export type FailedTranslation = QueryReportErrorInterface &
  QueryReportsErrorInterface & {
    __typename: 'FailedTranslation';
    description: Scalars['String']['output'];
  };

export type FinaliseCommentRequiredForOther = FinaliseTenderErrorInterface & {
  __typename: 'FinaliseCommentRequiredForOther';
  description: Scalars['String']['output'];
};

export type FinaliseReasonNotAllowedAtStatus = FinaliseTenderErrorInterface & {
  __typename: 'FinaliseReasonNotAllowedAtStatus';
  description: Scalars['String']['output'];
};

export type FinaliseRnRFormInput = {
  id: Scalars['String']['input'];
};

export type FinaliseRnRFormResponse = RnRFormNode;

export type FinaliseTenderError = {
  __typename: 'FinaliseTenderError';
  error: FinaliseTenderErrorInterface;
};

export type FinaliseTenderErrorInterface = {
  description: Scalars['String']['output'];
};

export type FinaliseTenderInput = {
  /** The explanation, required with OTHER */
  comment?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['String']['input'];
  /** One of the tender's `finaliseReasons` */
  reason: TenderFinaliseReason;
};

export type FinaliseTenderResponse = FinaliseTenderError | TenderNode;

export type FinalisedRequisition = DeleteResponseRequisitionErrorInterface & {
  __typename: 'FinalisedRequisition';
  description: Scalars['String']['output'];
};

export type FloatFilterInput = {
  aboveOrEqualTo?: InputMaybe<Scalars['Float']['input']>;
  belowOrEqualTo?: InputMaybe<Scalars['Float']['input']>;
  equalTo?: InputMaybe<Scalars['Float']['input']>;
  /** Strict greater-than (exclusive) */
  greaterThan?: InputMaybe<Scalars['Float']['input']>;
  /** Strict less-than (exclusive) */
  lessThan?: InputMaybe<Scalars['Float']['input']>;
};

export type FloatStorePrefInput = {
  storeId: Scalars['String']['input'];
  value: Scalars['Float']['input'];
};

/**
 * The inputs and steps behind a line's monthly demand, one member per method. None holds
 * a months-of-stock figure: the requisition's thresholds supply those.
 */
export type ForecastBreakdownNode =
  | AmcForecastNode
  | AncillaryRatioForecastNode
  | PopulationForecastNode;

/** Where a requisition line's monthly demand comes from. */
export enum ForecastMethodNode {
  /** The line's average monthly consumption */
  Amc = 'AMC',
  /** The order's principal lines' monthly demand × the configured ancillary ratios */
  AncillaryRatio = 'ANCILLARY_RATIO',
  /** The vaccine courses covering the item, for the store's population served */
  Population = 'POPULATION',
}

export type ForecastMethodNotAvailable =
  RequisitionLineForecastPreviewErrorInterface &
    UpdateRequestRequisitionLineErrorInterface & {
      __typename: 'ForecastMethodNotAvailable';
      description: Scalars['String']['output'];
      unavailableReason: ForecastMethodUnavailableReasonNode;
    };

export type ForecastMethodOptionNode = {
  __typename: 'ForecastMethodOptionNode';
  isAvailable: Scalars['Boolean']['output'];
  method: ForecastMethodNode;
  /** Null when available */
  unavailableReason?: Maybe<ForecastMethodUnavailableReasonNode>;
};

export enum ForecastMethodUnavailableReasonNode {
  /** The store's facility record carries no population served */
  NoPopulationServed = 'NO_POPULATION_SERVED',
  /** No line on the order is a principal of the item */
  NoPrincipalOnOrder = 'NO_PRINCIPAL_ON_ORDER',
  /** No vaccine course covers the item */
  NoVaccineCourse = 'NO_VACCINE_COURSE',
  /** The population-based forecasting preference is off */
  PopulationPreferenceOff = 'POPULATION_PREFERENCE_OFF',
}

export enum ForeignKey {
  InvoiceId = 'invoiceId',
  ItemId = 'itemId',
  LocationId = 'locationId',
  OtherPartyId = 'otherPartyId',
  PurchaseOrderId = 'purchaseOrderId',
  RequisitionId = 'requisitionId',
  StockLineId = 'stockLineId',
}

export type ForeignKeyError = DeleteInboundShipmentLineErrorInterface &
  DeleteInboundShipmentServiceLineErrorInterface &
  DeleteOutboundShipmentLineErrorInterface &
  DeleteOutboundShipmentServiceLineErrorInterface &
  DeleteOutboundShipmentUnallocatedLineErrorInterface &
  DeletePrescriptionLineErrorInterface &
  DeletePrescriptionServiceLineErrorInterface &
  DeleteResponseRequisitionLineErrorInterface &
  InsertCentralMasterListLineErrorInterface &
  InsertInboundShipmentLineErrorInterface &
  InsertInboundShipmentServiceLineErrorInterface &
  InsertOutboundShipmentLineErrorInterface &
  InsertOutboundShipmentServiceLineErrorInterface &
  InsertOutboundShipmentUnallocatedLineErrorInterface &
  InsertPrescriptionLineErrorInterface &
  InsertPrescriptionServiceLineErrorInterface &
  InsertPurchaseOrderLineErrorInterface &
  InsertRequestRequisitionLineErrorInterface &
  InsertResponseRequisitionLineErrorInterface &
  RefreshAncillaryItemsErrorInterface &
  SetPrescribedQuantityErrorInterface &
  UpdateInboundShipmentLineErrorInterface &
  UpdateInboundShipmentServiceLineErrorInterface &
  UpdateOutboundShipmentLineErrorInterface &
  UpdateOutboundShipmentServiceLineErrorInterface &
  UpdateOutboundShipmentUnallocatedLineErrorInterface &
  UpdatePrescriptionLineErrorInterface &
  UpdatePrescriptionServiceLineErrorInterface &
  UpdateRequestRequisitionLineErrorInterface &
  UpdateResponseRequisitionLineErrorInterface & {
    __typename: 'ForeignKeyError';
    description: Scalars['String']['output'];
    key: ForeignKey;
  };

/**
 * What installing the uploaded bundle's form plugins would meet on this
 * server, for the choices `installUploadedPlugin` takes: the program for
 * each key, the types to take over, and the types whose old-client form may
 * go blank.
 */
export type FormInstallPreviewNode = {
  __typename: 'FormInstallPreviewNode';
  formPlugins: Array<FormPluginPreviewNode>;
  /** The programs on this server, one to choose for each program key. */
  programs: Array<ProgramNode>;
};

/** One document type a form plugin declares, checked against this server. */
export type FormPluginDocumentTypeNode = {
  __typename: 'FormPluginDocumentTypeNode';
  /**
   * True when installing would leave the type's form blank on sites still
   * running the old client, which install refuses unless the type is named
   * in `blankOldUi`.
   */
  blanksOldUi: Scalars['Boolean']['output'];
  category: DocumentRegistryCategoryNode;
  documentType: Scalars['String']['output'];
  existingEntry: ExistingRegistryEntryNode;
  /** The existing entry's category, for `CATEGORY_MISMATCH`. */
  existingEntryCategory?: Maybe<DocumentRegistryCategoryNode>;
  /** The unowned entry's id, for `UNOWNED`. */
  existingEntryId?: Maybe<Scalars['String']['output']>;
  /** The owning plugin's code, for `OWNED_BY_ANOTHER_PLUGIN`. */
  existingEntryOwner?: Maybe<Scalars['String']['output']>;
  /**
   * The program the existing entry is in (`OWNED` or `UNOWNED`), where its
   * context is a program's: what a take-over keeps the type under unless
   * its key is moved, so a screen can start the key on it.
   */
  existingEntryProgram?: Maybe<ProgramNode>;
  name: Scalars['String']['output'];
  /** `None` for the Patient type, whose context is fixed. */
  programKey?: Maybe<Scalars['String']['output']>;
  /**
   * The refusals no choice in `installUploadedPlugin` can get past, in the
   * words that mutation would refuse with: a schema version already
   * installed with other content, a version documents are pinned to left
   * out, a take-over that changes the deployment's rules or lacks its
   * current version, a second patient type. Empty when install could go
   * ahead with the right choices.
   */
  refusals: Array<Scalars['String']['output']>;
};

export type FormPluginPreviewNode = {
  __typename: 'FormPluginPreviewNode';
  documentTypes: Array<FormPluginDocumentTypeNode>;
  pluginCode: Scalars['String']['output'];
  programKeys: Array<FormPluginProgramKeyNode>;
};

/**
 * One of a form plugin's program keys, with the program an earlier install
 * bound it to.
 */
export type FormPluginProgramKeyNode = {
  __typename: 'FormPluginProgramKeyNode';
  /**
   * The program the key is already bound to; `None` on a first install,
   * when `programs` must choose one.
   */
  boundProgram?: Maybe<ProgramNode>;
  /** The declared document types that name this key. */
  documentTypes: Array<Scalars['String']['output']>;
  programKey: Scalars['String']['output'];
};

export type FormSchemaConnector = {
  __typename: 'FormSchemaConnector';
  nodes: Array<FormSchemaNode>;
  totalCount: Scalars['Int']['output'];
};

export type FormSchemaFilterInput = {
  id?: InputMaybe<EqualFilterStringInput>;
  type?: InputMaybe<EqualFilterStringInput>;
};

export type FormSchemaNode = {
  __typename: 'FormSchemaNode';
  id: Scalars['String']['output'];
  jsonSchema: Scalars['JSON']['output'];
  type: Scalars['String']['output'];
  uiSchema: Scalars['JSON']['output'];
};

export type FormSchemaResponse = FormSchemaConnector;

export enum FormSchemaSortFieldInput {
  Id = 'id',
}

export type FormSchemaSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: FormSchemaSortFieldInput;
};

export type FrontendPluginMetadataNode = {
  __typename: 'FrontendPluginMetadataNode';
  code: Scalars['String']['output'];
  /**
   * Hash of the plugin's bundled file contents — clients append this as a
   * cache-busting URL token (?v=...) so the browser only refetches when the
   * bundle's bytes change.
   */
  hash: Scalars['String']['output'];
  path: Scalars['String']['output'];
};

/**
 * Discriminated union covering both v5_v6 and v7 sync statuses.
 * The frontend dispatches on `__typename`.
 */
export type FullSyncStatusNode = FullSyncStatusV5V6Node | FullSyncStatusV7Node;

export type FullSyncStatusV5V6Node = {
  __typename: 'FullSyncStatusV5V6Node';
  error?: Maybe<SyncErrorNode>;
  errorThreshold: Scalars['Int']['output'];
  integration?: Maybe<SyncStatusWithProgressNode>;
  isSyncing: Scalars['Boolean']['output'];
  lastSuccessfulSync?: Maybe<SyncStatusNode>;
  prepareInitial?: Maybe<SyncStatusNode>;
  pullCentral?: Maybe<SyncStatusWithProgressNode>;
  pullRemote?: Maybe<SyncStatusWithProgressNode>;
  pullV6?: Maybe<SyncStatusWithProgressNode>;
  push?: Maybe<SyncStatusWithProgressNode>;
  pushV6?: Maybe<SyncStatusWithProgressNode>;
  summary: SyncStatusNode;
  warningThreshold: Scalars['Int']['output'];
};

export type FullSyncStatusV7Node = {
  __typename: 'FullSyncStatusV7Node';
  error?: Maybe<SyncErrorV7Node>;
  errorThreshold: Scalars['Int']['output'];
  integration?: Maybe<SyncStatusWithProgressV7Node>;
  isSyncing: Scalars['Boolean']['output'];
  lastSuccessfulSync?: Maybe<SyncStatusNode>;
  /**
   * Localisable description payloads for every sync_request linked to
   * this run via `reference_id`. Empty for the main sync (no
   * reference_id) and for runs whose reference_id no longer matches any
   * sync_request row. Each variant carries the parameters the front-end
   * needs to render a localised string.
   */
  linkedDescriptions: Array<SyncRequestDescriptionNode>;
  pull?: Maybe<SyncStatusWithProgressV7Node>;
  push?: Maybe<SyncStatusWithProgressV7Node>;
  summary: SyncStatusV7Node;
  waitingForIntegration?: Maybe<SyncStatusV7Node>;
  warningThreshold: Scalars['Int']['output'];
};

export enum GenderTypeNode {
  Female = 'FEMALE',
  Male = 'MALE',
  NonBinary = 'NON_BINARY',
  Transgender = 'TRANSGENDER',
  TransgenderFemale = 'TRANSGENDER_FEMALE',
  TransgenderFemaleHormone = 'TRANSGENDER_FEMALE_HORMONE',
  TransgenderFemaleSurgical = 'TRANSGENDER_FEMALE_SURGICAL',
  TransgenderMale = 'TRANSGENDER_MALE',
  TransgenderMaleHormone = 'TRANSGENDER_MALE_HORMONE',
  TransgenderMaleSurgical = 'TRANSGENDER_MALE_SURGICAL',
  Unknown = 'UNKNOWN',
}

export type GenerateCustomerReturnLinesInput = {
  existingLinesInput?: InputMaybe<ExistingLinesInput>;
  /** The ids of the outbound shipment lines to generate new return lines for */
  outboundShipmentLineIds: Array<Scalars['String']['input']>;
};

export type GenerateCustomerReturnLinesResponse =
  GeneratedCustomerReturnLineConnector;

/** At least one input is required. */
export type GenerateSupplierReturnLinesInput = {
  /** Generate new return lines for all the available stock lines of a specific item */
  itemId?: InputMaybe<Scalars['String']['input']>;
  /** Include existing return lines in the response. Only has an effect when either `stock_line_ids` or `item_id` is set. */
  returnId?: InputMaybe<Scalars['String']['input']>;
  /** The stock line ids to generate new return lines for */
  stockLineIds: Array<Scalars['String']['input']>;
};

export type GenerateSupplierReturnLinesResponse = SupplierReturnLineConnector;

export type GeneratedCustomerReturnLineConnector = {
  __typename: 'GeneratedCustomerReturnLineConnector';
  nodes: Array<CustomerReturnLineNode>;
  totalCount: Scalars['Int']['output'];
};

export type GrantCentralUserStoreAccessInput = {
  /** Makes it their default store, and their others not. */
  isDefault: Scalars['Boolean']['input'];
  /** The store the user is to log in to. */
  storeId: Scalars['String']['input'];
  userId: Scalars['String']['input'];
};

export type Gs1DataElement = {
  ai: Scalars['String']['input'];
  data: Scalars['String']['input'];
};

export type HelpDocumentConnector = {
  __typename: 'HelpDocumentConnector';
  nodes: Array<HelpDocumentNode>;
  totalCount: Scalars['Int']['output'];
};

export type HelpDocumentFilterInput = {
  id?: InputMaybe<EqualFilterStringInput>;
};

export type HelpDocumentMutations = {
  __typename: 'HelpDocumentMutations';
  deleteHelpDocument: DeleteHelpDocumentResponse;
  insertHelpDocument: InsertHelpDocumentResponse;
};

export type HelpDocumentMutationsDeleteHelpDocumentArgs = {
  input: DeleteHelpDocumentInput;
};

export type HelpDocumentMutationsInsertHelpDocumentArgs = {
  input: InsertHelpDocumentInput;
};

export type HelpDocumentNode = {
  __typename: 'HelpDocumentNode';
  createdDatetime: Scalars['DateTime']['output'];
  /**
   * Files attached to this help document via sync_file_reference. Typically one,
   * but the field returns a connector so the schema doesn't force the contract.
   * Batched through the shared loader (keyed by record_id) to avoid an N+1 when
   * listing — same path as purchase order / requisition attachments.
   */
  files: SyncFileReferenceConnector;
  id: Scalars['String']['output'];
  title: Scalars['String']['output'];
};

export type HelpDocumentsResponse = HelpDocumentConnector;

export type HomeCurrencyCodeInvalid =
  InitialiseAsCentralServerErrorInterface & {
    __typename: 'HomeCurrencyCodeInvalid';
    description: Scalars['String']['output'];
  };

export type HshCannotReach = TestHshConnectionErrorInterface &
  UpdateHshSettingsErrorInterface & {
    __typename: 'HshCannotReach';
    description: Scalars['String']['output'];
  };

export type HshCentralMutations = {
  __typename: 'HshCentralMutations';
  /**
   * Signs in to HSH with the given details, which needn't be saved, and reports who HSH
   * says the user is. Saves nothing.
   */
  testConnection: TestHshConnectionResponse;
  /**
   * Saves the HSH connection. Turned on, it signs in to HSH first, and saves only details HSH
   * accepts for an integration user.
   */
  updateSettings: UpdateHshSettingsResponse;
};

export type HshCentralMutationsTestConnectionArgs = {
  input: HshSettingsInputNode;
};

export type HshCentralMutationsUpdateSettingsArgs = {
  input: HshSettingsInputNode;
};

export type HshCentralQueries = {
  __typename: 'HshCentralQueries';
  /** The saved HSH connection, or blank values when none is saved */
  settings: HshSettingsNode;
};

/** HSH's own user and organisation, as HSH reported them when the connection was tested */
export type HshConnectionTestNode = {
  __typename: 'HshConnectionTestNode';
  displayName: Scalars['String']['output'];
  organisationCode: Scalars['String']['output'];
  organisationId: Scalars['String']['output'];
  organisationName: Scalars['String']['output'];
  username: Scalars['String']['output'];
};

export type HshDownloadFailed = DownloadTenderQuotesFromHshErrorInterface & {
  __typename: 'HshDownloadFailed';
  description: Scalars['String']['output'];
  /** What Health Supply Hub said, in its own words */
  hshDescription: Scalars['String']['output'];
  /** Why it failed */
  kind: HshFailureKind;
};

/**
 * Why a request to Health Supply Hub failed, for the front end to say in the user's language.
 * HSH's own words go with it, in `hshDescription`.
 */
export enum HshFailureKind {
  /** Nothing answered, or HSH answered with an error of its own, such as being down */
  CannotReach = 'CANNOT_REACH',
  /** HSH refused the integration user's name or password */
  InvalidCredentials = 'INVALID_CREDENTIALS',
  /** The saved user isn't one of HSH's integration users */
  NotIntegrationUser = 'NOT_INTEGRATION_USER',
  /** The integration user belongs to no organisation on HSH */
  NoOrganisation = 'NO_ORGANISATION',
  /** HSH refused the request */
  Rejected = 'REJECTED',
  /** Something answered, but not as HSH's API does */
  UnexpectedResponse = 'UNEXPECTED_RESPONSE',
}

export type HshInvalidCredentials = TestHshConnectionErrorInterface &
  UpdateHshSettingsErrorInterface & {
    __typename: 'HshInvalidCredentials';
    description: Scalars['String']['output'];
  };

export type HshInvalidUrl = TestHshConnectionErrorInterface &
  UpdateHshSettingsErrorInterface & {
    __typename: 'HshInvalidUrl';
    description: Scalars['String']['output'];
  };

export type HshMissingDetails = TestHshConnectionErrorInterface &
  UpdateHshSettingsErrorInterface & {
    __typename: 'HshMissingDetails';
    description: Scalars['String']['output'];
  };

export type HshNotConnected = DownloadTenderQuotesFromHshErrorInterface &
  UploadTenderToHshErrorInterface & {
    __typename: 'HshNotConnected';
    description: Scalars['String']['output'];
  };

export type HshNotIntegrationUser = TestHshConnectionErrorInterface &
  UpdateHshSettingsErrorInterface & {
    __typename: 'HshNotIntegrationUser';
    description: Scalars['String']['output'];
  };

/**
 * One thing a download couldn't load, with what names it. Only the fields its reason uses are
 * filled.
 */
export type HshNotLoadedNode = {
  __typename: 'HshNotLoadedNode';
  currency?: Maybe<Scalars['String']['output']>;
  /** The attachment's file name */
  fileName?: Maybe<Scalars['String']['output']>;
  hshCode?: Maybe<Scalars['String']['output']>;
  /** The HSH organisation's name and code */
  hshName?: Maybe<Scalars['String']['output']>;
  /** How many quote lines it holds back, or loaded without a manufacturer */
  quoteCount?: Maybe<Scalars['Int']['output']>;
  reason: HshNotLoadedReason;
  /** The supplier in mSupply */
  supplier?: Maybe<Scalars['String']['output']>;
  /** The suppliers linked to one HSH organisation */
  suppliers: Array<Scalars['String']['output']>;
};

/** Why a download left something out, or loaded it without a detail */
export enum HshNotLoadedReason {
  /**
   * An attachment HSH didn't give, or that couldn't be kept, isn't loaded; the supplier's
   * quotes are
   */
  AttachmentNotLoaded = 'ATTACHMENT_NOT_LOADED',
  /** Quote lines in a currency mSupply doesn't have aren't loaded */
  CurrencyMissing = 'CURRENCY_MISSING',
  /**
   * Quote lines whose packs or pack size aren't more than 0, or whose price is less than 0,
   * aren't loaded
   */
  FiguresNotUsable = 'FIGURES_NOT_USABLE',
  /** Quote lines naming a manufacturer HSH doesn't list load with no manufacturer */
  ManufacturerNotListed = 'MANUFACTURER_NOT_LISTED',
  /**
   * More than one supplier is linked to the HSH organisation, to merge in legacy mSupply;
   * its quotes aren't loaded
   */
  SeveralSuppliersLinked = 'SEVERAL_SUPPLIERS_LINKED',
  /** The linked supplier isn't visible in the tender's store; its quotes aren't loaded */
  SupplierNotVisible = 'SUPPLIER_NOT_VISIBLE',
  /** Quote lines for a tender line the tender doesn't have aren't loaded */
  TenderLineNotFound = 'TENDER_LINE_NOT_FOUND',
  /** No supplier is linked to the HSH organisation; its quotes aren't loaded */
  UnlinkedOrganisation = 'UNLINKED_ORGANISATION',
}

export type HshOrganisationNode = {
  __typename: 'HshOrganisationNode';
  code: Scalars['String']['output'];
  id: Scalars['String']['output'];
  name: Scalars['String']['output'];
};

export type HshQuotesNotClosed = DownloadTenderQuotesFromHshErrorInterface & {
  __typename: 'HshQuotesNotClosed';
  /** When HSH closes quotes */
  closingDatetime: Scalars['DateTime']['output'];
  description: Scalars['String']['output'];
  /** Where the tender is on HSH */
  state: TenderHshState;
};

export type HshQuotesNotReleased = DownloadTenderQuotesFromHshErrorInterface & {
  __typename: 'HshQuotesNotReleased';
  description: Scalars['String']['output'];
};

export type HshRejected = TestHshConnectionErrorInterface &
  UpdateHshSettingsErrorInterface & {
    __typename: 'HshRejected';
    description: Scalars['String']['output'];
  };

export type HshSettingsInputNode = {
  isEnabled: Scalars['Boolean']['input'];
  /**
   * Entered for every save turned on and every test: the saved password is never sent back,
   * so it can't stand in. A save turned off keeps the saved one when this is blank.
   */
  password: Scalars['String']['input'];
  /** Blank for the live HSH */
  url: Scalars['String']['input'];
  username: Scalars['String']['input'];
};

/** The saved HSH connection */
export type HshSettingsNode = {
  __typename: 'HshSettingsNode';
  /** The live HSH's address, used unless another is saved. Any other `url` is a custom server. */
  defaultUrl: Scalars['String']['output'];
  /** Whether tenders can be advertised through HSH: turned on, with every detail filled in */
  isConnected: Scalars['Boolean']['output'];
  /** Whether tenders may use HSH */
  isEnabled: Scalars['Boolean']['output'];
  /**
   * The HSH organisation the user belonged to when the connection was last saved turned on.
   * Null for a connection saved before it was kept, or never saved turned on.
   */
  organisationName?: Maybe<Scalars['String']['output']>;
  /** HSH's address: `defaultUrl` when none is saved */
  url: Scalars['String']['output'];
  username: Scalars['String']['output'];
};

export type HshTenderNotFound = DownloadTenderQuotesFromHshErrorInterface & {
  __typename: 'HshTenderNotFound';
  description: Scalars['String']['output'];
};

export type HshUnexpectedResponse = TestHshConnectionErrorInterface &
  UpdateHshSettingsErrorInterface & {
    __typename: 'HshUnexpectedResponse';
    description: Scalars['String']['output'];
  };

export type HshUploadFailed = UploadTenderToHshErrorInterface & {
  __typename: 'HshUploadFailed';
  description: Scalars['String']['output'];
  /**
   * The file name of the document for suppliers HSH refused, or couldn't be reached for, when
   * the upload stopped sending one. Null otherwise.
   */
  failedDocument?: Maybe<Scalars['String']['output']>;
  /**
   * The step HSH refused, or couldn't be reached for: the steps before it are on HSH. Null
   * when the upload stopped before sending began, such as while signing in.
   */
  failedStep?: Maybe<HshUploadStep>;
  /** What Health Supply Hub said, in its own words */
  hshDescription: Scalars['String']['output'];
  /** Why it failed */
  kind: HshFailureKind;
};

/**
 * A step of sending a tender to Health Supply Hub, in the order they run: each starts only once
 * the one before it is on HSH
 */
export enum HshUploadStep {
  DocumentsForSuppliers = 'DOCUMENTS_FOR_SUPPLIERS',
  Lines = 'LINES',
  TenderRequest = 'TENDER_REQUEST',
}

export type HshUserHasNoOrganisation = TestHshConnectionErrorInterface &
  UpdateHshSettingsErrorInterface & {
    __typename: 'HshUserHasNoOrganisation';
    description: Scalars['String']['output'];
  };

export type IdResponse = {
  __typename: 'IdResponse';
  id: Scalars['String']['output'];
};

/** One row of the file, as the review left it */
export type ImportTenderLineInput = {
  id: Scalars['String']['input'];
  internalComment?: InputMaybe<Scalars['String']['input']>;
  /** An item visible in the store */
  itemId: Scalars['String']['input'];
  quantity?: InputMaybe<TenderLineQuantityInput>;
  supplyConditions?: InputMaybe<Scalars['String']['input']>;
};

export type ImportTenderLineRejected = ImportTenderLinesErrorInterface & {
  __typename: 'ImportTenderLineRejected';
  description: Scalars['String']['output'];
  /** Why the row can't be added */
  error: InsertTenderLineErrorInterface;
  /** The row's line id */
  id: Scalars['String']['output'];
  /** The row's place in the input, from 0 */
  index: Scalars['Int']['output'];
};

export type ImportTenderLinesError = {
  __typename: 'ImportTenderLinesError';
  error: ImportTenderLinesErrorInterface;
};

export type ImportTenderLinesErrorInterface = {
  description: Scalars['String']['output'];
};

export type ImportTenderLinesInput = {
  /** The name of the file the rows came from, for the tender's log */
  fileName: Scalars['String']['input'];
  /** In the file's row order */
  lines: Array<ImportTenderLineInput>;
  /**
   * The name of the master list the rows came from, when they did: the tender's log names
   * it in place of the file name
   */
  masterListName?: InputMaybe<Scalars['String']['input']>;
  tenderId: Scalars['String']['input'];
};

export type ImportTenderLinesResponse =
  | ImportTenderLinesError
  | TenderLineConnector;

export type InboundInvoiceCounts = {
  __typename: 'InboundInvoiceCounts';
  created: InvoiceCountsSummary;
  notDelivered: Scalars['Int']['output'];
};

export enum InboundNodeType {
  FromPurchaseOrder = 'FROM_PURCHASE_ORDER',
  FromRequisition = 'FROM_REQUISITION',
  ManualExternal = 'MANUAL_EXTERNAL',
  ManualInternal = 'MANUAL_INTERNAL',
}

export type InboundShipmentsInProgress = UpdatePurchaseOrderErrorInterface & {
  __typename: 'InboundShipmentsInProgress';
  description: Scalars['String']['output'];
};

export type InboundShipmentsNotVerified = UpdatePurchaseOrderErrorInterface & {
  __typename: 'InboundShipmentsNotVerified';
  description: Scalars['String']['output'];
};

/** The Incoterms 2020 codes */
export enum Incoterm {
  Cfr = 'CFR',
  Cif = 'CIF',
  Cip = 'CIP',
  Cpt = 'CPT',
  Dap = 'DAP',
  Ddp = 'DDP',
  Dpu = 'DPU',
  Exw = 'EXW',
  Fas = 'FAS',
  Fca = 'FCA',
  Fob = 'FOB',
}

export type IndicatorColumnNode = {
  __typename: 'IndicatorColumnNode';
  columnNumber: Scalars['Int']['output'];
  id: Scalars['String']['output'];
  isActive: Scalars['Boolean']['output'];
  name: Scalars['String']['output'];
  value?: Maybe<IndicatorValueNode>;
  /**
   * The cell's effective type — this column's configured type, falling back
   * to its line's where the column declares none (`var` in mSupply). This is
   * the type an edit is validated against, so it is the one to render an
   * input from. Null where neither declares a type: an edit is then not
   * type-checked at all.
   */
  valueType?: Maybe<IndicatorValueTypeNode>;
};

export type IndicatorColumnNodeValueArgs = {
  customerNameId: Scalars['String']['input'];
  periodId: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type IndicatorLineNode = {
  __typename: 'IndicatorLineNode';
  columns: Array<IndicatorColumnNode>;
  customerIndicatorInfo: Array<CustomerIndicatorInformationNode>;
  line: IndicatorLineRowNode;
};

export type IndicatorLineNodeCustomerIndicatorInfoArgs = {
  periodId: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type IndicatorLineRowNode = {
  __typename: 'IndicatorLineRowNode';
  code: Scalars['String']['output'];
  id: Scalars['String']['output'];
  isActive: Scalars['Boolean']['output'];
  lineNumber: Scalars['Int']['output'];
  name: Scalars['String']['output'];
  /**
   * The line's own configured type, null where it declares none (`var` in
   * mSupply). A CELL's type is its column's `valueType`, which already
   * resolves the fallback to this one.
   */
  valueType?: Maybe<IndicatorValueTypeNode>;
};

export type IndicatorValueNode = {
  __typename: 'IndicatorValueNode';
  id: Scalars['String']['output'];
  value: Scalars['String']['output'];
};

export enum IndicatorValueTypeNode {
  Number = 'NUMBER',
  String = 'STRING',
}

export type InitialisationStatusNode = {
  __typename: 'InitialisationStatusNode';
  siteName?: Maybe<Scalars['String']['output']>;
  status: InitialisationStatusType;
};

export enum InitialisationStatusType {
  /** Fuly initialised */
  Initialised = 'INITIALISED',
  /** Sync settings were set and sync was attempted at least once */
  Initialising = 'INITIALISING',
  /** Sync settings are not set and sync was not attempted */
  PreInitialisation = 'PRE_INITIALISATION',
}

export type InitialiseAsCentralServerError = {
  __typename: 'InitialiseAsCentralServerError';
  error: InitialiseAsCentralServerErrorInterface;
};

export type InitialiseAsCentralServerErrorInterface = {
  description: Scalars['String']['output'];
};

export type InitialiseAsCentralServerInputNode = {
  adminPassword: Scalars['String']['input'];
  adminUsername: Scalars['String']['input'];
  /** Three letters, or blank for USD. */
  homeCurrencyCode?: InputMaybe<Scalars['String']['input']>;
  storeName: Scalars['String']['input'];
  /**
   * The user's date in their own time zone, for the home currency's last-changed date.
   * Without it, the server's date.
   */
  today?: InputMaybe<Scalars['NaiveDate']['input']>;
};

export type InitialiseAsCentralServerResponse =
  | InitialiseAsCentralServerError
  | StandaloneCentralInitialisedNode;

export type InitialiseSiteResponse =
  | SyncErrorNode
  | SyncErrorV7Node
  | SyncSettingsNode;

export type InsertAssetCatalogueItemError = {
  __typename: 'InsertAssetCatalogueItemError';
  error: InsertAssetCatalogueItemErrorInterface;
};

export type InsertAssetCatalogueItemErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertAssetCatalogueItemInput = {
  categoryId: Scalars['String']['input'];
  classId: Scalars['String']['input'];
  code: Scalars['String']['input'];
  id: Scalars['String']['input'];
  manufacturer?: InputMaybe<Scalars['String']['input']>;
  model: Scalars['String']['input'];
  properties?: InputMaybe<Scalars['String']['input']>;
  subCatalogue: Scalars['String']['input'];
  typeId: Scalars['String']['input'];
};

export type InsertAssetCatalogueItemResponse =
  | AssetCatalogueItemNode
  | InsertAssetCatalogueItemError;

export type InsertAssetError = {
  __typename: 'InsertAssetError';
  error: InsertAssetErrorInterface;
};

export type InsertAssetErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertAssetInput = {
  assetNumber?: InputMaybe<Scalars['String']['input']>;
  catalogueItemId?: InputMaybe<Scalars['String']['input']>;
  categoryId?: InputMaybe<Scalars['String']['input']>;
  classId?: InputMaybe<Scalars['String']['input']>;
  donorNameId?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['String']['input'];
  installationDate?: InputMaybe<Scalars['NaiveDate']['input']>;
  lockedFieldsJson?: InputMaybe<Scalars['String']['input']>;
  needsReplacement?: InputMaybe<Scalars['Boolean']['input']>;
  notes?: InputMaybe<Scalars['String']['input']>;
  properties?: InputMaybe<Scalars['String']['input']>;
  replacementDate?: InputMaybe<Scalars['NaiveDate']['input']>;
  serialNumber?: InputMaybe<Scalars['String']['input']>;
  storeId?: InputMaybe<Scalars['String']['input']>;
  typeId?: InputMaybe<Scalars['String']['input']>;
  warrantyEnd?: InputMaybe<Scalars['NaiveDate']['input']>;
  warrantyStart?: InputMaybe<Scalars['NaiveDate']['input']>;
};

export type InsertAssetLogError = {
  __typename: 'InsertAssetLogError';
  error: InsertAssetLogErrorInterface;
};

export type InsertAssetLogErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertAssetLogInput = {
  assetId: Scalars['String']['input'];
  comment?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['String']['input'];
  logDatetime?: InputMaybe<Scalars['DateTime']['input']>;
  reasonId?: InputMaybe<Scalars['String']['input']>;
  status?: InputMaybe<AssetLogStatusNodeType>;
  type?: InputMaybe<AssetLogTypeNodeType>;
};

export type InsertAssetLogReasonError = {
  __typename: 'InsertAssetLogReasonError';
  error: InsertAssetLogReasonErrorInterface;
};

export type InsertAssetLogReasonErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertAssetLogReasonInput = {
  assetLogStatus: AssetLogStatusNodeType;
  commentsRequired: Scalars['Boolean']['input'];
  id: Scalars['String']['input'];
  reason: Scalars['String']['input'];
};

export type InsertAssetLogReasonResponse =
  | AssetLogReasonNode
  | InsertAssetLogReasonError;

export type InsertAssetLogResponse = AssetLogNode | InsertAssetLogError;

export type InsertAssetResponse = AssetNode | InsertAssetError;

/** Deprecated: the input of the deprecated top-level `insertBarcode` */
export type InsertBarcodeInput = {
  gtin: Scalars['String']['input'];
  itemId: Scalars['String']['input'];
  packSize?: InputMaybe<Scalars['Float']['input']>;
};

export type InsertBarcodeResponse = BarcodeNode;

export type InsertCentralAbbreviationError = {
  __typename: 'InsertCentralAbbreviationError';
  error: InsertCentralAbbreviationErrorInterface;
};

export type InsertCentralAbbreviationErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertCentralAbbreviationInput = {
  expansion: Scalars['String']['input'];
  id: Scalars['String']['input'];
  text: Scalars['String']['input'];
};

export type InsertCentralAbbreviationResponse =
  | CentralAbbreviationNode
  | InsertCentralAbbreviationError;

export type InsertCentralCategoryInput = {
  description?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['String']['input'];
  name: Scalars['String']['input'];
  parentId?: InputMaybe<Scalars['String']['input']>;
};

export type InsertCentralCurrencyError = {
  __typename: 'InsertCentralCurrencyError';
  error: InsertCentralCurrencyErrorInterface;
};

export type InsertCentralCurrencyErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertCentralCurrencyInput = {
  code: Scalars['String']['input'];
  id: Scalars['String']['input'];
  isHomeCurrency: Scalars['Boolean']['input'];
  /** Against the home currency, whose own rate is 1. */
  rate: Scalars['Float']['input'];
};

export type InsertCentralCurrencyResponse =
  | CentralCurrencyNode
  | InsertCentralCurrencyError;

export type InsertCentralDiagnosisError = {
  __typename: 'InsertCentralDiagnosisError';
  error: InsertCentralDiagnosisErrorInterface;
};

export type InsertCentralDiagnosisErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertCentralDiagnosisInput = {
  code: Scalars['String']['input'];
  description: Scalars['String']['input'];
  id: Scalars['String']['input'];
  notes?: InputMaybe<Scalars['String']['input']>;
  /** Chosen on prescriptions until this date (not on it); none for no end. */
  validTill?: InputMaybe<Scalars['NaiveDate']['input']>;
};

export type InsertCentralDiagnosisResponse =
  | CentralDiagnosisNode
  | InsertCentralDiagnosisError;

export type InsertCentralItemDirectionInput = {
  directions: Scalars['String']['input'];
  id: Scalars['String']['input'];
  itemId: Scalars['String']['input'];
  /** Where it sorts in the item's list, lowest first. */
  priority: Scalars['Int']['input'];
};

export type InsertCentralItemInput = {
  code: Scalars['String']['input'];
  defaultPackSize: Scalars['Float']['input'];
  id: Scalars['String']['input'];
  isVaccine?: InputMaybe<Scalars['Boolean']['input']>;
  name: Scalars['String']['input'];
  restrictedLocationTypeId?: InputMaybe<Scalars['String']['input']>;
  strength?: InputMaybe<Scalars['String']['input']>;
  /** Can't change once the item is added. */
  type: ItemNodeType;
  unitId?: InputMaybe<Scalars['String']['input']>;
  universalCode?: InputMaybe<Scalars['String']['input']>;
  /** Only a vaccine has doses. */
  vaccineDoses?: InputMaybe<Scalars['Int']['input']>;
  /** Left out, not assigned. */
  venCategory?: InputMaybe<VenCategoryType>;
  volumePerPack?: InputMaybe<Scalars['Float']['input']>;
};

export type InsertCentralItemResponse = CentralItemError | CentralItemNode;

export type InsertCentralItemStoreJoinInput = {
  /** One of the store's locations. */
  defaultLocationId?: InputMaybe<Scalars['String']['input']>;
  defaultSellPricePerPack: Scalars['Float']['input'];
  id: Scalars['String']['input'];
  ignoreForOrders: Scalars['Boolean']['input'];
  itemId: Scalars['String']['input'];
  margin: Scalars['Float']['input'];
  /** The store the settings are for (not the one the admin is logged in to). */
  storeId: Scalars['String']['input'];
};

export type InsertCentralItemWarningJoinInput = {
  id: Scalars['String']['input'];
  itemId: Scalars['String']['input'];
  priority: Scalars['Boolean']['input'];
  warningId: Scalars['String']['input'];
};

export type InsertCentralLocationTypeError = {
  __typename: 'InsertCentralLocationTypeError';
  error: InsertCentralLocationTypeErrorInterface;
};

export type InsertCentralLocationTypeErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertCentralLocationTypeInput = {
  code: Scalars['String']['input'];
  id: Scalars['String']['input'];
  maxTemperature: Scalars['Float']['input'];
  minTemperature: Scalars['Float']['input'];
  name: Scalars['String']['input'];
};

export type InsertCentralLocationTypeResponse =
  | CentralLocationTypeNode
  | InsertCentralLocationTypeError;

export type InsertCentralMasterListError = {
  __typename: 'InsertCentralMasterListError';
  error: InsertCentralMasterListErrorInterface;
};

export type InsertCentralMasterListErrorInterface = {
  description: Scalars['String']['output'];
};

/** A new list is active. */
export type InsertCentralMasterListInput = {
  code?: InputMaybe<Scalars['String']['input']>;
  description?: InputMaybe<Scalars['String']['input']>;
  discountPercentage?: InputMaybe<Scalars['Float']['input']>;
  id: Scalars['String']['input'];
  /** `false` if left out. */
  isDefaultPriceList?: InputMaybe<Scalars['Boolean']['input']>;
  name: Scalars['String']['input'];
};

export type InsertCentralMasterListLineError = {
  __typename: 'InsertCentralMasterListLineError';
  error: InsertCentralMasterListLineErrorInterface;
};

export type InsertCentralMasterListLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertCentralMasterListLineInput = {
  id: Scalars['String']['input'];
  itemId: Scalars['String']['input'];
  masterListId: Scalars['String']['input'];
  pricePerUnit?: InputMaybe<Scalars['Float']['input']>;
};

export type InsertCentralMasterListLineResponse =
  | CentralMasterListLineNode
  | InsertCentralMasterListLineError;

export type InsertCentralMasterListNameJoinError = {
  __typename: 'InsertCentralMasterListNameJoinError';
  error: InsertCentralMasterListNameJoinErrorInterface;
};

export type InsertCentralMasterListNameJoinErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertCentralMasterListNameJoinInput = {
  id: Scalars['String']['input'];
  masterListId: Scalars['String']['input'];
  nameId: Scalars['String']['input'];
};

export type InsertCentralMasterListNameJoinResponse =
  | CentralMasterListNameJoinNode
  | InsertCentralMasterListNameJoinError;

export type InsertCentralMasterListResponse =
  | CentralMasterListNode
  | InsertCentralMasterListError;

export type InsertCentralNameError = {
  __typename: 'InsertCentralNameError';
  error: InsertCentralNameErrorInterface;
};

export type InsertCentralNameErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertCentralNameInput = {
  address1?: InputMaybe<Scalars['String']['input']>;
  address2?: InputMaybe<Scalars['String']['input']>;
  chargeCode?: InputMaybe<Scalars['String']['input']>;
  code: Scalars['String']['input'];
  comment?: InputMaybe<Scalars['String']['input']>;
  country?: InputMaybe<Scalars['String']['input']>;
  currencyId?: InputMaybe<Scalars['String']['input']>;
  /** JSON text. */
  customData?: InputMaybe<Scalars['String']['input']>;
  email?: InputMaybe<Scalars['String']['input']>;
  /** 0.1 or more. */
  freightFactor?: InputMaybe<Scalars['Float']['input']>;
  hshCode?: InputMaybe<Scalars['String']['input']>;
  hshName?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['String']['input'];
  isCustomer?: Scalars['Boolean']['input'];
  isDonor?: Scalars['Boolean']['input'];
  isManufacturer?: Scalars['Boolean']['input'];
  isSupplier?: Scalars['Boolean']['input'];
  margin?: InputMaybe<Scalars['Float']['input']>;
  name: Scalars['String']['input'];
  onHold?: Scalars['Boolean']['input'];
  phone?: InputMaybe<Scalars['String']['input']>;
  supplyingStoreId?: InputMaybe<Scalars['String']['input']>;
  /** Not `STORE`: a store's name is added with its store. */
  type: CentralNameType;
  website?: InputMaybe<Scalars['String']['input']>;
};

export type InsertCentralNameResponse =
  | CentralNameNode
  | InsertCentralNameError;

export type InsertCentralNameStoreJoinInput = {
  id: Scalars['String']['input'];
  nameId: Scalars['String']['input'];
  /** The name's own when left out. */
  nameIsCustomer?: InputMaybe<Scalars['Boolean']['input']>;
  /** The name's own when left out. */
  nameIsSupplier?: InputMaybe<Scalars['Boolean']['input']>;
  /** The store that is to see the name. */
  storeId: Scalars['String']['input'];
};

export type InsertCentralReasonOptionError = {
  __typename: 'InsertCentralReasonOptionError';
  error: InsertCentralReasonOptionErrorInterface;
};

export type InsertCentralReasonOptionErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertCentralReasonOptionInput = {
  id: Scalars['String']['input'];
  reason: Scalars['String']['input'];
  type: ReasonOptionNodeType;
};

export type InsertCentralReasonOptionResponse =
  | CentralReasonOptionNode
  | InsertCentralReasonOptionError;

export type InsertCentralStoreError = {
  __typename: 'InsertCentralStoreError';
  error: InsertCentralStoreErrorInterface;
};

export type InsertCentralStoreErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertCentralStoreInput = {
  /** The store's code, which its name has too. */
  code: Scalars['String']['input'];
  id: Scalars['String']['input'];
  name: Scalars['String']['input'];
  /** The id of the store's name row; a new one when left out. */
  nameId?: InputMaybe<Scalars['String']['input']>;
  siteId: Scalars['Int']['input'];
  storeMode: CentralStoreMode;
  supplyingStoreId?: InputMaybe<Scalars['String']['input']>;
};

export type InsertCentralStoreResponse =
  | CentralStoreNode
  | InsertCentralStoreError;

export type InsertCentralUnitError = {
  __typename: 'InsertCentralUnitError';
  error: InsertCentralUnitErrorInterface;
};

export type InsertCentralUnitErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertCentralUnitInput = {
  description?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['String']['input'];
  /** Where the unit sorts in lists, lowest first. */
  index: Scalars['Int']['input'];
  name: Scalars['String']['input'];
};

export type InsertCentralUnitResponse =
  | CentralUnitNode
  | InsertCentralUnitError;

export type InsertCentralUserInput = {
  email?: InputMaybe<Scalars['String']['input']>;
  firstName?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['String']['input'];
  /** A new user can log in unless this says otherwise. */
  isActive?: InputMaybe<Scalars['Boolean']['input']>;
  jobTitle?: InputMaybe<Scalars['String']['input']>;
  language: LanguageTypeNode;
  lastName?: InputMaybe<Scalars['String']['input']>;
  password: Scalars['String']['input'];
  phoneNumber?: InputMaybe<Scalars['String']['input']>;
  username: Scalars['String']['input'];
};

export type InsertCentralVvmStatusError = {
  __typename: 'InsertCentralVVMStatusError';
  error: InsertCentralVvmStatusErrorInterface;
};

export type InsertCentralVvmStatusErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertCentralVvmStatusInput = {
  code: Scalars['String']['input'];
  description: Scalars['String']['input'];
  id: Scalars['String']['input'];
  /** The order stock is picked in, lowest first. */
  priority: Scalars['Int']['input'];
  reasonId?: InputMaybe<Scalars['String']['input']>;
  unusable: Scalars['Boolean']['input'];
};

export type InsertCentralVvmStatusResponse =
  | CentralVvmStatusNode
  | InsertCentralVvmStatusError;

export type InsertCentralWarningInput = {
  code: Scalars['String']['input'];
  id: Scalars['String']['input'];
  warningText: Scalars['String']['input'];
};

export type InsertClinicianInput = {
  code: Scalars['String']['input'];
  firstName?: InputMaybe<Scalars['String']['input']>;
  gender?: InputMaybe<GenderTypeNode>;
  id: Scalars['String']['input'];
  initials: Scalars['String']['input'];
  lastName: Scalars['String']['input'];
  mobile?: InputMaybe<Scalars['String']['input']>;
};

export type InsertConfirmedBarcodeInput = {
  /** As scanned or typed; the server puts it in standard form */
  barcode: Scalars['String']['input'];
  itemId: Scalars['String']['input'];
  /** Add a packaging variant with the barcode to this item variant of the item */
  itemVariantId?: InputMaybe<Scalars['String']['input']>;
  manufacturerId?: InputMaybe<Scalars['String']['input']>;
  packSize?: InputMaybe<Scalars['Float']['input']>;
  /** Put the barcode on this packaging variant of the item, which has none yet */
  packagingVariantId?: InputMaybe<Scalars['String']['input']>;
};

export type InsertContactFormInput = {
  body: Scalars['String']['input'];
  contactType: ContactFormNodeType;
  id: Scalars['String']['input'];
  replyEmail: Scalars['String']['input'];
};

export type InsertContactFormResponse = InsertResponse;

export type InsertContactTraceInput = {
  /** Contact trace document data */
  data: Scalars['JSON']['input'];
  /** The patient ID the contact belongs to */
  patientId: Scalars['String']['input'];
  /** The schema id used for the encounter data */
  schemaId: Scalars['String']['input'];
  /** The contact trace document type */
  type: Scalars['String']['input'];
};

export type InsertContactTraceResponse = ContactTraceNode;

export type InsertCustomerReturnError = {
  __typename: 'InsertCustomerReturnError';
  error: InsertCustomerReturnErrorInterface;
};

export type InsertCustomerReturnErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertCustomerReturnResponse =
  | InsertCustomerReturnError
  | InvoiceNode;

export type InsertDemographicIndicatorError = {
  __typename: 'InsertDemographicIndicatorError';
  error: InsertDemographicIndicatorErrorInterface;
};

export type InsertDemographicIndicatorErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertDemographicIndicatorInput = {
  basePopulation?: InputMaybe<Scalars['Int']['input']>;
  baseYear: Scalars['Int']['input'];
  id: Scalars['String']['input'];
  name?: InputMaybe<Scalars['String']['input']>;
  populationPercentage?: InputMaybe<Scalars['Float']['input']>;
  year1Projection?: InputMaybe<Scalars['Int']['input']>;
  year2Projection?: InputMaybe<Scalars['Int']['input']>;
  year3Projection?: InputMaybe<Scalars['Int']['input']>;
  year4Projection?: InputMaybe<Scalars['Int']['input']>;
  year5Projection?: InputMaybe<Scalars['Int']['input']>;
};

export type InsertDemographicIndicatorResponse =
  | DemographicIndicatorNode
  | InsertDemographicIndicatorError;

export type InsertDemographicProjectionError = {
  __typename: 'InsertDemographicProjectionError';
  error: InsertDemographicProjectionErrorInterface;
};

export type InsertDemographicProjectionErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertDemographicProjectionInput = {
  baseYear: Scalars['Int']['input'];
  id: Scalars['String']['input'];
  year1?: InputMaybe<Scalars['Float']['input']>;
  year2?: InputMaybe<Scalars['Float']['input']>;
  year3?: InputMaybe<Scalars['Float']['input']>;
  year4?: InputMaybe<Scalars['Float']['input']>;
  year5?: InputMaybe<Scalars['Float']['input']>;
};

export type InsertDemographicProjectionResponse =
  | DemographicProjectionNode
  | InsertDemographicProjectionError;

export type InsertDocumentRegistryInput = {
  category: DocumentRegistryCategoryNode;
  contextId: Scalars['String']['input'];
  documentType: Scalars['String']['input'];
  formSchemaId: Scalars['String']['input'];
  id: Scalars['String']['input'];
  name?: InputMaybe<Scalars['String']['input']>;
};

export type InsertDocumentResponse = DocumentRegistryNode;

export type InsertEncounterInput = {
  /** Encounter document data */
  data: Scalars['JSON']['input'];
  patientId: Scalars['String']['input'];
  /** The schema id used for the encounter data */
  schemaId: Scalars['String']['input'];
  /** The encounter type */
  type: Scalars['String']['input'];
};

export type InsertEncounterResponse = EncounterNode;

export type InsertErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertFormSchemaInput = {
  id: Scalars['String']['input'];
  jsonSchema: Scalars['JSON']['input'];
  type: Scalars['String']['input'];
  uiSchema: Scalars['JSON']['input'];
};

export type InsertFormSchemaResponse = FormSchemaNode;

export type InsertFromInternalOrderResponse = InvoiceLineNode;

export type InsertFromResponseRequisitionError = {
  __typename: 'InsertFromResponseRequisitionError';
  error: InsertFromResponseRequisitionErrorInterface;
};

export type InsertFromResponseRequisitionErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertFromResponseRequisitionInput = {
  comment?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['String']['input'];
  otherPartyId: Scalars['String']['input'];
  responseRequisitionId: Scalars['String']['input'];
  status?: InputMaybe<InsertFromResponseStatusInput>;
};

export type InsertFromResponseRequisitionResponse =
  | InsertFromResponseRequisitionError
  | RequisitionNode;

export enum InsertFromResponseStatusInput {
  Draft = 'DRAFT',
  Sent = 'SENT',
}

export type InsertHelpDocumentError = {
  __typename: 'InsertHelpDocumentError';
  error: InsertHelpDocumentErrorInterface;
};

export type InsertHelpDocumentErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertHelpDocumentInput = {
  id: Scalars['String']['input'];
  title: Scalars['String']['input'];
};

export type InsertHelpDocumentResponse =
  | HelpDocumentNode
  | InsertHelpDocumentError;

export type InsertInboundShipmentError = {
  __typename: 'InsertInboundShipmentError';
  error: InsertInboundShipmentErrorInterface;
};

export type InsertInboundShipmentErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertInboundShipmentInput = {
  colour?: InputMaybe<Scalars['String']['input']>;
  comment?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['String']['input'];
  insertLinesFromPurchaseOrder?: InputMaybe<Scalars['Boolean']['input']>;
  onHold?: InputMaybe<Scalars['Boolean']['input']>;
  otherPartyId: Scalars['String']['input'];
  purchaseOrderId?: InputMaybe<Scalars['String']['input']>;
  requisitionId?: InputMaybe<Scalars['String']['input']>;
  theirReference?: InputMaybe<Scalars['String']['input']>;
};

export type InsertInboundShipmentLineError = {
  __typename: 'InsertInboundShipmentLineError';
  error: InsertInboundShipmentLineErrorInterface;
};

export type InsertInboundShipmentLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertInboundShipmentLineFromInternalOrderLineInput = {
  invoiceId: Scalars['String']['input'];
  requisitionLineId: Scalars['String']['input'];
};

export type InsertInboundShipmentLineFromInternalOrderLineResponseWithId = {
  __typename: 'InsertInboundShipmentLineFromInternalOrderLineResponseWithId';
  id: Scalars['String']['output'];
  response: InsertFromInternalOrderResponse;
};

export type InsertInboundShipmentLineInput = {
  /**
   * The barcode scanned or typed for the line, as read; recorded on the line
   * and its stock. Doesn't propose a barcode (see `proposeBarcode`).
   */
  barcode?: InputMaybe<Scalars['String']['input']>;
  batch?: InputMaybe<Scalars['String']['input']>;
  campaignId?: InputMaybe<Scalars['String']['input']>;
  costPricePerPack: Scalars['Float']['input'];
  donorId?: InputMaybe<Scalars['String']['input']>;
  expiryDate?: InputMaybe<Scalars['NaiveDate']['input']>;
  id: Scalars['String']['input'];
  invoiceId: Scalars['String']['input'];
  itemId: Scalars['String']['input'];
  itemVariantId?: InputMaybe<Scalars['String']['input']>;
  location?: InputMaybe<NullableStringUpdate>;
  manufactureDate?: InputMaybe<Scalars['NaiveDate']['input']>;
  manufacturerId?: InputMaybe<Scalars['String']['input']>;
  note?: InputMaybe<Scalars['String']['input']>;
  numberOfPacks: Scalars['Float']['input'];
  packSize: Scalars['Float']['input'];
  programId?: InputMaybe<Scalars['String']['input']>;
  purchaseOrderLineId?: InputMaybe<Scalars['String']['input']>;
  reasonOptionId?: InputMaybe<Scalars['String']['input']>;
  sellPricePerPack: Scalars['Float']['input'];
  shippedNumberOfPacks?: InputMaybe<Scalars['Float']['input']>;
  shippedPackSize?: InputMaybe<Scalars['Float']['input']>;
  /**
   * The new line's authorisation state, on a purchase-order-linked shipment
   * whose store requires line authorisation (omitted: Pending); ignored on
   * any other line. Passed or Rejected needs the authorise permission on any
   * external line, including one that ignores it.
   */
  status?: InputMaybe<InvoiceLineStatusType>;
  taxPercentage?: InputMaybe<Scalars['Float']['input']>;
  totalBeforeTax?: InputMaybe<Scalars['Float']['input']>;
  volumePerPack?: InputMaybe<Scalars['Float']['input']>;
  vvmStatusId?: InputMaybe<Scalars['String']['input']>;
};

export type InsertInboundShipmentLineResponse =
  | InsertInboundShipmentLineError
  | InvoiceLineNode;

export type InsertInboundShipmentLineResponseWithId = {
  __typename: 'InsertInboundShipmentLineResponseWithId';
  id: Scalars['String']['output'];
  response: InsertInboundShipmentLineResponse;
};

export type InsertInboundShipmentResponse =
  | InsertInboundShipmentError
  | InvoiceNode;

export type InsertInboundShipmentResponseWithId = {
  __typename: 'InsertInboundShipmentResponseWithId';
  id: Scalars['String']['output'];
  response: InsertInboundShipmentResponse;
};

export type InsertInboundShipmentServiceLineError = {
  __typename: 'InsertInboundShipmentServiceLineError';
  error: InsertInboundShipmentServiceLineErrorInterface;
};

export type InsertInboundShipmentServiceLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertInboundShipmentServiceLineInput = {
  id: Scalars['String']['input'];
  invoiceId: Scalars['String']['input'];
  itemId?: InputMaybe<Scalars['String']['input']>;
  name?: InputMaybe<Scalars['String']['input']>;
  note?: InputMaybe<Scalars['String']['input']>;
  taxPercentage?: InputMaybe<Scalars['Float']['input']>;
  totalBeforeTax: Scalars['Float']['input'];
};

export type InsertInboundShipmentServiceLineResponse =
  | InsertInboundShipmentServiceLineError
  | InvoiceLineNode;

export type InsertInboundShipmentServiceLineResponseWithId = {
  __typename: 'InsertInboundShipmentServiceLineResponseWithId';
  id: Scalars['String']['output'];
  response: InsertInboundShipmentServiceLineResponse;
};

export type InsertInsuranceInput = {
  discountPercentage: Scalars['Float']['input'];
  expiryDate: Scalars['NaiveDate']['input'];
  id: Scalars['String']['input'];
  insuranceProviderId: Scalars['String']['input'];
  isActive: Scalars['Boolean']['input'];
  nameId: Scalars['String']['input'];
  nameOfInsured?: InputMaybe<Scalars['String']['input']>;
  policyNumberFamily: Scalars['String']['input'];
  policyNumberPerson: Scalars['String']['input'];
  policyType: InsurancePolicyNodeType;
};

export type InsertInsuranceResponse = IdResponse;

export type InsertInventoryAdjustmentErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertLocationError = {
  __typename: 'InsertLocationError';
  error: InsertLocationErrorInterface;
};

export type InsertLocationErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertLocationInput = {
  code: Scalars['String']['input'];
  id: Scalars['String']['input'];
  locationTypeId?: InputMaybe<Scalars['String']['input']>;
  name?: InputMaybe<Scalars['String']['input']>;
  onHold?: InputMaybe<Scalars['Boolean']['input']>;
  volume?: InputMaybe<Scalars['Float']['input']>;
};

export type InsertLocationResponse = InsertLocationError | LocationNode;

export type InsertOutboundShipmentError = {
  __typename: 'InsertOutboundShipmentError';
  error: InsertErrorInterface;
};

export type InsertOutboundShipmentInput = {
  colour?: InputMaybe<Scalars['String']['input']>;
  comment?: InputMaybe<Scalars['String']['input']>;
  /** The new invoice id provided by the client */
  id: Scalars['String']['input'];
  onHold?: InputMaybe<Scalars['Boolean']['input']>;
  /** The other party must be a customer of the current store */
  otherPartyId: Scalars['String']['input'];
  theirReference?: InputMaybe<Scalars['String']['input']>;
};

export type InsertOutboundShipmentLineError = {
  __typename: 'InsertOutboundShipmentLineError';
  error: InsertOutboundShipmentLineErrorInterface;
};

export type InsertOutboundShipmentLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertOutboundShipmentLineInput = {
  id: Scalars['String']['input'];
  invoiceId: Scalars['String']['input'];
  numberOfPacks: Scalars['Float']['input'];
  stockLineId: Scalars['String']['input'];
  taxPercentage?: InputMaybe<Scalars['Float']['input']>;
  vvmStatusId?: InputMaybe<Scalars['String']['input']>;
};

export type InsertOutboundShipmentLineResponse =
  | InsertOutboundShipmentLineError
  | InvoiceLineNode;

export type InsertOutboundShipmentLineResponseWithId = {
  __typename: 'InsertOutboundShipmentLineResponseWithId';
  id: Scalars['String']['output'];
  response: InsertOutboundShipmentLineResponse;
};

export type InsertOutboundShipmentResponse =
  | InsertOutboundShipmentError
  | InvoiceNode
  | NodeError;

export type InsertOutboundShipmentResponseWithId = {
  __typename: 'InsertOutboundShipmentResponseWithId';
  id: Scalars['String']['output'];
  response: InsertOutboundShipmentResponse;
};

export type InsertOutboundShipmentServiceLineError = {
  __typename: 'InsertOutboundShipmentServiceLineError';
  error: InsertOutboundShipmentServiceLineErrorInterface;
};

export type InsertOutboundShipmentServiceLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertOutboundShipmentServiceLineInput = {
  id: Scalars['String']['input'];
  invoiceId: Scalars['String']['input'];
  itemId?: InputMaybe<Scalars['String']['input']>;
  name?: InputMaybe<Scalars['String']['input']>;
  note?: InputMaybe<Scalars['String']['input']>;
  taxPercentage?: InputMaybe<Scalars['Float']['input']>;
  totalBeforeTax: Scalars['Float']['input'];
};

export type InsertOutboundShipmentServiceLineResponse =
  | InsertOutboundShipmentServiceLineError
  | InvoiceLineNode;

export type InsertOutboundShipmentServiceLineResponseWithId = {
  __typename: 'InsertOutboundShipmentServiceLineResponseWithId';
  id: Scalars['String']['output'];
  response: InsertOutboundShipmentServiceLineResponse;
};

export type InsertOutboundShipmentUnallocatedLineError = {
  __typename: 'InsertOutboundShipmentUnallocatedLineError';
  error: InsertOutboundShipmentUnallocatedLineErrorInterface;
};

export type InsertOutboundShipmentUnallocatedLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertOutboundShipmentUnallocatedLineInput = {
  id: Scalars['String']['input'];
  invoiceId: Scalars['String']['input'];
  itemId: Scalars['String']['input'];
  quantity: Scalars['Int']['input'];
};

export type InsertOutboundShipmentUnallocatedLineResponse =
  | InsertOutboundShipmentUnallocatedLineError
  | InvoiceLineNode;

export type InsertOutboundShipmentUnallocatedLineResponseWithId = {
  __typename: 'InsertOutboundShipmentUnallocatedLineResponseWithId';
  id: Scalars['String']['output'];
  response: InsertOutboundShipmentUnallocatedLineResponse;
};

export type InsertPatientInput = {
  address1?: InputMaybe<Scalars['String']['input']>;
  code: Scalars['String']['input'];
  code2?: InputMaybe<Scalars['String']['input']>;
  dateOfBirth?: InputMaybe<Scalars['NaiveDate']['input']>;
  dateOfDeath?: InputMaybe<Scalars['NaiveDate']['input']>;
  firstName?: InputMaybe<Scalars['String']['input']>;
  gender?: InputMaybe<GenderTypeNode>;
  id: Scalars['String']['input'];
  isDeceased?: InputMaybe<Scalars['Boolean']['input']>;
  lastName?: InputMaybe<Scalars['String']['input']>;
  nextOfKinId?: InputMaybe<Scalars['String']['input']>;
  nextOfKinName?: InputMaybe<Scalars['String']['input']>;
  phone?: InputMaybe<Scalars['String']['input']>;
};

export type InsertPatientResponse = PatientNode;

export type InsertPluginDataInput = {
  data: Scalars['String']['input'];
  dataIdentifier: Scalars['String']['input'];
  /** Optional plugin-controlled timestamp. */
  datetime?: InputMaybe<Scalars['DateTime']['input']>;
  id: Scalars['String']['input'];
  pluginCode: Scalars['String']['input'];
  relatedRecordId?: InputMaybe<Scalars['String']['input']>;
  storeId?: InputMaybe<Scalars['String']['input']>;
};

export type InsertPluginDataResponse = PluginDataNode;

export type InsertPrescriptionInput = {
  clinicianId?: InputMaybe<Scalars['String']['input']>;
  diagnosisId?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['String']['input'];
  patientId: Scalars['String']['input'];
  prescriptionDate?: InputMaybe<Scalars['DateTime']['input']>;
  programId?: InputMaybe<Scalars['String']['input']>;
  theirReference?: InputMaybe<Scalars['String']['input']>;
};

export type InsertPrescriptionLineError = {
  __typename: 'InsertPrescriptionLineError';
  error: InsertPrescriptionLineErrorInterface;
};

export type InsertPrescriptionLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertPrescriptionLineInput = {
  id: Scalars['String']['input'];
  invoiceId: Scalars['String']['input'];
  note?: InputMaybe<Scalars['String']['input']>;
  numberOfPacks: Scalars['Float']['input'];
  stockLineId: Scalars['String']['input'];
};

export type InsertPrescriptionLineResponse =
  | InsertPrescriptionLineError
  | InvoiceLineNode;

export type InsertPrescriptionLineResponseWithId = {
  __typename: 'InsertPrescriptionLineResponseWithId';
  id: Scalars['String']['output'];
  response: InsertPrescriptionLineResponse;
};

export type InsertPrescriptionRequestInput = {
  clinicianId?: InputMaybe<Scalars['String']['input']>;
  diagnosisId?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['String']['input'];
  patientId: Scalars['String']['input'];
  prescriptionDatetime?: InputMaybe<Scalars['DateTime']['input']>;
};

export type InsertPrescriptionRequestResponse = PrescriptionRequestNode;

export type InsertPrescriptionResponse = InvoiceNode;

export type InsertPrescriptionResponseWithId = {
  __typename: 'InsertPrescriptionResponseWithId';
  id: Scalars['String']['output'];
  response: InsertPrescriptionResponse;
};

export type InsertPrescriptionServiceLineError = {
  __typename: 'InsertPrescriptionServiceLineError';
  error: InsertPrescriptionServiceLineErrorInterface;
};

export type InsertPrescriptionServiceLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertPrescriptionServiceLineInput = {
  id: Scalars['String']['input'];
  invoiceId: Scalars['String']['input'];
  /** Defaults to the default service item */
  itemId?: InputMaybe<Scalars['String']['input']>;
  name?: InputMaybe<Scalars['String']['input']>;
  note?: InputMaybe<Scalars['String']['input']>;
  taxPercentage?: InputMaybe<Scalars['Float']['input']>;
  totalBeforeTax: Scalars['Float']['input'];
};

export type InsertPrescriptionServiceLineResponse =
  | InsertPrescriptionServiceLineError
  | InvoiceLineNode;

export type InsertPrescriptionServiceLineResponseWithId = {
  __typename: 'InsertPrescriptionServiceLineResponseWithId';
  id: Scalars['String']['output'];
  response: InsertPrescriptionServiceLineResponse;
};

export type InsertPrinterInput = {
  address: Scalars['String']['input'];
  description: Scalars['String']['input'];
  id: Scalars['String']['input'];
  labelHeight: Scalars['Int']['input'];
  labelWidth: Scalars['Int']['input'];
  port: Scalars['Int']['input'];
};

export type InsertPrinterResponse = PrinterNode;

export type InsertProgramEnrolmentInput = {
  /** Program document data */
  data: Scalars['JSON']['input'];
  patientId: Scalars['String']['input'];
  /** The schema id used for the program data */
  schemaId: Scalars['String']['input'];
  /** The program type */
  type: Scalars['String']['input'];
};

export type InsertProgramEnrolmentResponse = ProgramEnrolmentNode;

export type InsertProgramPatientInput = {
  /** Patient document data */
  data: Scalars['JSON']['input'];
  /** The schema id used for the patient data */
  schemaId: Scalars['String']['input'];
};

export type InsertProgramPatientResponse = PatientNode;

export type InsertProgramRequestRequisitionError = {
  __typename: 'InsertProgramRequestRequisitionError';
  error: InsertProgramRequestRequisitionErrorInterface;
};

export type InsertProgramRequestRequisitionErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertProgramRequestRequisitionInput = {
  colour?: InputMaybe<Scalars['String']['input']>;
  comment?: InputMaybe<Scalars['String']['input']>;
  /** Defaults to 2 weeks from now */
  expectedDeliveryDate?: InputMaybe<Scalars['NaiveDate']['input']>;
  id: Scalars['String']['input'];
  otherPartyId: Scalars['String']['input'];
  periodId: Scalars['String']['input'];
  programOrderTypeId: Scalars['String']['input'];
  theirReference?: InputMaybe<Scalars['String']['input']>;
};

export type InsertProgramRequestRequisitionResponse =
  | InsertProgramRequestRequisitionError
  | RequisitionNode;

export type InsertProgramResponseRequisitionError = {
  __typename: 'InsertProgramResponseRequisitionError';
  error: InsertProgramResponseRequisitionErrorInterface;
};

export type InsertProgramResponseRequisitionErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertProgramResponseRequisitionInput = {
  id: Scalars['String']['input'];
  otherPartyId: Scalars['String']['input'];
  periodId: Scalars['String']['input'];
  programOrderTypeId: Scalars['String']['input'];
};

export type InsertProgramResponseRequisitionResponse =
  | InsertProgramResponseRequisitionError
  | RequisitionNode;

export type InsertPurchaseOrderInput = {
  id: Scalars['String']['input'];
  supplierId: Scalars['String']['input'];
};

export type InsertPurchaseOrderLineError = {
  __typename: 'InsertPurchaseOrderLineError';
  error: InsertPurchaseOrderLineErrorInterface;
};

export type InsertPurchaseOrderLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertPurchaseOrderLineInput = {
  comment?: InputMaybe<Scalars['String']['input']>;
  expectedDeliveryDate?: InputMaybe<Scalars['NaiveDate']['input']>;
  id: Scalars['String']['input'];
  itemIdOrCode: Scalars['String']['input'];
  manufacturerId?: InputMaybe<Scalars['String']['input']>;
  note?: InputMaybe<Scalars['String']['input']>;
  pricePerPackAfterDiscount?: InputMaybe<Scalars['Float']['input']>;
  pricePerPackBeforeDiscount?: InputMaybe<Scalars['Float']['input']>;
  purchaseOrderId: Scalars['String']['input'];
  requestedDeliveryDate?: InputMaybe<Scalars['NaiveDate']['input']>;
  requestedNumberOfUnits?: InputMaybe<Scalars['Float']['input']>;
  requestedPackSize?: InputMaybe<Scalars['Float']['input']>;
  supplierItemCode?: InputMaybe<Scalars['String']['input']>;
  unit?: InputMaybe<Scalars['String']['input']>;
};

export type InsertPurchaseOrderLineResponse =
  | IdResponse
  | InsertPurchaseOrderLineError;

export type InsertPurchaseOrderResponse = IdResponse;

export type InsertRepackError = {
  __typename: 'InsertRepackError';
  error: InsertRepackErrorInterface;
};

export type InsertRepackErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertRepackInput = {
  newLocationId?: InputMaybe<Scalars['String']['input']>;
  newPackSize: Scalars['Float']['input'];
  numberOfPacks: Scalars['Float']['input'];
  stockLineId: Scalars['String']['input'];
};

export type InsertRepackResponse = InsertRepackError | InvoiceNode;

export type InsertRequestRequisitionError = {
  __typename: 'InsertRequestRequisitionError';
  error: InsertRequestRequisitionErrorInterface;
};

export type InsertRequestRequisitionErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertRequestRequisitionInput = {
  colour?: InputMaybe<Scalars['String']['input']>;
  comment?: InputMaybe<Scalars['String']['input']>;
  /** Defaults to 2 weeks from now */
  expectedDeliveryDate?: InputMaybe<Scalars['NaiveDate']['input']>;
  id: Scalars['String']['input'];
  /**
   * Starts the order with a line for every item on this master list, each requesting its
   * suggested quantity. Created in one step: if the lines can't be added, no order is created
   */
  masterListId?: InputMaybe<Scalars['String']['input']>;
  /**
   * Defaults to the store's supply interval + safety buffer, or 1 month on a store whose
   * facility record carries no supply interval. Ignored, the store's supply interval +
   * safety buffer taken instead, where the store's `canChangeTargetMonthsOfStock`
   * preference is off and it has a supply interval
   */
  maxMonthsOfStock?: InputMaybe<Scalars['Float']['input']>;
  minMonthsOfStock: Scalars['Float']['input'];
  otherPartyId: Scalars['String']['input'];
  theirReference?: InputMaybe<Scalars['String']['input']>;
};

export type InsertRequestRequisitionLineError = {
  __typename: 'InsertRequestRequisitionLineError';
  error: InsertRequestRequisitionLineErrorInterface;
};

export type InsertRequestRequisitionLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertRequestRequisitionLineInput = {
  id: Scalars['String']['input'];
  itemId: Scalars['String']['input'];
  requisitionId: Scalars['String']['input'];
};

export type InsertRequestRequisitionLineResponse =
  | InsertRequestRequisitionLineError
  | RequisitionLineNode;

export type InsertRequestRequisitionLineResponseWithId = {
  __typename: 'InsertRequestRequisitionLineResponseWithId';
  id: Scalars['String']['output'];
  response: InsertRequestRequisitionLineResponse;
};

export type InsertRequestRequisitionResponse =
  | InsertRequestRequisitionError
  | RequisitionNode;

export type InsertRequestRequisitionResponseWithId = {
  __typename: 'InsertRequestRequisitionResponseWithId';
  id: Scalars['String']['output'];
  response: InsertRequestRequisitionResponse;
};

export type InsertResponse = {
  __typename: 'InsertResponse';
  id: Scalars['String']['output'];
};

export type InsertResponseRequisitionError = {
  __typename: 'InsertResponseRequisitionError';
  error: InsertResponseRequisitionErrorInterface;
};

export type InsertResponseRequisitionErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertResponseRequisitionInput = {
  id: Scalars['String']['input'];
  maxMonthsOfStock: Scalars['Float']['input'];
  minMonthsOfStock: Scalars['Float']['input'];
  otherPartyId: Scalars['String']['input'];
};

export type InsertResponseRequisitionLineError = {
  __typename: 'InsertResponseRequisitionLineError';
  error: InsertResponseRequisitionLineErrorInterface;
};

export type InsertResponseRequisitionLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertResponseRequisitionLineInput = {
  id: Scalars['String']['input'];
  itemId: Scalars['String']['input'];
  requisitionId: Scalars['String']['input'];
};

export type InsertResponseRequisitionLineResponse =
  | InsertResponseRequisitionLineError
  | RequisitionLineNode;

export type InsertResponseRequisitionResponse =
  | InsertResponseRequisitionError
  | RequisitionNode;

export type InsertRnRFormInput = {
  id: Scalars['String']['input'];
  periodId: Scalars['String']['input'];
  programId: Scalars['String']['input'];
  supplierId: Scalars['String']['input'];
};

export type InsertRnRFormResponse = RnRFormNode;

export type InsertStockLineError = {
  __typename: 'InsertStockLineError';
  error: InsertStockLineErrorInterface;
};

export type InsertStockLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertStockLineInput = {
  /** Empty barcode will unlink barcode from StockLine */
  barcode?: InputMaybe<Scalars['String']['input']>;
  batch?: InputMaybe<Scalars['String']['input']>;
  campaignId?: InputMaybe<Scalars['String']['input']>;
  costPricePerPack: Scalars['Float']['input'];
  donorId?: InputMaybe<Scalars['String']['input']>;
  expiryDate?: InputMaybe<Scalars['NaiveDate']['input']>;
  id: Scalars['String']['input'];
  /** @deprecated Since 2.8.0. Use reason_option_id */
  inventoryAdjustmentReasonId?: InputMaybe<Scalars['String']['input']>;
  itemId: Scalars['String']['input'];
  itemVariantId?: InputMaybe<Scalars['String']['input']>;
  location?: InputMaybe<NullableStringUpdate>;
  manufactureDate?: InputMaybe<Scalars['NaiveDate']['input']>;
  manufacturerId?: InputMaybe<Scalars['String']['input']>;
  numberOfPacks: Scalars['Float']['input'];
  onHold: Scalars['Boolean']['input'];
  packSize: Scalars['Float']['input'];
  programId?: InputMaybe<Scalars['String']['input']>;
  reasonOptionId?: InputMaybe<Scalars['String']['input']>;
  sellPricePerPack: Scalars['Float']['input'];
  volumePerPack?: InputMaybe<Scalars['Float']['input']>;
  vvmStatusId?: InputMaybe<Scalars['String']['input']>;
};

export type InsertStockLineLineResponse = InsertStockLineError | StockLineNode;

export type InsertStockRelocationInput = {
  comment?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['String']['input'];
};

export type InsertStockRelocationResponse = StockRelocationNode;

export type InsertStocktakeInput = {
  comment?: InputMaybe<Scalars['String']['input']>;
  createBlankStocktake?: InputMaybe<Scalars['Boolean']['input']>;
  description?: InputMaybe<Scalars['String']['input']>;
  expiresBefore?: InputMaybe<Scalars['NaiveDate']['input']>;
  id: Scalars['String']['input'];
  includeAllMasterListItems?: InputMaybe<Scalars['Boolean']['input']>;
  isAllItemsStocktake?: InputMaybe<Scalars['Boolean']['input']>;
  isInitialStocktake?: InputMaybe<Scalars['Boolean']['input']>;
  locationId?: InputMaybe<Scalars['String']['input']>;
  masterListId?: InputMaybe<Scalars['String']['input']>;
  vvmStatusId?: InputMaybe<Scalars['String']['input']>;
};

export type InsertStocktakeLineError = {
  __typename: 'InsertStocktakeLineError';
  error: InsertStocktakeLineErrorInterface;
};

export type InsertStocktakeLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertStocktakeLineInput = {
  batch?: InputMaybe<Scalars['String']['input']>;
  campaignId?: InputMaybe<Scalars['String']['input']>;
  comment?: InputMaybe<Scalars['String']['input']>;
  costPricePerPack?: InputMaybe<Scalars['Float']['input']>;
  countedNumberOfPacks?: InputMaybe<Scalars['Float']['input']>;
  donorId?: InputMaybe<Scalars['String']['input']>;
  expiryDate?: InputMaybe<Scalars['NaiveDate']['input']>;
  id: Scalars['String']['input'];
  /** @deprecated Since 2.8.0. Use reason_option_id */
  inventoryAdjustmentReasonId?: InputMaybe<Scalars['String']['input']>;
  itemId?: InputMaybe<Scalars['String']['input']>;
  itemVariantId?: InputMaybe<Scalars['String']['input']>;
  location?: InputMaybe<NullableStringUpdate>;
  manufactureDate?: InputMaybe<Scalars['NaiveDate']['input']>;
  manufacturerId?: InputMaybe<Scalars['String']['input']>;
  note?: InputMaybe<Scalars['String']['input']>;
  packSize?: InputMaybe<Scalars['Float']['input']>;
  programId?: InputMaybe<Scalars['String']['input']>;
  reasonOptionId?: InputMaybe<Scalars['String']['input']>;
  sellPricePerPack?: InputMaybe<Scalars['Float']['input']>;
  stockLineId?: InputMaybe<Scalars['String']['input']>;
  stocktakeId: Scalars['String']['input'];
  volumePerPack?: InputMaybe<Scalars['Float']['input']>;
  vvmStatusId?: InputMaybe<Scalars['String']['input']>;
};

export type InsertStocktakeLineResponse =
  | InsertStocktakeLineError
  | StocktakeLineNode;

export type InsertStocktakeLineResponseWithId = {
  __typename: 'InsertStocktakeLineResponseWithId';
  id: Scalars['String']['output'];
  response: InsertStocktakeLineResponse;
};

export type InsertStocktakeResponse = StocktakeNode;

export type InsertStocktakeResponseWithId = {
  __typename: 'InsertStocktakeResponseWithId';
  id: Scalars['String']['output'];
  response: InsertStocktakeResponse;
};

export type InsertSupplierReturnError = {
  __typename: 'InsertSupplierReturnError';
  error: InsertSupplierReturnErrorInterface;
};

export type InsertSupplierReturnErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertSupplierReturnResponse =
  | InsertSupplierReturnError
  | InvoiceNode;

export type InsertSyncMessageInput = {
  body?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['String']['input'];
  toStoreId?: InputMaybe<Scalars['String']['input']>;
  type: SyncMessageRowTypeInput;
};

export type InsertSyncMessageResponse = IdResponse;

export type InsertTenderError = {
  __typename: 'InsertTenderError';
  error: InsertTenderErrorInterface;
};

export type InsertTenderErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertTenderInput = {
  description?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['String']['input'];
  /** Required for a competitive tender; a direct-contracting tender has none */
  method?: InputMaybe<TenderMethod>;
  sourcingType: TenderSourcingType;
};

export type InsertTenderLineError = {
  __typename: 'InsertTenderLineError';
  error: InsertTenderLineErrorInterface;
};

export type InsertTenderLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertTenderLineInput = {
  /** Per unit, in the store's currency */
  estimatedPricePerUnit?: InputMaybe<Scalars['Float']['input']>;
  id: Scalars['String']['input'];
  internalComment?: InputMaybe<Scalars['String']['input']>;
  /** An item visible in the store */
  itemId: Scalars['String']['input'];
  quantity?: InputMaybe<TenderLineQuantityInput>;
  supplyConditions?: InputMaybe<Scalars['String']['input']>;
  tenderId: Scalars['String']['input'];
};

export type InsertTenderLineResponse = InsertTenderLineError | TenderLineNode;

export type InsertTenderResponse = InsertTenderError | TenderNode;

export type InsertTenderSupplierInput = {
  /** The new invited supplier's id */
  id: Scalars['String']['input'];
  /** The supplier's name id */
  nameId: Scalars['String']['input'];
};

export type InsertTenderSuppliersError = {
  __typename: 'InsertTenderSuppliersError';
  error: InsertTenderSuppliersErrorInterface;
};

export type InsertTenderSuppliersErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertTenderSuppliersInput = {
  suppliers: Array<InsertTenderSupplierInput>;
  tenderId: Scalars['String']['input'];
};

/** The invited suppliers, or why none was invited */
export type InsertTenderSuppliersResponse =
  | InsertTenderSuppliersError
  | TenderSupplierConnector;

export type InsertVvmStatusLogInput = {
  comment?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['String']['input'];
  statusId: Scalars['String']['input'];
  stockLineId: Scalars['String']['input'];
};

export type InsertVvmStatusLogResponse = VvmstatusLogNode;

export type InsertVaccinationInput = {
  clinicianId?: InputMaybe<Scalars['String']['input']>;
  comment?: InputMaybe<Scalars['String']['input']>;
  encounterId: Scalars['String']['input'];
  facilityFreeText?: InputMaybe<Scalars['String']['input']>;
  facilityNameId?: InputMaybe<Scalars['String']['input']>;
  given: Scalars['Boolean']['input'];
  id: Scalars['String']['input'];
  itemId?: InputMaybe<Scalars['String']['input']>;
  notGivenReason?: InputMaybe<Scalars['String']['input']>;
  stockLineId?: InputMaybe<Scalars['String']['input']>;
  vaccinationDate?: InputMaybe<Scalars['NaiveDate']['input']>;
  vaccineCourseDoseId: Scalars['String']['input'];
};

export type InsertVaccinationResponse = VaccinationNode;

export type InsertVaccineCourseError = {
  __typename: 'InsertVaccineCourseError';
  error: InsertVaccineCourseErrorInterface;
};

export type InsertVaccineCourseErrorInterface = {
  description: Scalars['String']['output'];
};

export type InsertVaccineCourseInput = {
  /**
   * The average number of doses a person reached gets in a year, for population
   * forecasting. Null counts every dose in the course
   */
  annualDosesPerPerson?: InputMaybe<Scalars['Float']['input']>;
  canSkipDose: Scalars['Boolean']['input'];
  coverageRate: Scalars['Float']['input'];
  demographicId?: InputMaybe<Scalars['String']['input']>;
  doses: Array<UpsertVaccineCourseDoseInput>;
  id: Scalars['String']['input'];
  name: Scalars['String']['input'];
  programId: Scalars['String']['input'];
  storeConfigs?: InputMaybe<Array<UpsertVaccineCourseStoreConfigInput>>;
  useInGapsCalculations: Scalars['Boolean']['input'];
  vaccineItems: Array<UpsertVaccineCourseItemInput>;
  wastageRate: Scalars['Float']['input'];
};

export type InsertVaccineCourseResponse =
  | InsertVaccineCourseError
  | VaccineCourseNode;

/**
 * One registry entry as an install left it: the report the CLI prints,
 * typed for a screen.
 */
export type InstalledDocumentTypeNode = {
  __typename: 'InstalledDocumentTypeNode';
  contextId: Scalars['String']['output'];
  documentType: Scalars['String']['output'];
  formSchemaId: Scalars['String']['output'];
  outcome: RegistryOutcomeNode;
  pluginCode: Scalars['String']['output'];
  programKey?: Maybe<Scalars['String']['output']>;
  /**
   * Schema versions this install added; versions already present keep
   * their schema.
   */
  schemasAdded: Scalars['Int']['output'];
  /** Versions already present whose legacy UI schema this install replaced. */
  uiSchemasUpdated: Scalars['Int']['output'];
};

export type InstalledPluginConnector = {
  __typename: 'InstalledPluginConnector';
  nodes: Array<InstalledPluginNode>;
  totalCount: Scalars['Int']['output'];
};

export enum InstalledPluginKindType {
  Backend = 'BACKEND',
  Frontend = 'FRONTEND',
}

export type InstalledPluginNode = {
  __typename: 'InstalledPluginNode';
  code: Scalars['String']['output'];
  /**
   * Which front end a frontend bundle is for (`react`, `solid`, ...). Null
   * on backend plugins, which have no host.
   *
   * One plugin ships a bundle per front end and the two can share a code and
   * a version, so without this the list shows one line twice and there is
   * nothing to tell an admin which of the pair they are about to uninstall.
   */
  hostRuntime?: Maybe<Scalars['String']['output']>;
  id: Scalars['String']['output'];
  kind: InstalledPluginKindType;
  types: Array<Scalars['String']['output']>;
  version: Scalars['String']['output'];
};

export type InsuranceConnector = {
  __typename: 'InsuranceConnector';
  nodes: Array<InsurancePolicyNode>;
};

export type InsurancePolicyNode = {
  __typename: 'InsurancePolicyNode';
  discountPercentage: Scalars['Float']['output'];
  expiryDate: Scalars['NaiveDate']['output'];
  id: Scalars['String']['output'];
  insuranceProviderId: Scalars['String']['output'];
  insuranceProviders?: Maybe<InsuranceProviderNode>;
  isActive: Scalars['Boolean']['output'];
  nameOfInsured?: Maybe<Scalars['String']['output']>;
  policyNumber: Scalars['String']['output'];
  policyNumberFamily?: Maybe<Scalars['String']['output']>;
  policyNumberPerson?: Maybe<Scalars['String']['output']>;
  policyType: InsurancePolicyNodeType;
};

export enum InsurancePolicyNodeType {
  Business = 'BUSINESS',
  Personal = 'PERSONAL',
}

export type InsuranceProviderNode = {
  __typename: 'InsuranceProviderNode';
  comment?: Maybe<Scalars['String']['output']>;
  id: Scalars['String']['output'];
  isActive: Scalars['Boolean']['output'];
  prescriptionValidityDays?: Maybe<Scalars['Int']['output']>;
  providerName: Scalars['String']['output'];
};

export type InsuranceProvidersConnector = {
  __typename: 'InsuranceProvidersConnector';
  nodes: Array<InsuranceProvidersNode>;
};

export type InsuranceProvidersNode = {
  __typename: 'InsuranceProvidersNode';
  id: Scalars['String']['output'];
  isActive: Scalars['Boolean']['output'];
  prescriptionValidityDays?: Maybe<Scalars['Int']['output']>;
  providerName: Scalars['String']['output'];
};

export type InsuranceProvidersResponse = InsuranceProvidersConnector;

export type InsuranceResponse = InsurancePolicyNode;

export enum InsuranceSortFieldInput {
  ExpiryDate = 'expiryDate',
  IsActive = 'isActive',
}

export type InsuranceSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: InsuranceSortFieldInput;
};

export type InsurancesResponse = InsuranceConnector;

export type IntegerStorePrefInput = {
  storeId: Scalars['String']['input'];
  value: Scalars['Int']['input'];
};

export type IntegrationIncomplete = SetMaintenanceModeErrorInterface & {
  __typename: 'IntegrationIncomplete';
  description: Scalars['String']['output'];
  pendingIntegrationRecords: Scalars['Int']['output'];
};

export type InternalError = DeleteHelpDocumentErrorInterface &
  InsertAssetCatalogueItemErrorInterface &
  InsertAssetErrorInterface &
  InsertAssetLogErrorInterface &
  InsertAssetLogReasonErrorInterface &
  InsertDemographicIndicatorErrorInterface &
  InsertDemographicProjectionErrorInterface &
  InsertHelpDocumentErrorInterface &
  InsertLocationErrorInterface &
  RefreshTokenErrorInterface &
  ScannedDataParseErrorInterface &
  UpdateAssetErrorInterface &
  UpdateDemographicIndicatorErrorInterface &
  UpdateDemographicProjectionErrorInterface &
  UpdateLocationErrorInterface &
  UpdateSensorErrorInterface &
  UpsertAncillaryItemErrorInterface &
  UpsertBundledItemErrorInterface &
  UpsertCampaignErrorInterface &
  UpsertItemVariantErrorInterface & {
    __typename: 'InternalError';
    description: Scalars['String']['output'];
    fullError: Scalars['String']['output'];
  };

export type InvalidContractPeriod = UpdateTenderErrorInterface & {
  __typename: 'InvalidContractPeriod';
  description: Scalars['String']['output'];
};

export type InvalidCredentials = AuthTokenErrorInterface & {
  __typename: 'InvalidCredentials';
  description: Scalars['String']['output'];
};

export type InvalidStockSelection = UpdatePrescriptionErrorInterface & {
  __typename: 'InvalidStockSelection';
  description: Scalars['String']['output'];
};

export type InvalidToken = RefreshTokenErrorInterface & {
  __typename: 'InvalidToken';
  description: Scalars['String']['output'];
};

export type InventoryAdjustmentReasonConnector = {
  __typename: 'InventoryAdjustmentReasonConnector';
  nodes: Array<InventoryAdjustmentReasonNode>;
  totalCount: Scalars['Int']['output'];
};

export type InventoryAdjustmentReasonFilterInput = {
  id?: InputMaybe<EqualFilterStringInput>;
  isActive?: InputMaybe<Scalars['Boolean']['input']>;
  type?: InputMaybe<EqualFilterInventoryAdjustmentReasonTypeInput>;
};

export type InventoryAdjustmentReasonNode = {
  __typename: 'InventoryAdjustmentReasonNode';
  id: Scalars['String']['output'];
  isActive: Scalars['Boolean']['output'];
  reason: Scalars['String']['output'];
  type: InventoryAdjustmentReasonNodeType;
};

export enum InventoryAdjustmentReasonNodeType {
  Negative = 'NEGATIVE',
  Positive = 'POSITIVE',
}

export type InventoryAdjustmentReasonResponse =
  InventoryAdjustmentReasonConnector;

export enum InventoryAdjustmentReasonSortFieldInput {
  Id = 'id',
  InventoryAdjustmentReasonType = 'inventoryAdjustmentReasonType',
  Reason = 'reason',
}

export type InventoryAdjustmentReasonSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: InventoryAdjustmentReasonSortFieldInput;
};

export type InvoiceConnector = {
  __typename: 'InvoiceConnector';
  nodes: Array<InvoiceNode>;
  totalCount: Scalars['Int']['output'];
};

export type InvoiceCounts = {
  __typename: 'InvoiceCounts';
  /** Internal inbound shipments only (no purchase order) */
  inbound: InboundInvoiceCounts;
  /** External inbound shipments only (linked to a purchase order) */
  inboundExternal: InboundInvoiceCounts;
  outbound: OutboundInvoiceCounts;
};

export type InvoiceCountsSummary = {
  __typename: 'InvoiceCountsSummary';
  thisWeek: Scalars['Int']['output'];
  today: Scalars['Int']['output'];
};

export type InvoiceFilterInput = {
  allocatedDatetime?: InputMaybe<DatetimeFilterInput>;
  colour?: InputMaybe<EqualFilterStringInput>;
  comment?: InputMaybe<StringFilterInput>;
  createdDatetime?: InputMaybe<DatetimeFilterInput>;
  createdOrBackdatedDatetime?: InputMaybe<DatetimeFilterInput>;
  deliveredDatetime?: InputMaybe<DatetimeFilterInput>;
  /**
   * Dynamic filter condition AST, currently supporting property conditions
   * on keys visible for the requested invoice type's scope, e.g.
   * `{"And": [{"CustomField": {"key": "k", "filter": {"Text": {"Like": "abc"}}}}]}`.
   * Requires the query's `type` argument to pin a single supported invoice
   * type (the custom fields scope is per type).
   */
  dynamicFilter?: InputMaybe<Scalars['JSON']['input']>;
  id?: InputMaybe<EqualFilterStringInput>;
  invoiceNumber?: InputMaybe<EqualFilterBigNumberInput>;
  invoiceNumberOrStatus?: InputMaybe<StringFilterInput>;
  /**
   * Whether the other party is a store's unnamed patient: false leaves
   * its dispensing records out, true gives only its records
   */
  isForUnnamedPatient?: InputMaybe<Scalars['Boolean']['input']>;
  isProgramInvoice?: InputMaybe<Scalars['Boolean']['input']>;
  linkedInvoiceId?: InputMaybe<EqualFilterStringInput>;
  linkedOrderNumber?: InputMaybe<EqualFilterBigNumberInput>;
  nameId?: InputMaybe<EqualFilterStringInput>;
  onHold?: InputMaybe<Scalars['Boolean']['input']>;
  otherPartyId?: InputMaybe<EqualFilterStringInput>;
  otherPartyName?: InputMaybe<StringFilterInput>;
  pickedDatetime?: InputMaybe<DatetimeFilterInput>;
  prescriptionRequestId?: InputMaybe<EqualFilterStringInput>;
  programId?: InputMaybe<EqualFilterStringInput>;
  purchaseOrderId?: InputMaybe<EqualFilterStringInput>;
  purchaseOrderNumber?: InputMaybe<EqualFilterBigNumberInput>;
  receivedDatetime?: InputMaybe<DatetimeFilterInput>;
  requisitionId?: InputMaybe<EqualFilterStringInput>;
  shippedDatetime?: InputMaybe<DatetimeFilterInput>;
  status?: InputMaybe<EqualFilterInvoiceStatusInput>;
  storeId?: InputMaybe<EqualFilterStringInput>;
  theirReference?: InputMaybe<StringFilterInput>;
  transportReference?: InputMaybe<EqualFilterStringInput>;
  type?: InputMaybe<EqualFilterInvoiceTypeInput>;
  userId?: InputMaybe<EqualFilterStringInput>;
  verifiedDatetime?: InputMaybe<DatetimeFilterInput>;
};

export type InvoiceIsNotEditable = UpdateErrorInterface &
  UpdateNameErrorInterface &
  UpdatePrescriptionErrorInterface &
  UpdateReturnOtherPartyErrorInterface & {
    __typename: 'InvoiceIsNotEditable';
    description: Scalars['String']['output'];
  };

export type InvoiceLineConnector = {
  __typename: 'InvoiceLineConnector';
  nodes: Array<InvoiceLineNode>;
  totalCount: Scalars['Int']['output'];
};

export type InvoiceLineFilterInput = {
  batch?: InputMaybe<StringFilterInput>;
  expiryDate?: InputMaybe<DateFilterInput>;
  id?: InputMaybe<EqualFilterStringInput>;
  /** @deprecated Since 2.8.0. Use reason_option */
  inventoryAdjustmentReason?: InputMaybe<EqualFilterStringInput>;
  invoiceId?: InputMaybe<EqualFilterStringInput>;
  invoiceStatus?: InputMaybe<EqualFilterInvoiceStatusInput>;
  invoiceType?: InputMaybe<EqualFilterInvoiceTypeInput>;
  isProgramInvoice?: InputMaybe<Scalars['Boolean']['input']>;
  /** Matches on item code OR item name */
  itemCodeOrName?: InputMaybe<StringFilterInput>;
  itemId?: InputMaybe<EqualFilterStringInput>;
  locationCode?: InputMaybe<StringFilterInput>;
  locationId?: InputMaybe<EqualFilterStringInput>;
  manufactureDate?: InputMaybe<DateFilterInput>;
  numberOfPacks?: InputMaybe<EqualFilterBigFloatingNumberInput>;
  programId?: InputMaybe<EqualFilterStringInput>;
  reasonOption?: InputMaybe<EqualFilterStringInput>;
  requisitionId?: InputMaybe<EqualFilterStringInput>;
  stockLineId?: InputMaybe<EqualFilterStringInput>;
  storeId?: InputMaybe<EqualFilterStringInput>;
  type?: InputMaybe<EqualFilterInvoiceLineTypeInput>;
  verifiedDatetime?: InputMaybe<DatetimeFilterInput>;
};

export type InvoiceLineNode = {
  __typename: 'InvoiceLineNode';
  /**
   * The barcode scanned or entered for the line, or carried by the stock it
   * issues, as people read it. Not necessarily a confirmed barcode.
   */
  barcode?: Maybe<Scalars['String']['output']>;
  batch?: Maybe<Scalars['String']['output']>;
  campaign?: Maybe<CampaignNode>;
  costPricePerPack: Scalars['Float']['output'];
  donor?: Maybe<NameNode>;
  expiryDate?: Maybe<Scalars['NaiveDate']['output']>;
  foreignCurrencyPriceBeforeTax?: Maybe<Scalars['Float']['output']>;
  id: Scalars['String']['output'];
  /** @deprecated Since 2.8.0. Use reason_option instead */
  inventoryAdjustmentReason?: Maybe<InventoryAdjustmentReasonNode>;
  invoiceId: Scalars['String']['output'];
  item: ItemNode;
  itemCode: Scalars['String']['output'];
  itemId: Scalars['String']['output'];
  itemName: Scalars['String']['output'];
  itemVariant?: Maybe<ItemVariantNode>;
  itemVariantId?: Maybe<Scalars['String']['output']>;
  linkedInvoiceId?: Maybe<Scalars['String']['output']>;
  location?: Maybe<LocationNode>;
  locationId?: Maybe<Scalars['String']['output']>;
  locationName?: Maybe<Scalars['String']['output']>;
  manufactureDate?: Maybe<Scalars['NaiveDate']['output']>;
  manufacturer?: Maybe<NameNode>;
  note?: Maybe<Scalars['String']['output']>;
  numberOfPacks: Scalars['Float']['output'];
  packSize: Scalars['Float']['output'];
  prescribedQuantity?: Maybe<Scalars['Float']['output']>;
  pricing: PricingNode;
  program?: Maybe<ProgramNode>;
  purchaseOrderLine?: Maybe<PurchaseOrderLineNode>;
  reasonOption?: Maybe<ReasonOptionNode>;
  receivedNumberOfPacks?: Maybe<Scalars['Float']['output']>;
  /**
   * The line of the shipment's linked requisition carrying the same item.
   * Null when the shipment has no requisition link, or the order has no line
   * for the item. Matched on item alone — there is no per-line link — so
   * every batch of one item resolves the same order line.
   *
   * ⚠️ `InvoiceRow.requisition_id` is not store-scoped: a link that arrived
   * by sync can resolve another store's requisition. `requestedQuantity`
   * means the same on both sides of a pair, so the figure stays right.
   */
  requisitionLine?: Maybe<RequisitionLineNode>;
  /** @deprecated Since 2.8.0. Use reason_option instead */
  returnReason?: Maybe<ReturnReasonNode>;
  /** @deprecated Since 2.8.0. Use reason_option instead */
  returnReasonId?: Maybe<Scalars['String']['output']>;
  sellPricePerPack: Scalars['Float']['output'];
  shippedNumberOfPacks?: Maybe<Scalars['Float']['output']>;
  shippedPackSize?: Maybe<Scalars['Float']['output']>;
  status?: Maybe<InvoiceLineStatusType>;
  stockLine?: Maybe<StockLineNode>;
  taxPercentage?: Maybe<Scalars['Float']['output']>;
  totalAfterTax: Scalars['Float']['output'];
  totalBeforeTax: Scalars['Float']['output'];
  /**
   * The supplying store's explanation of why the quantity sent differs from
   * the quantity requested (spec/inbound-shipments rules.md § requested
   * quantity and supplier comment). Authored on the outbound side and
   * carried across by the shipment transfer — read-only on an inbound
   * shipment: no inbound mutation input accepts it.
   */
  transferComment?: Maybe<Scalars['String']['output']>;
  type: InvoiceLineNodeType;
  volumePerPack: Scalars['Float']['output'];
  vvmStatus?: Maybe<VvmstatusNode>;
  vvmStatusId?: Maybe<Scalars['String']['output']>;
};

export type InvoiceLineNodeDonorArgs = {
  storeId: Scalars['String']['input'];
};

export type InvoiceLineNodeManufacturerArgs = {
  storeId: Scalars['String']['input'];
};

export enum InvoiceLineNodeType {
  Service = 'SERVICE',
  StockIn = 'STOCK_IN',
  StockOut = 'STOCK_OUT',
  UnallocatedStock = 'UNALLOCATED_STOCK',
}

export enum InvoiceLineSortFieldInput {
  /** Invoice line batch */
  Batch = 'batch',
  /** Invoice line expiry date */
  ExpiryDate = 'expiryDate',
  ItemCode = 'itemCode',
  ItemName = 'itemName',
  /** Invoice line item stock location name */
  LocationName = 'locationName',
  /** Invoice line manufacture date */
  ManufactureDate = 'manufactureDate',
  /** Invoice line pack size */
  PackSize = 'packSize',
  /** Units requested for the line's item on the invoice's linked requisition */
  RequestedQuantity = 'requestedQuantity',
}

export type InvoiceLineSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: InvoiceLineSortFieldInput;
};

export enum InvoiceLineStatusType {
  Passed = 'PASSED',
  Pending = 'PENDING',
  Rejected = 'REJECTED',
}

export type InvoiceLinesResponse = InvoiceLineConnector;

export type InvoiceNode = {
  __typename: 'InvoiceNode';
  allocatedDatetime?: Maybe<Scalars['DateTime']['output']>;
  backdatedDatetime?: Maybe<Scalars['DateTime']['output']>;
  campaign?: Maybe<CampaignNode>;
  /**
   * The shipment's campaign (null = none): the default for new inbound
   * lines, or the campaign an outbound shipment issues for.
   */
  campaignId?: Maybe<Scalars['String']['output']>;
  cancelledDatetime?: Maybe<Scalars['DateTime']['output']>;
  chargesForeignCurrency: Scalars['Float']['output'];
  chargesLocalCurrency: Scalars['Float']['output'];
  clinician?: Maybe<ClinicianNode>;
  clinicianId?: Maybe<Scalars['String']['output']>;
  colour?: Maybe<Scalars['String']['output']>;
  comment?: Maybe<Scalars['String']['output']>;
  createdDatetime: Scalars['DateTime']['output'];
  currency?: Maybe<CurrencyNode>;
  currencyRate: Scalars['Float']['output'];
  /**
   * Properties v2 values for this invoice. The raw `invoice.custom_fields`
   * JSONB blob is filtered server-side to keys that are (a) defined in
   * `custom_field` and not soft-deleted, (b) marked visible for this invoice
   * type's scope (e.g. `"inbound_shipment"`) via `custom_field_scope`. Stray
   * keys never reach the client. `None` for types with no custom fields scope
   * (repack, inventory adjustments).
   */
  customFields?: Maybe<Scalars['JSON']['output']>;
  defaultDonor?: Maybe<NameNode>;
  deliveredDatetime?: Maybe<Scalars['DateTime']['output']>;
  diagnosis?: Maybe<DiagnosisNode>;
  diagnosisId?: Maybe<Scalars['String']['output']>;
  documents: SyncFileReferenceConnector;
  expectedDeliveryDate?: Maybe<Scalars['NaiveDate']['output']>;
  id: Scalars['String']['output'];
  inboundType: InboundNodeType;
  insuranceDiscountAmount?: Maybe<Scalars['Float']['output']>;
  insuranceDiscountPercentage?: Maybe<Scalars['Float']['output']>;
  insurancePolicy?: Maybe<InsurancePolicyNode>;
  invoiceNumber: Scalars['Int']['output'];
  isCancellation: Scalars['Boolean']['output'];
  lines: InvoiceLineConnector;
  /** Inbound Shipment <-> Outbound Shipment, where Inbound Shipment originated from Outbound Shipment */
  linkedShipment?: Maybe<InvoiceNode>;
  nameInsuranceJoinId?: Maybe<Scalars['String']['output']>;
  onHold: Scalars['Boolean']['output'];
  /**
   * Inbound Shipment that is the origin of this Supplier Return
   * OR Outbound Shipment that is the origin of this Customer Return
   */
  originalShipment?: Maybe<InvoiceNode>;
  otherParty: NameNode;
  otherPartyId: Scalars['String']['output'];
  otherPartyName: Scalars['String']['output'];
  patient?: Maybe<PatientNode>;
  pickedDatetime?: Maybe<Scalars['DateTime']['output']>;
  /**
   * The prescriber's prescription request this dispensing invoice was
   * generated from (soft link — the order may not exist on this site)
   */
  prescriptionRequestId?: Maybe<Scalars['String']['output']>;
  pricing: PricingNode;
  program?: Maybe<ProgramNode>;
  programId?: Maybe<Scalars['String']['output']>;
  purchaseOrder?: Maybe<PurchaseOrderNode>;
  purchaseOrderId?: Maybe<Scalars['String']['output']>;
  receivedDatetime?: Maybe<Scalars['DateTime']['output']>;
  /**
   * Response Requisition that is the origin of this Outbound Shipment
   * Or Request Requisition for Inbound Shipment that Originated from Outbound Shipment (linked through Response Requisition)
   */
  requisition?: Maybe<RequisitionNode>;
  shippedDatetime?: Maybe<Scalars['DateTime']['output']>;
  shippingMethod?: Maybe<ShippingMethodNode>;
  status: InvoiceNodeStatus;
  store: StoreNode;
  taxPercentage?: Maybe<Scalars['Float']['output']>;
  theirReference?: Maybe<Scalars['String']['output']>;
  transportReference?: Maybe<Scalars['String']['output']>;
  type: InvoiceNodeType;
  /**
   * User that last edited invoice, if user is not found in system default unknown user is returned
   * Null is returned for transfers, where inbound has not been edited yet
   * Null is also returned for system created invoices like inventory adjustments
   */
  user?: Maybe<UserNode>;
  verifiedDatetime?: Maybe<Scalars['DateTime']['output']>;
};

export type InvoiceNodeDefaultDonorArgs = {
  storeId: Scalars['String']['input'];
};

export type InvoiceNodeOtherPartyArgs = {
  storeId: Scalars['String']['input'];
};

export enum InvoiceNodeStatus {
  /**
   * General description: Outbound Shipment is ready for picking (all unallocated lines need to be fullfilled)
   * Outbound Shipment: Invoice can only be turned to allocated status when
   * all unallocated lines are fullfilled
   * Inbound Shipment: not applicable
   */
  Allocated = 'ALLOCATED',
  Cancelled = 'CANCELLED',
  /**
   * General description: Inbound Shipment was received
   * Outbound Shipment: Status is updated based on corresponding inbound Shipment
   * Inbound Shipment: Stock is introduced and can be issued
   */
  Delivered = 'DELIVERED',
  /**
   * Outbound Shipment: available_number_of_packs in a stock line gets
   * updated when items are added to the invoice.
   * Inbound Shipment: No stock changes in this status, only manually entered
   * inbound Shipments have new status
   */
  New = 'NEW',
  /**
   * General description: Outbound Shipment was picked from shelf and ready for Shipment
   * Outbound Shipment: available_number_of_packs and
   * total_number_of_packs get updated when items are added to the invoice
   * Inbound Shipment: For inter store stock transfers an inbound Shipment
   * is created when corresponding outbound Shipment is picked and ready for
   * Shipment, inbound Shipment is not editable in this status
   */
  Picked = 'PICKED',
  /**
   * General description: Received inbound Shipment has arrived, not counted or verified yet
   * Outbound Shipment: Status is updated based on corresponding inbound Shipment
   * Inbound Shipment: Status update, doesn't affect stock levels or restrict access to edit
   */
  Received = 'RECEIVED',
  /**
   * General description: Outbound Shipment is sent out for delivery
   * Outbound Shipment: Becomes not editable
   * Inbound Shipment: For inter store stock transfers an inbound Shipment
   * becomes editable when this status is set as a result of corresponding
   * outbound Shipment being changed to shipped (this is similar to New status)
   */
  Shipped = 'SHIPPED',
  /**
   * General description: Received inbound Shipment was counted and verified
   * Outbound Shipment: Status is updated based on corresponding inbound Shipment
   * Inbound Shipment: Becomes not editable
   */
  Verified = 'VERIFIED',
}

export enum InvoiceNodeType {
  CustomerReturn = 'CUSTOMER_RETURN',
  InboundShipment = 'INBOUND_SHIPMENT',
  InventoryAddition = 'INVENTORY_ADDITION',
  InventoryReduction = 'INVENTORY_REDUCTION',
  OutboundShipment = 'OUTBOUND_SHIPMENT',
  Prescription = 'PRESCRIPTION',
  Repack = 'REPACK',
  SupplierReturn = 'SUPPLIER_RETURN',
}

export type InvoiceResponse = InvoiceNode | NodeError;

export enum InvoiceSortFieldInput {
  AllocatedDatetime = 'allocatedDatetime',
  Comment = 'comment',
  CreatedDatetime = 'createdDatetime',
  DeliveredDatetime = 'deliveredDatetime',
  InvoiceDatetime = 'invoiceDatetime',
  InvoiceNumber = 'invoiceNumber',
  OtherPartyName = 'otherPartyName',
  PickedDatetime = 'pickedDatetime',
  ShippedDatetime = 'shippedDatetime',
  Status = 'status',
  TheirReference = 'theirReference',
  TransportReference = 'transportReference',
  Type = 'type',
  VerifiedDatetime = 'verifiedDatetime',
}

export type InvoiceSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: InvoiceSortFieldInput;
};

export type InvoiceStatusOptionsInput = {
  storeId: Scalars['String']['input'];
  value: Array<InvoiceNodeStatus>;
};

export enum InvoiceTypeInput {
  CustomerReturn = 'CUSTOMER_RETURN',
  InboundShipment = 'INBOUND_SHIPMENT',
  InboundShipmentExternal = 'INBOUND_SHIPMENT_EXTERNAL',
  OutboundShipment = 'OUTBOUND_SHIPMENT',
  Prescription = 'PRESCRIPTION',
  SupplierReturn = 'SUPPLIER_RETURN',
}

export type InvoicesResponse = InvoiceConnector;

export type ItemCannotBeOrdered = PurchaseOrderLineError & {
  __typename: 'ItemCannotBeOrdered';
  description: Scalars['String']['output'];
  line: PurchaseOrderLineNode;
};

export type ItemCategoryNode = {
  __typename: 'ItemCategoryNode';
  id: Scalars['String']['output'];
  name: Scalars['String']['output'];
};

export type ItemChartNode = {
  __typename: 'ItemChartNode';
  calculationDate?: Maybe<Scalars['NaiveDate']['output']>;
  consumptionHistory?: Maybe<ConsumptionHistoryConnector>;
  stockEvolution?: Maybe<StockEvolutionConnector>;
  suggestedQuantityCalculation: SuggestedQuantityCalculationNode;
};

export type ItemConnector = {
  __typename: 'ItemConnector';
  nodes: Array<ItemNode>;
  totalCount: Scalars['Int']['output'];
};

export type ItemCounts = {
  __typename: 'ItemCounts';
  itemCounts: ItemCountsResponse;
};

export type ItemCountsResponse = {
  __typename: 'ItemCountsResponse';
  highStock: Scalars['Int']['output'];
  lowStock: Scalars['Int']['output'];
  noStock: Scalars['Int']['output'];
  outOfStockProducts: Scalars['Int']['output'];
  productsAtRiskOfBeingOutOfStock: Scalars['Int']['output'];
  productsOverstocked: Scalars['Int']['output'];
  total: Scalars['Int']['output'];
};

export type ItemDirectionNode = {
  __typename: 'ItemDirectionNode';
  directions: Scalars['String']['output'];
  id: Scalars['String']['output'];
  itemId: Scalars['String']['output'];
  priority: Scalars['Int']['output'];
};

export type ItemFilterInput = {
  categoryId?: InputMaybe<Scalars['String']['input']>;
  categoryName?: InputMaybe<Scalars['String']['input']>;
  code?: InputMaybe<StringFilterInput>;
  codeOrName?: InputMaybe<StringFilterInput>;
  /**
   * Dynamic filter condition AST, currently supporting property conditions
   * on keys visible for the "item" table scope, e.g.
   * `{"And": [{"CustomField": {"key": "k", "filter": {"Text": {"Like": "abc"}}}}]}`
   */
  dynamicFilter?: InputMaybe<Scalars['JSON']['input']>;
  /** Items with available stock on hand, regardless of item visibility. This filter is ignored if `isVisibleOrOnHand` is true */
  hasStockOnHand?: InputMaybe<Scalars['Boolean']['input']>;
  id?: InputMaybe<EqualFilterStringInput>;
  ignoreForOrders?: InputMaybe<Scalars['Boolean']['input']>;
  isActive?: InputMaybe<Scalars['Boolean']['input']>;
  /** Active items OR there is available stock of that item in this store. With `isVisibleOrOnHand`, an item with stock is included whether it's visible or active */
  isActiveOrOnHand?: InputMaybe<Scalars['Boolean']['input']>;
  isProgramItem?: InputMaybe<Scalars['Boolean']['input']>;
  isVaccine?: InputMaybe<Scalars['Boolean']['input']>;
  /** Items that are part of a masterlist which is visible in this store. This filter is ignored if `isVisibleOrOnHand` is true */
  isVisible?: InputMaybe<Scalars['Boolean']['input']>;
  /** Items that are part of a masterlist which is visible in this store OR there is available stock of that item in this store */
  isVisibleOrOnHand?: InputMaybe<Scalars['Boolean']['input']>;
  masterListId?: InputMaybe<EqualFilterStringInput>;
  maxMonthsOfStock?: InputMaybe<Scalars['Float']['input']>;
  minMonthsOfStock?: InputMaybe<Scalars['Float']['input']>;
  name?: InputMaybe<StringFilterInput>;
  /**
   * Items with no counted line in a finalised stocktake of this store since the given
   * datetime, including items never counted in this store
   */
  notCountedSince?: InputMaybe<Scalars['DateTime']['input']>;
  /** Excludes items already present as a line on the given record */
  notInRecord?: InputMaybe<ItemNotInRecordFilterInput>;
  productsAtRiskOfBeingOutOfStock?: InputMaybe<Scalars['Boolean']['input']>;
  type?: InputMaybe<EqualFilterItemTypeInput>;
  universalCode?: InputMaybe<StringFilterInput>;
  withRecentConsumption?: InputMaybe<Scalars['Boolean']['input']>;
};

export type ItemLedgerConnector = {
  __typename: 'ItemLedgerConnector';
  nodes: Array<ItemLedgerNode>;
  totalCount: Scalars['Int']['output'];
};

export type ItemLedgerFilterInput = {
  datetime?: InputMaybe<DatetimeFilterInput>;
  invoiceStatus?: InputMaybe<EqualFilterInvoiceStatusInput>;
  invoiceType?: InputMaybe<EqualFilterInvoiceTypeInput>;
  itemId?: InputMaybe<EqualFilterStringInput>;
};

export type ItemLedgerNode = {
  __typename: 'ItemLedgerNode';
  balance: Scalars['Float']['output'];
  batch?: Maybe<Scalars['String']['output']>;
  costPricePerPack: Scalars['Float']['output'];
  datetime: Scalars['DateTime']['output'];
  expiryDate?: Maybe<Scalars['NaiveDate']['output']>;
  id: Scalars['String']['output'];
  invoiceId: Scalars['String']['output'];
  invoiceNumber: Scalars['Int']['output'];
  invoiceStatus: InvoiceNodeStatus;
  invoiceType: InvoiceNodeType;
  /**
   * True when the invoice is an external inbound shipment (i.e. linked to a
   * purchase order). The client uses this to route to the correct detail
   * page, since internal and external inbound shipments live on separate
   * routes.
   */
  isExternal: Scalars['Boolean']['output'];
  itemId: Scalars['String']['output'];
  movementInUnits: Scalars['Float']['output'];
  name: Scalars['String']['output'];
  numberOfPacks: Scalars['Float']['output'];
  packSize: Scalars['Float']['output'];
  reason?: Maybe<Scalars['String']['output']>;
  sellPricePerPack: Scalars['Float']['output'];
  storeId: Scalars['String']['output'];
  totalBeforeTax?: Maybe<Scalars['Float']['output']>;
  user?: Maybe<UserNode>;
};

export type ItemLedgerResponse = ItemLedgerConnector;

export type ItemNode = {
  __typename: 'ItemNode';
  /**
   * Ancillary item links where this item is the ancillary supply for some
   * other (principal) item.
   */
  ancillaryFor: Array<AncillaryItemNode>;
  /**
   * Ancillary items configured against this item — i.e. items that should be
   * ordered alongside it (e.g. syringes that go with a vaccine).
   */
  ancillaryItems: Array<AncillaryItemNode>;
  atcCategory: Scalars['String']['output'];
  availableBatches: StockLineConnector;
  availableStockOnHand: Scalars['Int']['output'];
  categories: Array<ItemCategoryNode>;
  code: Scalars['String']['output'];
  /**
   * Properties v2 values for this item. The raw `item.custom_fields` JSONB
   * blob is filtered server-side to keys that are (a) defined in
   * `custom_field` and not soft-deleted, (b) marked visible for the `item`
   * table via `custom_field_scope`. Stray keys never reach the client.
   * Imported from legacy mSupply `[item]user_field_1..7`; read-only.
   */
  customFields?: Maybe<Scalars['JSON']['output']>;
  ddd: Scalars['String']['output'];
  defaultPackSize: Scalars['Float']['output'];
  /**
   * The item's price per unit on the default price list, null when it is on none.
   * The same price `itemPrice` gives as `defaultPricePerUnit`, and what the server
   * charges a patient for each unit of a stock-out line. Not store-specific: the
   * default price list is the same in every store.
   */
  defaultPricePerUnit?: Maybe<Scalars['Float']['output']>;
  doses: Scalars['Int']['output'];
  id: Scalars['String']['output'];
  isVaccine: Scalars['Boolean']['output'];
  itemDirections: Array<ItemDirectionNode>;
  itemStoreProperties?: Maybe<ItemStorePropertiesNode>;
  /**
   * Legacy mSupply moved margin to the store's item settings in 6.06 and
   * zeroes the item's own, so this is always 0 for current mSupply data.
   * @deprecated Since 3.5.0. Always 0: margin is per store. Use itemStoreProperties.margin instead
   */
  margin: Scalars['Float']['output'];
  masterLists?: Maybe<Array<MasterListNode>>;
  /** @deprecated Since 2.16.0. Use universalCode instead */
  msupplyUniversalCode: Scalars['String']['output'];
  msupplyUniversalName: Scalars['String']['output'];
  name: Scalars['String']['output'];
  outerPackSize: Scalars['Int']['output'];
  programs?: Maybe<Array<ProgramNode>>;
  restrictedLocationType?: Maybe<LocationTypeNode>;
  restrictedLocationTypeId?: Maybe<Scalars['String']['output']>;
  stats: ItemStatsNode;
  /**
   * Total stock on hand (all packs, not just available) for this item + store.
   * Backed by the same batched `ItemsStockOnHandLoader` as `availableStockOnHand`,
   * so unlike `stats { stockOnHand }` it does not trigger the item-stats / AMC
   * backend-plugin path.
   */
  stockOnHand: Scalars['Int']['output'];
  strength?: Maybe<Scalars['String']['output']>;
  /**
   * This item's own wastage rate (%) as an ancillary supply, added on top of what the
   * links ordering it give (e.g. syringes broken or dropped); 0 when none. Stored on
   * those links (`ancillaryFor`), so an item no link orders has none.
   */
  supplyWastageRate: Scalars['Float']['output'];
  type: ItemNodeType;
  unitName?: Maybe<Scalars['String']['output']>;
  universalCode: Scalars['String']['output'];
  userField4: Scalars['Boolean']['output'];
  /**
   * The item's variants. Auto-created ones, which central creates only to hold
   * a barcode, are left out unless `includeAutoCreated` is true.
   */
  variants: Array<ItemVariantNode>;
  venCategory: VenCategoryType;
  volumePerOuterPack: Scalars['Float']['output'];
  volumePerPack: Scalars['Float']['output'];
  warnings: Array<WarningNode>;
  weight: Scalars['Float']['output'];
};

export type ItemNodeAvailableBatchesArgs = {
  storeId: Scalars['String']['input'];
};

export type ItemNodeAvailableStockOnHandArgs = {
  storeId: Scalars['String']['input'];
};

export type ItemNodeItemStorePropertiesArgs = {
  storeId: Scalars['String']['input'];
};

export type ItemNodeMasterListsArgs = {
  storeId: Scalars['String']['input'];
};

export type ItemNodeProgramsArgs = {
  storeId: Scalars['String']['input'];
};

export type ItemNodeStatsArgs = {
  amcLookbackMonths?: InputMaybe<Scalars['Float']['input']>;
  periodEnd?: InputMaybe<Scalars['NaiveDate']['input']>;
  storeId: Scalars['String']['input'];
};

export type ItemNodeStockOnHandArgs = {
  storeId: Scalars['String']['input'];
};

export type ItemNodeVariantsArgs = {
  includeAutoCreated?: InputMaybe<Scalars['Boolean']['input']>;
};

export enum ItemNodeType {
  NonStock = 'NON_STOCK',
  Service = 'SERVICE',
  Stock = 'STOCK',
}

export type ItemNotInRecordFilterInput = {
  id: Scalars['String']['input'];
  record: ItemNotInRecordTypeInput;
};

export enum ItemNotInRecordTypeInput {
  Invoice = 'invoice',
  Requisition = 'requisition',
  Stocktake = 'stocktake',
}

export type ItemPriceInput = {
  itemId: Scalars['String']['input'];
  nameId?: InputMaybe<Scalars['String']['input']>;
};

export type ItemPriceNode = {
  __typename: 'ItemPriceNode';
  calculatedPricePerUnit?: Maybe<Scalars['Float']['output']>;
  defaultPricePerUnit?: Maybe<Scalars['Float']['output']>;
  discountPercentage?: Maybe<Scalars['Float']['output']>;
  itemId: Scalars['String']['output'];
};

export type ItemPriceResponse = ItemPriceNode;

export enum ItemSortFieldInput {
  Code = 'code',
  Name = 'name',
  Type = 'type',
}

export type ItemSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: ItemSortFieldInput;
};

export type ItemStatsNode = {
  __typename: 'ItemStatsNode';
  availableMonthsOfStockOnHand?: Maybe<Scalars['Float']['output']>;
  availableStockOnHand: Scalars['Float']['output'];
  averageMonthlyConsumption: Scalars['Float']['output'];
  monthsOfStockOnHand?: Maybe<Scalars['Float']['output']>;
  stockOnHand: Scalars['Float']['output'];
  totalConsumption: Scalars['Float']['output'];
};

export type ItemStorePropertiesNode = {
  __typename: 'ItemStorePropertiesNode';
  defaultLocation?: Maybe<LocationNode>;
  defaultSellPricePerPack: Scalars['Float']['output'];
  id: Scalars['String']['output'];
  ignoreForOrders: Scalars['Boolean']['output'];
  margin: Scalars['Float']['output'];
};

export type ItemVariantMutations = {
  __typename: 'ItemVariantMutations';
  deleteItemVariant: DeleteItemVariantResponse;
  /**
   * Makes a variant central created to hold a barcode a real one, so it shows
   * in variant lists and pickers. Its id stays the same.
   */
  promoteItemVariant: ItemVariantNode;
  upsertItemVariant: UpsertPackVariantResponse;
};

export type ItemVariantMutationsDeleteItemVariantArgs = {
  input: DeleteItemVariantInput;
  storeId: Scalars['String']['input'];
};

export type ItemVariantMutationsPromoteItemVariantArgs = {
  id: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type ItemVariantMutationsUpsertItemVariantArgs = {
  input: UpsertItemVariantInput;
  storeId: Scalars['String']['input'];
};

export type ItemVariantNode = {
  __typename: 'ItemVariantNode';
  /** This item variant is the principal item variant in a bundle - these items are bundled with it */
  bundledItemVariants: Array<BundledItemNode>;
  /** This item variant is bundled with other (principal) item variants */
  bundlesWith: Array<BundledItemNode>;
  id: Scalars['String']['output'];
  /**
   * Created on central only to hold a barcode. Left out of variant lists unless
   * asked for.
   */
  isAutoCreated: Scalars['Boolean']['output'];
  item?: Maybe<ItemNode>;
  itemId: Scalars['String']['output'];
  itemName: Scalars['String']['output'];
  locationType?: Maybe<LocationTypeNode>;
  locationTypeId?: Maybe<Scalars['String']['output']>;
  manufacturer?: Maybe<NameNode>;
  manufacturerId?: Maybe<Scalars['String']['output']>;
  name: Scalars['String']['output'];
  packagingVariants: Array<PackagingVariantNode>;
  vvmType?: Maybe<Scalars['String']['output']>;
};

export type ItemVariantNodeManufacturerArgs = {
  storeId: Scalars['String']['input'];
};

export type ItemsCannotBeOrdered = UpdatePurchaseOrderErrorInterface & {
  __typename: 'ItemsCannotBeOrdered';
  description: Scalars['String']['output'];
  lines: Array<ItemCannotBeOrdered>;
};

export type ItemsResponse = ItemConnector;

export type JsonschemaNode = {
  __typename: 'JsonschemaNode';
  id: Scalars['String']['output'];
  jsonSchema: Scalars['JSON']['output'];
};

export type LabelPrinterSettingNode = {
  __typename: 'LabelPrinterSettingNode';
  address: Scalars['String']['output'];
  labelHeight: Scalars['Int']['output'];
  labelWidth: Scalars['Int']['output'];
  port: Scalars['Int']['output'];
};

export type LabelPrinterSettingsInput = {
  address: Scalars['String']['input'];
  labelHeight: Scalars['Int']['input'];
  labelWidth: Scalars['Int']['input'];
  port: Scalars['Int']['input'];
};

export type LabelPrinterUpdateResult = {
  __typename: 'LabelPrinterUpdateResult';
  success: Scalars['Boolean']['output'];
};

export enum LanguageTypeNode {
  English = 'ENGLISH',
  French = 'FRENCH',
  Khmer = 'KHMER',
  Laos = 'LAOS',
  Portuguese = 'PORTUGUESE',
  Russian = 'RUSSIAN',
  Spanish = 'SPANISH',
  Tetum = 'TETUM',
}

export type LedgerConnector = {
  __typename: 'LedgerConnector';
  nodes: Array<LedgerNode>;
  totalCount: Scalars['Int']['output'];
};

export type LedgerFilterInput = {
  datetime?: InputMaybe<DatetimeFilterInput>;
  itemId?: InputMaybe<EqualFilterStringInput>;
  masterListId?: InputMaybe<EqualFilterStringInput>;
  stockLineId?: InputMaybe<EqualFilterStringInput>;
};

export type LedgerNode = {
  __typename: 'LedgerNode';
  datetime: Scalars['DateTime']['output'];
  id: Scalars['String']['output'];
  invoiceNumber: Scalars['Int']['output'];
  invoiceType: InvoiceNodeType;
  itemId: Scalars['String']['output'];
  name: Scalars['String']['output'];
  quantity: Scalars['Float']['output'];
  reason?: Maybe<Scalars['String']['output']>;
  runningBalance: Scalars['Float']['output'];
  stockLine?: Maybe<StockLineNode>;
  stockLineId?: Maybe<Scalars['String']['output']>;
  storeId: Scalars['String']['output'];
  user?: Maybe<UserNode>;
};

export type LedgerResponse = LedgerConnector;

export enum LedgerSortFieldInput {
  Datetime = 'datetime',
  InvoiceType = 'invoiceType',
  ItemId = 'itemId',
  Name = 'name',
  Quantity = 'quantity',
  StockLineId = 'stockLineId',
}

export type LedgerSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the
   * default is ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: LedgerSortFieldInput;
};

export type LedgerWouldGoBelowZero = InsertInventoryAdjustmentErrorInterface & {
  __typename: 'LedgerWouldGoBelowZero';
  description: Scalars['String']['output'];
  stockLine: StockLineNode;
};

export type LineDeleteError = DeleteResponseRequisitionErrorInterface & {
  __typename: 'LineDeleteError';
  description: Scalars['String']['output'];
};

export type LineLinkedToTransferredInvoice =
  DeleteInboundShipmentLineErrorInterface & {
    __typename: 'LineLinkedToTransferredInvoice';
    description: Scalars['String']['output'];
  };

export type LinkPatientPatientToStoreError = {
  __typename: 'LinkPatientPatientToStoreError';
  error: LinkPatientPatientToStoreErrorInterface;
};

export type LinkPatientPatientToStoreErrorInterface = {
  description: Scalars['String']['output'];
};

export type LinkPatientToStoreResponse =
  | LinkPatientPatientToStoreError
  | NameStoreJoinNode;

export type LocationConnector = {
  __typename: 'LocationConnector';
  nodes: Array<LocationNode>;
  totalCount: Scalars['Int']['output'];
};

export type LocationFilterInput = {
  assignedToAsset?: InputMaybe<Scalars['Boolean']['input']>;
  code?: InputMaybe<StringFilterInput>;
  codeOrName?: InputMaybe<StringFilterInput>;
  id?: InputMaybe<EqualFilterStringInput>;
  locationTypeId?: InputMaybe<EqualFilterStringInput>;
  name?: InputMaybe<StringFilterInput>;
  onHold?: InputMaybe<Scalars['Boolean']['input']>;
  storeId?: InputMaybe<EqualFilterStringInput>;
};

export type LocationInUse = DeleteLocationErrorInterface & {
  __typename: 'LocationInUse';
  description: Scalars['String']['output'];
  invoiceLines: InvoiceLineConnector;
  stockLines: StockLineConnector;
};

export type LocationIsOnHold = InsertOutboundShipmentLineErrorInterface &
  InsertPrescriptionLineErrorInterface &
  UpdateOutboundShipmentLineErrorInterface &
  UpdatePrescriptionLineErrorInterface & {
    __typename: 'LocationIsOnHold';
    description: Scalars['String']['output'];
  };

export type LocationNode = {
  __typename: 'LocationNode';
  code: Scalars['String']['output'];
  id: Scalars['String']['output'];
  locationType?: Maybe<LocationTypeNode>;
  name: Scalars['String']['output'];
  onHold: Scalars['Boolean']['output'];
  stock: StockLineConnector;
  volume: Scalars['Float']['output'];
  volumeUsed: Scalars['Float']['output'];
};

export type LocationNotFound = InsertOutboundShipmentLineErrorInterface &
  InsertPrescriptionLineErrorInterface &
  UpdateOutboundShipmentLineErrorInterface &
  UpdatePrescriptionLineErrorInterface & {
    __typename: 'LocationNotFound';
    description: Scalars['String']['output'];
  };

export type LocationOnHold = UpdateStockRelocationErrorInterface &
  UpsertStockRelocationLineErrorInterface & {
    __typename: 'LocationOnHold';
    description: Scalars['String']['output'];
    locationId: Scalars['String']['output'];
  };

export enum LocationSortFieldInput {
  Code = 'code',
  Name = 'name',
}

export type LocationSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: LocationSortFieldInput;
};

export type LocationTypeConnector = {
  __typename: 'LocationTypeConnector';
  nodes: Array<LocationTypeNode>;
  totalCount: Scalars['Int']['output'];
};

export type LocationTypeFilterInput = {
  id?: InputMaybe<EqualFilterStringInput>;
  name?: InputMaybe<EqualFilterStringInput>;
};

export type LocationTypeNode = {
  __typename: 'LocationTypeNode';
  id: Scalars['String']['output'];
  maxTemperature: Scalars['Float']['output'];
  minTemperature: Scalars['Float']['output'];
  name: Scalars['String']['output'];
};

export enum LocationTypeSortFieldInput {
  Id = 'id',
  MinTemperature = 'minTemperature',
  Name = 'name',
}

export type LocationTypeSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: LocationTypeSortFieldInput;
};

export type LocationTypesResponse = LocationTypeConnector;

export type LocationsResponse = LocationConnector;

export type LockedAssetFieldsNode = {
  __typename: 'LockedAssetFieldsNode';
  catalogueItemId: Scalars['Boolean']['output'];
  serialNumber: Scalars['Boolean']['output'];
  warrantyEnd: Scalars['Boolean']['output'];
  warrantyStart: Scalars['Boolean']['output'];
};

export enum LogLevelEnum {
  Debug = 'DEBUG',
  Error = 'ERROR',
  Info = 'INFO',
  Trace = 'TRACE',
  Warn = 'WARN',
}

export type LogLevelNode = {
  __typename: 'LogLevelNode';
  level: LogLevelEnum;
};

export type LogNode = {
  __typename: 'LogNode';
  /**
   * The file's text, as written: at most its last 1 MiB. Download the whole file from
   * `/support/log/{name}`.
   */
  content?: Maybe<Scalars['String']['output']>;
  fileNames?: Maybe<Array<Scalars['String']['output']>>;
  /** Whether `content` is only the end of a longer file. */
  truncated?: Maybe<Scalars['Boolean']['output']>;
};

export type Logout = {
  __typename: 'Logout';
  /** User id of the logged out user */
  userId: Scalars['String']['output'];
};

export type LogoutResponse = Logout;

export enum LowStockStatus {
  BelowHalf = 'BELOW_HALF',
  BelowQuarter = 'BELOW_QUARTER',
  Ok = 'OK',
}

export type MaintenanceMode = AuthTokenErrorInterface & {
  __typename: 'MaintenanceMode';
  description: Scalars['String']['output'];
};

/** State of central's maintenance mode. */
export type MaintenanceModeNode = {
  __typename: 'MaintenanceModeNode';
  isOn: Scalars['Boolean']['output'];
  /**
   * Rows in OMS central's own sync buffer (pulled from the legacy mSupply central server)
   * still waiting to be integrated. Maintenance mode cannot be turned off while this is above
   * zero.
   */
  pendingIntegrationRecords: Scalars['Int']['output'];
};

export type MarkTenderAsSentError = {
  __typename: 'MarkTenderAsSentError';
  error: MarkTenderAsSentErrorInterface;
};

export type MarkTenderAsSentErrorInterface = {
  description: Scalars['String']['output'];
};

export type MarkTenderAsSentInput = {
  id: Scalars['String']['input'];
};

export type MarkTenderAsSentResponse = MarkTenderAsSentError | TenderNode;

export type MarkTenderNotConfirmed = MarkTenderAsSentErrorInterface & {
  __typename: 'MarkTenderNotConfirmed';
  description: Scalars['String']['output'];
};

export type MasterListConnector = {
  __typename: 'MasterListConnector';
  nodes: Array<MasterListNode>;
  totalCount: Scalars['Int']['output'];
};

export type MasterListFilterInput = {
  code?: InputMaybe<StringFilterInput>;
  description?: InputMaybe<StringFilterInput>;
  existsForName?: InputMaybe<StringFilterInput>;
  existsForNameId?: InputMaybe<EqualFilterStringInput>;
  existsForStoreId?: InputMaybe<EqualFilterStringInput>;
  id?: InputMaybe<EqualFilterStringInput>;
  isProgram?: InputMaybe<Scalars['Boolean']['input']>;
  itemId?: InputMaybe<EqualFilterStringInput>;
  name?: InputMaybe<StringFilterInput>;
};

export type MasterListLineConnector = {
  __typename: 'MasterListLineConnector';
  nodes: Array<MasterListLineNode>;
  totalCount: Scalars['Int']['output'];
};

export type MasterListLineFilterInput = {
  id?: InputMaybe<EqualFilterStringInput>;
  ignoreForOrders?: InputMaybe<Scalars['Boolean']['input']>;
  itemId?: InputMaybe<EqualFilterStringInput>;
  masterList?: InputMaybe<MasterListFilterInput>;
  masterListId?: InputMaybe<EqualFilterStringInput>;
};

export type MasterListLineNode = {
  __typename: 'MasterListLineNode';
  id: Scalars['String']['output'];
  item: ItemNode;
  itemId: Scalars['String']['output'];
};

export enum MasterListLineSortFieldInput {
  Code = 'code',
  Name = 'name',
}

export type MasterListLineSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: MasterListLineSortFieldInput;
};

export type MasterListLinesResponse = MasterListLineConnector;

export type MasterListNode = {
  __typename: 'MasterListNode';
  code: Scalars['String']['output'];
  description: Scalars['String']['output'];
  discountPercentage: Scalars['Float']['output'];
  id: Scalars['String']['output'];
  linesCount?: Maybe<Scalars['Int']['output']>;
  name: Scalars['String']['output'];
};

export type MasterListNotFoundForThisName =
  AddToOutboundShipmentFromMasterListErrorInterface & {
    __typename: 'MasterListNotFoundForThisName';
    description: Scalars['String']['output'];
  };

export type MasterListNotFoundForThisStore = AddFromMasterListErrorInterface &
  AddToInboundShipmentFromMasterListErrorInterface &
  AddToPurchaseOrderFromMasterListErrorInterface &
  ResponseAddFromMasterListErrorInterface & {
    __typename: 'MasterListNotFoundForThisStore';
    description: Scalars['String']['output'];
  };

export enum MasterListSortFieldInput {
  Code = 'code',
  Description = 'description',
  DiscountPercentage = 'discountPercentage',
  Name = 'name',
}

export type MasterListSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: MasterListSortFieldInput;
};

export type MasterListsResponse = MasterListConnector;

export type MaxOrdersReachedForPeriod =
  InsertProgramRequestRequisitionErrorInterface &
    InsertProgramResponseRequisitionErrorInterface & {
      __typename: 'MaxOrdersReachedForPeriod';
      description: Scalars['String']['output'];
    };

export type MethodNotAllowedForDirectContracting = InsertTenderErrorInterface &
  UpdateTenderErrorInterface & {
    __typename: 'MethodNotAllowedForDirectContracting';
    description: Scalars['String']['output'];
  };

export type MigrationStatusNode = {
  __typename: 'MigrationStatusNode';
  inProgress: Scalars['Boolean']['output'];
  version?: Maybe<Scalars['String']['output']>;
};

export type MoveTenderLinesError = {
  __typename: 'MoveTenderLinesError';
  error: MoveTenderLinesErrorInterface;
};

export type MoveTenderLinesErrorInterface = {
  description: Scalars['String']['output'];
};

export type MoveTenderLinesInput = {
  /** The lines to move. They keep their order among themselves */
  ids: Array<Scalars['String']['input']>;
  /**
   * Where the first moved line goes: from 1 to the number of lines less the number moved,
   * plus 1
   */
  lineNumber: Scalars['Int']['input'];
  tenderId: Scalars['String']['input'];
};

export type MoveTenderLinesResponse =
  | MoveTenderLinesError
  | TenderLineConnector;

export type Mutations = {
  __typename: 'Mutations';
  /** Add requisition lines from master item master list */
  addFromMasterList: AddFromMasterListResponse;
  addToInboundShipmentFromMasterList: AddToInboundShipmentFromMasterListResponse;
  /** Add invoice lines from master item master list */
  addToOutboundShipmentFromMasterList: AddToOutboundShipmentFromMasterListResponse;
  addToPurchaseOrderFromMasterList: AddToPurchaseOrderFromMasterListResponse;
  allocateOutboundShipmentUnallocatedLine: AllocateOutboundShipmentUnallocatedLineResponse;
  /**
   * Allocate the next patient code number for the store. Requires only the
   * patient-mutate permission — see allocate_patient_number (#268).
   */
  allocatePatientNumber: NumberNode;
  allocateProgramNumber: AllocateProgramNumberResponse;
  batchInboundShipment: BatchInboundShipmentResponse;
  batchInboundShipmentExternal: BatchInboundShipmentResponse;
  batchOutboundShipment: BatchOutboundShipmentResponse;
  batchPrescription: BatchPrescriptionResponse;
  /** The list's mass delete — atomic, so a selection is never partly removed. */
  batchPrescriptionRequest: BatchPrescriptionRequestResponse;
  batchRequestRequisition: BatchRequestRequisitionResponse;
  batchResponseRequisition: BatchResponseRequisitionResponse;
  batchStockRelocationLine: BatchStockRelocationLineResponse;
  batchStocktake: BatchStocktakeResponse;
  centralServer: CentralServerMutationNode;
  /**
   * Reads where an uploaded tender has got to on Health Supply Hub. Needs only the "view
   * tenders" ability. With the "create and edit tenders" ability it also moves the tender to
   * Advertised once it has been published on HSH, and fills each invited supplier's date sent
   * from HSH; anyone else's check only reads. It never publishes the tender.
   */
  checkTenderOnHsh: CheckTenderOnHshResponse;
  /** Moves a tender in Planning to Confirmed */
  confirmTender: ConfirmTenderResponse;
  createInventoryAdjustment: CreateInventoryAdjustmentResponse;
  /**
   * Create shipment for response requisition
   * Will create Outbound Shipment with placeholder lines for each requisition line
   * placeholder line quantity will be set to requisitionLine.supply - all linked outbound shipments
   * lines quantity (placeholder and filled) for requisitionLine.item
   */
  createRequisitionShipment: CreateRequisitionShipmentResponse;
  deleteAsset: DeleteAssetResponse;
  /**
   * Withdraws a proposal made by a store on this site. It stops matching scans
   * here, and central stops reviewing it.
   */
  deleteBarcodeProposal: DeleteResponse;
  deleteCustomerReturn: DeleteCustomerReturnResponse;
  deleteInboundShipment: DeleteInboundShipmentResponse;
  deleteInboundShipmentExternal: DeleteInboundShipmentResponse;
  deleteInboundShipmentExternalLine: DeleteInboundShipmentLineResponse;
  deleteInboundShipmentExternalServiceLine: DeleteInboundShipmentServiceLineResponse;
  deleteInboundShipmentLine: DeleteInboundShipmentLineResponse;
  deleteInboundShipmentServiceLine: DeleteInboundShipmentServiceLineResponse;
  deleteLocation: DeleteLocationResponse;
  deleteOutboundShipment: DeleteOutboundShipmentResponse;
  deleteOutboundShipmentLine: DeleteOutboundShipmentLineResponse;
  deleteOutboundShipmentServiceLine: DeleteOutboundShipmentServiceLineResponse;
  deleteOutboundShipmentUnallocatedLine: DeleteOutboundShipmentUnallocatedLineResponse;
  deletePluginData: DeletePluginDataResponse;
  deletePrescription: DeletePrescriptionResponse;
  deletePrescriptionLine: DeletePrescriptionLineResponse;
  deletePrescriptionRequest: DeletePrescriptionRequestResponse;
  deletePrescriptionRequestLine: DeletePrescriptionRequestLineResponse;
  deletePrescriptionServiceLine: DeletePrescriptionServiceLineResponse;
  deletePurchaseOrder: DeletePurchaseOrderResponse;
  deletePurchaseOrderLines: Array<DeletePurchaseOrderLineResponseWithId>;
  deleteRequestRequisition: DeleteRequestRequisitionResponse;
  deleteRequestRequisitionLine: DeleteRequestRequisitionLineResponse;
  deleteResponseRequisition: DeleteResponseRequisitionResponse;
  deleteResponseRequisitionLine: DeleteResponseRequisitionLineResponse;
  deleteRnrForm: DeleteRnRFormResponse;
  deleteStockRelocation: DeleteStockRelocationResponse;
  deleteStockRelocations: DeleteStockRelocationsResponse;
  deleteStocktake: DeleteStocktakeResponse;
  deleteStocktakeLine: DeleteStocktakeLineResponse;
  deleteSupplierReturn: DeleteSupplierReturnResponse;
  /** One result per id */
  deleteTenderLines: Array<DeleteTenderLineResponseWithId>;
  /**
   * Deletes one quote with its documents, with a reason. Its line's ranks close up. Needs the
   * "change suppliers' quotes" and "view suppliers' quotes" permissions
   */
  deleteTenderQuote: DeleteTenderQuoteResponse;
  /** One result per invited supplier */
  deleteTenderSuppliers: Array<DeleteTenderSupplierResponseWithId>;
  /** One result per id */
  deleteTenders: Array<DeleteTenderResponseWithId>;
  /**
   * Downloads the quotes suppliers submitted on Health Supply Hub into the tender, once HSH
   * has closed it. Loads only what the tender doesn't have yet, adds each linked supplier that
   * isn't invited, and lists what it couldn't load. The first download that loads a quote
   * moves the tender to Responses Received.
   */
  downloadTenderQuotesFromHsh: DownloadTenderQuotesFromHshResponse;
  duplicateInboundShipment: DuplicateInboundShipmentResponse;
  duplicateOutboundShipment: DuplicateOutboundShipmentResponse;
  /** One copy per id */
  duplicateTenders: Array<DuplicateTenderResponseWithId>;
  /**
   * Judges a quote: its outcome, preferred mark, rank, price adjustment and evaluator
   * comment. Returns the quote's line with all its quotes, so a preferred mark or ranks the
   * server moved are returned too
   */
  evaluateTenderQuote: EvaluateTenderQuoteResponse;
  finaliseRnrForm: FinaliseRnRFormResponse;
  finaliseTender: FinaliseTenderResponse;
  /**
   * The store's unnamed patient, the one record its walk-in visits are
   * dispensed to: created on the first call, the same record after.
   * Refused where the store's "Use the unnamed patient" is off.
   */
  getOrCreateUnnamedPatient: PatientNode;
  /** Adds every row as a line, or none */
  importTenderLines: ImportTenderLinesResponse;
  initialiseAsCentralServer: InitialiseAsCentralServerResponse;
  initialiseSite: InitialiseSiteResponse;
  insertAsset: InsertAssetResponse;
  insertAssetLog: InsertAssetLogResponse;
  /**
   * Deprecated: use `proposeBarcode`, or `centralServer.barcode.insertBarcode`
   * on central. Adds a confirmed barcode on central and proposes one elsewhere.
   * @deprecated Use `proposeBarcode`
   */
  insertBarcode: InsertBarcodeResponse;
  insertClinician: IdResponse;
  insertContactForm: InsertContactFormResponse;
  insertContactTrace: InsertContactTraceResponse;
  insertCustomerReturn: InsertCustomerReturnResponse;
  insertDocumentRegistry: InsertDocumentResponse;
  insertEncounter: InsertEncounterResponse;
  insertFormSchema: InsertFormSchemaResponse;
  insertInboundShipment: InsertInboundShipmentResponse;
  insertInboundShipmentExternal: InsertInboundShipmentResponse;
  insertInboundShipmentExternalLine: InsertInboundShipmentLineResponse;
  insertInboundShipmentExternalServiceLine: InsertInboundShipmentServiceLineResponse;
  insertInboundShipmentLine: InsertInboundShipmentLineResponse;
  insertInboundShipmentServiceLine: InsertInboundShipmentServiceLineResponse;
  insertInsurance: InsertInsuranceResponse;
  insertLocation: InsertLocationResponse;
  insertOutboundShipment: InsertOutboundShipmentResponse;
  insertOutboundShipmentLine: InsertOutboundShipmentLineResponse;
  insertOutboundShipmentServiceLine: InsertOutboundShipmentServiceLineResponse;
  insertOutboundShipmentUnallocatedLine: InsertOutboundShipmentUnallocatedLineResponse;
  /** Inserts a new patient (without document data) */
  insertPatient: InsertPatientResponse;
  insertPluginData: InsertPluginDataResponse;
  insertPrescription: InsertPrescriptionResponse;
  insertPrescriptionLine: InsertPrescriptionLineResponse;
  insertPrescriptionRequest: InsertPrescriptionRequestResponse;
  insertPrescriptionServiceLine: InsertPrescriptionServiceLineResponse;
  insertPrinter: InsertPrinterResponse;
  /**
   * Enrols a patient into a program by adding a program document to the patient's documents.
   * Every patient can only have one program document of each program type.
   */
  insertProgramEnrolment: InsertProgramEnrolmentResponse;
  /**
   * Inserts a new program patient, i.e. a patient that can contain additional information stored
   * in a document.
   */
  insertProgramPatient: InsertProgramPatientResponse;
  insertProgramRequestRequisition: InsertProgramRequestRequisitionResponse;
  insertProgramResponseRequisition: InsertProgramResponseRequisitionResponse;
  insertPurchaseOrder: InsertPurchaseOrderResponse;
  insertPurchaseOrderLine: InsertPurchaseOrderLineResponse;
  insertRepack: InsertRepackResponse;
  insertRequestFromResponseRequisition: InsertFromResponseRequisitionResponse;
  insertRequestRequisition: InsertRequestRequisitionResponse;
  insertRequestRequisitionLine: InsertRequestRequisitionLineResponse;
  insertResponseRequisition: InsertResponseRequisitionResponse;
  insertResponseRequisitionLine: InsertResponseRequisitionLineResponse;
  insertRnrForm: InsertRnRFormResponse;
  insertStockLine: InsertStockLineLineResponse;
  insertStockRelocation: InsertStockRelocationResponse;
  insertStocktake: InsertStocktakeResponse;
  insertStocktakeLine: InsertStocktakeLineResponse;
  insertSupplierReturn: InsertSupplierReturnResponse;
  insertSyncMessage: InsertSyncMessageResponse;
  insertTender: InsertTenderResponse;
  /** Adds a line after the tender's last line */
  insertTenderLine: InsertTenderLineResponse;
  /** Invites the suppliers, all of them or none */
  insertTenderSuppliers: InsertTenderSuppliersResponse;
  insertVaccination: InsertVaccinationResponse;
  insertVvmStatusLog: InsertVvmStatusLogResponse;
  /** Links a patient to a store and thus effectively to a site */
  linkPatientToStore: LinkPatientToStoreResponse;
  manualSync: Scalars['String']['output'];
  /**
   * Moves a confirmed tender to Advertised, giving each invited supplier with no date sent
   * today's date. It can't be undone
   */
  markTenderAsSent: MarkTenderAsSentResponse;
  moveTenderLines: MoveTenderLinesResponse;
  /**
   * Records that a user picked an item for a barcode in this store, for central
   * to review. Call it when the line the scan opened is saved.
   */
  proposeBarcode: BarcodeMatchNode;
  refreshAncillaryItems: RefreshAncillaryItemsResponse;
  removeTenderDocumentVersion: RemoveTenderDocumentVersionResponse;
  /**
   * Replaces a store's common medicines with this list, in this order
   * (#2188). Saved at the store's own site, by staff who can change
   * dispensing records there.
   */
  replaceCommonMedicines: OkResponse;
  responseAddFromMasterList: ResponseAddFromMasterListResponse;
  /** Moves a confirmed tender back to Planning, clearing its confirmation */
  returnTenderToPlanning: ReturnTenderToPlanningResponse;
  saveOutboundShipmentItemLines: InvoiceNode;
  savePrescriptionItemLines: InvoiceNode;
  /** Pause or resume sync (server admin only). See `SyncPausedNode`. */
  setSyncPaused: SyncPausedNode;
  /** Set supply quantity to requested quantity */
  supplyRequestedQuantity: SupplyRequestedQuantityResponse;
  updateAsset: UpdateAssetResponse;
  updateContactTrace: UpdateContactTraceResponse;
  updateCustomerReturn: UpdateCustomerReturnResponse;
  updateCustomerReturnLines: UpdateCustomerReturnLinesResponse;
  updateDisplaySettings: UpdateDisplaySettingsResponse;
  updateEncounter: UpdateEncounterResponse;
  updateInboundShipment: UpdateInboundShipmentResponse;
  updateInboundShipmentExternal: UpdateInboundShipmentResponse;
  updateInboundShipmentExternalLine: UpdateInboundShipmentLineResponse;
  updateInboundShipmentExternalServiceLine: UpdateInboundShipmentServiceLineResponse;
  updateInboundShipmentLine: UpdateInboundShipmentLineResponse;
  updateInboundShipmentServiceLine: UpdateInboundShipmentServiceLineResponse;
  updateIndicatorValue: UpdateIndicatorValueResponse;
  updateInsurance: UpdateInsuranceResponse;
  updateLabelPrinterSettings: UpdateLabelPrinterSettingsResponse;
  updateLocation: UpdateLocationResponse;
  updateLogLevel: UpsertLogLevelResponse;
  updateNameProperties: UpdateNamePropertiesResponse;
  updateOutboundShipment: UpdateOutboundShipmentResponse;
  updateOutboundShipmentLine: UpdateOutboundShipmentLineResponse;
  updateOutboundShipmentName: UpdateOutboundShipmentNameResponse;
  updateOutboundShipmentServiceLine: UpdateOutboundShipmentServiceLineResponse;
  updateOutboundShipmentUnallocatedLine: UpdateOutboundShipmentUnallocatedLineResponse;
  /** Updates a new patient (without document data) */
  updatePatient: UpdatePatientResponse;
  /**
   * Update a patient's new-system custom property values (`custom_fields`).
   * Accepts a key->value patch; merges it into the patient's existing blob.
   */
  updatePatientCustomFields: UpdatePatientCustomFieldsResponse;
  updatePluginData: UpdatePluginDataResponse;
  updatePrescription: UpdatePrescriptionResponse;
  updatePrescriptionLine: UpdatePrescriptionLineResponse;
  updatePrescriptionRequest: UpdatePrescriptionRequestResponse;
  updatePrescriptionServiceLine: UpdatePrescriptionServiceLineResponse;
  updatePrinter: UpdatePrinterResponse;
  /** Updates an existing program document belonging to a patient. */
  updateProgramEnrolment: UpdateProgramEnrolmentResponse;
  /**
   * Updates a new program patient, i.e. a patient the can contain additional information stored
   * in a document.
   */
  updateProgramPatient: UpdateProgramPatientResponse;
  updatePurchaseOrder: UpdatePurchaseOrderResponse;
  updatePurchaseOrderLine: UpdatePurchaseOrderLineResponse;
  updateRequestRequisition: UpdateRequestRequisitionResponse;
  updateRequestRequisitionLine: UpdateRequestRequisitionLineResponse;
  updateResponseRequisition: UpdateResponseRequisitionResponse;
  updateResponseRequisitionLine: UpdateResponseRequisitionLineResponse;
  updateRnrForm: UpdateRnRFormResponse;
  updateSensor: UpdateSensorResponse;
  updateStockLine: UpdateStockLineLineResponse;
  updateStockRelocation: UpdateStockRelocationResponse;
  updateStocktake: UpdateStocktakeResponse;
  updateStocktakeLine: UpdateStocktakeLineResponse;
  updateSupplierReturn: UpdateSupplierReturnResponse;
  updateSupplierReturnLines: UpdateSupplierReturnLinesResponse;
  updateSupplierReturnOtherParty: UpdateSupplierReturnOtherPartyResponse;
  updateSyncSettings: UpdateSyncSettingsResponse;
  updateTemperatureBreach: UpdateTemperatureBreachResponse;
  /** Changes the plan details */
  updateTender: UpdateTenderResponse;
  /** Changes how suppliers are reached, while the tender is in Planning */
  updateTenderAdvertisingRoute: UpdateTenderAdvertisingRouteResponse;
  /** Changes the tender's exchange rates and confirms them, all in one action */
  updateTenderExchangeRates: UpdateTenderExchangeRatesResponse;
  /** Changes one line's quantity, notes or estimated price */
  updateTenderLine: UpdateTenderLineResponse;
  /**
   * Changes a tender line's evaluation note, or returns its ranks to cost order. Returns the
   * line with all its quotes
   */
  updateTenderLineEvaluation: UpdateTenderLineEvaluationResponse;
  /**
   * Changes one quote's details, with a reason, keeping how it was judged. Needs the "change
   * suppliers' quotes" and "view suppliers' quotes" permissions
   */
  updateTenderQuote: UpdateTenderQuoteResponse;
  /** Changes an invited supplier's response details */
  updateTenderSupplier: UpdateTenderSupplierResponse;
  updateVaccination: UpdateVaccinationResponse;
  updateVvmStatusLog: UpdateVvmStatusResponse;
  /**
   * Uploads a confirmed tender to Health Supply Hub as a draft, and returns it still
   * Confirmed: the user invites suppliers and publishes it on HSH. An upload that stopped part
   * way carries on: what HSH already has is left as it is.
   */
  uploadTenderToHsh: UploadTenderToHshResponse;
  upsertPrescriptionRequestLine: UpsertPrescriptionRequestLineResponse;
  /** Set requested for each line in request requisition to calculated */
  useSuggestedQuantity: UseSuggestedQuantityResponse;
};

export type MutationsAddFromMasterListArgs = {
  input: AddFromMasterListInput;
  storeId: Scalars['String']['input'];
};

export type MutationsAddToInboundShipmentFromMasterListArgs = {
  input: AddToShipmentFromMasterListInput;
  storeId: Scalars['String']['input'];
};

export type MutationsAddToOutboundShipmentFromMasterListArgs = {
  input: AddToShipmentFromMasterListInput;
  storeId: Scalars['String']['input'];
};

export type MutationsAddToPurchaseOrderFromMasterListArgs = {
  input: AddToPurchaseOrderFromMasterListInput;
  storeId: Scalars['String']['input'];
};

export type MutationsAllocateOutboundShipmentUnallocatedLineArgs = {
  lineId: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type MutationsAllocatePatientNumberArgs = {
  storeId: Scalars['String']['input'];
};

export type MutationsAllocateProgramNumberArgs = {
  input: AllocateProgramNumberInput;
  storeId: Scalars['String']['input'];
};

export type MutationsBatchInboundShipmentArgs = {
  input: BatchInboundShipmentInput;
  storeId: Scalars['String']['input'];
};

export type MutationsBatchInboundShipmentExternalArgs = {
  input: BatchInboundShipmentInput;
  storeId: Scalars['String']['input'];
};

export type MutationsBatchOutboundShipmentArgs = {
  input: BatchOutboundShipmentInput;
  storeId: Scalars['String']['input'];
};

export type MutationsBatchPrescriptionArgs = {
  input: BatchPrescriptionInput;
  storeId: Scalars['String']['input'];
};

export type MutationsBatchPrescriptionRequestArgs = {
  input: BatchPrescriptionRequestInput;
  storeId: Scalars['String']['input'];
};

export type MutationsBatchRequestRequisitionArgs = {
  input: BatchRequestRequisitionInput;
  storeId: Scalars['String']['input'];
};

export type MutationsBatchResponseRequisitionArgs = {
  input: BatchResponseRequisitionInput;
  storeId: Scalars['String']['input'];
};

export type MutationsBatchStockRelocationLineArgs = {
  input: BatchStockRelocationLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsBatchStocktakeArgs = {
  input: BatchStocktakeInput;
  storeId: Scalars['String']['input'];
};

export type MutationsCheckTenderOnHshArgs = {
  input: CheckTenderOnHshInput;
  storeId: Scalars['String']['input'];
  timezoneOffset?: InputMaybe<Scalars['Int']['input']>;
};

export type MutationsConfirmTenderArgs = {
  input: ConfirmTenderInput;
  storeId: Scalars['String']['input'];
};

export type MutationsCreateInventoryAdjustmentArgs = {
  input: CreateInventoryAdjustmentInput;
  storeId: Scalars['String']['input'];
};

export type MutationsCreateRequisitionShipmentArgs = {
  input: CreateRequisitionShipmentInput;
  storeId: Scalars['String']['input'];
};

export type MutationsDeleteAssetArgs = {
  assetId: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type MutationsDeleteBarcodeProposalArgs = {
  id: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type MutationsDeleteCustomerReturnArgs = {
  id: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type MutationsDeleteInboundShipmentArgs = {
  input: DeleteInboundShipmentInput;
  storeId: Scalars['String']['input'];
};

export type MutationsDeleteInboundShipmentExternalArgs = {
  input: DeleteInboundShipmentInput;
  storeId: Scalars['String']['input'];
};

export type MutationsDeleteInboundShipmentExternalLineArgs = {
  input: DeleteInboundShipmentLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsDeleteInboundShipmentExternalServiceLineArgs = {
  input: DeleteInboundShipmentServiceLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsDeleteInboundShipmentLineArgs = {
  input: DeleteInboundShipmentLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsDeleteInboundShipmentServiceLineArgs = {
  input: DeleteInboundShipmentServiceLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsDeleteLocationArgs = {
  input: DeleteLocationInput;
  storeId: Scalars['String']['input'];
};

export type MutationsDeleteOutboundShipmentArgs = {
  id: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type MutationsDeleteOutboundShipmentLineArgs = {
  input: DeleteOutboundShipmentLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsDeleteOutboundShipmentServiceLineArgs = {
  input: DeleteOutboundShipmentServiceLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsDeleteOutboundShipmentUnallocatedLineArgs = {
  input: DeleteOutboundShipmentUnallocatedLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsDeletePluginDataArgs = {
  id: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type MutationsDeletePrescriptionArgs = {
  id: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type MutationsDeletePrescriptionLineArgs = {
  input: DeletePrescriptionLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsDeletePrescriptionRequestArgs = {
  id: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type MutationsDeletePrescriptionRequestLineArgs = {
  id: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type MutationsDeletePrescriptionServiceLineArgs = {
  input: DeletePrescriptionServiceLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsDeletePurchaseOrderArgs = {
  id: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type MutationsDeletePurchaseOrderLinesArgs = {
  ids: Array<Scalars['String']['input']>;
  storeId: Scalars['String']['input'];
};

export type MutationsDeleteRequestRequisitionArgs = {
  input: DeleteRequestRequisitionInput;
  storeId: Scalars['String']['input'];
};

export type MutationsDeleteRequestRequisitionLineArgs = {
  input: DeleteRequestRequisitionLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsDeleteResponseRequisitionArgs = {
  input: DeleteResponseRequisitionInput;
  storeId: Scalars['String']['input'];
};

export type MutationsDeleteResponseRequisitionLineArgs = {
  input: DeleteResponseRequisitionLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsDeleteRnrFormArgs = {
  input: DeleteRnRFormInput;
  storeId: Scalars['String']['input'];
};

export type MutationsDeleteStockRelocationArgs = {
  input: DeleteStockRelocationInput;
  storeId: Scalars['String']['input'];
};

export type MutationsDeleteStockRelocationsArgs = {
  ids: Array<Scalars['String']['input']>;
  storeId: Scalars['String']['input'];
};

export type MutationsDeleteStocktakeArgs = {
  input: DeleteStocktakeInput;
  storeId: Scalars['String']['input'];
};

export type MutationsDeleteStocktakeLineArgs = {
  input: DeleteStocktakeLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsDeleteSupplierReturnArgs = {
  id: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type MutationsDeleteTenderLinesArgs = {
  ids: Array<Scalars['String']['input']>;
  storeId: Scalars['String']['input'];
};

export type MutationsDeleteTenderQuoteArgs = {
  input: DeleteTenderQuoteInput;
  storeId: Scalars['String']['input'];
};

export type MutationsDeleteTenderSuppliersArgs = {
  ids: Array<Scalars['String']['input']>;
  storeId: Scalars['String']['input'];
};

export type MutationsDeleteTendersArgs = {
  ids: Array<Scalars['String']['input']>;
  storeId: Scalars['String']['input'];
};

export type MutationsDownloadTenderQuotesFromHshArgs = {
  input: DownloadTenderQuotesFromHshInput;
  storeId: Scalars['String']['input'];
  timezoneOffset?: InputMaybe<Scalars['Int']['input']>;
};

export type MutationsDuplicateInboundShipmentArgs = {
  id: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type MutationsDuplicateOutboundShipmentArgs = {
  id: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type MutationsDuplicateTendersArgs = {
  ids: Array<Scalars['String']['input']>;
  storeId: Scalars['String']['input'];
};

export type MutationsEvaluateTenderQuoteArgs = {
  input: EvaluateTenderQuoteInput;
  storeId: Scalars['String']['input'];
  timezoneOffset?: InputMaybe<Scalars['Int']['input']>;
};

export type MutationsFinaliseRnrFormArgs = {
  input: FinaliseRnRFormInput;
  storeId: Scalars['String']['input'];
};

export type MutationsFinaliseTenderArgs = {
  input: FinaliseTenderInput;
  storeId: Scalars['String']['input'];
};

export type MutationsGetOrCreateUnnamedPatientArgs = {
  storeId: Scalars['String']['input'];
};

export type MutationsImportTenderLinesArgs = {
  input: ImportTenderLinesInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInitialiseAsCentralServerArgs = {
  input: InitialiseAsCentralServerInputNode;
};

export type MutationsInitialiseSiteArgs = {
  input: SyncSettingsInput;
};

export type MutationsInsertAssetArgs = {
  input: InsertAssetInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertAssetLogArgs = {
  input: InsertAssetLogInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertBarcodeArgs = {
  input: InsertBarcodeInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertClinicianArgs = {
  input: InsertClinicianInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertContactFormArgs = {
  input: InsertContactFormInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertContactTraceArgs = {
  input: InsertContactTraceInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertCustomerReturnArgs = {
  input: CustomerReturnInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertDocumentRegistryArgs = {
  input: InsertDocumentRegistryInput;
};

export type MutationsInsertEncounterArgs = {
  input: InsertEncounterInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertFormSchemaArgs = {
  input: InsertFormSchemaInput;
};

export type MutationsInsertInboundShipmentArgs = {
  input: InsertInboundShipmentInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertInboundShipmentExternalArgs = {
  input: InsertInboundShipmentInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertInboundShipmentExternalLineArgs = {
  input: InsertInboundShipmentLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertInboundShipmentExternalServiceLineArgs = {
  input: InsertInboundShipmentServiceLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertInboundShipmentLineArgs = {
  input: InsertInboundShipmentLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertInboundShipmentServiceLineArgs = {
  input: InsertInboundShipmentServiceLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertInsuranceArgs = {
  input: InsertInsuranceInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertLocationArgs = {
  input: InsertLocationInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertOutboundShipmentArgs = {
  input: InsertOutboundShipmentInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertOutboundShipmentLineArgs = {
  input: InsertOutboundShipmentLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertOutboundShipmentServiceLineArgs = {
  input: InsertOutboundShipmentServiceLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertOutboundShipmentUnallocatedLineArgs = {
  input: InsertOutboundShipmentUnallocatedLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertPatientArgs = {
  input: InsertPatientInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertPluginDataArgs = {
  input: InsertPluginDataInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertPrescriptionArgs = {
  input: InsertPrescriptionInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertPrescriptionLineArgs = {
  input: InsertPrescriptionLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertPrescriptionRequestArgs = {
  input: InsertPrescriptionRequestInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertPrescriptionServiceLineArgs = {
  input: InsertPrescriptionServiceLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertPrinterArgs = {
  input: InsertPrinterInput;
};

export type MutationsInsertProgramEnrolmentArgs = {
  input: InsertProgramEnrolmentInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertProgramPatientArgs = {
  input: InsertProgramPatientInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertProgramRequestRequisitionArgs = {
  input: InsertProgramRequestRequisitionInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertProgramResponseRequisitionArgs = {
  input: InsertProgramResponseRequisitionInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertPurchaseOrderArgs = {
  input: InsertPurchaseOrderInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertPurchaseOrderLineArgs = {
  input: InsertPurchaseOrderLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertRepackArgs = {
  input: InsertRepackInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertRequestFromResponseRequisitionArgs = {
  input: InsertFromResponseRequisitionInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertRequestRequisitionArgs = {
  input: InsertRequestRequisitionInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertRequestRequisitionLineArgs = {
  input: InsertRequestRequisitionLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertResponseRequisitionArgs = {
  input: InsertResponseRequisitionInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertResponseRequisitionLineArgs = {
  input: InsertResponseRequisitionLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertRnrFormArgs = {
  input: InsertRnRFormInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertStockLineArgs = {
  input: InsertStockLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertStockRelocationArgs = {
  input: InsertStockRelocationInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertStocktakeArgs = {
  input: InsertStocktakeInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertStocktakeLineArgs = {
  input: InsertStocktakeLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertSupplierReturnArgs = {
  input: SupplierReturnInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertSyncMessageArgs = {
  input: InsertSyncMessageInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertTenderArgs = {
  input: InsertTenderInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertTenderLineArgs = {
  input: InsertTenderLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertTenderSuppliersArgs = {
  input: InsertTenderSuppliersInput;
  storeId: Scalars['String']['input'];
  timezoneOffset?: InputMaybe<Scalars['Int']['input']>;
};

export type MutationsInsertVaccinationArgs = {
  input: InsertVaccinationInput;
  storeId: Scalars['String']['input'];
};

export type MutationsInsertVvmStatusLogArgs = {
  input: InsertVvmStatusLogInput;
  storeId: Scalars['String']['input'];
};

export type MutationsLinkPatientToStoreArgs = {
  nameId: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type MutationsManualSyncArgs = {
  fetchPatientId?: InputMaybe<Scalars['String']['input']>;
};

export type MutationsMarkTenderAsSentArgs = {
  input: MarkTenderAsSentInput;
  storeId: Scalars['String']['input'];
  timezoneOffset?: InputMaybe<Scalars['Int']['input']>;
};

export type MutationsMoveTenderLinesArgs = {
  input: MoveTenderLinesInput;
  storeId: Scalars['String']['input'];
};

export type MutationsProposeBarcodeArgs = {
  input: ProposeBarcodeInput;
  storeId: Scalars['String']['input'];
};

export type MutationsRefreshAncillaryItemsArgs = {
  input: RefreshAncillaryItemsInput;
  storeId: Scalars['String']['input'];
};

export type MutationsRemoveTenderDocumentVersionArgs = {
  input: RemoveTenderDocumentVersionInput;
  storeId: Scalars['String']['input'];
};

export type MutationsReplaceCommonMedicinesArgs = {
  input: Array<CommonMedicineInput>;
  storeId: Scalars['String']['input'];
};

export type MutationsResponseAddFromMasterListArgs = {
  input: ResponseAddFromMasterListInput;
  storeId: Scalars['String']['input'];
};

export type MutationsReturnTenderToPlanningArgs = {
  input: ReturnTenderToPlanningInput;
  storeId: Scalars['String']['input'];
};

export type MutationsSaveOutboundShipmentItemLinesArgs = {
  input: SaveOutboundShipmentLinesInput;
  storeId: Scalars['String']['input'];
};

export type MutationsSavePrescriptionItemLinesArgs = {
  input: SavePrescriptionLinesInput;
  storeId: Scalars['String']['input'];
};

export type MutationsSetSyncPausedArgs = {
  paused: Scalars['Boolean']['input'];
};

export type MutationsSupplyRequestedQuantityArgs = {
  input: SupplyRequestedQuantityInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateAssetArgs = {
  input: UpdateAssetInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateContactTraceArgs = {
  input: UpdateContactTraceInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateCustomerReturnArgs = {
  input: UpdateCustomerReturnInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateCustomerReturnLinesArgs = {
  input: UpdateCustomerReturnLinesInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateDisplaySettingsArgs = {
  input: DisplaySettingsInput;
};

export type MutationsUpdateEncounterArgs = {
  input: UpdateEncounterInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateInboundShipmentArgs = {
  input: UpdateInboundShipmentInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateInboundShipmentExternalArgs = {
  input: UpdateInboundShipmentInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateInboundShipmentExternalLineArgs = {
  input: UpdateInboundShipmentLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateInboundShipmentExternalServiceLineArgs = {
  input: UpdateInboundShipmentServiceLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateInboundShipmentLineArgs = {
  input: UpdateInboundShipmentLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateInboundShipmentServiceLineArgs = {
  input: UpdateInboundShipmentServiceLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateIndicatorValueArgs = {
  input: UpdateIndicatorValueInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateInsuranceArgs = {
  input: UpdateInsuranceInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateLabelPrinterSettingsArgs = {
  input: LabelPrinterSettingsInput;
};

export type MutationsUpdateLocationArgs = {
  input: UpdateLocationInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateLogLevelArgs = {
  input: UpsertLogLevelInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateNamePropertiesArgs = {
  input: UpdateNamePropertiesInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateOutboundShipmentArgs = {
  input: UpdateOutboundShipmentInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateOutboundShipmentLineArgs = {
  input: UpdateOutboundShipmentLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateOutboundShipmentNameArgs = {
  input: UpdateOutboundShipmentNameInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateOutboundShipmentServiceLineArgs = {
  input: UpdateOutboundShipmentServiceLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateOutboundShipmentUnallocatedLineArgs = {
  input: UpdateOutboundShipmentUnallocatedLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdatePatientArgs = {
  input: UpdatePatientInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdatePatientCustomFieldsArgs = {
  input: UpdatePatientCustomFieldsInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdatePluginDataArgs = {
  input: UpdatePluginDataInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdatePrescriptionArgs = {
  input: UpdatePrescriptionInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdatePrescriptionLineArgs = {
  input: UpdatePrescriptionLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdatePrescriptionRequestArgs = {
  input: UpdatePrescriptionRequestInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdatePrescriptionServiceLineArgs = {
  input: UpdatePrescriptionServiceLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdatePrinterArgs = {
  input: UpdatePrinterInput;
};

export type MutationsUpdateProgramEnrolmentArgs = {
  input: UpdateProgramEnrolmentInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateProgramPatientArgs = {
  input: UpdateProgramPatientInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdatePurchaseOrderArgs = {
  input: UpdatePurchaseOrderInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdatePurchaseOrderLineArgs = {
  input: UpdatePurchaseOrderLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateRequestRequisitionArgs = {
  input: UpdateRequestRequisitionInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateRequestRequisitionLineArgs = {
  input: UpdateRequestRequisitionLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateResponseRequisitionArgs = {
  input: UpdateResponseRequisitionInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateResponseRequisitionLineArgs = {
  input: UpdateResponseRequisitionLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateRnrFormArgs = {
  input: UpdateRnRFormInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateSensorArgs = {
  input: UpdateSensorInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateStockLineArgs = {
  input: UpdateStockLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateStockRelocationArgs = {
  input: UpdateStockRelocationInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateStocktakeArgs = {
  input: UpdateStocktakeInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateStocktakeLineArgs = {
  input: UpdateStocktakeLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateSupplierReturnArgs = {
  input: UpdateSupplierReturnInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateSupplierReturnLinesArgs = {
  input: UpdateSupplierReturnLinesInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateSupplierReturnOtherPartyArgs = {
  input: UpdateSupplierReturnOtherPartyInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateSyncSettingsArgs = {
  input: SyncSettingsInput;
};

export type MutationsUpdateTemperatureBreachArgs = {
  input: UpdateTemperatureBreachInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateTenderArgs = {
  input: UpdateTenderInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateTenderAdvertisingRouteArgs = {
  input: UpdateTenderAdvertisingRouteInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateTenderExchangeRatesArgs = {
  input: UpdateTenderExchangeRatesInput;
  storeId: Scalars['String']['input'];
  timezoneOffset?: InputMaybe<Scalars['Int']['input']>;
};

export type MutationsUpdateTenderLineArgs = {
  input: UpdateTenderLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateTenderLineEvaluationArgs = {
  input: UpdateTenderLineEvaluationInput;
  storeId: Scalars['String']['input'];
  timezoneOffset?: InputMaybe<Scalars['Int']['input']>;
};

export type MutationsUpdateTenderQuoteArgs = {
  input: UpdateTenderQuoteInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateTenderSupplierArgs = {
  input: UpdateTenderSupplierInput;
  storeId: Scalars['String']['input'];
  timezoneOffset?: InputMaybe<Scalars['Int']['input']>;
};

export type MutationsUpdateVaccinationArgs = {
  input: UpdateVaccinationInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpdateVvmStatusLogArgs = {
  input: UpdateVvmStatusLogInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUploadTenderToHshArgs = {
  input: UploadTenderToHshInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUpsertPrescriptionRequestLineArgs = {
  input: UpsertPrescriptionRequestLineInput;
  storeId: Scalars['String']['input'];
};

export type MutationsUseSuggestedQuantityArgs = {
  input: UseSuggestedQuantityInput;
  storeId: Scalars['String']['input'];
};

export type NameConnector = {
  __typename: 'NameConnector';
  nodes: Array<NameNode>;
  totalCount: Scalars['Int']['output'];
};

export type NameFilterInput = {
  address1?: InputMaybe<StringFilterInput>;
  address2?: InputMaybe<StringFilterInput>;
  /** Filter by code */
  code?: InputMaybe<StringFilterInput>;
  /** Search filter across name or code */
  codeOrName?: InputMaybe<StringFilterInput>;
  country?: InputMaybe<StringFilterInput>;
  /**
   * Dynamic filter condition AST, currently supporting property conditions
   * on keys visible for the "customer" or "supplier" table scope (the union,
   * since names lists mix both), e.g.
   * `{"And": [{"CustomField": {"key": "k", "filter": {"Text": {"Like": "abc"}}}}]}`
   */
  dynamicFilter?: InputMaybe<Scalars['JSON']['input']>;
  email?: InputMaybe<StringFilterInput>;
  id?: InputMaybe<EqualFilterStringInput>;
  /** Filter by customer property */
  isCustomer?: InputMaybe<Scalars['Boolean']['input']>;
  /** Filter by donor property */
  isDonor?: InputMaybe<Scalars['Boolean']['input']>;
  /** Filter by manufacturer property */
  isManufacturer?: InputMaybe<Scalars['Boolean']['input']>;
  /** Is this name a store */
  isStore?: InputMaybe<Scalars['Boolean']['input']>;
  /** Filter by supplier property */
  isSupplier?: InputMaybe<Scalars['Boolean']['input']>;
  /**
   * Show system names (defaults to false)
   * System names don't have name_store_join thus if queried with true filter, is_visible filter should also be true or null
   * if is_visible is set to true and is_system_name is also true no system names will be returned
   */
  isSystemName?: InputMaybe<Scalars['Boolean']['input']>;
  /** Visibility in current store (based on store_id parameter and existence of name_store_join record) */
  isVisible?: InputMaybe<Scalars['Boolean']['input']>;
  /** Filter by name */
  name?: InputMaybe<StringFilterInput>;
  phone?: InputMaybe<StringFilterInput>;
  /** Code of the store if store is linked to name */
  storeCode?: InputMaybe<StringFilterInput>;
  supplyingStoreId?: InputMaybe<EqualFilterStringInput>;
  /** Filter by the name type */
  type?: InputMaybe<EqualFilterTypeInput>;
};

export type NameNode = {
  __typename: 'NameNode';
  address1?: Maybe<Scalars['String']['output']>;
  address2?: Maybe<Scalars['String']['output']>;
  chargeCode?: Maybe<Scalars['String']['output']>;
  code: Scalars['String']['output'];
  comment?: Maybe<Scalars['String']['output']>;
  country?: Maybe<Scalars['String']['output']>;
  createdDatetime?: Maybe<Scalars['DateTime']['output']>;
  currency?: Maybe<CurrencyNode>;
  customData?: Maybe<Scalars['JSON']['output']>;
  /**
   * Properties v2 values for this name. The raw `name.custom_fields` JSONB
   * blob is filtered server-side to keys that are (a) defined in
   * `custom_field` and not soft-deleted, (b) marked visible for one of this
   * name's table scopes via `custom_field_scope`. Stray keys never reach the
   * client.
   *
   * A name has no single scope: "customer"/"supplier" are independent role
   * flags (not mutually exclusive) and "patient" is a type, so the visible
   * set is the **union** over every scope the name qualifies for —
   * `"patient"` if it's a patient, `"customer"` if `is_customer`,
   * `"supplier"` if `is_supplier`. A name that matches none of these (e.g. a
   * manufacturer/donor/store-only name) has no scope and surfaces nothing.
   */
  customFields?: Maybe<Scalars['JSON']['output']>;
  dateOfBirth?: Maybe<Scalars['NaiveDate']['output']>;
  email?: Maybe<Scalars['String']['output']>;
  firstName?: Maybe<Scalars['String']['output']>;
  freightFactor?: Maybe<Scalars['Float']['output']>;
  gender?: Maybe<GenderTypeNode>;
  hshCode?: Maybe<Scalars['String']['output']>;
  /** The HSH organisation this name is linked to, set in legacy mSupply */
  hshId?: Maybe<Scalars['String']['output']>;
  hshName?: Maybe<Scalars['String']['output']>;
  id: Scalars['String']['output'];
  isCustomer: Scalars['Boolean']['output'];
  isDonor: Scalars['Boolean']['output'];
  isManufacturer: Scalars['Boolean']['output'];
  isOnHold: Scalars['Boolean']['output'];
  isSupplier: Scalars['Boolean']['output'];
  isSystemName: Scalars['Boolean']['output'];
  isVisible: Scalars['Boolean']['output'];
  lastName?: Maybe<Scalars['String']['output']>;
  margin?: Maybe<Scalars['Float']['output']>;
  name: Scalars['String']['output'];
  phone?: Maybe<Scalars['String']['output']>;
  /** Returns a JSON string of the name properties e.g {"property_key": "value"} */
  properties: Scalars['String']['output'];
  store?: Maybe<StoreNode>;
  type: NameNodeType;
  website?: Maybe<Scalars['String']['output']>;
};

export enum NameNodeType {
  Facility = 'FACILITY',
  Invad = 'INVAD',
  Repack = 'REPACK',
  Store = 'STORE',
}

export type NamePropertyConnector = {
  __typename: 'NamePropertyConnector';
  nodes: Array<NamePropertyNode>;
  totalCount: Scalars['Int']['output'];
};

export type NamePropertyNode = {
  __typename: 'NamePropertyNode';
  id: Scalars['String']['output'];
  property: PropertyNode;
  remoteEditable: Scalars['Boolean']['output'];
};

export type NamePropertyResponse = NamePropertyConnector;

export type NameRequired = UpsertSiteErrorInterface & {
  __typename: 'NameRequired';
  description: Scalars['String']['output'];
};

export enum NameSortFieldInput {
  Code = 'code',
  Name = 'name',
}

export type NameSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: NameSortFieldInput;
};

export type NameStoreJoinNode = {
  __typename: 'NameStoreJoinNode';
  id: Scalars['String']['output'];
  nameId: Scalars['String']['output'];
  storeId: Scalars['String']['output'];
};

export type NameTagConnector = {
  __typename: 'NameTagConnector';
  nodes: Array<NameTagNode>;
  totalCount: Scalars['Int']['output'];
};

export type NameTagNode = {
  __typename: 'NameTagNode';
  id: Scalars['String']['output'];
  name: Scalars['String']['output'];
};

export type NamesResponse = NameConnector;

export type NoPermissionForReportData = PrintReportErrorInterface & {
  __typename: 'NoPermissionForReportData';
  description: Scalars['String']['output'];
  errors: Scalars['JSON']['output'];
};

export type NoPermissionForThisStore = InsertAssetErrorInterface &
  InsertDemographicIndicatorErrorInterface &
  InsertDemographicProjectionErrorInterface &
  UpdateDemographicIndicatorErrorInterface &
  UpdateDemographicProjectionErrorInterface & {
    __typename: 'NoPermissionForThisStore';
    description: Scalars['String']['output'];
  };

export type NoRefreshTokenProvided = RefreshTokenErrorInterface & {
  __typename: 'NoRefreshTokenProvided';
  description: Scalars['String']['output'];
};

export type NoSiteAccess = AuthTokenErrorInterface & {
  __typename: 'NoSiteAccess';
  description: Scalars['String']['output'];
};

/** Generic Error Wrapper */
export type NodeError = {
  __typename: 'NodeError';
  error: NodeErrorInterface;
};

export type NodeErrorInterface = {
  description: Scalars['String']['output'];
};

export type NotACentralServerStore = DuplicateTenderErrorInterface &
  InsertTenderErrorInterface & {
    __typename: 'NotACentralServerStore';
    description: Scalars['String']['output'];
  };

export type NotARefreshToken = RefreshTokenErrorInterface & {
  __typename: 'NotARefreshToken';
  description: Scalars['String']['output'];
};

export type NotASupplierOfStore = InsertTenderSuppliersErrorInterface & {
  __typename: 'NotASupplierOfStore';
  description: Scalars['String']['output'];
  /** The supplier's name id */
  nameId: Scalars['String']['output'];
};

export type NotAnInboundShipment = UpdateInboundShipmentLineErrorInterface & {
  __typename: 'NotAnInboundShipment';
  description: Scalars['String']['output'];
};

export type NotAnOutboundShipmentError = UpdateErrorInterface &
  UpdateNameErrorInterface & {
    __typename: 'NotAnOutboundShipmentError';
    description: Scalars['String']['output'];
  };

export type NotConnectedToHsh = UpdateTenderAdvertisingRouteErrorInterface & {
  __typename: 'NotConnectedToHsh';
  description: Scalars['String']['output'];
};

export type NotEnoughStock = UpdateStockRelocationErrorInterface &
  UpsertStockRelocationLineErrorInterface & {
    __typename: 'NotEnoughStock';
    description: Scalars['String']['output'];
    stockLineId: Scalars['String']['output'];
  };

export type NotEnoughStockForReduction =
  InsertOutboundShipmentLineErrorInterface &
    InsertPrescriptionLineErrorInterface &
    UpdateOutboundShipmentLineErrorInterface &
    UpdatePrescriptionLineErrorInterface & {
      __typename: 'NotEnoughStockForReduction';
      batch: StockLineResponse;
      description: Scalars['String']['output'];
      line?: Maybe<InvoiceLineNode>;
    };

export type NotMostRecentGivenDose = UpdateVaccinationErrorInterface & {
  __typename: 'NotMostRecentGivenDose';
  description: Scalars['String']['output'];
};

export type NotSupportedOnAndroid = InitialiseAsCentralServerErrorInterface & {
  __typename: 'NotSupportedOnAndroid';
  description: Scalars['String']['output'];
};

export type NothingRemainingToSupply =
  CreateRequisitionShipmentErrorInterface & {
    __typename: 'NothingRemainingToSupply';
    description: Scalars['String']['output'];
  };

/**
 * Update a nullable value
 *
 * This struct is usually used as an optional value.
 * For example, in an API update input object like `mutableValue:  NullableUpdate | null | undefined`.
 * This is done to encode the following cases (using `mutableValue` from previous example):
 * 1) if `mutableValue` is `null | undefined`, nothing is updated
 * 2) if `mutableValue` object is set:
 * a) if `NullableUpdate.value` is `undefined | null`, the `mutableValue` is set to `null`
 * b) if `NullableUpdate.value` is set, the `mutableValue` is set to the provided `NullableUpdate.value`
 */
export type NullableDateUpdate = {
  value?: InputMaybe<Scalars['NaiveDate']['input']>;
};

/**
 * Update a nullable value
 *
 * This struct is usually used as an optional value.
 * For example, in an API update input object like `mutableValue:  NullableUpdate | null | undefined`.
 * This is done to encode the following cases (using `mutableValue` from previous example):
 * 1) if `mutableValue` is `null | undefined`, nothing is updated
 * 2) if `mutableValue` object is set:
 * a) if `NullableUpdate.value` is `undefined | null`, the `mutableValue` is set to `null`
 * b) if `NullableUpdate.value` is set, the `mutableValue` is set to the provided `NullableUpdate.value`
 */
export type NullableDatetimeUpdate = {
  value?: InputMaybe<Scalars['NaiveDateTime']['input']>;
};

/**
 * Update a nullable value
 *
 * This struct is usually used as an optional value.
 * For example, in an API update input object like `mutableValue:  NullableUpdate | null | undefined`.
 * This is done to encode the following cases (using `mutableValue` from previous example):
 * 1) if `mutableValue` is `null | undefined`, nothing is updated
 * 2) if `mutableValue` object is set:
 * a) if `NullableUpdate.value` is `undefined | null`, the `mutableValue` is set to `null`
 * b) if `NullableUpdate.value` is set, the `mutableValue` is set to the provided `NullableUpdate.value`
 */
export type NullableFloatUpdate = {
  value?: InputMaybe<Scalars['Float']['input']>;
};

/** Sets or clears a value: a missing `value` clears it. */
export type NullableIncotermUpdate = {
  value?: InputMaybe<Incoterm>;
};

/**
 * Update a nullable value
 *
 * This struct is usually used as an optional value.
 * For example, in an API update input object like `mutableValue:  NullableUpdate | null | undefined`.
 * This is done to encode the following cases (using `mutableValue` from previous example):
 * 1) if `mutableValue` is `null | undefined`, nothing is updated
 * 2) if `mutableValue` object is set:
 * a) if `NullableUpdate.value` is `undefined | null`, the `mutableValue` is set to `null`
 * b) if `NullableUpdate.value` is set, the `mutableValue` is set to the provided `NullableUpdate.value`
 */
export type NullableIntUpdate = {
  value?: InputMaybe<Scalars['Int']['input']>;
};

/**
 * Update a nullable value
 *
 * This struct is usually used as an optional value.
 * For example, in an API update input object like `mutableValue:  NullableUpdate | null | undefined`.
 * This is done to encode the following cases (using `mutableValue` from previous example):
 * 1) if `mutableValue` is `null | undefined`, nothing is updated
 * 2) if `mutableValue` object is set:
 * a) if `NullableUpdate.value` is `undefined | null`, the `mutableValue` is set to `null`
 * b) if `NullableUpdate.value` is set, the `mutableValue` is set to the provided `NullableUpdate.value`
 */
export type NullableStringUpdate = {
  value?: InputMaybe<Scalars['String']['input']>;
};

/** Sets or clears a value: a missing `value` clears it. */
export type NullableTenderMethodUpdate = {
  value?: InputMaybe<TenderMethod>;
};

/** Sets or clears a value: a missing `value` clears it. */
export type NullableTenderTermUpdate = {
  value?: InputMaybe<TenderTerm>;
};

/**
 * Update a nullable value
 *
 * This struct is usually used as an optional value.
 * For example, in an API update input object like `mutableValue:  NullableUpdate | null | undefined`.
 * This is done to encode the following cases (using `mutableValue` from previous example):
 * 1) if `mutableValue` is `null | undefined`, nothing is updated
 * 2) if `mutableValue` object is set:
 * a) if `NullableUpdate.value` is `undefined | null`, the `mutableValue` is set to `null`
 * b) if `NullableUpdate.value` is set, the `mutableValue` is set to the provided `NullableUpdate.value`
 */
export type NullableUtcDatetimeUpdate = {
  value?: InputMaybe<Scalars['DateTime']['input']>;
};

export type NumberNode = {
  __typename: 'NumberNode';
  number: Scalars['Int']['output'];
};

export type OkResponse = {
  __typename: 'OkResponse';
  ok: Scalars['Boolean']['output'];
};

export type OnlyApproverCanLeaveHsh =
  UpdateTenderAdvertisingRouteErrorInterface & {
    __typename: 'OnlyApproverCanLeaveHsh';
    description: Scalars['String']['output'];
  };

export type OrderingTooManyItems = UpdateRequestRequisitionErrorInterface &
  UpdateResponseRequisitionErrorInterface & {
    __typename: 'OrderingTooManyItems';
    description: Scalars['String']['output'];
    maxItemsInEmergencyOrder: Scalars['Int']['output'];
  };

export type OtherPartyNotACustomer = InsertCustomerReturnErrorInterface &
  InsertErrorInterface &
  InsertResponseRequisitionErrorInterface &
  UpdateCustomerReturnErrorInterface &
  UpdateNameErrorInterface &
  UpdateRequestRequisitionErrorInterface & {
    __typename: 'OtherPartyNotACustomer';
    description: Scalars['String']['output'];
  };

export type OtherPartyNotASupplier =
  InsertFromResponseRequisitionErrorInterface &
    InsertInboundShipmentErrorInterface &
    InsertRequestRequisitionErrorInterface &
    InsertSupplierReturnErrorInterface &
    UpdateInboundShipmentErrorInterface &
    UpdateRequestRequisitionErrorInterface &
    UpdateReturnOtherPartyErrorInterface & {
      __typename: 'OtherPartyNotASupplier';
      description: Scalars['String']['output'];
    };

export type OtherPartyNotVisible = InsertCustomerReturnErrorInterface &
  InsertErrorInterface &
  InsertFromResponseRequisitionErrorInterface &
  InsertInboundShipmentErrorInterface &
  InsertRequestRequisitionErrorInterface &
  InsertResponseRequisitionErrorInterface &
  InsertSupplierReturnErrorInterface &
  UpdateCustomerReturnErrorInterface &
  UpdateInboundShipmentErrorInterface &
  UpdateNameErrorInterface &
  UpdateRequestRequisitionErrorInterface &
  UpdateReturnOtherPartyErrorInterface & {
    __typename: 'OtherPartyNotVisible';
    description: Scalars['String']['output'];
  };

export type OutboundInvoiceCounts = {
  __typename: 'OutboundInvoiceCounts';
  created: InvoiceCountsSummary;
  /** Number of outbound shipments not shipped yet */
  notShipped: Scalars['Int']['output'];
};

export type OutboundShipmentLineInput = {
  campaignId?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['String']['input'];
  numberOfPacks: Scalars['Float']['input'];
  programId?: InputMaybe<Scalars['String']['input']>;
  reasonOptionId?: InputMaybe<Scalars['String']['input']>;
  receivedNumberOfPacks?: InputMaybe<Scalars['Float']['input']>;
  stockLineId: Scalars['String']['input'];
  /**
   * This store's reason for issuing a different quantity than the customer
   * requested. One value per ITEM — send the same one on every line of the
   * item. ⚠️ Like `receivedNumberOfPacks`, the set-save OVERWRITES it, so
   * omitting it on an updated line CLEARS the stored value.
   */
  transferComment?: InputMaybe<Scalars['String']['input']>;
  vvmStatusId?: InputMaybe<Scalars['String']['input']>;
};

export type OutcomeNotAllowedForDirectContracting =
  EvaluateTenderQuoteErrorInterface & {
    __typename: 'OutcomeNotAllowedForDirectContracting';
    description: Scalars['String']['output'];
  };

export type OverridingStoreNode = {
  __typename: 'OverridingStoreNode';
  storeId: Scalars['String']['output'];
  storeName: Scalars['String']['output'];
};

export type PackSizeCodeCombinationExists =
  InsertPurchaseOrderLineErrorInterface & {
    __typename: 'PackSizeCodeCombinationExists';
    description: Scalars['String']['output'];
    itemCode: Scalars['String']['output'];
    requestedPackSize: Scalars['Float']['output'];
  };

export type PackagingVariantInput = {
  id: Scalars['String']['input'];
  name: Scalars['String']['input'];
  packSize?: InputMaybe<Scalars['Float']['input']>;
  packagingLevel: Scalars['Int']['input'];
  volumePerUnit?: InputMaybe<Scalars['Float']['input']>;
};

export type PackagingVariantNode = {
  __typename: 'PackagingVariantNode';
  /** The confirmed barcode for this packaging, as people read it */
  barcode?: Maybe<Scalars['String']['output']>;
  id: Scalars['String']['output'];
  name: Scalars['String']['output'];
  packSize?: Maybe<Scalars['Float']['output']>;
  packagingLevel: Scalars['Int']['output'];
  volumePerUnit?: Maybe<Scalars['Float']['output']>;
};

/**
 * Pagination input.
 *
 * Option to limit the number of returned items and/or queries large lists in "pages".
 */
export type PaginationInput = {
  /** Max number of returned items */
  first?: InputMaybe<Scalars['Int']['input']>;
  /** First returned item is at the `offset` position in the full list */
  offset?: InputMaybe<Scalars['Int']['input']>;
};

export type PasswordRequired = UpsertSiteErrorInterface & {
  __typename: 'PasswordRequired';
  description: Scalars['String']['output'];
};

export type PatientConnector = {
  __typename: 'PatientConnector';
  nodes: Array<PatientNode>;
  totalCount: Scalars['Int']['output'];
};

export type PatientFilterInput = {
  address1?: InputMaybe<StringFilterInput>;
  address2?: InputMaybe<StringFilterInput>;
  code?: InputMaybe<StringFilterInput>;
  code2?: InputMaybe<StringFilterInput>;
  /** Matches the code or the secondary code (code 2) */
  codeOrCode2?: InputMaybe<StringFilterInput>;
  country?: InputMaybe<StringFilterInput>;
  dateOfBirth?: InputMaybe<DateFilterInput>;
  dateOfDeath?: InputMaybe<DateFilterInput>;
  /**
   * Dynamic filter condition AST, currently supporting property conditions
   * on keys visible for the "patient" table scope, e.g.
   * `{"And": [{"CustomField": {"key": "k", "filter": {"Text": {"Like": "abc"}}}}]}`
   */
  dynamicFilter?: InputMaybe<Scalars['JSON']['input']>;
  email?: InputMaybe<StringFilterInput>;
  firstName?: InputMaybe<StringFilterInput>;
  gender?: InputMaybe<EqualFilterGenderType>;
  id?: InputMaybe<EqualFilterStringInput>;
  identifier?: InputMaybe<StringFilterInput>;
  /**
   * Only patients visible in the queried store (it has a visible
   * name_store_join for them), or with false only those that aren't.
   * Unset, patients are returned whichever store they belong to. Read by
   * the `patients` query only.
   */
  isVisible?: InputMaybe<Scalars['Boolean']['input']>;
  lastName?: InputMaybe<StringFilterInput>;
  name?: InputMaybe<StringFilterInput>;
  nextOfKinName?: InputMaybe<StringFilterInput>;
  phone?: InputMaybe<StringFilterInput>;
  programEnrolmentName?: InputMaybe<StringFilterInput>;
};

export type PatientNode = {
  __typename: 'PatientNode';
  address1?: Maybe<Scalars['String']['output']>;
  address2?: Maybe<Scalars['String']['output']>;
  age?: Maybe<Scalars['Int']['output']>;
  code: Scalars['String']['output'];
  code2?: Maybe<Scalars['String']['output']>;
  contactTraces: ContactTraceResponse;
  country?: Maybe<Scalars['String']['output']>;
  createdDatetime?: Maybe<Scalars['DateTime']['output']>;
  /**
   * Patient custom property values (`name.custom_fields`), filtered to keys
   * defined and visible for the `patient` table scope. Mirrors
   * `NameNode.custom_fields` but always uses the `"patient"` scope.
   */
  customFields?: Maybe<Scalars['JSON']['output']>;
  dateOfBirth?: Maybe<Scalars['NaiveDate']['output']>;
  dateOfDeath?: Maybe<Scalars['NaiveDate']['output']>;
  document?: Maybe<DocumentNode>;
  /**
   * Returns a draft version of the document data.
   *
   * The draft version can differ from the current document data if a patient has been edited
   * remotely in mSupply.
   * In this case the draft version contains the mSupply patient changes, i.e. information from
   * the name row has been integrated into the current document version.
   * When editing a patient in omSupply the document draft version should be used.
   * This means when the document is eventually saved, the remote changes are incorporated into
   * the document data.
   */
  documentDraft?: Maybe<Scalars['JSON']['output']>;
  email?: Maybe<Scalars['String']['output']>;
  firstName?: Maybe<Scalars['String']['output']>;
  gender?: Maybe<GenderTypeNode>;
  id: Scalars['String']['output'];
  isDeceased: Scalars['Boolean']['output'];
  lastName?: Maybe<Scalars['String']['output']>;
  name: Scalars['String']['output'];
  nextOfKin?: Maybe<PatientNode>;
  nextOfKinId?: Maybe<Scalars['String']['output']>;
  /**
   * If a next of kin link exists, returns the name of the next of kin patient.
   * Otherwise, this returns the plain text field, which allows for recording
   * next of kin name where a patient record for the next of kin does not exist.
   */
  nextOfKinName?: Maybe<Scalars['String']['output']>;
  phone?: Maybe<Scalars['String']['output']>;
  programEnrolments: ProgramEnrolmentResponse;
  website?: Maybe<Scalars['String']['output']>;
};

export type PatientNodeContactTracesArgs = {
  filter?: InputMaybe<ContactTraceFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<ContactTraceSortInput>;
};

export type PatientNodeProgramEnrolmentsArgs = {
  filter?: InputMaybe<ProgramEnrolmentFilterInput>;
};

export type PatientResponse = PatientConnector;

export type PatientSearchConnector = {
  __typename: 'PatientSearchConnector';
  nodes: Array<PatientSearchNode>;
  totalCount: Scalars['Int']['output'];
};

export type PatientSearchInput = {
  /** Patient code */
  code?: InputMaybe<Scalars['String']['input']>;
  /** Secondary patient code */
  code2?: InputMaybe<Scalars['String']['input']>;
  dateOfBirth?: InputMaybe<Scalars['NaiveDate']['input']>;
  firstName?: InputMaybe<Scalars['String']['input']>;
  gender?: InputMaybe<GenderTypeNode>;
  identifier?: InputMaybe<Scalars['String']['input']>;
  lastName?: InputMaybe<Scalars['String']['input']>;
  name?: InputMaybe<Scalars['String']['input']>;
};

export type PatientSearchNode = {
  __typename: 'PatientSearchNode';
  patient: PatientNode;
  score: Scalars['Float']['output'];
};

export type PatientSearchResponse = PatientSearchConnector;

export enum PatientSortFieldInput {
  Address1 = 'address1',
  Address2 = 'address2',
  Code = 'code',
  Code2 = 'code2',
  Country = 'country',
  CreatedDatetime = 'createdDatetime',
  DateOfBirth = 'dateOfBirth',
  DateOfDeath = 'dateOfDeath',
  Email = 'email',
  FirstName = 'firstName',
  Gender = 'gender',
  LastName = 'lastName',
  Name = 'name',
  Phone = 'phone',
}

export type PatientSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: PatientSortFieldInput;
};

export type PeriodConnector = {
  __typename: 'PeriodConnector';
  nodes: Array<PeriodNode>;
  totalCount: Scalars['Int']['output'];
};

export type PeriodFilterInput = {
  endDate?: InputMaybe<DateFilterInput>;
  id?: InputMaybe<EqualFilterStringInput>;
  periodScheduleId?: InputMaybe<EqualFilterStringInput>;
  startDate?: InputMaybe<DateFilterInput>;
};

export type PeriodNode = {
  __typename: 'PeriodNode';
  endDate: Scalars['NaiveDate']['output'];
  id: Scalars['String']['output'];
  name: Scalars['String']['output'];
  startDate: Scalars['NaiveDate']['output'];
};

export type PeriodScheduleFilterInput = {
  id?: InputMaybe<EqualFilterStringInput>;
  name?: InputMaybe<EqualFilterStringInput>;
};

export type PeriodScheduleNode = {
  __typename: 'PeriodScheduleNode';
  id: Scalars['String']['output'];
  name: Scalars['String']['output'];
  periods: Array<SchedulePeriodNode>;
};

export type PeriodScheduleRowConnector = {
  __typename: 'PeriodScheduleRowConnector';
  nodes: Array<PeriodScheduleRowNode>;
  totalCount: Scalars['Int']['output'];
};

export type PeriodScheduleRowNode = {
  __typename: 'PeriodScheduleRowNode';
  id: Scalars['String']['output'];
  name: Scalars['String']['output'];
};

export type PeriodScheduleRowResponse = PeriodScheduleRowConnector;

export type PeriodSchedulesConnector = {
  __typename: 'PeriodSchedulesConnector';
  nodes: Array<PeriodScheduleNode>;
};

export type PeriodSchedulesResponse = PeriodSchedulesConnector;

export type PeriodsResponse = PeriodConnector;

export type PluginDataConnector = {
  __typename: 'PluginDataConnector';
  nodes: Array<PluginDataNode>;
  totalCount: Scalars['Int']['output'];
};

export type PluginDataFilterInput = {
  dataIdentifier?: InputMaybe<EqualFilterStringInput>;
  datetime?: InputMaybe<DatetimeFilterInput>;
  id?: InputMaybe<EqualFilterStringInput>;
  relatedRecordId?: InputMaybe<EqualFilterStringInput>;
  storeId?: InputMaybe<EqualFilterStringInput>;
};

export type PluginDataNode = {
  __typename: 'PluginDataNode';
  data: Scalars['String']['output'];
  dataIdentifier: Scalars['String']['output'];
  /** Optional, plugin-controlled timestamp (e.g. an "update time"). */
  datetime?: Maybe<Scalars['DateTime']['output']>;
  id: Scalars['String']['output'];
  pluginCode: Scalars['String']['output'];
  relatedRecordId?: Maybe<Scalars['String']['output']>;
  storeId?: Maybe<Scalars['String']['output']>;
};

export type PluginDataResponse = PluginDataConnector;

export enum PluginDataSortFieldInput {
  Datetime = 'datetime',
  Id = 'id',
  PluginCode = 'pluginCode',
}

export type PluginDataSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: PluginDataSortFieldInput;
};

export type PluginInfoNode = {
  __typename: 'PluginInfoNode';
  /**
   * How the bundle's form plugins stand against this server, read before
   * installing: each program key's current program, each document type's
   * existing registry entry and whether installing it would blank the old
   * client's form, and the programs to choose from. Null on an install's
   * result.
   */
  formInstallPreview?: Maybe<FormInstallPreviewNode>;
  /**
   * What the install did to each form plugin's registry entries: the
   * report the CLI prints, one node per declared type. Null for an
   * uploaded bundle not yet installed, and empty for a bundle with no form
   * plugin.
   */
  installedDocumentTypes?: Maybe<Array<InstalledDocumentTypeNode>>;
  pluginInfo: Scalars['JSON']['output'];
};

/** The program chosen for one of a form plugin's program keys. */
export type PluginProgramInput = {
  programId: Scalars['String']['input'];
  programKey: Scalars['String']['input'];
};

export type PopulationForecastCourseNode = {
  __typename: 'PopulationForecastCourseNode';
  /**
   * The average doses a person gets in a year, counted in place of the number of
   * doses when set
   */
  annualDosesPerPerson?: Maybe<Scalars['Float']['output']>;
  annualTargetDoses: Scalars['Float']['output'];
  courseName: Scalars['String']['output'];
  coverageRate: Scalars['Float']['output'];
  /** Null when the course targets the whole population */
  demographicName?: Maybe<Scalars['String']['output']>;
  dosesPerUnit: Scalars['Float']['output'];
  lossFactor: Scalars['Float']['output'];
  monthlyDoses: Scalars['Float']['output'];
  monthlyUnits: Scalars['Float']['output'];
  numberOfDoses: Scalars['Int']['output'];
  targetPopulation: Scalars['Float']['output'];
  wastageRate: Scalars['Float']['output'];
};

export type PopulationForecastNode = {
  __typename: 'PopulationForecastNode';
  /** One per covering course-and-demographic */
  courses: Array<PopulationForecastCourseNode>;
  /** Null on a forecast converted from an older site's data */
  populationServed?: Maybe<Scalars['Float']['output']>;
};

/** The context we are editing pref within (e.g. prefs for given store, user, etc.) */
export type PreferenceDescriptionContext = {
  storeId?: InputMaybe<Scalars['String']['input']>;
};

export type PreferenceDescriptionNode = {
  __typename: 'PreferenceDescriptionNode';
  key: PreferenceKey;
  /**
   * The stores that pin their own value instead of following this global
   * one, by store name. Empty where none do; null unless this is the global
   * listing of an overridable preference.
   */
  overridingStores?: Maybe<Array<OverridingStoreNode>>;
  /**
   * How this store arrives at `value`, for a global preference a store may
   * override. Null for every other preference, and in the global listing.
   */
  storeOverride?: Maybe<StoreOverrideNode>;
  /**
   * WARNING: Type loss - holds any kind of pref value (for edit UI).
   * Use the PreferencesNode to load the strictly typed value.
   */
  value: Scalars['JSON']['output'];
  valueType: PreferenceValueNodeType;
};

export enum PreferenceKey {
  AdjustForNumberOfDaysOutOfStock = 'adjustForNumberOfDaysOutOfStock',
  AllowTrackingOfStockByDonor = 'allowTrackingOfStockByDonor',
  AskForPatientType = 'askForPatientType',
  AuthorisePurchaseOrder = 'authorisePurchaseOrder',
  Backdating = 'backdating',
  BlindStocktake = 'blindStocktake',
  CanChangeTargetMonthsOfStock = 'canChangeTargetMonthsOfStock',
  CanConfirmOwnTender = 'canConfirmOwnTender',
  CanCreateInternalOrderFromARequisition = 'canCreateInternalOrderFromARequisition',
  CustomTranslations = 'customTranslations',
  CustomTranslationsV2 = 'customTranslationsV2',
  DaysInMonth = 'daysInMonth',
  DecimalPlacesForNumbers = 'decimalPlacesForNumbers',
  DisableManualReturns = 'disableManualReturns',
  DispensingScreen = 'dispensingScreen',
  DisplayPopulationBasedForecasting = 'displayPopulationBasedForecasting',
  DoNotPrintPlaceholderLineLabels = 'doNotPrintPlaceholderLineLabels',
  ExpiredStockIssueThreshold = 'expiredStockIssueThreshold',
  ExpiredStockPreventIssue = 'expiredStockPreventIssue',
  ExternalInboundShipmentLinesMustBeAuthorised = 'externalInboundShipmentLinesMustBeAuthorised',
  FirstThresholdForExpiringItems = 'firstThresholdForExpiringItems',
  GenderOptions = 'genderOptions',
  GlobalLogo = 'globalLogo',
  GlobalTableConfigs = 'globalTableConfigs',
  GlobalTableDefaultConfigs = 'globalTableDefaultConfigs',
  InboundShipmentAutoVerify = 'inboundShipmentAutoVerify',
  InvoiceStatusOptions = 'invoiceStatusOptions',
  IsGaps = 'isGaps',
  ItemMarginOverridesSupplierMargin = 'itemMarginOverridesSupplierMargin',
  ManageVaccinesInDoses = 'manageVaccinesInDoses',
  ManageVvmStatusForStock = 'manageVvmStatusForStock',
  NumberOfMonthsThresholdToShowLowStockAlertsForProducts = 'numberOfMonthsThresholdToShowLowStockAlertsForProducts',
  NumberOfMonthsThresholdToShowOverStockAlertsForProducts = 'numberOfMonthsThresholdToShowOverStockAlertsForProducts',
  NumberOfMonthsToCheckForConsumptionWhenCalculatingOutOfStockProducts = 'numberOfMonthsToCheckForConsumptionWhenCalculatingOutOfStockProducts',
  OrderInPacks = 'orderInPacks',
  PreventTransfersMonthsBeforeInitialisation = 'preventTransfersMonthsBeforeInitialisation',
  PromptForBatchAndExpiryOnInboundShipments = 'promptForBatchAndExpiryOnInboundShipments',
  ReceivePaymentsFromPrescriptions = 'receivePaymentsFromPrescriptions',
  ReportStoreTags = 'reportStoreTags',
  RequisitionAutoFinalise = 'requisitionAutoFinalise',
  SecondThresholdForExpiringItems = 'secondThresholdForExpiringItems',
  SelectDestinationStoreForAnInternalOrder = 'selectDestinationStoreForAnInternalOrder',
  ShowActivityInInternalOrders = 'showActivityInInternalOrders',
  ShowContactTracing = 'showContactTracing',
  ShowForecastingInInternalOrders = 'showForecastingInInternalOrders',
  ShowIndicativePriceInRequisitions = 'showIndicativePriceInRequisitions',
  SkipIntermediateStatusesInOutbound = 'skipIntermediateStatusesInOutbound',
  SortByVvmStatusThenExpiry = 'sortByVvmStatusThenExpiry',
  StartWithUnnamedPatient = 'startWithUnnamedPatient',
  StoreCustomColour = 'storeCustomColour',
  SyncRecordsDisplayThreshold = 'syncRecordsDisplayThreshold',
  TenderPriceBlindMethods = 'tenderPriceBlindMethods',
  TransferStockToInternalCustomersAtCostPrice = 'transferStockToInternalCustomersAtCostPrice',
  UseSimplifiedMobileUi = 'useSimplifiedMobileUi',
  UseUnnamedPatient = 'useUnnamedPatient',
  WarnWhenMissingRecentStocktake = 'warnWhenMissingRecentStocktake',
  WarningForExcessRequest = 'warningForExcessRequest',
}

export type PreferenceMutations = {
  __typename: 'PreferenceMutations';
  /** Removes all of a store's estimated consumption */
  clearConsumptionEstimates: OkResponse;
  /**
   * Replaces the estimated consumption of the items named: each ends up with
   * exactly the months given, and unchanged months aren't rewritten. Items not
   * named are left alone. Nothing is saved if any line has a problem; `dryRun`
   * checks the lines without saving.
   */
  replaceConsumptionEstimates: ReplaceConsumptionEstimatesResponse;
  upsertPreferences: OkResponse;
};

export type PreferenceMutationsClearConsumptionEstimatesArgs = {
  forStoreId: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type PreferenceMutationsReplaceConsumptionEstimatesArgs = {
  input: ReplaceConsumptionEstimatesInput;
  storeId: Scalars['String']['input'];
};

export type PreferenceMutationsUpsertPreferencesArgs = {
  input: UpsertPreferencesInput;
  storeId: Scalars['String']['input'];
};

export enum PreferenceNodeType {
  Global = 'GLOBAL',
  Store = 'STORE',
}

export enum PreferenceValueNodeType {
  BackdatingData = 'BACKDATING_DATA',
  Boolean = 'BOOLEAN',
  Colour = 'COLOUR',
  CustomTranslations = 'CUSTOM_TRANSLATIONS',
  CustomTranslationsV2 = 'CUSTOM_TRANSLATIONS_V2',
  DispensingScreen = 'DISPENSING_SCREEN',
  Float = 'FLOAT',
  Image = 'IMAGE',
  Integer = 'INTEGER',
  MultiChoice = 'MULTI_CHOICE',
  String = 'STRING',
  WarnWhenMissingRecentStocktakeData = 'WARN_WHEN_MISSING_RECENT_STOCKTAKE_DATA',
}

export type PreferencesNode = {
  __typename: 'PreferencesNode';
  adjustForNumberOfDaysOutOfStock: Scalars['Boolean']['output'];
  allowTrackingOfStockByDonor: Scalars['Boolean']['output'];
  /**
   * Whether the Simple screen asks if the patient is an outpatient or an
   * inpatient.
   */
  askForPatientType: Scalars['Boolean']['output'];
  authorisePurchaseOrder: Scalars['Boolean']['output'];
  backdating: BackdatingNode;
  blindStocktake: Scalars['Boolean']['output'];
  canChangeTargetMonthsOfStock: Scalars['Boolean']['output'];
  canConfirmOwnTender: Scalars['Boolean']['output'];
  canCreateInternalOrderFromARequisition: Scalars['Boolean']['output'];
  customTranslations: Scalars['JSONObject']['output'];
  customTranslationsV2: Scalars['JSON']['output'];
  daysInMonth: Scalars['Float']['output'];
  decimalPlacesForNumbers: Scalars['Int']['output'];
  disableManualReturns: Scalars['Boolean']['output'];
  /**
   * Which screen dispensing opens on: the store's own value where it has
   * one, else the global value.
   */
  dispensingScreen: DispensingScreenNode;
  displayPopulationBasedForecasting: Scalars['Boolean']['output'];
  doNotPrintPlaceholderLineLabels: Scalars['Boolean']['output'];
  expiredStockIssueThreshold: Scalars['Int']['output'];
  expiredStockPreventIssue: Scalars['Boolean']['output'];
  externalInboundShipmentLinesMustBeAuthorised: Scalars['Boolean']['output'];
  firstThresholdForExpiringItems: Scalars['Int']['output'];
  genderOptions: Array<GenderTypeNode>;
  /**
   * Base64 data-URL logo used as fallback when a store has no logo.
   * Large - don't add to eagerly-fetched preference queries.
   */
  globalLogo: Scalars['String']['output'];
  globalTableConfigs: Scalars['JSON']['output'];
  globalTableDefaultConfigs: Scalars['JSON']['output'];
  inboundShipmentAutoVerify: Scalars['Boolean']['output'];
  invoiceStatusOptions: Array<InvoiceNodeStatus>;
  isGaps: Scalars['Boolean']['output'];
  itemMarginOverridesSupplierMargin: Scalars['Boolean']['output'];
  manageVaccinesInDoses: Scalars['Boolean']['output'];
  manageVvmStatusForStock: Scalars['Boolean']['output'];
  numberOfMonthsThresholdToShowLowStockAlertsForProducts: Scalars['Float']['output'];
  numberOfMonthsThresholdToShowOverStockAlertsForProducts: Scalars['Float']['output'];
  numberOfMonthsToCheckForConsumptionWhenCalculatingOutOfStockProducts: Scalars['Int']['output'];
  orderInPacks: Scalars['Boolean']['output'];
  preventTransfersMonthsBeforeInitialisation: Scalars['Int']['output'];
  promptForBatchAndExpiryOnInboundShipments: Scalars['Boolean']['output'];
  receivePaymentsFromPrescriptions: Scalars['Boolean']['output'];
  requisitionAutoFinalise: Scalars['Boolean']['output'];
  secondThresholdForExpiringItems: Scalars['Int']['output'];
  selectDestinationStoreForAnInternalOrder: Scalars['Boolean']['output'];
  showActivityInInternalOrders: Scalars['Boolean']['output'];
  showContactTracing: Scalars['Boolean']['output'];
  showForecastingInInternalOrders: Scalars['Boolean']['output'];
  showIndicativePriceInRequisitions: Scalars['Boolean']['output'];
  sortByVvmStatusThenExpiry: Scalars['Boolean']['output'];
  /**
   * Whether each new visit on the Simple screen starts with the unnamed
   * patient chosen.
   */
  startWithUnnamedPatient: Scalars['Boolean']['output'];
  storeCustomColour: Scalars['String']['output'];
  syncRecordsDisplayThreshold: Scalars['Int']['output'];
  /** The tender methods whose quotes are evaluated price blind. */
  tenderPriceBlindMethods: Array<TenderMethod>;
  transferStockToInternalCustomersAtCostPrice: Scalars['Boolean']['output'];
  useSimplifiedMobileUi: Scalars['Boolean']['output'];
  /** Whether the store can dispense to its unnamed patient. */
  useUnnamedPatient: Scalars['Boolean']['output'];
  warnWhenMissingRecentStocktake: WarnWhenMissingRecentStocktakeDataNode;
  warningForExcessRequest: Scalars['Boolean']['output'];
};

export type PreferredQuoteMustBeAcceptable =
  EvaluateTenderQuoteErrorInterface & {
    __typename: 'PreferredQuoteMustBeAcceptable';
    description: Scalars['String']['output'];
  };

export type PreferredQuoteRanksFirst = EvaluateTenderQuoteErrorInterface & {
  __typename: 'PreferredQuoteRanksFirst';
  description: Scalars['String']['output'];
};

export type PrescriptionLineInput = {
  id: Scalars['String']['input'];
  numberOfPacks: Scalars['Float']['input'];
  stockLineId: Scalars['String']['input'];
};

export type PrescriptionRequestConnector = {
  __typename: 'PrescriptionRequestConnector';
  nodes: Array<PrescriptionRequestNode>;
  totalCount: Scalars['Int']['output'];
};

export type PrescriptionRequestFilterInput = {
  createdDatetime?: InputMaybe<DatetimeFilterInput>;
  /**
   * When the request was dispensed — set by the hand-over's status flip, so
   * it is null on everything not yet dispensed. Window a "dispensed in
   * period" count on THIS, never on `status`: a status advances, so a
   * status-windowed figure falls as records progress.
   */
  dispensedDatetime?: InputMaybe<DatetimeFilterInput>;
  /**
   * Dynamic filter condition AST, currently supporting custom field
   * conditions on keys visible for the "prescription_request" scope, e.g.
   * `{"And": [{"CustomField": {"key": "k", "filter": {"Text": {"Like": "abc"}}}}]}`
   */
  dynamicFilter?: InputMaybe<Scalars['JSON']['input']>;
  id?: InputMaybe<EqualFilterStringInput>;
  patientId?: InputMaybe<EqualFilterStringInput>;
  patientName?: InputMaybe<StringFilterInput>;
  prescriptionDatetime?: InputMaybe<DatetimeFilterInput>;
  prescriptionRequestNumber?: InputMaybe<EqualFilterBigNumberInput>;
  status?: InputMaybe<EqualFilterPrescriptionRequestStatusInput>;
  /** The prescriber — the username of the account that created the request */
  username?: InputMaybe<StringFilterInput>;
};

export type PrescriptionRequestLineConnector = {
  __typename: 'PrescriptionRequestLineConnector';
  nodes: Array<PrescriptionRequestLineNode>;
  totalCount: Scalars['Int']['output'];
};

export type PrescriptionRequestLineNode = {
  __typename: 'PrescriptionRequestLineNode';
  id: Scalars['String']['output'];
  item?: Maybe<ItemNode>;
  itemId: Scalars['String']['output'];
  /** Directions */
  note?: Maybe<Scalars['String']['output']>;
  /** Prescribed quantity, in units */
  numberOfUnits: Scalars['Float']['output'];
  prescriptionRequestId: Scalars['String']['output'];
};

export type PrescriptionRequestNode = {
  __typename: 'PrescriptionRequestNode';
  clinician?: Maybe<ClinicianNode>;
  /**
   * The clinician the request names — resolved through `clinician_link`,
   * so this is the clinician's own id and stays right across a merge. Null
   * when none was chosen; distinct from `user`, which is who entered the
   * request (spec/prescription-requests § who is recorded).
   */
  clinicianId?: Maybe<Scalars['String']['output']>;
  comment?: Maybe<Scalars['String']['output']>;
  createdDatetime: Scalars['DateTime']['output'];
  /**
   * Properties-v2 values, filtered to the keys visible for the
   * "prescription_request" scope
   */
  customFields?: Maybe<Scalars['JSON']['output']>;
  diagnosis?: Maybe<DiagnosisNode>;
  diagnosisId?: Maybe<Scalars['String']['output']>;
  dispensedDatetime?: Maybe<Scalars['DateTime']['output']>;
  id: Scalars['String']['output'];
  lines: PrescriptionRequestLineConnector;
  /**
   * Non-null: a request cannot exist without one. `patient_link_id` is NOT
   * NULL with an FK, and the insert validates the id through the same
   * PatientFilter the loader reads, so a miss here means the row is corrupt
   * rather than the patient being absent — which is why it errors instead of
   * answering null. Typed `Option` it could only ever have been Some or an
   * error, which told the client the one thing that cannot happen.
   */
  patient: PatientNode;
  patientId: Scalars['String']['output'];
  prescriptionDatetime: Scalars['DateTime']['output'];
  prescriptionRequestNumber: Scalars['Int']['output'];
  readyDatetime?: Maybe<Scalars['DateTime']['output']>;
  status: PrescriptionRequestNodeStatus;
  storeId: Scalars['String']['output'];
  /**
   * The account that ENTERED the request. Never presented as the
   * prescriber, and not the same fact as `clinician`
   * (spec/prescription-requests § who is recorded).
   */
  user?: Maybe<UserNode>;
};

export enum PrescriptionRequestNodeStatus {
  Dispensed = 'DISPENSED',
  New = 'NEW',
  ReadyToDispense = 'READY_TO_DISPENSE',
}

export type PrescriptionRequestResponse =
  | PrescriptionRequestNode
  | RecordNotFound;

export enum PrescriptionRequestSortFieldInput {
  CreatedDatetime = 'createdDatetime',
  PrescriptionDatetime = 'prescriptionDatetime',
  PrescriptionRequestNumber = 'prescriptionRequestNumber',
  Status = 'status',
}

export type PrescriptionRequestSortInput = {
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: PrescriptionRequestSortFieldInput;
};

export type PrescriptionRequestsResponse = PrescriptionRequestConnector;

export type PriceAdjustmentTooLow = EvaluateTenderQuoteErrorInterface & {
  __typename: 'PriceAdjustmentTooLow';
  description: Scalars['String']['output'];
};

export type PricingNode = {
  __typename: 'PricingNode';
  foreignCurrencyTotalAfterTax?: Maybe<Scalars['Float']['output']>;
  serviceTotalAfterTax: Scalars['Float']['output'];
  serviceTotalBeforeTax: Scalars['Float']['output'];
  stockTotalAfterTax: Scalars['Float']['output'];
  stockTotalBeforeTax: Scalars['Float']['output'];
  taxPercentage?: Maybe<Scalars['Float']['output']>;
  totalAfterTax: Scalars['Float']['output'];
  totalBeforeTax: Scalars['Float']['output'];
  /** Sum of number_of_packs * volume_per_pack over stock lines */
  totalVolume: Scalars['Float']['output'];
};

export enum PrintFormat {
  Excel = 'EXCEL',
  Html = 'HTML',
  Pdf = 'PDF',
}

export type PrintReportError = {
  __typename: 'PrintReportError';
  error: PrintReportErrorInterface;
};

export type PrintReportErrorInterface = {
  description: Scalars['String']['output'];
};

export type PrintReportNode = {
  __typename: 'PrintReportNode';
  /**
   * Return the file id of the generated report.
   * The file can be fetched using the /files?id={id} endpoint
   */
  fileId: Scalars['String']['output'];
};

export type PrintReportResponse = PrintReportError | PrintReportNode;

/** This struct is used to sort report data by a key and in descending or ascending order */
export type PrintReportSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: Scalars['String']['input'];
};

export type PrinterConnector = {
  __typename: 'PrinterConnector';
  nodes: Array<PrinterNode>;
  totalCount: Scalars['Int']['output'];
};

export type PrinterFilterInput = {
  address?: InputMaybe<EqualFilterStringInput>;
  description?: InputMaybe<StringFilterInput>;
  id?: InputMaybe<EqualFilterStringInput>;
};

export type PrinterNode = {
  __typename: 'PrinterNode';
  address: Scalars['String']['output'];
  description: Scalars['String']['output'];
  id: Scalars['String']['output'];
  labelHeight: Scalars['Int']['output'];
  labelWidth: Scalars['Int']['output'];
  port: Scalars['Int']['output'];
};

/** State of central's processor pause. */
export type ProcessorsPausedNode = {
  __typename: 'ProcessorsPausedNode';
  isPaused: Scalars['Boolean']['output'];
};

export type ProgramConnector = {
  __typename: 'ProgramConnector';
  nodes: Array<ProgramNode>;
  totalCount: Scalars['Int']['output'];
};

export type ProgramEnrolmentConnector = {
  __typename: 'ProgramEnrolmentConnector';
  nodes: Array<ProgramEnrolmentNode>;
  totalCount: Scalars['Int']['output'];
};

export type ProgramEnrolmentFilterInput = {
  documentName?: InputMaybe<EqualFilterStringInput>;
  enrolmentDatetime?: InputMaybe<DatetimeFilterInput>;
  isImmunisationProgram?: InputMaybe<Scalars['Boolean']['input']>;
  patientId?: InputMaybe<EqualFilterStringInput>;
  programEnrolmentId?: InputMaybe<StringFilterInput>;
  /** The program id */
  programId?: InputMaybe<EqualFilterStringInput>;
  programName?: InputMaybe<StringFilterInput>;
  status?: InputMaybe<StringFilterInput>;
  /** Same as program enrolment document type */
  type?: InputMaybe<EqualFilterStringInput>;
};

export type ProgramEnrolmentNode = {
  __typename: 'ProgramEnrolmentNode';
  activeProgramEvents: ProgramEventResponse;
  contextId: Scalars['String']['output'];
  /** The encounter document */
  document: DocumentNode;
  /**
   * The registry entry of the document's type, resolved from the row's own
   * type without loading the document.
   */
  documentRegistry?: Maybe<DocumentRegistryNode>;
  /** The program document */
  encounters: EncounterConnector;
  enrolmentDatetime: Scalars['DateTime']['output'];
  id: Scalars['String']['output'];
  isImmunisationProgram: Scalars['Boolean']['output'];
  /** The program document name */
  name: Scalars['String']['output'];
  patient: PatientNode;
  patientId: Scalars['String']['output'];
  programEnrolmentId?: Maybe<Scalars['String']['output']>;
  status?: Maybe<Scalars['String']['output']>;
  /** The program type */
  type: Scalars['String']['output'];
};

export type ProgramEnrolmentNodeActiveProgramEventsArgs = {
  at?: InputMaybe<Scalars['DateTime']['input']>;
  filter?: InputMaybe<ProgramEventFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<ProgramEventSortInput>;
};

export type ProgramEnrolmentNodeEncountersArgs = {
  filter?: InputMaybe<EncounterFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<EncounterSortInput>;
};

export type ProgramEnrolmentResponse = ProgramEnrolmentConnector;

export enum ProgramEnrolmentSortFieldInput {
  EnrolmentDatetime = 'enrolmentDatetime',
  PatientId = 'patientId',
  ProgramEnrolmentId = 'programEnrolmentId',
  Status = 'status',
  Type = 'type',
}

export type ProgramEnrolmentSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: ProgramEnrolmentSortFieldInput;
};

export type ProgramEventConnector = {
  __typename: 'ProgramEventConnector';
  nodes: Array<ProgramEventNode>;
  totalCount: Scalars['Int']['output'];
};

export type ProgramEventFilterInput = {
  activeEndDatetime?: InputMaybe<DatetimeFilterInput>;
  activeStartDatetime?: InputMaybe<DatetimeFilterInput>;
  data?: InputMaybe<StringFilterInput>;
  documentName?: InputMaybe<EqualFilterStringInput>;
  documentType?: InputMaybe<EqualFilterStringInput>;
  patientId?: InputMaybe<EqualFilterStringInput>;
  /** The event type */
  type?: InputMaybe<EqualFilterStringInput>;
};

export type ProgramEventNode = {
  __typename: 'ProgramEventNode';
  activeEndDatetime: Scalars['DateTime']['output'];
  activeStartDatetime: Scalars['DateTime']['output'];
  data?: Maybe<Scalars['String']['output']>;
  datetime: Scalars['DateTime']['output'];
  /** The document associated with the document_name */
  document?: Maybe<DocumentNode>;
  documentName?: Maybe<Scalars['String']['output']>;
  documentType: Scalars['String']['output'];
  patient?: Maybe<PatientNode>;
  patientId?: Maybe<Scalars['String']['output']>;
  type: Scalars['String']['output'];
};

export type ProgramEventResponse = ProgramEventConnector;

export enum ProgramEventSortFieldInput {
  ActiveEndDatetime = 'activeEndDatetime',
  ActiveStartDatetime = 'activeStartDatetime',
  Datetime = 'datetime',
  DocumentName = 'documentName',
  DocumentType = 'documentType',
  Type = 'type',
}

export type ProgramEventSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: ProgramEventSortFieldInput;
};

export type ProgramFilterInput = {
  contextId?: InputMaybe<EqualFilterStringInput>;
  elmisCode?: InputMaybe<EqualFilterStringInput>;
  existsForStoreId?: InputMaybe<EqualFilterStringInput>;
  id?: InputMaybe<EqualFilterStringInput>;
  isImmunisation?: InputMaybe<Scalars['Boolean']['input']>;
  itemId?: InputMaybe<EqualFilterStringInput>;
  name?: InputMaybe<StringFilterInput>;
};

export type ProgramIndicatorConnector = {
  __typename: 'ProgramIndicatorConnector';
  nodes: Array<ProgramIndicatorNode>;
  totalCount: Scalars['Int']['output'];
};

export type ProgramIndicatorFilterInput = {
  id?: InputMaybe<EqualFilterStringInput>;
  programId?: InputMaybe<EqualFilterStringInput>;
};

export type ProgramIndicatorNode = {
  __typename: 'ProgramIndicatorNode';
  code?: Maybe<Scalars['String']['output']>;
  id: Scalars['String']['output'];
  lineAndColumns: Array<IndicatorLineNode>;
  program: ProgramNode;
};

export type ProgramIndicatorResponse = ProgramIndicatorConnector;

export enum ProgramIndicatorSortFieldInput {
  Code = 'code',
  ProgramId = 'programId',
}

export type ProgramIndicatorSortInput = {
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  key: ProgramIndicatorSortFieldInput;
};

export type ProgramNode = {
  __typename: 'ProgramNode';
  /**
   * The context the program's documents (its enrolments and encounters)
   * belong to: what a document registry entry's `contextId` names. Often,
   * but not always, the program's own id.
   */
  contextId: Scalars['String']['output'];
  elmisCode?: Maybe<Scalars['String']['output']>;
  id: Scalars['String']['output'];
  isImmunisation: Scalars['Boolean']['output'];
  name: Scalars['String']['output'];
  vaccineCourses?: Maybe<Array<VaccineCourseNode>>;
};

export type ProgramOrderTypeNode = {
  __typename: 'ProgramOrderTypeNode';
  id: Scalars['String']['output'];
  isEmergency: Scalars['Boolean']['output'];
  maxItemsInEmergencyOrder: Scalars['Int']['output'];
  maxMos: Scalars['Float']['output'];
  maxOrderPerPeriod: Scalars['Int']['output'];
  name: Scalars['String']['output'];
  programId: Scalars['String']['output'];
  thresholdMos: Scalars['Float']['output'];
};

export type ProgramRequisitionOrderTypeNode = {
  __typename: 'ProgramRequisitionOrderTypeNode';
  availablePeriods: Array<PeriodNode>;
  id: Scalars['String']['output'];
  isEmergency: Scalars['Boolean']['output'];
  name: Scalars['String']['output'];
};

export type ProgramSettingNode = {
  __typename: 'ProgramSettingNode';
  masterListCode: Scalars['String']['output'];
  masterListDescription: Scalars['String']['output'];
  masterListDiscountPercentage?: Maybe<Scalars['Float']['output']>;
  masterListId: Scalars['String']['output'];
  masterListIsActive: Scalars['Boolean']['output'];
  masterListIsDefaultPriceList: Scalars['Boolean']['output'];
  masterListName: Scalars['String']['output'];
  masterListNameTagId: Scalars['String']['output'];
  masterListNameTagName: Scalars['String']['output'];
  orderTypes: Array<ProgramRequisitionOrderTypeNode>;
};

export enum ProgramSortFieldInput {
  Name = 'name',
}

export type ProgramSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: ProgramSortFieldInput;
};

export type ProgramsResponse = ProgramConnector;

export type PropertyNode = {
  __typename: 'PropertyNode';
  /**
   * If `valueType` is `String`, this field can contain a comma-separated
   * list of allowed values, essentially defining an enum.
   * If `valueType` is Integer or Float, this field will include the
   * word `negative` if negative values are allowed.
   */
  allowedValues?: Maybe<Scalars['String']['output']>;
  id: Scalars['String']['output'];
  key: Scalars['String']['output'];
  name: Scalars['String']['output'];
  valueType: PropertyNodeValueType;
};

export enum PropertyNodeValueType {
  Boolean = 'BOOLEAN',
  Date = 'DATE',
  Float = 'FLOAT',
  Integer = 'INTEGER',
  String = 'STRING',
}

export type ProposeBarcodeInput = {
  /** As scanned or typed; the server puts it in standard form */
  barcode: Scalars['String']['input'];
  itemId: Scalars['String']['input'];
  manufacturerId?: InputMaybe<Scalars['String']['input']>;
  packSize?: InputMaybe<Scalars['Float']['input']>;
};

export type PurchaseOrderConnector = {
  __typename: 'PurchaseOrderConnector';
  nodes: Array<PurchaseOrderNode>;
  totalCount: Scalars['Int']['output'];
};

export type PurchaseOrderDoesNotExist = PurchaseOrderLineError & {
  __typename: 'PurchaseOrderDoesNotExist';
  description: Scalars['String']['output'];
};

export type PurchaseOrderFilterInput = {
  confirmedDatetime?: InputMaybe<DatetimeFilterInput>;
  createdDatetime?: InputMaybe<DatetimeFilterInput>;
  id?: InputMaybe<EqualFilterStringInput>;
  number?: InputMaybe<EqualFilterBigNumberInput>;
  requestedDeliveryDate?: InputMaybe<DateFilterInput>;
  sentDatetime?: InputMaybe<DatetimeFilterInput>;
  status?: InputMaybe<EqualFilterPurchaseOrderStatusInput>;
  storeId?: InputMaybe<EqualFilterStringInput>;
  supplier?: InputMaybe<StringFilterInput>;
};

export type PurchaseOrderLineConnector = {
  __typename: 'PurchaseOrderLineConnector';
  nodes: Array<PurchaseOrderLineNode>;
  totalCount: Scalars['Int']['output'];
};

export type PurchaseOrderLineError = {
  description: Scalars['String']['output'];
};

export type PurchaseOrderLineFilterInput = {
  expectedDeliveryDate?: InputMaybe<DateFilterInput>;
  id?: InputMaybe<EqualFilterStringInput>;
  itemCodeOrName?: InputMaybe<StringFilterInput>;
  itemName?: InputMaybe<StringFilterInput>;
  purchaseOrderId?: InputMaybe<EqualFilterStringInput>;
  purchaseOrderNumber?: InputMaybe<EqualFilterBigNumberInput>;
  receivedLessThanRequested?: InputMaybe<Scalars['Boolean']['input']>;
  status?: InputMaybe<EqualFilterPurchaseOrderLineStatusInput>;
  supplierName?: InputMaybe<StringFilterInput>;
};

export type PurchaseOrderLineNode = {
  __typename: 'PurchaseOrderLineNode';
  comment?: Maybe<Scalars['String']['output']>;
  expectedDeliveryDate?: Maybe<Scalars['NaiveDate']['output']>;
  id: Scalars['String']['output'];
  inTransitNumberOfUnits: Scalars['Float']['output'];
  item: ItemNode;
  lineNumber: Scalars['Int']['output'];
  lineTotal: Scalars['Float']['output'];
  /** The line's stored total with the order's supplier discount apportioned to it (none on a service line) */
  lineTotalAfterSupplierDiscount: Scalars['Float']['output'];
  manufacturer?: Maybe<NameNode>;
  note?: Maybe<Scalars['String']['output']>;
  outstandingNumberOfUnits: Scalars['Float']['output'];
  pricePerPackAfterDiscount: Scalars['Float']['output'];
  /** The pack price with the order's supplier discount apportioned to the line (none on a service line) */
  pricePerPackAfterSupplierDiscount: Scalars['Float']['output'];
  pricePerPackBeforeDiscount: Scalars['Float']['output'];
  purchaseOrder?: Maybe<PurchaseOrderNode>;
  purchaseOrderId: Scalars['String']['output'];
  receivedNumberOfUnits: Scalars['Float']['output'];
  requestedDeliveryDate?: Maybe<Scalars['NaiveDate']['output']>;
  requestedNumberOfUnits: Scalars['Float']['output'];
  requestedPackSize: Scalars['Float']['output'];
  shippedNumberOfUnits: Scalars['Float']['output'];
  status: PurchaseOrderLineStatusNode;
  stockOnHandInUnits: Scalars['Float']['output'];
  supplierItemCode?: Maybe<Scalars['String']['output']>;
  unit?: Maybe<Scalars['String']['output']>;
  unitsOrderedInOthers: Scalars['Float']['output'];
};

export type PurchaseOrderLineNodeManufacturerArgs = {
  storeId: Scalars['String']['input'];
};

export type PurchaseOrderLineNotFound = PurchaseOrderLineError & {
  __typename: 'PurchaseOrderLineNotFound';
  description: Scalars['String']['output'];
};

export type PurchaseOrderLineResponse = PurchaseOrderLineNode | RecordNotFound;

export enum PurchaseOrderLineSortFieldInput {
  ExpectedDeliveryDate = 'expectedDeliveryDate',
  ItemCode = 'itemCode',
  ItemName = 'itemName',
  LineNumber = 'lineNumber',
  OutstandingNumberOfUnits = 'outstandingNumberOfUnits',
  PurchaseOrderConfirmedDatetime = 'purchaseOrderConfirmedDatetime',
  PurchaseOrderNumber = 'purchaseOrderNumber',
  ReceivedNumberOfUnits = 'receivedNumberOfUnits',
  RequestedDeliveryDate = 'requestedDeliveryDate',
  RequestedNumberOfUnits = 'requestedNumberOfUnits',
  RequestedPackSize = 'requestedPackSize',
  ShippedNumberOfUnits = 'shippedNumberOfUnits',
  Status = 'status',
  SupplierName = 'supplierName',
  Unit = 'unit',
}

export type PurchaseOrderLineSortInput = {
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: PurchaseOrderLineSortFieldInput;
};

export enum PurchaseOrderLineStatusNode {
  Closed = 'CLOSED',
  New = 'NEW',
  Sent = 'SENT',
}

export type PurchaseOrderLineWithIdExists =
  InsertPurchaseOrderLineErrorInterface & {
    __typename: 'PurchaseOrderLineWithIdExists';
    description: Scalars['String']['output'];
  };

export type PurchaseOrderLinesResponse = PurchaseOrderLineConnector;

export type PurchaseOrderNode = {
  __typename: 'PurchaseOrderNode';
  additionalInstructions?: Maybe<Scalars['String']['output']>;
  advancePaidDate?: Maybe<Scalars['NaiveDate']['output']>;
  authorisingOfficer1?: Maybe<Scalars['String']['output']>;
  authorisingOfficer2?: Maybe<Scalars['String']['output']>;
  cancelledDatetime?: Maybe<Scalars['DateTime']['output']>;
  comment?: Maybe<Scalars['String']['output']>;
  confirmedDatetime?: Maybe<Scalars['DateTime']['output']>;
  contractSignedDate?: Maybe<Scalars['NaiveDate']['output']>;
  createdDatetime: Scalars['DateTime']['output'];
  currency?: Maybe<CurrencyNode>;
  currencyId?: Maybe<Scalars['String']['output']>;
  /** Filtered to the keys visible on the purchase_order scope */
  customFields?: Maybe<Scalars['JSON']['output']>;
  documents: SyncFileReferenceConnector;
  donor?: Maybe<NameNode>;
  finalisedDatetime?: Maybe<Scalars['DateTime']['output']>;
  foreignExchangeRate: Scalars['Float']['output'];
  freightConditions?: Maybe<Scalars['String']['output']>;
  headingMessage?: Maybe<Scalars['String']['output']>;
  id: Scalars['String']['output'];
  lines: PurchaseOrderLineConnector;
  number: Scalars['Int']['output'];
  orderTotalAfterDiscount: Scalars['Float']['output'];
  orderTotalBeforeDiscount: Scalars['Float']['output'];
  receivedAtPortDate?: Maybe<Scalars['NaiveDate']['output']>;
  reference?: Maybe<Scalars['String']['output']>;
  requestApprovalDatetime?: Maybe<Scalars['DateTime']['output']>;
  requestedDeliveryDate?: Maybe<Scalars['NaiveDate']['output']>;
  sentDatetime?: Maybe<Scalars['DateTime']['output']>;
  shippingMethod?: Maybe<Scalars['String']['output']>;
  status: PurchaseOrderNodeStatus;
  store?: Maybe<StoreNode>;
  supplier?: Maybe<NameNode>;
  supplierAgent?: Maybe<Scalars['String']['output']>;
  /** The supplier discount on the stock lines; service lines take none */
  supplierDiscountAmount: Scalars['Float']['output'];
  supplierDiscountPercentage?: Maybe<Scalars['Float']['output']>;
  targetMonths?: Maybe<Scalars['Float']['output']>;
  user?: Maybe<UserNode>;
};

export enum PurchaseOrderNodeStatus {
  Cancelled = 'CANCELLED',
  Confirmed = 'CONFIRMED',
  Finalised = 'FINALISED',
  New = 'NEW',
  RequestApproval = 'REQUEST_APPROVAL',
  Sent = 'SENT',
}

export type PurchaseOrderResponse = PurchaseOrderNode | RecordNotFound;

export enum PurchaseOrderSortFieldInput {
  Comment = 'comment',
  ConfirmedDatetime = 'confirmedDatetime',
  CreatedDatetime = 'createdDatetime',
  CurrencyCode = 'currencyCode',
  Number = 'number',
  OrderTotalAfterDiscount = 'orderTotalAfterDiscount',
  RequestedDeliveryDate = 'requestedDeliveryDate',
  SentDatetime = 'sentDatetime',
  Status = 'status',
  Supplier = 'supplier',
  TargetMonths = 'targetMonths',
}

export type PurchaseOrderSortInput = {
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: PurchaseOrderSortFieldInput;
};

export type PurchaseOrdersResponse = PurchaseOrderConnector;

export type Queries = {
  __typename: 'Queries';
  abbreviations: Array<AbbreviationNode>;
  /**
   * Returns active program events at a given date time.
   * This can also be achieved by using the program_events endpoint with the filter:
   * `active_start_datetime <= at && active_end_datetime + 1 >= at`
   */
  activeProgramEvents: ProgramEventResponse;
  activeVvmStatuses: VvmstatusesResponse;
  activityLogs: ActivityLogResponse;
  /** Queries all reports and their respective versions */
  allReportVersions: ReportsResponse;
  apiVersion: Scalars['String']['output'];
  /** Central only: whether the transfer and general processors are paused (always false on a remote) */
  areProcessorsPaused: Scalars['Boolean']['output'];
  assetCatalogueItem: AssetCatalogueItemResponse;
  assetCatalogueItems: AssetCatalogueItemsResponse;
  assetCategories: AssetCategoriesResponse;
  assetCategory: AssetCategoryResponse;
  assetClass: AssetClassResponse;
  assetClasses: AssetClassesResponse;
  assetFromGs1Data: AssetParseResponse;
  assetLogReasons: AssetLogReasonsResponse;
  assetLogs: AssetLogsResponse;
  assetProperties: AssetPropertiesResponse;
  assetType: AssetTypeResponse;
  assetTypes: AssetTypesResponse;
  /** Query omSupply "assets" entries */
  assets: AssetsResponse;
  /**
   * Authenticate with username + password. Issues an opaque session token, returned both in
   * the response body and as an HttpOnly session cookie. There is no separate refresh token.
   */
  authToken: AuthTokenResponse;
  /**
   * Deprecated: use `barcodeMatches`. Answers with the one item a scan of `gtin`
   * matches; RecordNotFound when it matches none, or several items.
   * @deprecated Use `barcodeMatches`
   */
  barcodeByGtin: BarcodeResponse;
  /**
   * Everything a scan of `barcode` (as scanned or typed) matches: confirmed
   * barcodes first, then proposals made on this site, one per item and only
   * for items visible in the store. Empty for a barcode nobody has mapped yet.
   */
  barcodeMatches: Array<BarcodeMatchNode>;
  campaigns: CampaignsResponse;
  centralPatientSearch: CentralPatientSearchResponse;
  centralServer: CentralServerQueryNode;
  clinicians: CliniciansResponse;
  /**
   * The medicines a store shows as cards on the Simple dispensing screen,
   * in card order (#2188)
   */
  commonMedicines: Array<CommonMedicineNode>;
  /**
   * The store's estimated consumption, entered for a store without consumption
   * history of its own and added on top of real consumption when calculating AMC
   */
  consumptionEstimates: ConsumptionEstimatesNode;
  contactTraces: ContactTraceResponse;
  contacts: ContactsResponse;
  csvToExcel: PrintReportResponse;
  currencies: CurrenciesResponse;
  /**
   * Properties v2 definitions. Used by list views, detail views and modals
   * to learn what columns/fields to render. Filter by `scope` to restrict
   * to a record kind (`{ equalTo: "customer" }`).
   */
  customFields: CustomFieldsResponse;
  databaseSettings: DatabaseSettingsNode;
  demographicIndicators: DemographicIndicatorsResponse;
  demographicProjectionByBaseYear: DemographicProjectionResponse;
  demographicProjections: DemographicProjectionsResponse;
  demographics: DemographicsResponse;
  diagnosesActive: Array<DiagnosisNode>;
  displaySettings: DisplaySettingsNode;
  document?: Maybe<DocumentNode>;
  documentHistory: DocumentHistoryResponse;
  documentRegistries: DocumentRegistryResponse;
  documents: DocumentResponse;
  draftStockOutLines: DraftStockOutItemData;
  encounterFields: EncounterFieldsResponse;
  encounters: EncounterResponse;
  featureFlags: Scalars['JSONObject']['output'];
  formSchemas: FormSchemaResponse;
  frontendPluginMetadata: Array<FrontendPluginMetadataNode>;
  /**
   * Generates new customer_return lines in memory, based on supplier return line ids.
   * Optionally includes existing customer_return lines for a specific item in a return.
   * Provides an friendly shape to edit these lines before calling the insert/update mutations.
   */
  generateCustomerReturnLines: GenerateCustomerReturnLinesResponse;
  /**
   * Creates a generated report.
   *
   * All details about the report, e.g. the output format, are specified in the report definition
   * which is referred to by the report_id.
   * The generated report can be retrieved from the `/files` endpoint using the returned file id.
   */
  generateReport: PrintReportResponse;
  /**
   * Can be used when developing reports, e.g. to generate a report that is not already in the
   * system.
   */
  generateReportDefinition: PrintReportResponse;
  /**
   * Generates new supplier return lines in memory, based on either stock line ids, or an item id.
   * Optionally includes existing supplier return lines for a specific item in a return.
   * Provides an friendly shape to edit these lines before calling the insert/update mutations.
   */
  generateSupplierReturnLines: GenerateSupplierReturnLinesResponse;
  getVvmStatusLogByStockLine: VvmstatusLogResponse;
  hasCustomerProgramRequisitionSettings: Scalars['Boolean']['output'];
  helpDocuments: HelpDocumentsResponse;
  /** Query for "historical_stock_line" entries */
  historicalStockLines: StockLinesResponse;
  inboundShipmentCounts: InboundInvoiceCounts;
  inboundShipmentExternalCounts: InboundInvoiceCounts;
  /** Available without authorisation in operational and initialisation states */
  initialisationStatus: InitialisationStatusNode;
  insurancePolicies: InsurancesResponse;
  insurancePolicy: InsuranceResponse;
  insuranceProviders: InsuranceProvidersResponse;
  /** @deprecated Since 2.8.0. Use reason_options instead */
  inventoryAdjustmentReasons: InventoryAdjustmentReasonResponse;
  invoice: InvoiceResponse;
  invoiceByNumber: InvoiceResponse;
  /** @deprecated Use outboundShipmentCounts, inboundShipmentCounts, or inboundShipmentExternalCounts instead */
  invoiceCounts: InvoiceCounts;
  invoiceLines: InvoiceLinesResponse;
  invoices: InvoicesResponse;
  isCentralServer: Scalars['Boolean']['output'];
  isCentralStandalone: Scalars['Boolean']['output'];
  /**
   * Whether central is in maintenance mode, when only server admins can log in. Available
   * without authentication so the login screen can say so before anyone tries.
   */
  isMaintenanceMode: Scalars['Boolean']['output'];
  /** Central only: whether the sync API is paused, refusing sync from remote sites (always false on a remote) */
  isSyncApiPaused: Scalars['Boolean']['output'];
  /** Admin pause flag (Admin > Sync settings); any signed-in user may read it. */
  isSyncPaused: Scalars['Boolean']['output'];
  /**
   * Proposals for the item central hasn't confirmed or removed: every store's
   * on central, this site's elsewhere
   */
  itemBarcodeProposals: Array<BarcodeProposalNode>;
  /** The item's confirmed barcodes */
  itemBarcodes: Array<BarcodeNode>;
  itemCounts: ItemCounts;
  itemLedger: ItemLedgerResponse;
  itemPrice: ItemPriceResponse;
  /**
   * Whether any item has variants. Auto-created variants, which only hold a
   * barcode, don't count.
   */
  itemVariantsConfigured: Scalars['Boolean']['output'];
  /** Query omSupply "item" entries */
  items: ItemsResponse;
  /**
   * Query for items that have at least one stock_line matching `filter`
   * in `store_id`, sorted/paginated by item attributes. Companion to
   * `stockLines`: same filter shape, but the result is one row per item
   * (suitable for an aggregated/grouped stock view). Because the predicate
   * is identical to what `stockLines` uses, an item appears here iff at
   * least one of its stock lines would appear in `stockLines`.
   */
  itemsByStockLineFilter: ItemsResponse;
  labelPrinterSettings?: Maybe<LabelPrinterSettingNode>;
  latestSyncStatus?: Maybe<FullSyncStatusNode>;
  ledger: LedgerResponse;
  /** Query omSupply "location_type" entries */
  locationTypes: LocationTypesResponse;
  /** Query omSupply "locations" entries */
  locations: LocationsResponse;
  logContents: LogNode;
  logFileNames: LogNode;
  logLevel: LogLevelNode;
  logout: LogoutResponse;
  /**
   * Central only: maintenance mode, and how much of OMS central's own sync buffer is left to
   * integrate before it can be turned off (server admin only)
   */
  maintenanceMode: MaintenanceModeNode;
  masterListLines: MasterListLinesResponse;
  /** Query omSupply "master_lists" entries */
  masterLists: MasterListsResponse;
  me: UserResponse;
  /** Available without authorisation in all states (Operational, Initialisation and MigratingDatabase) */
  migrationStatus: MigrationStatusNode;
  nameProperties: NamePropertyResponse;
  /** Every name tag (maintained in legacy mSupply), sorted by name */
  nameTags: NameTagConnector;
  /** Query omSupply "name" entries */
  names: NamesResponse;
  numberOfRecordsInPushQueue: Scalars['Int']['output'];
  outboundShipmentCounts: OutboundInvoiceCounts;
  patient?: Maybe<PatientNode>;
  patientSearch: PatientSearchResponse;
  patients: PatientResponse;
  periodSchedules: PeriodScheduleRowResponse;
  periods: PeriodsResponse;
  pluginData: PluginDataResponse;
  pluginGraphqlQuery: Scalars['JSON']['output'];
  /** The list of preferences and their current values (used for the admin/edit page) */
  preferenceDescriptions: Array<PreferenceDescriptionNode>;
  /** Returns the relevant set of preferences based on context (e.g. current store) */
  preferences: PreferencesNode;
  prescriptionRequest: PrescriptionRequestResponse;
  prescriptionRequests: PrescriptionRequestsResponse;
  printers: PrinterConnector;
  programEnrolments: ProgramEnrolmentResponse;
  programEvents: ProgramEventResponse;
  programIndicators: ProgramIndicatorResponse;
  programRequisitionSettingsByCustomer: CustomerProgramRequisitionSettingNode;
  programs: ProgramsResponse;
  purchaseOrder: PurchaseOrderResponse;
  purchaseOrderLine: PurchaseOrderLineResponse;
  purchaseOrderLines: PurchaseOrderLinesResponse;
  purchaseOrders: PurchaseOrdersResponse;
  rAndRForm: RnRFormResponse;
  rAndRForms: RnRFormsResponse;
  reasonOptions: ReasonOptionResponse;
  /**
   * Slides the existing session's expiry forward (no token rotation). Kept for backwards
   * compatibility — web clients no longer need to call this, since the session slides on every
   * authenticated request.
   */
  refreshToken: RefreshTokenResponse;
  repack: RepackResponse;
  repacksByStockLine: RepackConnector;
  report: ReportResponse;
  /** Queries a list of available reports */
  reports: ReportsResponse;
  requisition: RequisitionResponse;
  requisitionByNumber: RequisitionResponse;
  requisitionCounts: RequisitionCounts;
  /**
   * A request requisition line's consumption history and stock evolution. Only the series
   * the query selects are read; the others are null
   */
  requisitionLineChart: RequisitionLineChartResponse;
  /**
   * An item's request line as the line editor's draft would save it, under a chosen
   * forecast method, without saving anything: the line already on the order, or the one
   * adding the item would create
   */
  requisitionLineForecastPreview: RequisitionLineForecastPreviewResponse;
  requisitionLines: RequisitionLinesResponse;
  requisitions: RequisitionsResponse;
  responseRequisitionStats: RequisitionLineStatsResponse;
  /** @deprecated Since 2.8.0. Use reason_options instead */
  returnReasons: ReturnReasonResponse;
  schedulesWithPeriodsByProgram: PeriodSchedulesResponse;
  /** Query omSupply "sensor" entries */
  sensors: SensorsResponse;
  /** The running server's version, from the repo-root package.json (e.g. "3.00.00-RC") */
  serverVersion: Scalars['String']['output'];
  shippingMethods: ShippingMethodsResponse;
  stockCounts: StockCounts;
  /**
   * The stock lines matching `filter`, grouped by item: one group per item
   * with at least one matching line, carrying the totals of those lines and
   * (in `lines`) the lines themselves. Paged and sorted by group, so a page
   * never splits an item and groups can be sorted by their totals.
   * `totalCount` counts groups.
   */
  stockLineGroups: StockLineGroupsResponse;
  /**
   * Ids of the stock lines on this site's active stores whose ledger doesn't match their
   * stock on hand.
   */
  stockLineLedgerDiscrepancies: Array<Scalars['String']['output']>;
  /** Query for "stock_line" entries */
  stockLines: StockLinesResponse;
  stockRelocation: StockRelocationResponse;
  stockRelocationDraftLines: Array<DraftStockRelocationLineNode>;
  stockRelocations: StockRelocationsResponse;
  stocktake: StocktakeResponse;
  stocktakeByNumber: StocktakeResponse;
  stocktakeLines: StocktakesLinesResponse;
  stocktakes: StocktakesResponse;
  store: StoreResponse;
  storePreferences: StorePreferenceNode;
  stores: StoresResponse;
  supplierProgramRequisitionSettings: Array<SupplierProgramRequisitionSettingNode>;
  /**
   * The supplier's quotes on the store's tenders at every status, the newest tender's first
   * and each tender's in line-number order: the supplier's Quotes tab. Empty except on the
   * central server. Needs the "view tenders" and "view suppliers' quotes" permissions
   */
  supplierTenderQuotes: SupplierTenderQuoteConnector;
  syncSettings?: Maybe<SyncSettingsNode>;
  /** Query omSupply "temperature_breach" entries */
  temperatureBreaches: TemperatureBreachesResponse;
  /** Query omSupply "temperature_log" entries */
  temperatureLogs: TemperatureLogsResponse;
  /** Query omSupply temperature notification entries */
  temperatureNotifications: TemperatureNotificationsResponse;
  tender: TenderResponse;
  /**
   * Whether the user can confirm the tender and, if not, why: the "confirm tenders" ability,
   * or the store's "confirm own tender" preference. Gaps in the tender are its `confirmGaps`
   */
  tenderConfirmPermission: TenderConfirmPermissionResponse;
  /**
   * Each tender line's price per unit from what the store has paid before, for the
   * Estimated Costs report
   */
  tenderEstimatedCosts: TenderEstimatedCostsResponse;
  /** One tender line with its quotes, for its line page */
  tenderEvaluationLine: TenderEvaluationLineResponse;
  /**
   * The tender's lines as the Evaluate tab lists them, each with its quotes and counts,
   * and the tender's counts
   */
  tenderEvaluationLines: TenderEvaluationLinesResponse;
  /** The tender's exchange rates, each with how many of its quotes are in that currency */
  tenderExchangeRates: TenderExchangeRatesResponse;
  /**
   * Whether the central server is connected to Health Supply Hub, so a tender can be
   * advertised through it
   */
  tenderHshConnected: Scalars['Boolean']['output'];
  /**
   * The store's suppliers that can be invited to the tender and aren't yet, in name order:
   * not stores, not on hold and not already invited
   */
  tenderInvitableSuppliers: TenderInvitableSuppliersResponse;
  /**
   * The item's history in the store, for the tender line window: what the store last paid,
   * its average price, AMC, use and days out of stock in the last two 12-month periods
   */
  tenderItemHistory: TenderItemHistoryNode;
  /** The tender's lines in line-number order, each with its incomplete and duplicate marks */
  tenderLines: TenderLinesResponse;
  /**
   * The tender's quotes, in line-number then supplier-name order: every quote, an invited
   * supplier's, a line's, or one supplier's for one line. Needs the "view suppliers' quotes"
   * permission
   */
  tenderQuotes: TenderQuotesResponse;
  /**
   * The invited supplier's documents and its quotes' photos and attachments, with at least
   * one version that hasn't been removed, in the order they were first uploaded. Needs the
   * "view suppliers' quotes" permission
   */
  tenderSupplierDocuments: TenderSupplierDocumentsResponse;
  /**
   * The tender's invited suppliers, in supplier name order, with their response details and
   * how each responded
   */
  tenderSuppliers: TenderSuppliersResponse;
  /** The store's tenders */
  tenders: TendersResponse;
  unitsOrderedInOtherPurchaseOrders: Scalars['Float']['output'];
  vaccination?: Maybe<VaccinationNode>;
  vaccinationCard: VaccinationCardResponse;
  vaccineCourse: VaccineCourseResponse;
  vaccineCourseDose: VaccineCourseDoseResponse;
  vaccineCourses: VaccineCoursesResponse;
};

export type QueriesAbbreviationsArgs = {
  filter?: InputMaybe<AbbreviationFilterInput>;
};

export type QueriesActiveProgramEventsArgs = {
  at?: InputMaybe<Scalars['DateTime']['input']>;
  filter?: InputMaybe<ProgramEventFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<ProgramEventSortInput>;
  storeId: Scalars['String']['input'];
};

export type QueriesActiveVvmStatusesArgs = {
  storeId: Scalars['String']['input'];
};

export type QueriesActivityLogsArgs = {
  filter?: InputMaybe<ActivityLogFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<ActivityLogSortInput>>;
  storeId: Scalars['String']['input'];
};

export type QueriesAllReportVersionsArgs = {
  filter?: InputMaybe<ReportFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<ReportSortInput>>;
  storeId: Scalars['String']['input'];
  userLanguage: Scalars['String']['input'];
};

export type QueriesAssetCatalogueItemArgs = {
  id: Scalars['String']['input'];
};

export type QueriesAssetCatalogueItemsArgs = {
  filter?: InputMaybe<AssetCatalogueItemFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<AssetCatalogueItemSortInput>>;
};

export type QueriesAssetCategoriesArgs = {
  filter?: InputMaybe<AssetCategoryFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<AssetCategorySortInput>>;
};

export type QueriesAssetCategoryArgs = {
  id: Scalars['String']['input'];
};

export type QueriesAssetClassArgs = {
  id: Scalars['String']['input'];
};

export type QueriesAssetClassesArgs = {
  filter?: InputMaybe<AssetClassFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<AssetClassSortInput>>;
};

export type QueriesAssetFromGs1DataArgs = {
  gs1: Array<Gs1DataElement>;
  storeId: Scalars['String']['input'];
};

export type QueriesAssetLogReasonsArgs = {
  filter?: InputMaybe<AssetLogReasonFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<AssetLogReasonSortInput>>;
  storeId: Scalars['String']['input'];
};

export type QueriesAssetLogsArgs = {
  filter?: InputMaybe<AssetLogFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<AssetLogSortInput>>;
  storeId: Scalars['String']['input'];
};

export type QueriesAssetPropertiesArgs = {
  filter?: InputMaybe<AssetPropertyFilterInput>;
};

export type QueriesAssetTypeArgs = {
  id: Scalars['String']['input'];
};

export type QueriesAssetTypesArgs = {
  filter?: InputMaybe<AssetTypeFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<AssetTypeSortInput>>;
};

export type QueriesAssetsArgs = {
  filter?: InputMaybe<AssetFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<AssetSortInput>>;
  storeId: Scalars['String']['input'];
};

export type QueriesAuthTokenArgs = {
  password: Scalars['String']['input'];
  username: Scalars['String']['input'];
};

export type QueriesBarcodeByGtinArgs = {
  gtin: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type QueriesBarcodeMatchesArgs = {
  barcode: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type QueriesCampaignsArgs = {
  filter?: InputMaybe<CampaignFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<CampaignSortInput>>;
  storeId: Scalars['String']['input'];
};

export type QueriesCentralPatientSearchArgs = {
  input: CentralPatientSearchInput;
  storeId: Scalars['String']['input'];
};

export type QueriesCliniciansArgs = {
  filter?: InputMaybe<ClinicianFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<ClinicianSortInput>>;
  storeId: Scalars['String']['input'];
};

export type QueriesCommonMedicinesArgs = {
  storeId: Scalars['String']['input'];
};

export type QueriesConsumptionEstimatesArgs = {
  forStoreId: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type QueriesContactTracesArgs = {
  filter?: InputMaybe<ContactTraceFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<ContactTraceSortInput>;
  storeId: Scalars['String']['input'];
};

export type QueriesContactsArgs = {
  nameId: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type QueriesCsvToExcelArgs = {
  csvData: Scalars['String']['input'];
  filename: Scalars['String']['input'];
  sheetName?: InputMaybe<Scalars['String']['input']>;
  storeId: Scalars['String']['input'];
};

export type QueriesCurrenciesArgs = {
  filter?: InputMaybe<CurrencyFilterInput>;
  sort?: InputMaybe<Array<CurrencySortInput>>;
};

export type QueriesCustomFieldsArgs = {
  filter?: InputMaybe<CustomFieldFilterInput>;
};

export type QueriesDemographicIndicatorsArgs = {
  filter?: InputMaybe<DemographicIndicatorFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<DemographicIndicatorSortInput>>;
  storeId: Scalars['String']['input'];
};

export type QueriesDemographicProjectionByBaseYearArgs = {
  baseYear: Scalars['Int']['input'];
};

export type QueriesDemographicProjectionsArgs = {
  filter?: InputMaybe<DemographicProjectionFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<DemographicProjectionSortInput>>;
};

export type QueriesDemographicsArgs = {
  filter?: InputMaybe<DemographicFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<DemographicSortInput>>;
  storeId: Scalars['String']['input'];
};

export type QueriesDisplaySettingsArgs = {
  input: DisplaySettingsHash;
};

export type QueriesDocumentArgs = {
  name: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type QueriesDocumentHistoryArgs = {
  name: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type QueriesDocumentRegistriesArgs = {
  filter?: InputMaybe<DocumentRegistryFilterInput>;
  sort?: InputMaybe<Array<DocumentRegistrySortInput>>;
  storeId: Scalars['String']['input'];
};

export type QueriesDocumentsArgs = {
  filter?: InputMaybe<DocumentFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<DocumentSortInput>;
  storeId: Scalars['String']['input'];
};

export type QueriesDraftStockOutLinesArgs = {
  invoiceId: Scalars['String']['input'];
  itemId: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type QueriesEncounterFieldsArgs = {
  filter?: InputMaybe<EncounterFilterInput>;
  input: EncounterFieldsInput;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<EncounterSortInput>;
  storeId: Scalars['String']['input'];
};

export type QueriesEncountersArgs = {
  filter?: InputMaybe<EncounterFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<EncounterSortInput>;
  storeId: Scalars['String']['input'];
};

export type QueriesFormSchemasArgs = {
  filter?: InputMaybe<FormSchemaFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<FormSchemaSortInput>>;
};

export type QueriesFrontendPluginMetadataArgs = {
  hostRuntime?: InputMaybe<Scalars['String']['input']>;
};

export type QueriesGenerateCustomerReturnLinesArgs = {
  input: GenerateCustomerReturnLinesInput;
  storeId: Scalars['String']['input'];
};

export type QueriesGenerateReportArgs = {
  arguments?: InputMaybe<Scalars['JSON']['input']>;
  currentLanguage?: InputMaybe<Scalars['String']['input']>;
  dataId?: InputMaybe<Scalars['String']['input']>;
  format?: InputMaybe<PrintFormat>;
  reportId: Scalars['String']['input'];
  sort?: InputMaybe<PrintReportSortInput>;
  storeId: Scalars['String']['input'];
};

export type QueriesGenerateReportDefinitionArgs = {
  arguments?: InputMaybe<Scalars['JSON']['input']>;
  currentLanguage?: InputMaybe<Scalars['String']['input']>;
  dataId?: InputMaybe<Scalars['String']['input']>;
  excelTemplateBuffer?: InputMaybe<Array<Scalars['Int']['input']>>;
  format?: InputMaybe<PrintFormat>;
  name?: InputMaybe<Scalars['String']['input']>;
  report: Scalars['JSON']['input'];
  storeId: Scalars['String']['input'];
};

export type QueriesGenerateSupplierReturnLinesArgs = {
  input: GenerateSupplierReturnLinesInput;
  storeId: Scalars['String']['input'];
};

export type QueriesGetVvmStatusLogByStockLineArgs = {
  stockLineId: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type QueriesHasCustomerProgramRequisitionSettingsArgs = {
  customerNameIds: Array<Scalars['String']['input']>;
  storeId: Scalars['String']['input'];
};

export type QueriesHelpDocumentsArgs = {
  filter?: InputMaybe<HelpDocumentFilterInput>;
  page?: InputMaybe<PaginationInput>;
};

export type QueriesHistoricalStockLinesArgs = {
  datetime?: InputMaybe<Scalars['DateTime']['input']>;
  itemId: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type QueriesInboundShipmentCountsArgs = {
  storeId: Scalars['String']['input'];
  timezoneOffset?: InputMaybe<Scalars['Int']['input']>;
};

export type QueriesInboundShipmentExternalCountsArgs = {
  storeId: Scalars['String']['input'];
  timezoneOffset?: InputMaybe<Scalars['Int']['input']>;
};

export type QueriesInsurancePoliciesArgs = {
  nameId: Scalars['String']['input'];
  sort?: InputMaybe<Array<InsuranceSortInput>>;
  storeId: Scalars['String']['input'];
};

export type QueriesInsurancePolicyArgs = {
  id: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type QueriesInsuranceProvidersArgs = {
  storeId: Scalars['String']['input'];
};

export type QueriesInventoryAdjustmentReasonsArgs = {
  filter?: InputMaybe<InventoryAdjustmentReasonFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<InventoryAdjustmentReasonSortInput>>;
};

export type QueriesInvoiceArgs = {
  id: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
  type?: InputMaybe<InvoiceTypeInput>;
};

export type QueriesInvoiceByNumberArgs = {
  invoiceNumber: Scalars['Int']['input'];
  storeId: Scalars['String']['input'];
  type: InvoiceTypeInput;
};

export type QueriesInvoiceCountsArgs = {
  storeId: Scalars['String']['input'];
  timezoneOffset?: InputMaybe<Scalars['Int']['input']>;
};

export type QueriesInvoiceLinesArgs = {
  filter?: InputMaybe<InvoiceLineFilterInput>;
  page?: InputMaybe<PaginationInput>;
  reportSort?: InputMaybe<PrintReportSortInput>;
  sort?: InputMaybe<Array<InvoiceLineSortInput>>;
  storeId: Scalars['String']['input'];
};

export type QueriesInvoicesArgs = {
  filter?: InputMaybe<InvoiceFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<InvoiceSortInput>>;
  storeId: Scalars['String']['input'];
  type?: InputMaybe<Array<InvoiceTypeInput>>;
};

export type QueriesItemBarcodeProposalsArgs = {
  itemId: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type QueriesItemBarcodesArgs = {
  itemId: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type QueriesItemCountsArgs = {
  highStockThreshold?: InputMaybe<Scalars['Float']['input']>;
  lowStockThreshold?: InputMaybe<Scalars['Float']['input']>;
  storeId: Scalars['String']['input'];
};

export type QueriesItemLedgerArgs = {
  filter?: InputMaybe<ItemLedgerFilterInput>;
  page?: InputMaybe<PaginationInput>;
  storeId: Scalars['String']['input'];
};

export type QueriesItemPriceArgs = {
  input: ItemPriceInput;
  storeId: Scalars['String']['input'];
};

export type QueriesItemVariantsConfiguredArgs = {
  storeId: Scalars['String']['input'];
};

export type QueriesItemsArgs = {
  filter?: InputMaybe<ItemFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<ItemSortInput>>;
  storeId: Scalars['String']['input'];
};

export type QueriesItemsByStockLineFilterArgs = {
  filter?: InputMaybe<StockLineFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<ItemSortInput>>;
  storeId: Scalars['String']['input'];
  timezoneOffset?: InputMaybe<Scalars['Int']['input']>;
};

export type QueriesLedgerArgs = {
  filter?: InputMaybe<LedgerFilterInput>;
  sort?: InputMaybe<Array<LedgerSortInput>>;
  storeId: Scalars['String']['input'];
};

export type QueriesLocationTypesArgs = {
  filter?: InputMaybe<LocationTypeFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<LocationTypeSortInput>>;
  storeId: Scalars['String']['input'];
};

export type QueriesLocationsArgs = {
  filter?: InputMaybe<LocationFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<LocationSortInput>>;
  storeId: Scalars['String']['input'];
};

export type QueriesLogContentsArgs = {
  fileName?: InputMaybe<Scalars['String']['input']>;
};

export type QueriesMasterListLinesArgs = {
  filter?: InputMaybe<MasterListLineFilterInput>;
  masterListId: Scalars['String']['input'];
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<MasterListLineSortInput>>;
  storeId: Scalars['String']['input'];
};

export type QueriesMasterListsArgs = {
  filter?: InputMaybe<MasterListFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<MasterListSortInput>>;
  storeId: Scalars['String']['input'];
};

export type QueriesNameTagsArgs = {
  storeId: Scalars['String']['input'];
};

export type QueriesNamesArgs = {
  filter?: InputMaybe<NameFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<NameSortInput>>;
  storeId: Scalars['String']['input'];
};

export type QueriesOutboundShipmentCountsArgs = {
  storeId: Scalars['String']['input'];
  timezoneOffset?: InputMaybe<Scalars['Int']['input']>;
};

export type QueriesPatientArgs = {
  patientId: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type QueriesPatientSearchArgs = {
  input: PatientSearchInput;
  storeId: Scalars['String']['input'];
};

export type QueriesPatientsArgs = {
  countLimit?: InputMaybe<Scalars['Int']['input']>;
  filter?: InputMaybe<PatientFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<PatientSortInput>>;
  storeId: Scalars['String']['input'];
};

export type QueriesPeriodSchedulesArgs = {
  filter?: InputMaybe<PeriodScheduleFilterInput>;
  storeId: Scalars['String']['input'];
};

export type QueriesPeriodsArgs = {
  filter?: InputMaybe<PeriodFilterInput>;
  page?: InputMaybe<PaginationInput>;
  programId?: InputMaybe<Scalars['String']['input']>;
  storeId: Scalars['String']['input'];
};

export type QueriesPluginDataArgs = {
  filter?: InputMaybe<PluginDataFilterInput>;
  page?: InputMaybe<PaginationInput>;
  pluginCode: Scalars['String']['input'];
  sort?: InputMaybe<Array<PluginDataSortInput>>;
  storeId: Scalars['String']['input'];
};

export type QueriesPluginGraphqlQueryArgs = {
  input: Scalars['JSON']['input'];
  pluginCode: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type QueriesPreferenceDescriptionsArgs = {
  prefContext: PreferenceDescriptionContext;
  prefType: PreferenceNodeType;
  storeId: Scalars['String']['input'];
};

export type QueriesPreferencesArgs = {
  storeId: Scalars['String']['input'];
};

export type QueriesPrescriptionRequestArgs = {
  id: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type QueriesPrescriptionRequestsArgs = {
  filter?: InputMaybe<PrescriptionRequestFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<PrescriptionRequestSortInput>>;
  storeId: Scalars['String']['input'];
};

export type QueriesPrintersArgs = {
  filter?: InputMaybe<PrinterFilterInput>;
};

export type QueriesProgramEnrolmentsArgs = {
  filter?: InputMaybe<ProgramEnrolmentFilterInput>;
  sort?: InputMaybe<ProgramEnrolmentSortInput>;
  storeId: Scalars['String']['input'];
};

export type QueriesProgramEventsArgs = {
  filter?: InputMaybe<ProgramEventFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<ProgramEventSortInput>;
  storeId: Scalars['String']['input'];
};

export type QueriesProgramIndicatorsArgs = {
  filter?: InputMaybe<ProgramIndicatorFilterInput>;
  sort?: InputMaybe<ProgramIndicatorSortInput>;
  storeId: Scalars['String']['input'];
};

export type QueriesProgramRequisitionSettingsByCustomerArgs = {
  customerNameId: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type QueriesProgramsArgs = {
  filter?: InputMaybe<ProgramFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<ProgramSortInput>;
  storeId: Scalars['String']['input'];
};

export type QueriesPurchaseOrderArgs = {
  id: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type QueriesPurchaseOrderLineArgs = {
  id: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type QueriesPurchaseOrderLinesArgs = {
  filter?: InputMaybe<PurchaseOrderLineFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<PurchaseOrderLineSortInput>>;
  storeId: Scalars['String']['input'];
};

export type QueriesPurchaseOrdersArgs = {
  filter?: InputMaybe<PurchaseOrderFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<PurchaseOrderSortInput>>;
  storeId: Scalars['String']['input'];
};

export type QueriesRAndRFormArgs = {
  rnrFormId: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type QueriesRAndRFormsArgs = {
  filter?: InputMaybe<RnRFormFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<RnRFormSortInput>;
  storeId: Scalars['String']['input'];
};

export type QueriesReasonOptionsArgs = {
  filter?: InputMaybe<ReasonOptionFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<ReasonOptionSortInput>>;
};

export type QueriesRepackArgs = {
  invoiceId: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type QueriesRepacksByStockLineArgs = {
  stockLineId: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type QueriesReportArgs = {
  id: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
  userLanguage: Scalars['String']['input'];
};

export type QueriesReportsArgs = {
  filter?: InputMaybe<ReportFilterInput>;
  sort?: InputMaybe<Array<ReportSortInput>>;
  storeId: Scalars['String']['input'];
  userLanguage: Scalars['String']['input'];
};

export type QueriesRequisitionArgs = {
  id: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
  type?: InputMaybe<RequisitionNodeType>;
};

export type QueriesRequisitionByNumberArgs = {
  requisitionNumber: Scalars['Int']['input'];
  storeId: Scalars['String']['input'];
  type: RequisitionNodeType;
};

export type QueriesRequisitionCountsArgs = {
  storeId: Scalars['String']['input'];
};

export type QueriesRequisitionLineChartArgs = {
  consumptionOptionsInput?: InputMaybe<ConsumptionOptionsInput>;
  requestRequisitionLineId: Scalars['String']['input'];
  stockEvolutionOptionsInput?: InputMaybe<StockEvolutionOptionsInput>;
  storeId: Scalars['String']['input'];
};

export type QueriesRequisitionLineForecastPreviewArgs = {
  input: RequisitionLineForecastPreviewInput;
  storeId: Scalars['String']['input'];
};

export type QueriesRequisitionLinesArgs = {
  filter?: InputMaybe<RequisitionLineFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<RequisitionLineSortInput>>;
  storeId: Scalars['String']['input'];
};

export type QueriesRequisitionsArgs = {
  filter?: InputMaybe<RequisitionFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<RequisitionSortInput>>;
  storeId: Scalars['String']['input'];
};

export type QueriesResponseRequisitionStatsArgs = {
  requisitionLineId: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type QueriesReturnReasonsArgs = {
  filter?: InputMaybe<ReturnReasonFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<ReturnReasonSortInput>>;
};

export type QueriesSchedulesWithPeriodsByProgramArgs = {
  programId: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type QueriesSensorsArgs = {
  filter?: InputMaybe<SensorFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<SensorSortInput>>;
  storeId: Scalars['String']['input'];
};

export type QueriesShippingMethodsArgs = {
  filter?: InputMaybe<ShippingMethodFilterInput>;
  storeId: Scalars['String']['input'];
};

export type QueriesStockCountsArgs = {
  daysTillExpired?: InputMaybe<Scalars['Int']['input']>;
  storeId: Scalars['String']['input'];
  timezoneOffset?: InputMaybe<Scalars['Int']['input']>;
};

export type QueriesStockLineGroupsArgs = {
  filter?: InputMaybe<StockLineFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<StockLineGroupSortInput>>;
  storeId: Scalars['String']['input'];
  timezoneOffset?: InputMaybe<Scalars['Int']['input']>;
};

export type QueriesStockLinesArgs = {
  filter?: InputMaybe<StockLineFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<StockLineSortInput>>;
  storeId: Scalars['String']['input'];
  timezoneOffset?: InputMaybe<Scalars['Int']['input']>;
};

export type QueriesStockRelocationArgs = {
  id: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type QueriesStockRelocationDraftLinesArgs = {
  input: StockRelocationDraftLinesInput;
  storeId: Scalars['String']['input'];
};

export type QueriesStockRelocationsArgs = {
  filter?: InputMaybe<StockRelocationFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<StockRelocationSortInput>>;
  storeId: Scalars['String']['input'];
};

export type QueriesStocktakeArgs = {
  id: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type QueriesStocktakeByNumberArgs = {
  stocktakeNumber: Scalars['Int']['input'];
  storeId: Scalars['String']['input'];
};

export type QueriesStocktakeLinesArgs = {
  filter?: InputMaybe<StocktakeLineFilterInput>;
  page?: InputMaybe<PaginationInput>;
  reportSort?: InputMaybe<PrintReportSortInput>;
  sort?: InputMaybe<Array<StocktakeLineSortInput>>;
  stocktakeId: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type QueriesStocktakesArgs = {
  filter?: InputMaybe<StocktakeFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<StocktakeSortInput>>;
  storeId: Scalars['String']['input'];
};

export type QueriesStoreArgs = {
  id: Scalars['String']['input'];
};

export type QueriesStorePreferencesArgs = {
  storeId: Scalars['String']['input'];
};

export type QueriesStoresArgs = {
  filter?: InputMaybe<StoreFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<StoreSortInput>>;
};

export type QueriesSupplierProgramRequisitionSettingsArgs = {
  storeId: Scalars['String']['input'];
};

export type QueriesSupplierTenderQuotesArgs = {
  storeId: Scalars['String']['input'];
  supplierId: Scalars['String']['input'];
};

export type QueriesTemperatureBreachesArgs = {
  filter?: InputMaybe<TemperatureBreachFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<TemperatureBreachSortInput>>;
  storeId: Scalars['String']['input'];
};

export type QueriesTemperatureLogsArgs = {
  filter?: InputMaybe<TemperatureLogFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<TemperatureLogSortInput>>;
  storeId: Scalars['String']['input'];
};

export type QueriesTemperatureNotificationsArgs = {
  page?: InputMaybe<PaginationInput>;
  storeId: Scalars['String']['input'];
};

export type QueriesTenderArgs = {
  id: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
  timezoneOffset?: InputMaybe<Scalars['Int']['input']>;
};

export type QueriesTenderConfirmPermissionArgs = {
  storeId: Scalars['String']['input'];
  tenderId: Scalars['String']['input'];
};

export type QueriesTenderEstimatedCostsArgs = {
  input: TenderEstimatedCostsInput;
  storeId: Scalars['String']['input'];
};

export type QueriesTenderEvaluationLineArgs = {
  sort?: InputMaybe<TenderEvaluationQuoteSortInput>;
  storeId: Scalars['String']['input'];
  tenderId: Scalars['String']['input'];
  tenderLineId: Scalars['String']['input'];
  timezoneOffset?: InputMaybe<Scalars['Int']['input']>;
};

export type QueriesTenderEvaluationLinesArgs = {
  filter?: InputMaybe<TenderEvaluationLineFilterInput>;
  storeId: Scalars['String']['input'];
  tenderId: Scalars['String']['input'];
  timezoneOffset?: InputMaybe<Scalars['Int']['input']>;
};

export type QueriesTenderExchangeRatesArgs = {
  storeId: Scalars['String']['input'];
  tenderId: Scalars['String']['input'];
};

export type QueriesTenderHshConnectedArgs = {
  storeId: Scalars['String']['input'];
};

export type QueriesTenderInvitableSuppliersArgs = {
  filter?: InputMaybe<TenderInvitableSupplierFilterInput>;
  page?: InputMaybe<PaginationInput>;
  storeId: Scalars['String']['input'];
  tenderId: Scalars['String']['input'];
};

export type QueriesTenderItemHistoryArgs = {
  itemId: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
  timezoneOffset?: InputMaybe<Scalars['Int']['input']>;
};

export type QueriesTenderLinesArgs = {
  filter?: InputMaybe<TenderLineFilterInput>;
  storeId: Scalars['String']['input'];
  tenderId: Scalars['String']['input'];
};

export type QueriesTenderQuotesArgs = {
  filter?: InputMaybe<TenderQuoteFilterInput>;
  storeId: Scalars['String']['input'];
  tenderId: Scalars['String']['input'];
};

export type QueriesTenderSupplierDocumentsArgs = {
  storeId: Scalars['String']['input'];
  tenderId: Scalars['String']['input'];
  tenderSupplierId: Scalars['String']['input'];
};

export type QueriesTenderSuppliersArgs = {
  storeId: Scalars['String']['input'];
  tenderId: Scalars['String']['input'];
};

export type QueriesTendersArgs = {
  filter?: InputMaybe<TenderFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<TenderSortInput>>;
  storeId: Scalars['String']['input'];
  timezoneOffset?: InputMaybe<Scalars['Int']['input']>;
};

export type QueriesUnitsOrderedInOtherPurchaseOrdersArgs = {
  excludePurchaseOrderId: Scalars['String']['input'];
  itemId: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type QueriesVaccinationArgs = {
  id: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type QueriesVaccinationCardArgs = {
  programEnrolmentId: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type QueriesVaccineCourseArgs = {
  id: Scalars['String']['input'];
};

export type QueriesVaccineCourseDoseArgs = {
  id: Scalars['String']['input'];
};

export type QueriesVaccineCoursesArgs = {
  filter?: InputMaybe<VaccineCourseFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<VaccineCourseSortInput>>;
};

export type QueryReportError = {
  __typename: 'QueryReportError';
  error: QueryReportErrorInterface;
};

export type QueryReportErrorInterface = {
  description: Scalars['String']['output'];
};

export type QueryReportsError = {
  __typename: 'QueryReportsError';
  error: QueryReportsErrorInterface;
};

export type QueryReportsErrorInterface = {
  description: Scalars['String']['output'];
};

export type RankedQuoteMustBeAcceptable = EvaluateTenderQuoteErrorInterface & {
  __typename: 'RankedQuoteMustBeAcceptable';
  description: Scalars['String']['output'];
};

export type ReasonOptionConnector = {
  __typename: 'ReasonOptionConnector';
  nodes: Array<ReasonOptionNode>;
  totalCount: Scalars['Int']['output'];
};

export type ReasonOptionFilterInput = {
  id?: InputMaybe<EqualFilterStringInput>;
  isActive?: InputMaybe<Scalars['Boolean']['input']>;
  type?: InputMaybe<EqualFilterReasonOptionTypeInput>;
};

export type ReasonOptionNode = {
  __typename: 'ReasonOptionNode';
  id: Scalars['String']['output'];
  isActive: Scalars['Boolean']['output'];
  reason: Scalars['String']['output'];
  type: ReasonOptionNodeType;
};

export enum ReasonOptionNodeType {
  ClosedVialWastage = 'CLOSED_VIAL_WASTAGE',
  NegativeInventoryAdjustment = 'NEGATIVE_INVENTORY_ADJUSTMENT',
  OpenVialWastage = 'OPEN_VIAL_WASTAGE',
  PositiveInventoryAdjustment = 'POSITIVE_INVENTORY_ADJUSTMENT',
  RequisitionLineVariance = 'REQUISITION_LINE_VARIANCE',
  ReturnReason = 'RETURN_REASON',
  ShipmentVariance = 'SHIPMENT_VARIANCE',
}

export type ReasonOptionResponse = ReasonOptionConnector;

export enum ReasonOptionSortFieldInput {
  Reason = 'reason',
  ReasonOptionType = 'reasonOptionType',
}

export type ReasonOptionSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: ReasonOptionSortFieldInput;
};

export type RecordAlreadyExist = CentralCategoryErrorInterface &
  CentralItemDirectionErrorInterface &
  CentralItemErrorInterface &
  CentralItemStoreJoinErrorInterface &
  CentralItemWarningJoinErrorInterface &
  CentralNameStoreJoinErrorInterface &
  CentralWarningErrorInterface &
  InsertAssetCatalogueItemErrorInterface &
  InsertAssetErrorInterface &
  InsertAssetLogErrorInterface &
  InsertAssetLogReasonErrorInterface &
  InsertCentralAbbreviationErrorInterface &
  InsertCentralCurrencyErrorInterface &
  InsertCentralDiagnosisErrorInterface &
  InsertCentralLocationTypeErrorInterface &
  InsertCentralMasterListErrorInterface &
  InsertCentralMasterListLineErrorInterface &
  InsertCentralMasterListNameJoinErrorInterface &
  InsertCentralNameErrorInterface &
  InsertCentralReasonOptionErrorInterface &
  InsertCentralStoreErrorInterface &
  InsertCentralUnitErrorInterface &
  InsertCentralVvmStatusErrorInterface &
  InsertDemographicIndicatorErrorInterface &
  InsertDemographicProjectionErrorInterface &
  InsertHelpDocumentErrorInterface &
  InsertLocationErrorInterface &
  InsertTenderErrorInterface &
  InsertTenderLineErrorInterface &
  InsertTenderSuppliersErrorInterface &
  InsertVaccineCourseErrorInterface &
  SaveCentralUserErrorInterface &
  UpdateDemographicIndicatorErrorInterface &
  UpdateDemographicProjectionErrorInterface & {
    __typename: 'RecordAlreadyExist';
    description: Scalars['String']['output'];
  };

export type RecordBelongsToAnotherStore = CheckTenderOnHshErrorInterface &
  ConfirmTenderErrorInterface &
  DeleteAssetErrorInterface &
  DeleteAssetLogReasonErrorInterface &
  DeleteLocationErrorInterface &
  DeleteTenderErrorInterface &
  DeleteTenderLineErrorInterface &
  DeleteTenderSupplierErrorInterface &
  DownloadTenderQuotesFromHshErrorInterface &
  DuplicateTenderErrorInterface &
  FinaliseTenderErrorInterface &
  ImportTenderLinesErrorInterface &
  InsertTenderLineErrorInterface &
  InsertTenderSuppliersErrorInterface &
  MarkTenderAsSentErrorInterface &
  MoveTenderLinesErrorInterface &
  RemoveTenderDocumentVersionErrorInterface &
  ReturnTenderToPlanningErrorInterface &
  UpdateAssetErrorInterface &
  UpdateLocationErrorInterface &
  UpdateSensorErrorInterface &
  UpdateTenderAdvertisingRouteErrorInterface &
  UpdateTenderErrorInterface &
  UpdateTenderExchangeRatesErrorInterface &
  UpdateTenderLineErrorInterface &
  UpdateTenderSupplierErrorInterface &
  UploadTenderToHshErrorInterface & {
    __typename: 'RecordBelongsToAnotherStore';
    description: Scalars['String']['output'];
  };

export type RecordNotFound = AddFromMasterListErrorInterface &
  AddToInboundShipmentFromMasterListErrorInterface &
  AddToOutboundShipmentFromMasterListErrorInterface &
  AddToPurchaseOrderFromMasterListErrorInterface &
  AllocateOutboundShipmentUnallocatedLineErrorInterface &
  CentralCategoryErrorInterface &
  CentralItemCategoryErrorInterface &
  CentralItemDirectionErrorInterface &
  CentralItemErrorInterface &
  CentralItemStoreJoinErrorInterface &
  CentralItemWarningJoinErrorInterface &
  CentralNameStoreJoinErrorInterface &
  CentralUserStoreAccessErrorInterface &
  CentralWarningErrorInterface &
  CheckTenderOnHshErrorInterface &
  ConfirmTenderErrorInterface &
  CreateRequisitionShipmentErrorInterface &
  DeleteAssetCatalogueItemErrorInterface &
  DeleteAssetErrorInterface &
  DeleteAssetLogReasonErrorInterface &
  DeleteCampaignErrorInterface &
  DeleteCentralAbbreviationErrorInterface &
  DeleteCentralDiagnosisErrorInterface &
  DeleteCentralLocationTypeErrorInterface &
  DeleteCentralMasterListLineErrorInterface &
  DeleteCentralMasterListNameJoinErrorInterface &
  DeleteCentralNameErrorInterface &
  DeleteCustomerReturnErrorInterface &
  DeleteErrorInterface &
  DeleteHelpDocumentErrorInterface &
  DeleteInboundShipmentErrorInterface &
  DeleteInboundShipmentLineErrorInterface &
  DeleteInboundShipmentServiceLineErrorInterface &
  DeleteLocationErrorInterface &
  DeleteOutboundShipmentLineErrorInterface &
  DeleteOutboundShipmentServiceLineErrorInterface &
  DeleteOutboundShipmentUnallocatedLineErrorInterface &
  DeletePrescriptionErrorInterface &
  DeletePrescriptionLineErrorInterface &
  DeletePrescriptionServiceLineErrorInterface &
  DeletePurchaseOrderErrorInterface &
  DeletePurchaseOrderLineInterface &
  DeleteRequestRequisitionErrorInterface &
  DeleteRequestRequisitionLineErrorInterface &
  DeleteResponseRequisitionErrorInterface &
  DeleteResponseRequisitionLineErrorInterface &
  DeleteSupplierReturnErrorInterface &
  DeleteTenderErrorInterface &
  DeleteTenderLineErrorInterface &
  DeleteTenderQuoteErrorInterface &
  DeleteTenderSupplierErrorInterface &
  DownloadTenderQuotesFromHshErrorInterface &
  DuplicateTenderErrorInterface &
  EvaluateTenderQuoteErrorInterface &
  FinaliseTenderErrorInterface &
  ImportTenderLinesErrorInterface &
  InsertTenderLineErrorInterface &
  InsertTenderSuppliersErrorInterface &
  MarkTenderAsSentErrorInterface &
  MoveTenderLinesErrorInterface &
  NodeErrorInterface &
  QueryReportErrorInterface &
  RemoveTenderDocumentVersionErrorInterface &
  RequisitionLineChartErrorInterface &
  RequisitionLineForecastPreviewErrorInterface &
  RequisitionLineStatsErrorInterface &
  ReturnTenderToPlanningErrorInterface &
  SaveCentralUserErrorInterface &
  ScannedDataParseErrorInterface &
  SetCentralUserStorePermissionsErrorInterface &
  SupplyRequestedQuantityErrorInterface &
  UpdateAssetErrorInterface &
  UpdateCentralAbbreviationErrorInterface &
  UpdateCentralCurrencyErrorInterface &
  UpdateCentralDiagnosisErrorInterface &
  UpdateCentralLocationTypeErrorInterface &
  UpdateCentralMasterListErrorInterface &
  UpdateCentralMasterListLineErrorInterface &
  UpdateCentralNameErrorInterface &
  UpdateCentralReasonOptionErrorInterface &
  UpdateCentralStoreErrorInterface &
  UpdateCentralStorePreferencesErrorInterface &
  UpdateCentralUnitErrorInterface &
  UpdateCentralVvmStatusErrorInterface &
  UpdateErrorInterface &
  UpdateInboundShipmentErrorInterface &
  UpdateInboundShipmentLineErrorInterface &
  UpdateInboundShipmentServiceLineErrorInterface &
  UpdateIndicatorValueErrorInterface &
  UpdateLocationErrorInterface &
  UpdateNameErrorInterface &
  UpdateNamePropertiesErrorInterface &
  UpdateOutboundShipmentLineErrorInterface &
  UpdateOutboundShipmentServiceLineErrorInterface &
  UpdateOutboundShipmentUnallocatedLineErrorInterface &
  UpdatePrescriptionErrorInterface &
  UpdatePrescriptionLineErrorInterface &
  UpdatePrescriptionServiceLineErrorInterface &
  UpdateRequestRequisitionErrorInterface &
  UpdateRequestRequisitionLineErrorInterface &
  UpdateResponseRequisitionErrorInterface &
  UpdateResponseRequisitionLineErrorInterface &
  UpdateReturnOtherPartyErrorInterface &
  UpdateSensorErrorInterface &
  UpdateStockLineErrorInterface &
  UpdateTenderAdvertisingRouteErrorInterface &
  UpdateTenderErrorInterface &
  UpdateTenderExchangeRatesErrorInterface &
  UpdateTenderLineErrorInterface &
  UpdateTenderLineEvaluationErrorInterface &
  UpdateTenderQuoteErrorInterface &
  UpdateTenderSupplierErrorInterface &
  UploadTenderToHshErrorInterface &
  UseSuggestedQuantityErrorInterface & {
    __typename: 'RecordNotFound';
    description: Scalars['String']['output'];
  };

export type RecordProgramCombinationAlreadyExists =
  InsertVaccineCourseErrorInterface &
    UpdateVaccineCourseErrorInterface & {
      __typename: 'RecordProgramCombinationAlreadyExists';
      description: Scalars['String']['output'];
    };

export enum RefreshAncillaryItemsAction {
  /** Insert lines for every ancillary item that's missing from the requisition. */
  Add = 'ADD',
  /** Overwrite the quantity on every existing ancillary line whose quantity is stale. */
  Update = 'UPDATE',
}

export type RefreshAncillaryItemsError = {
  __typename: 'RefreshAncillaryItemsError';
  error: RefreshAncillaryItemsErrorInterface;
};

export type RefreshAncillaryItemsErrorInterface = {
  description: Scalars['String']['output'];
};

export type RefreshAncillaryItemsInput = {
  action: RefreshAncillaryItemsAction;
  requisitionId: Scalars['String']['input'];
};

export type RefreshAncillaryItemsResponse =
  | RefreshAncillaryItemsError
  | RefreshAncillaryItemsSuccess;

export type RefreshAncillaryItemsSuccess = {
  __typename: 'RefreshAncillaryItemsSuccess';
  /** Lines that were inserted (Add) or whose quantity was updated (Update). */
  lines: Array<RequisitionLineNode>;
};

export type RefreshToken = {
  __typename: 'RefreshToken';
  expiryDate: Scalars['Int']['output'];
  /**
   * **Deprecated** — there is no longer a separate refresh token. Returned as a duplicate of
   * `token` purely so existing integrations that read this field don't break.
   */
  refresh: Scalars['String']['output'];
  /**
   * **Deprecated** — there is no longer a separate refresh-token expiry. Returned as a
   * duplicate of `expiry_date` purely so existing integrations that read this field don't
   * break.
   */
  refreshExpiryDate: Scalars['Int']['output'];
  token: Scalars['String']['output'];
};

export type RefreshTokenError = {
  __typename: 'RefreshTokenError';
  error: RefreshTokenErrorInterface;
};

export type RefreshTokenErrorInterface = {
  description: Scalars['String']['output'];
};

export type RefreshTokenResponse = RefreshToken | RefreshTokenError;

/** What an install did to one registry entry. */
export enum RegistryOutcomeNode {
  Created = 'CREATED',
  TakenOver = 'TAKEN_OVER',
  Unchanged = 'UNCHANGED',
  Updated = 'UPDATED',
}

export type RemoveTenderDocumentVersionError = {
  __typename: 'RemoveTenderDocumentVersionError';
  error: RemoveTenderDocumentVersionErrorInterface;
};

export type RemoveTenderDocumentVersionErrorInterface = {
  description: Scalars['String']['output'];
};

export type RemoveTenderDocumentVersionInput = {
  /** The version's id */
  id: Scalars['String']['input'];
};

export type RemoveTenderDocumentVersionResponse =
  | DeleteResponse
  | RemoveTenderDocumentVersionError;

export type RepackConnector = {
  __typename: 'RepackConnector';
  nodes: Array<RepackNode>;
  totalCount: Scalars['Int']['output'];
};

export type RepackNode = {
  __typename: 'RepackNode';
  batch?: Maybe<Scalars['String']['output']>;
  datetime: Scalars['DateTime']['output'];
  from: RepackStockLineNode;
  id: Scalars['String']['output'];
  invoice: InvoiceNode;
  repackId: Scalars['String']['output'];
  to: RepackStockLineNode;
};

export type RepackResponse = NodeError | RepackNode;

export type RepackStockLineNode = {
  __typename: 'RepackStockLineNode';
  location?: Maybe<LocationNode>;
  numberOfPacks: Scalars['Float']['output'];
  packSize: Scalars['Float']['output'];
  stockLine?: Maybe<StockLineNode>;
};

export type ReplaceConsumptionEstimatesInput = {
  /**
   * Items (by id or code) named with no months, e.g. a blank row in the
   * file: their estimates are removed. One with no estimates, or that matches
   * no item, is ignored.
   */
  clearedItems?: InputMaybe<Array<Scalars['String']['input']>>;
  /** Check the lines and report what would be saved, without saving */
  dryRun?: InputMaybe<Scalars['Boolean']['input']>;
  /** The store whose estimates these are */
  forStoreId: Scalars['String']['input'];
  /**
   * Each item named ends up with exactly these months; items not named are
   * left alone
   */
  lines: Array<ConsumptionEstimateLineInput>;
};

export type ReplaceConsumptionEstimatesNode = {
  __typename: 'ReplaceConsumptionEstimatesNode';
  estimates: Array<ConsumptionEstimateNode>;
  overlaps: Array<ActualConsumptionOverlapNode>;
  /** Indexes into `clearedItems` of the items whose estimates are removed */
  removedItems: Array<Scalars['Int']['output']>;
};

export type ReplaceConsumptionEstimatesResponse =
  | ConsumptionEstimateLinesError
  | ReplaceConsumptionEstimatesNode;

export type ReportConnector = {
  __typename: 'ReportConnector';
  nodes: Array<ReportNode>;
  totalCount: Scalars['Int']['output'];
};

export enum ReportContext {
  Asset = 'ASSET',
  CustomerReturn = 'CUSTOMER_RETURN',
  Dispensary = 'DISPENSARY',
  InboundReturn = 'INBOUND_RETURN',
  InboundShipment = 'INBOUND_SHIPMENT',
  InternalOrder = 'INTERNAL_ORDER',
  OutboundReturn = 'OUTBOUND_RETURN',
  OutboundShipment = 'OUTBOUND_SHIPMENT',
  Patient = 'PATIENT',
  Prescription = 'PRESCRIPTION',
  PrescriptionRequest = 'PRESCRIPTION_REQUEST',
  PurchaseOrder = 'PURCHASE_ORDER',
  Repack = 'REPACK',
  Report = 'REPORT',
  Requisition = 'REQUISITION',
  Resource = 'RESOURCE',
  Stocktake = 'STOCKTAKE',
  StockMovement = 'STOCK_MOVEMENT',
  SupplierReturn = 'SUPPLIER_RETURN',
  Tender = 'TENDER',
}

export type ReportFilterInput = {
  code?: InputMaybe<StringFilterInput>;
  context?: InputMaybe<EqualFilterReportContextInput>;
  id?: InputMaybe<EqualFilterStringInput>;
  isActive?: InputMaybe<Scalars['Boolean']['input']>;
  name?: InputMaybe<StringFilterInput>;
  subContext?: InputMaybe<EqualFilterStringInput>;
};

export type ReportNode = {
  __typename: 'ReportNode';
  argumentSchema?: Maybe<FormSchemaNode>;
  code: Scalars['String']['output'];
  context: ReportContext;
  id: Scalars['String']['output'];
  isActive: Scalars['Boolean']['output'];
  isCustom: Scalars['Boolean']['output'];
  /**
   * Whether the queried store sees this report on the Reports page without
   * pressing its category's "Show more": it has no store tags, or the store has one
   * of them. A report that isn't displayed can still be run.
   */
  isDisplayed: Scalars['Boolean']['output'];
  /** Human readable name of the report */
  name: Scalars['String']['output'];
  /**
   * The store tags this report is displayed for on the Reports page. Set
   * per report code, so every version of a report has the same tags. Empty
   * means every store.
   */
  storeTagIds: Array<Scalars['String']['output']>;
  subContext?: Maybe<Scalars['String']['output']>;
  version: Scalars['String']['output'];
};

export type ReportResponse = QueryReportError | ReportNode;

export enum ReportSortFieldInput {
  Code = 'code',
  Id = 'id',
  Name = 'name',
  Version = 'version',
}

export type ReportSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: ReportSortFieldInput;
};

export type ReportsResponse = QueryReportsError | ReportConnector;

export type RequestRequisitionCounts = {
  __typename: 'RequestRequisitionCounts';
  draft: Scalars['Int']['output'];
};

export type RequestStoreStatsNode = {
  __typename: 'RequestStoreStatsNode';
  averageMonthlyConsumption: Scalars['Float']['output'];
  maxMonthsOfStock: Scalars['Float']['output'];
  stockOnHand: Scalars['Float']['output'];
  suggestedQuantity: Scalars['Float']['output'];
};

export type RequisitionConnector = {
  __typename: 'RequisitionConnector';
  nodes: Array<RequisitionNode>;
  totalCount: Scalars['Int']['output'];
};

export type RequisitionCounts = {
  __typename: 'RequisitionCounts';
  emergency: EmergencyResponseRequisitionCounts;
  request: RequestRequisitionCounts;
  response: ResponseRequisitionCounts;
};

export type RequisitionFilterInput = {
  aShipmentHasBeenCreated?: InputMaybe<Scalars['Boolean']['input']>;
  automaticallyCreated?: InputMaybe<Scalars['Boolean']['input']>;
  colour?: InputMaybe<EqualFilterStringInput>;
  comment?: InputMaybe<StringFilterInput>;
  createdDatetime?: InputMaybe<DatetimeFilterInput>;
  elmisCode?: InputMaybe<EqualFilterStringInput>;
  expectedDeliveryDate?: InputMaybe<DateFilterInput>;
  finalisedDatetime?: InputMaybe<DatetimeFilterInput>;
  hasOutstandingLines?: InputMaybe<Scalars['Boolean']['input']>;
  id?: InputMaybe<EqualFilterStringInput>;
  isEmergency?: InputMaybe<Scalars['Boolean']['input']>;
  isProgramRequisition?: InputMaybe<Scalars['Boolean']['input']>;
  orderType?: InputMaybe<EqualFilterStringInput>;
  otherPartyId?: InputMaybe<EqualFilterStringInput>;
  otherPartyName?: InputMaybe<StringFilterInput>;
  periodId?: InputMaybe<EqualFilterStringInput>;
  programId?: InputMaybe<EqualFilterStringInput>;
  requisitionNumber?: InputMaybe<EqualFilterBigNumberInput>;
  sentDatetime?: InputMaybe<DatetimeFilterInput>;
  status?: InputMaybe<EqualFilterRequisitionStatusInput>;
  theirReference?: InputMaybe<StringFilterInput>;
  type?: InputMaybe<EqualFilterRequisitionTypeInput>;
  userId?: InputMaybe<EqualFilterStringInput>;
};

export type RequisitionIndicatorInformationNode = {
  __typename: 'RequisitionIndicatorInformationNode';
  columnId: Scalars['String']['output'];
  value: Scalars['String']['output'];
};

export type RequisitionLineChartError = {
  __typename: 'RequisitionLineChartError';
  error: RequisitionLineChartErrorInterface;
};

export type RequisitionLineChartErrorInterface = {
  description: Scalars['String']['output'];
};

export type RequisitionLineChartResponse =
  | ItemChartNode
  | RequisitionLineChartError;

export type RequisitionLineConnector = {
  __typename: 'RequisitionLineConnector';
  nodes: Array<RequisitionLineNode>;
  totalCount: Scalars['Int']['output'];
};

export type RequisitionLineFilterInput = {
  comment?: InputMaybe<StringFilterInput>;
  id?: InputMaybe<EqualFilterStringInput>;
  itemCodeOrName?: InputMaybe<StringFilterInput>;
  itemId?: InputMaybe<EqualFilterStringInput>;
  /**
   * Filter by months of stock (`availableStockOnHand / forecastMonthlyConsumption`).
   * No stock and no demand is 0; stock but no demand has no value and never
   * matches.
   */
  monthsOfStock?: InputMaybe<FloatFilterInput>;
  requestedQuantity?: InputMaybe<EqualFilterBigFloatingNumberInput>;
  requisitionId?: InputMaybe<EqualFilterStringInput>;
};

export type RequisitionLineForecastPreviewError = {
  __typename: 'RequisitionLineForecastPreviewError';
  error: RequisitionLineForecastPreviewErrorInterface;
};

export type RequisitionLineForecastPreviewErrorInterface = {
  description: Scalars['String']['output'];
};

export type RequisitionLineForecastPreviewInput = {
  /**
   * The activity to preview the line as held for — its stock on hand, and the suggestion
   * computed against it, are scoped to that campaign's stock. Null keeps the line's own;
   * `{ value: null }` previews it as held for nothing in particular
   */
  campaignId?: InputMaybe<NullableStringUpdate>;
  /**
   * Null keeps the line's own method: an existing line's stored one, or the default a
   * new line would take
   */
  forecastMethod?: InputMaybe<ForecastMethodNode>;
  itemId: Scalars['String']['input'];
  requisitionId: Scalars['String']['input'];
};

export type RequisitionLineForecastPreviewNode = {
  __typename: 'RequisitionLineForecastPreviewNode';
  availableStockOnHand: Scalars['Float']['output'];
  averageMonthlyConsumption: Scalars['Float']['output'];
  /**
   * The consumption history and stock evolution for the previewed line, as
   * `requisitionLineChart` gives them for a saved one — so an item being added charts
   * before its line exists. The draft's requested quantity isn't part of the preview, so
   * the stock projection adds nothing at delivery. Only the series the query selects are
   * read; the others are null. Null if the chart can't be read: the chart is context, so
   * failing to read it doesn't fail the preview
   */
  chart?: Maybe<ItemChartNode>;
  forecastBreakdown: ForecastBreakdownNode;
  forecastMethod: ForecastMethodNode;
  forecastMethodOptions: Array<ForecastMethodOptionNode>;
  forecastMonthlyConsumption: Scalars['Float']['output'];
  suggestedQuantity: Scalars['Float']['output'];
  /** The requisition's target months × the monthly demand */
  targetStock: Scalars['Float']['output'];
};

export type RequisitionLineForecastPreviewNodeChartArgs = {
  consumptionOptionsInput?: InputMaybe<ConsumptionOptionsInput>;
  stockEvolutionOptionsInput?: InputMaybe<StockEvolutionOptionsInput>;
};

export type RequisitionLineForecastPreviewResponse =
  | RequisitionLineForecastPreviewError
  | RequisitionLineForecastPreviewNode;

export type RequisitionLineNode = {
  __typename: 'RequisitionLineNode';
  additionInUnits: Scalars['Float']['output'];
  /** Quantity already issued in outbound shipments */
  alreadyIssued: Scalars['Float']['output'];
  /**
   * Items that have this line's item configured as an ancillary. Empty when
   * the line is not an ancillary of anything. Used by the UI to flag
   * ancillary lines and surface their parents in a popover. Batched per
   * request via dataloader so a 200-line requisition issues two queries
   * (link rows + parent items), not 400.
   */
  ancillaryParents: Array<ItemNode>;
  approvalComment?: Maybe<Scalars['String']['output']>;
  approvedQuantity: Scalars['Float']['output'];
  availableStockOnHand: Scalars['Float']['output'];
  availableVolumeAtLocationType?: Maybe<AvailableVolumeAtLocationTypeNode>;
  averageMonthlyConsumption: Scalars['Float']['output'];
  campaign?: Maybe<CampaignNode>;
  comment?: Maybe<Scalars['String']['output']>;
  daysOutOfStock: Scalars['Float']['output'];
  expiringUnits: Scalars['Float']['output'];
  /** The inputs and steps behind the line's monthly demand */
  forecastBreakdown: ForecastBreakdownNode;
  /** Where the line's monthly demand comes from */
  forecastMethod: ForecastMethodNode;
  /**
   * Every forecast method, an unavailable one with its reason. Empty on a response
   * requisition's line, whose forecast is the customer's.
   */
  forecastMethodOptions: Array<ForecastMethodOptionNode>;
  /**
   * The line's monthly demand in units: what its suggested quantity, months of stock and
   * target stock work from, whatever its forecast method
   */
  forecastMonthlyConsumption: Scalars['Float']['output'];
  id: Scalars['String']['output'];
  /** InboundShipment lines linked to requisitions line */
  inboundShipmentLines: InvoiceLineConnector;
  incomingUnits: Scalars['Float']['output'];
  initialStockOnHandUnits: Scalars['Float']['output'];
  item: ItemNode;
  itemId: Scalars['String']['output'];
  itemName: Scalars['String']['output'];
  /**
   * For request requisition: snapshot stats (when requisition was created)
   * For response requisition current item stats
   */
  itemStats: ItemStatsNode;
  linkedRequisitionLine?: Maybe<RequisitionLineNode>;
  lossInUnits: Scalars['Float']['output'];
  optionId?: Maybe<Scalars['String']['output']>;
  /** OutboundShipment lines linked to requisitions line */
  outboundShipmentLines: InvoiceLineConnector;
  outgoingUnits: Scalars['Float']['output'];
  pricePerUnit?: Maybe<Scalars['Float']['output']>;
  reason?: Maybe<ReasonOptionNode>;
  /**
   * Quantity remaining to supply
   * supplyQuantity minus all (including unallocated) linked invoice lines numberOfPacks * packSize
   * Only available in response requisition, request requisition returns 0
   */
  remainingQuantityToSupply: Scalars['Float']['output'];
  /** Quantity requested */
  requestedQuantity: Scalars['Float']['output'];
  requisitionId: Scalars['String']['output'];
  requisitionNumber: Scalars['Int']['output'];
  /**
   * Calculated quantity
   * When months_of_stock < requisition.min_months_of_stock, calculated = average_monthly_consumption * requisition.max_months_of_stock - months_of_stock
   */
  suggestedQuantity: Scalars['Float']['output'];
  /** Quantity to be supplied in the next shipment, only used in response requisition */
  supplyQuantity: Scalars['Float']['output'];
  /** The requisition's target months × the line's monthly demand */
  targetStock: Scalars['Float']['output'];
};

export type RequisitionLineNodeItemStatsArgs = {
  amcLookbackMonths?: InputMaybe<Scalars['Float']['input']>;
  periodEnd?: InputMaybe<Scalars['NaiveDate']['input']>;
};

export enum RequisitionLineSortFieldInput {
  /** Units already on the requisition's shipments (`alreadyIssued`) */
  AlreadyIssued = 'alreadyIssued',
  ApprovedQuantity = 'approvedQuantity',
  /**
   * The available stock stored on the line (`availableStockOnHand`): the
   * customer's on a customer requisition, this store's on an internal order
   */
  AvailableStockOnHand = 'availableStockOnHand',
  /** `averageMonthlyConsumption` */
  AverageMonthlyConsumption = 'averageMonthlyConsumption',
  Comment = 'comment',
  DefaultPackSize = 'defaultPackSize',
  ItemCode = 'itemCode',
  ItemName = 'itemName',
  /**
   * `availableStockOnHand / forecastMonthlyConsumption`; a line with stock but no
   * demand has no value and sorts last
   */
  MonthsOfStock = 'monthsOfStock',
  /** `remainingQuantityToSupply` */
  RemainingQuantityToSupply = 'remainingQuantityToSupply',
  RequestedQuantity = 'requestedQuantity',
  /** The requisition's store's current stock of the item (`itemStats.stockOnHand`) */
  StockOnHand = 'stockOnHand',
  SuggestedQuantity = 'suggestedQuantity',
  SupplyQuantity = 'supplyQuantity',
  /**
   * `targetStock`: the requisition's target months of stock times the line's
   * forecast monthly demand
   */
  TargetStock = 'targetStock',
}

export type RequisitionLineSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: RequisitionLineSortFieldInput;
};

export type RequisitionLineStatsError = {
  __typename: 'RequisitionLineStatsError';
  error: RequisitionLineStatsErrorInterface;
};

export type RequisitionLineStatsErrorInterface = {
  description: Scalars['String']['output'];
};

export type RequisitionLineStatsResponse =
  | RequisitionLineStatsError
  | ResponseRequisitionStatsNode;

export type RequisitionLineWithItemIdExists =
  InsertRequestRequisitionLineErrorInterface &
    InsertResponseRequisitionLineErrorInterface & {
      __typename: 'RequisitionLineWithItemIdExists';
      description: Scalars['String']['output'];
    };

export type RequisitionLinesResponse = RequisitionLineConnector;

export type RequisitionNode = {
  __typename: 'RequisitionNode';
  /**
   * Whether this request requisition has ancillary items that need adding
   * or updating, so the client can render the "add"/"update" banner.
   * Always returns `None` for non-request requisitions.
   */
  ancillaryState: AncillaryStateResponse;
  approvalStatus: RequisitionNodeApprovalStatus;
  colour?: Maybe<Scalars['String']['output']>;
  comment?: Maybe<Scalars['String']['output']>;
  createdDatetime: Scalars['DateTime']['output'];
  createdFromRequisition?: Maybe<RequisitionNode>;
  createdFromRequisitionId?: Maybe<Scalars['String']['output']>;
  destinationCustomer?: Maybe<NameNode>;
  documents: SyncFileReferenceConnector;
  expectedDeliveryDate?: Maybe<Scalars['NaiveDate']['output']>;
  finalisedDatetime?: Maybe<Scalars['DateTime']['output']>;
  id: Scalars['String']['output'];
  isEmergency: Scalars['Boolean']['output'];
  lines: RequisitionLineConnector;
  /**
   * All lines that have not been supplied
   * based on same logic as RequisitionLineNode.remainingQuantityToSupply
   * only applicable to Response requisition, Request requisition will empty connector
   */
  linesRemainingToSupply: RequisitionLineConnector;
  /** Linked requisition */
  linkedRequisition?: Maybe<RequisitionNode>;
  /** Maximum calculated quantity, used to deduce calculated quantity for each line, see calculated in requisition line */
  maxMonthsOfStock: Scalars['Float']['output'];
  /** Minimum quantity to have for stock to be ordered, used to deduce calculated quantity for each line, see calculated in requisition line */
  minMonthsOfStock: Scalars['Float']['output'];
  orderType?: Maybe<Scalars['String']['output']>;
  /**
   * Request Requisition: Supplying store (store that is supplying stock)
   * Response Requisition: Customer store (store that is ordering stock)
   */
  otherParty: NameNode;
  otherPartyId: Scalars['String']['output'];
  otherPartyName: Scalars['String']['output'];
  period?: Maybe<PeriodNode>;
  program?: Maybe<ProgramNode>;
  /** @deprecated use `program.name` instead. */
  programName?: Maybe<Scalars['String']['output']>;
  requisitionNumber: Scalars['Int']['output'];
  /** Applicable to request requisition only */
  sentDatetime?: Maybe<Scalars['DateTime']['output']>;
  /**
   * Response Requisition: Outbound Shipments linked requisition
   * Request Requisition: Inbound Shipments linked to requisition
   */
  shipments: InvoiceConnector;
  status: RequisitionNodeStatus;
  /**
   * The ordering store's supply interval and safety buffer (from its facility record) and
   * delivery lead time (from its store preferences) as they stand now, null when its
   * facility record carries no supply interval. Their sum is a general order's default
   * target months of stock.
   */
  supplyIntervalAndBuffer?: Maybe<SupplyIntervalAndBufferNode>;
  theirReference?: Maybe<Scalars['String']['output']>;
  type: RequisitionNodeType;
  /**
   * User that last edited requisition, if user is not found in system default unknown user is returned
   * Null is returned for transfers, where response requisition has not been edited yet
   */
  user?: Maybe<UserNode>;
};

export type RequisitionNodeDestinationCustomerArgs = {
  storeId: Scalars['String']['input'];
};

export type RequisitionNodeOtherPartyArgs = {
  storeId: Scalars['String']['input'];
};

/** Approval status is applicable to response requisition only */
export enum RequisitionNodeApprovalStatus {
  /** Approved */
  Approved = 'APPROVED',
  ApprovedByAnother = 'APPROVED_BY_ANOTHER',
  AutoApproved = 'AUTO_APPROVED',
  /** Approval was denied, requisition is not editable */
  Denied = 'DENIED',
  DeniedByAnother = 'DENIED_BY_ANOTHER',
  None = 'NONE',
  /** Pending authorisation, requisition should not be editable */
  Pending = 'PENDING',
}

export enum RequisitionNodeStatus {
  /** New requisition when manually created */
  Draft = 'DRAFT',
  /**
   * Response requisition: When supplier finished fulfilling requisition, locked for future editing
   * Request requisition: When response requisition is finalised
   */
  Finalised = 'FINALISED',
  /** New requisition when automatically created, only applicable to response requisition when it's duplicated in supplying store from request requisition */
  New = 'NEW',
  /** Request requisition is sent and locked for future editing, only applicable to request requisition */
  Sent = 'SENT',
}

export enum RequisitionNodeType {
  /** Imprest requisition where each item has a pre-determined max/target quantity */
  Imprest = 'IMPREST',
  /** Requisition created by store that is ordering stock */
  Request = 'REQUEST',
  /** Supplying store requisition in response to request requisition, or manual requisition for a customer */
  Response = 'RESPONSE',
  /** Stock history requisition where facility submits stock on hand */
  StockHistory = 'STOCK_HISTORY',
}

export type RequisitionReasonNotProvided =
  UpdateRequestRequisitionLineErrorInterface &
    UpdateResponseRequisitionLineErrorInterface & {
      __typename: 'RequisitionReasonNotProvided';
      description: Scalars['String']['output'];
      requisitionLine: RequisitionLineNode;
    };

export type RequisitionReasonsNotProvided =
  UpdateRequestRequisitionErrorInterface &
    UpdateResponseRequisitionErrorInterface & {
      __typename: 'RequisitionReasonsNotProvided';
      description: Scalars['String']['output'];
      errors: Array<RequisitionReasonNotProvided>;
    };

export type RequisitionResponse = RecordNotFound | RequisitionNode;

export enum RequisitionSortFieldInput {
  Comment = 'comment',
  CreatedDatetime = 'createdDatetime',
  ExpectedDeliveryDate = 'expectedDeliveryDate',
  FinalisedDatetime = 'finalisedDatetime',
  OrderType = 'orderType',
  OtherPartyName = 'otherPartyName',
  PeriodStartDate = 'periodStartDate',
  ProgramName = 'programName',
  RequisitionNumber = 'requisitionNumber',
  SentDatetime = 'sentDatetime',
  Status = 'status',
  TheirReference = 'theirReference',
  Type = 'type',
}

export type RequisitionSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: RequisitionSortFieldInput;
};

export type RequisitionWithShipment =
  DeleteResponseRequisitionErrorInterface & {
    __typename: 'RequisitionWithShipment';
    description: Scalars['String']['output'];
  };

export type RequisitionsResponse = RequisitionConnector;

export type ResponseAddFromMasterListError = {
  __typename: 'ResponseAddFromMasterListError';
  error: ResponseAddFromMasterListErrorInterface;
};

export type ResponseAddFromMasterListErrorInterface = {
  description: Scalars['String']['output'];
};

export type ResponseAddFromMasterListInput = {
  masterListId: Scalars['String']['input'];
  responseRequisitionId: Scalars['String']['input'];
};

export type ResponseAddFromMasterListResponse =
  | RequisitionLineConnector
  | ResponseAddFromMasterListError;

export type ResponseRequisitionCounts = {
  __typename: 'ResponseRequisitionCounts';
  new: Scalars['Int']['output'];
};

export type ResponseRequisitionStatsNode = {
  __typename: 'ResponseRequisitionStatsNode';
  requestStoreStats: RequestStoreStatsNode;
  responseStoreStats: ResponseStoreStatsNode;
};

export type ResponseStoreStatsNode = {
  __typename: 'ResponseStoreStatsNode';
  incomingStock: Scalars['Int']['output'];
  otherRequestedQuantity: Scalars['Float']['output'];
  requestedQuantity: Scalars['Float']['output'];
  stockOnHand: Scalars['Float']['output'];
  stockOnOrder: Scalars['Float']['output'];
};

export type ReturnReasonConnector = {
  __typename: 'ReturnReasonConnector';
  nodes: Array<ReturnReasonNode>;
  totalCount: Scalars['Int']['output'];
};

export type ReturnReasonFilterInput = {
  id?: InputMaybe<EqualFilterStringInput>;
  isActive?: InputMaybe<Scalars['Boolean']['input']>;
};

export type ReturnReasonNode = {
  __typename: 'ReturnReasonNode';
  id: Scalars['String']['output'];
  isActive: Scalars['Boolean']['output'];
  reason: Scalars['String']['output'];
};

export type ReturnReasonResponse = ReturnReasonConnector;

export enum ReturnReasonSortFieldInput {
  Id = 'id',
  Reason = 'reason',
}

export type ReturnReasonSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: ReturnReasonSortFieldInput;
};

export type ReturnTenderNotConfirmed = ReturnTenderToPlanningErrorInterface & {
  __typename: 'ReturnTenderNotConfirmed';
  description: Scalars['String']['output'];
};

export type ReturnTenderToPlanningError = {
  __typename: 'ReturnTenderToPlanningError';
  error: ReturnTenderToPlanningErrorInterface;
};

export type ReturnTenderToPlanningErrorInterface = {
  description: Scalars['String']['output'];
};

export type ReturnTenderToPlanningInput = {
  id: Scalars['String']['input'];
};

export type ReturnTenderToPlanningResponse =
  | ReturnTenderToPlanningError
  | TenderNode;

export type RnRFormConnector = {
  __typename: 'RnRFormConnector';
  nodes: Array<RnRFormNode>;
  totalCount: Scalars['Int']['output'];
};

export type RnRFormFilterInput = {
  createdDatetime?: InputMaybe<DatetimeFilterInput>;
  id?: InputMaybe<EqualFilterStringInput>;
  periodScheduleId?: InputMaybe<EqualFilterStringInput>;
  programId?: InputMaybe<EqualFilterStringInput>;
  storeId?: InputMaybe<EqualFilterStringInput>;
};

export type RnRFormLineNode = {
  __typename: 'RnRFormLineNode';
  adjustedQuantityConsumed: Scalars['Float']['output'];
  adjustments: Scalars['Float']['output'];
  approvedQuantity?: Maybe<Scalars['Float']['output']>;
  averageMonthlyConsumption: Scalars['Float']['output'];
  calculatedRequestedQuantity: Scalars['Float']['output'];
  comment?: Maybe<Scalars['String']['output']>;
  confirmed: Scalars['Boolean']['output'];
  enteredRequestedQuantity?: Maybe<Scalars['Float']['output']>;
  expiryDate?: Maybe<Scalars['NaiveDate']['output']>;
  finalBalance: Scalars['Float']['output'];
  id: Scalars['String']['output'];
  initialBalance: Scalars['Float']['output'];
  item: ItemNode;
  itemId: Scalars['String']['output'];
  losses: Scalars['Float']['output'];
  lowStock: LowStockStatus;
  maximumQuantity: Scalars['Float']['output'];
  minimumQuantity: Scalars['Float']['output'];
  previousMonthlyConsumptionValues: Scalars['String']['output'];
  quantityConsumed: Scalars['Float']['output'];
  quantityReceived: Scalars['Float']['output'];
  rnrFormId: Scalars['String']['output'];
  stockOutDuration: Scalars['Int']['output'];
};

export type RnRFormNode = {
  __typename: 'RnRFormNode';
  comment?: Maybe<Scalars['String']['output']>;
  createdDatetime: Scalars['DateTime']['output'];
  id: Scalars['String']['output'];
  lines: Array<RnRFormLineNode>;
  period: PeriodNode;
  /** @deprecated Since 2.9.1. Use period.id instead */
  periodId: Scalars['String']['output'];
  periodLength: Scalars['Int']['output'];
  /** @deprecated Since 2.9.1. Use period.name instead */
  periodName: Scalars['String']['output'];
  programId: Scalars['String']['output'];
  programName: Scalars['String']['output'];
  status: RnRFormNodeStatus;
  supplierId: Scalars['String']['output'];
  supplierName: Scalars['String']['output'];
  theirReference?: Maybe<Scalars['String']['output']>;
};

export enum RnRFormNodeStatus {
  Draft = 'DRAFT',
  Finalised = 'FINALISED',
}

export type RnRFormResponse = NodeError | RnRFormNode;

export enum RnRFormSortFieldInput {
  CreatedDatetime = 'createdDatetime',
  Period = 'period',
  Program = 'program',
  Status = 'status',
  SupplierName = 'supplierName',
}

export type RnRFormSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: RnRFormSortFieldInput;
};

export type RnRFormsResponse = RnRFormConnector;

export type SaveCentralNameStoreJoinResponse =
  | CentralNameStoreJoinError
  | CentralNameStoreJoinNode;

export type SaveCentralUserError = {
  __typename: 'SaveCentralUserError';
  error: SaveCentralUserErrorInterface;
};

export type SaveCentralUserErrorInterface = {
  description: Scalars['String']['output'];
};

export type SaveCentralUserResponse = CentralUserNode | SaveCentralUserError;

export type SaveOutboundShipmentLinesInput = {
  /**
   * The barcode scanned to issue the item, as read; recorded on the item's
   * saved lines, and on the stock they issue from where it has none. Doesn't
   * propose a barcode (see `proposeBarcode`).
   */
  barcode?: InputMaybe<Scalars['String']['input']>;
  invoiceId: Scalars['String']['input'];
  itemId: Scalars['String']['input'];
  lines: Array<OutboundShipmentLineInput>;
  placeholderQuantity?: InputMaybe<Scalars['Float']['input']>;
};

export type SavePrescriptionLinesInput = {
  /**
   * The barcode scanned to issue the item, as read; recorded on the item's
   * saved lines, and on the stock they issue from where it has none. Doesn't
   * propose a barcode (see `proposeBarcode`).
   */
  barcode?: InputMaybe<Scalars['String']['input']>;
  invoiceId: Scalars['String']['input'];
  itemId: Scalars['String']['input'];
  lines: Array<PrescriptionLineInput>;
  note?: InputMaybe<Scalars['String']['input']>;
  prescribedQuantity?: InputMaybe<Scalars['Float']['input']>;
};

export type ScannedDataParseError = {
  __typename: 'ScannedDataParseError';
  error: ScannedDataParseErrorInterface;
};

export type ScannedDataParseErrorInterface = {
  description: Scalars['String']['output'];
};

export type SchedulePeriodNode = {
  __typename: 'SchedulePeriodNode';
  id: Scalars['String']['output'];
  inUse: Scalars['Boolean']['output'];
  period: PeriodNode;
};

export type SensorConnector = {
  __typename: 'SensorConnector';
  nodes: Array<SensorNode>;
  totalCount: Scalars['Int']['output'];
};

export type SensorFilterInput = {
  id?: InputMaybe<EqualFilterStringInput>;
  isActive?: InputMaybe<Scalars['Boolean']['input']>;
  locationCode?: InputMaybe<StringFilterInput>;
  name?: InputMaybe<StringFilterInput>;
  serial?: InputMaybe<StringFilterInput>;
  type?: InputMaybe<EqualFilterSensorTypeInput>;
};

export type SensorNode = {
  __typename: 'SensorNode';
  assets: AssetConnector;
  batteryLevel?: Maybe<Scalars['Int']['output']>;
  breach?: Maybe<TemperatureBreachNodeType>;
  id: Scalars['String']['output'];
  isActive: Scalars['Boolean']['output'];
  lastConnectionDatetime?: Maybe<Scalars['DateTime']['output']>;
  latestTemperatureLog?: Maybe<TemperatureLogConnector>;
  location?: Maybe<LocationNode>;
  logInterval?: Maybe<Scalars['Int']['output']>;
  name: Scalars['String']['output'];
  serial: Scalars['String']['output'];
  type: SensorNodeType;
};

export enum SensorNodeType {
  Berlinger = 'BERLINGER',
  BlueMaestro = 'BLUE_MAESTRO',
  Laird = 'LAIRD',
  LogTag = 'LOG_TAG',
}

export enum SensorSortFieldInput {
  Name = 'name',
  Serial = 'serial',
}

export type SensorSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: SensorSortFieldInput;
};

export type SensorsResponse = SensorConnector;

export type SetCentralNameVisibilityInput = {
  nameId: Scalars['String']['input'];
  /** Every store that should see the name. */
  storeIds: Array<Scalars['String']['input']>;
};

export type SetCentralNameVisibilityResponse =
  | CentralNameStoreJoinConnector
  | CentralNameStoreJoinError;

export type SetCentralUserPasswordInput = {
  id: Scalars['String']['input'];
  password: Scalars['String']['input'];
};

export type SetCentralUserStorePermissionsError = {
  __typename: 'SetCentralUserStorePermissionsError';
  error: SetCentralUserStorePermissionsErrorInterface;
};

export type SetCentralUserStorePermissionsErrorInterface = {
  description: Scalars['String']['output'];
};

export type SetCentralUserStorePermissionsInput = {
  /**
   * Every permission the user is to have in the store: the ones left out are taken away.
   * Store access is ignored, as having the store is having it, and permissions in a program
   * are kept.
   */
  permissions: Array<UserPermission>;
  /** The store the permissions are in. The user must be able to log in to it. */
  storeId: Scalars['String']['input'];
  userId: Scalars['String']['input'];
};

export type SetCentralUserStorePermissionsResponse =
  | CentralUserNode
  | SetCentralUserStorePermissionsError;

export type SetMaintenanceModeError = {
  __typename: 'SetMaintenanceModeError';
  error: SetMaintenanceModeErrorInterface;
};

export type SetMaintenanceModeErrorInterface = {
  description: Scalars['String']['output'];
};

export type SetMaintenanceModeResponse =
  | MaintenanceModeNode
  | SetMaintenanceModeError;

export type SetPrescribedQuantityError = {
  __typename: 'SetPrescribedQuantityError';
  error: SetPrescribedQuantityErrorInterface;
};

export type SetPrescribedQuantityErrorInterface = {
  description: Scalars['String']['output'];
};

export type SetPrescribedQuantityInput = {
  invoiceId: Scalars['String']['input'];
  itemId: Scalars['String']['input'];
  prescribedQuantity: Scalars['Float']['input'];
};

export type SetPrescribedQuantityResponse =
  | InvoiceLineNode
  | SetPrescribedQuantityError;

export type SetPrescribedQuantityWithId = {
  __typename: 'SetPrescribedQuantityWithId';
  id: Scalars['String']['output'];
  response: SetPrescribedQuantityResponse;
};

export type SetSiteMultiDeviceNode = {
  __typename: 'SetSiteMultiDeviceNode';
  id: Scalars['Int']['output'];
};

export type SetSupplyWastageRateError = {
  __typename: 'SetSupplyWastageRateError';
  error: SetSupplyWastageRateErrorInterface;
};

export type SetSupplyWastageRateErrorInterface = {
  description: Scalars['String']['output'];
};

export type SetSupplyWastageRateInput = {
  itemId: Scalars['String']['input'];
  /** Percent, at least 0 and below 100; 0 clears it */
  wastageRate: Scalars['Float']['input'];
};

export type SetSupplyWastageRateResponse =
  | SetSupplyWastageRateError
  | SupplyWastageRateNode;

export type ShippingMethodConnector = {
  __typename: 'ShippingMethodConnector';
  nodes: Array<ShippingMethodNode>;
  totalCount: Scalars['Int']['output'];
};

export type ShippingMethodFilterInput = {
  id?: InputMaybe<EqualFilterStringInput>;
  method?: InputMaybe<StringFilterInput>;
};

export type ShippingMethodNode = {
  __typename: 'ShippingMethodNode';
  deletedDatetime?: Maybe<Scalars['DateTime']['output']>;
  id: Scalars['String']['output'];
  method: Scalars['String']['output'];
};

export type ShippingMethodsResponse = ShippingMethodConnector;

export type SiteConnector = {
  __typename: 'SiteConnector';
  nodes: Array<SiteNode>;
  totalCount: Scalars['Int']['output'];
};

export type SiteFilterInput = {
  code?: InputMaybe<StringFilterInput>;
  id?: InputMaybe<EqualFilterNumberInput>;
  name?: InputMaybe<StringFilterInput>;
};

export type SiteHasStores = DeleteSiteErrorInterface & {
  __typename: 'SiteHasStores';
  description: Scalars['String']['output'];
};

export type SiteNode = {
  __typename: 'SiteNode';
  /**
   * Client application of the remote site (e.g. "open mSupply"). Tracked from
   * v7 sync activity; null for sites that have not synced over v7.
   */
  appName?: Maybe<Scalars['String']['output']>;
  /** Remote site's application version, as last reported during v7 sync. */
  appVersion?: Maybe<Scalars['String']['output']>;
  code: Scalars['String']['output'];
  /** First time the remote completed an initialising pull. */
  firstSyncDatetime?: Maybe<Scalars['DateTime']['output']>;
  hardwareId?: Maybe<Scalars['String']['output']>;
  id: Scalars['Int']['output'];
  isMultiDevice: Scalars['Boolean']['output'];
  /** Last time the remote made any authenticated v7 request. */
  lastConnectionDatetime?: Maybe<Scalars['DateTime']['output']>;
  /** Last time the remote fully pulled from this central server. */
  lastSyncDatetime?: Maybe<Scalars['DateTime']['output']>;
  name: Scalars['String']['output'];
  /**
   * Which sync flow the site runs. Hardware-id / token clearing is only
   * permitted for v7 sites. See issue #11784.
   */
  syncVersion: SyncVersionNode;
};

export enum SiteSortFieldInput {
  Code = 'code',
  Id = 'id',
  Name = 'name',
}

export type SiteSortInput = {
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  key: SiteSortFieldInput;
};

export type SitesResponse = SiteConnector;

export type SnapshotCountCurrentCountMismatch =
  UpdateStocktakeErrorInterface & {
    __typename: 'SnapshotCountCurrentCountMismatch';
    description: Scalars['String']['output'];
    lines: Array<SnapshotCountCurrentCountMismatchLine>;
  };

export type SnapshotCountCurrentCountMismatchLine =
  UpdateStocktakeLineErrorInterface & {
    __typename: 'SnapshotCountCurrentCountMismatchLine';
    description: Scalars['String']['output'];
    stocktakeLine: StocktakeLineNode;
  };

export type StandaloneCentralInitialisedNode = {
  __typename: 'StandaloneCentralInitialisedNode';
  success: Scalars['Boolean']['output'];
};

export type StockCounts = {
  __typename: 'StockCounts';
  expired: Scalars['Int']['output'];
  expiringBetweenThresholds: Scalars['Int']['output'];
  expiringInNextThreeMonths: Scalars['Int']['output'];
  expiringSoon: Scalars['Int']['output'];
};

export type StockEvolutionConnector = {
  __typename: 'StockEvolutionConnector';
  nodes: Array<StockEvolutionNode>;
  totalCount: Scalars['Int']['output'];
};

export type StockEvolutionNode = {
  __typename: 'StockEvolutionNode';
  date: Scalars['NaiveDate']['output'];
  isHistoric: Scalars['Boolean']['output'];
  isProjected: Scalars['Boolean']['output'];
  maximumStockOnHand: Scalars['Int']['output'];
  minimumStockOnHand: Scalars['Int']['output'];
  stockOnHand: Scalars['Int']['output'];
};

export type StockEvolutionOptionsInput = {
  /** Defaults to 30, number of data points for historic stock on hand in stock evolution chart */
  numberOfHistoricDataPoints?: InputMaybe<Scalars['Int']['input']>;
  /** Defaults to 20, number of data points for projected stock on hand in stock evolution chart */
  numberOfProjectedDataPoints?: InputMaybe<Scalars['Int']['input']>;
};

export type StockLineAlreadyExistsInInvoice =
  InsertOutboundShipmentLineErrorInterface &
    InsertPrescriptionLineErrorInterface &
    UpdateOutboundShipmentLineErrorInterface &
    UpdatePrescriptionLineErrorInterface & {
      __typename: 'StockLineAlreadyExistsInInvoice';
      description: Scalars['String']['output'];
      line: InvoiceLineNode;
    };

export type StockLineConnector = {
  __typename: 'StockLineConnector';
  nodes: Array<StockLineNode>;
  totalCount: Scalars['Int']['output'];
};

export type StockLineFilterInput = {
  campaignId?: InputMaybe<EqualFilterStringInput>;
  code?: InputMaybe<StringFilterInput>;
  expiryDate?: InputMaybe<DateFilterInput>;
  hasPacksInStore?: InputMaybe<Scalars['Boolean']['input']>;
  id?: InputMaybe<EqualFilterStringInput>;
  isActive?: InputMaybe<Scalars['Boolean']['input']>;
  isAvailable?: InputMaybe<Scalars['Boolean']['input']>;
  /**
   * true: expiry date before today. false: expiry date today or later, or no expiry date.
   * Today is in the query's `timezoneOffset`, or the server's timezone without one
   */
  isExpired?: InputMaybe<Scalars['Boolean']['input']>;
  isProgramStockLine?: InputMaybe<Scalars['Boolean']['input']>;
  itemCodeOrName?: InputMaybe<StringFilterInput>;
  itemId?: InputMaybe<EqualFilterStringInput>;
  location?: InputMaybe<LocationFilterInput>;
  locationId?: InputMaybe<EqualFilterStringInput>;
  masterList?: InputMaybe<MasterListFilterInput>;
  name?: InputMaybe<StringFilterInput>;
  onHold?: InputMaybe<Scalars['Boolean']['input']>;
  search?: InputMaybe<StringFilterInput>;
  storeId?: InputMaybe<EqualFilterStringInput>;
  vvmStatusId?: InputMaybe<EqualFilterStringInput>;
};

export type StockLineGroupConnector = {
  __typename: 'StockLineGroupConnector';
  nodes: Array<StockLineGroupNode>;
  /** The number of groups (items), not lines */
  totalCount: Scalars['Int']['output'];
};

export type StockLineGroupNode = {
  __typename: 'StockLineGroupNode';
  /** Σ available packs × pack size of the matching lines */
  availableStockOnHand: Scalars['Float']['output'];
  item: ItemNode;
  itemId: Scalars['String']['output'];
  /** The number of the item's lines that match the filter */
  lineCount: Scalars['Int']['output'];
  /**
   * The item's lines that match the query's filter. Every group on the page
   * is answered by one query.
   */
  lines: StockLineConnector;
  /** Σ packs × pack size of the matching lines */
  stockOnHand: Scalars['Float']['output'];
  /** Σ packs × cost price per pack of the matching lines */
  totalValue: Scalars['Float']['output'];
};

export type StockLineGroupNodeLinesArgs = {
  sort?: InputMaybe<Array<StockLineSortInput>>;
};

export enum StockLineGroupSortFieldInput {
  AvailableStockOnHand = 'availableStockOnHand',
  ItemCode = 'itemCode',
  ItemName = 'itemName',
  LineCount = 'lineCount',
  StockOnHand = 'stockOnHand',
  TotalValue = 'totalValue',
}

export type StockLineGroupSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: StockLineGroupSortFieldInput;
};

export type StockLineGroupsResponse = StockLineGroupConnector;

export type StockLineIsOnHold = InsertOutboundShipmentLineErrorInterface &
  InsertPrescriptionLineErrorInterface &
  UpdateOutboundShipmentLineErrorInterface &
  UpdatePrescriptionLineErrorInterface & {
    __typename: 'StockLineIsOnHold';
    description: Scalars['String']['output'];
  };

export type StockLineNode = {
  __typename: 'StockLineNode';
  availableNumberOfPacks: Scalars['Float']['output'];
  /** The barcode the stock carries, as people read it, e.g. `9506682101352` */
  barcode?: Maybe<Scalars['String']['output']>;
  batch?: Maybe<Scalars['String']['output']>;
  campaign?: Maybe<CampaignNode>;
  costPricePerPack: Scalars['Float']['output'];
  donor?: Maybe<NameNode>;
  expiryDate?: Maybe<Scalars['NaiveDate']['output']>;
  id: Scalars['String']['output'];
  item: ItemNode;
  itemId: Scalars['String']['output'];
  itemName: Scalars['String']['output'];
  /**
   * None for an auto-created variant, which only holds a barcode: it's kept out
   * of sight like it is in variant lists. `itemVariantId` still gives it.
   */
  itemVariant?: Maybe<ItemVariantNode>;
  /** @deprecated Since 2.10.0. Use item_variant.id instead */
  itemVariantId?: Maybe<Scalars['String']['output']>;
  location?: Maybe<LocationNode>;
  locationId?: Maybe<Scalars['String']['output']>;
  locationName?: Maybe<Scalars['String']['output']>;
  manufactureDate?: Maybe<Scalars['NaiveDate']['output']>;
  manufacturer?: Maybe<NameNode>;
  note?: Maybe<Scalars['String']['output']>;
  onHold: Scalars['Boolean']['output'];
  packSize: Scalars['Float']['output'];
  program?: Maybe<ProgramNode>;
  programOrderType: Array<ProgramOrderTypeNode>;
  sellPricePerPack: Scalars['Float']['output'];
  storeId: Scalars['String']['output'];
  supplierName?: Maybe<Scalars['String']['output']>;
  totalNumberOfPacks: Scalars['Float']['output'];
  totalVolume: Scalars['Float']['output'];
  volumePerPack: Scalars['Float']['output'];
  vvmStatus?: Maybe<VvmstatusNode>;
  vvmStatusId?: Maybe<Scalars['String']['output']>;
  vvmStatusLogs?: Maybe<VvmstatusLogConnector>;
};

export type StockLineNodeDonorArgs = {
  storeId: Scalars['String']['input'];
};

export type StockLineNodeManufacturerArgs = {
  storeId: Scalars['String']['input'];
};

export type StockLineNodeProgramOrderTypeArgs = {
  storeId: Scalars['String']['input'];
};

export type StockLineReducedBelowZero =
  InsertInventoryAdjustmentErrorInterface &
    InsertRepackErrorInterface &
    InsertStocktakeLineErrorInterface &
    UpdateStocktakeLineErrorInterface & {
      __typename: 'StockLineReducedBelowZero';
      description: Scalars['String']['output'];
      stockLine: StockLineNode;
    };

export type StockLineResponse = NodeError | StockLineNode;

export enum StockLineSortFieldInput {
  Batch = 'batch',
  Campaign = 'campaign',
  CostPricePerPack = 'costPricePerPack',
  ExpiryDate = 'expiryDate',
  ItemCode = 'itemCode',
  ItemName = 'itemName',
  LocationCode = 'locationCode',
  ManufactureDate = 'manufactureDate',
  NumberOfPacks = 'numberOfPacks',
  OnHold = 'onHold',
  PackSize = 'packSize',
  SellPricePerPack = 'sellPricePerPack',
  SupplierName = 'supplierName',
  VvmStatusThenExpiry = 'vvmStatusThenExpiry',
}

export type StockLineSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: StockLineSortFieldInput;
};

export type StockLinesReducedBelowZero = UpdateStocktakeErrorInterface & {
  __typename: 'StockLinesReducedBelowZero';
  description: Scalars['String']['output'];
  errors: Array<StockLineReducedBelowZero>;
};

export type StockLinesResponse = StockLineConnector;

export type StockRelocationConnector = {
  __typename: 'StockRelocationConnector';
  nodes: Array<StockRelocationNode>;
  totalCount: Scalars['Int']['output'];
};

export type StockRelocationDraftLinesInput = {
  fromLocationId?: InputMaybe<Scalars['String']['input']>;
  itemId?: InputMaybe<Scalars['String']['input']>;
  stockRelocationLineId?: InputMaybe<Scalars['String']['input']>;
};

export type StockRelocationFilterInput = {
  createdDatetime?: InputMaybe<DatetimeFilterInput>;
  id?: InputMaybe<EqualFilterStringInput>;
  status?: InputMaybe<EqualFilterStockRelocationStatusInput>;
  stockMovementNumber?: InputMaybe<EqualFilterBigNumberInput>;
  storeId?: InputMaybe<EqualFilterStringInput>;
  username?: InputMaybe<StringFilterInput>;
};

export type StockRelocationLineConnector = {
  __typename: 'StockRelocationLineConnector';
  nodes: Array<StockRelocationLineNode>;
  totalCount: Scalars['Int']['output'];
};

export type StockRelocationLineNode = {
  __typename: 'StockRelocationLineNode';
  destinationLocation?: Maybe<LocationNode>;
  id: Scalars['String']['output'];
  numberOfPacks: Scalars['Float']['output'];
  sourceLocation?: Maybe<LocationNode>;
  /** The source stock line */
  stockLine?: Maybe<StockLineNode>;
  stockLineId: Scalars['String']['output'];
  stockRelocationId: Scalars['String']['output'];
};

export type StockRelocationNode = {
  __typename: 'StockRelocationNode';
  comment?: Maybe<Scalars['String']['output']>;
  confirmedDatetime?: Maybe<Scalars['DateTime']['output']>;
  createdDatetime: Scalars['DateTime']['output'];
  finalisedDatetime?: Maybe<Scalars['DateTime']['output']>;
  id: Scalars['String']['output'];
  lineCount: Scalars['Int']['output'];
  lines: StockRelocationLineConnector;
  status: StockRelocationNodeStatus;
  stockMovementNumber: Scalars['Int']['output'];
  user?: Maybe<UserNode>;
};

export enum StockRelocationNodeStatus {
  Confirmed = 'CONFIRMED',
  Finalised = 'FINALISED',
  New = 'NEW',
}

export type StockRelocationResponse = RecordNotFound | StockRelocationNode;

export enum StockRelocationSortFieldInput {
  CreatedDatetime = 'createdDatetime',
  FinalisedDatetime = 'finalisedDatetime',
  Status = 'status',
  StockMovementNumber = 'stockMovementNumber',
}

export type StockRelocationSortInput = {
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: StockRelocationSortFieldInput;
};

export type StockRelocationsResponse = StockRelocationConnector;

export type StocktakeConnector = {
  __typename: 'StocktakeConnector';
  nodes: Array<StocktakeNode>;
  totalCount: Scalars['Int']['output'];
};

export type StocktakeFilterInput = {
  comment?: InputMaybe<StringFilterInput>;
  createdDatetime?: InputMaybe<DatetimeFilterInput>;
  description?: InputMaybe<StringFilterInput>;
  finalisedDatetime?: InputMaybe<DatetimeFilterInput>;
  id?: InputMaybe<EqualFilterStringInput>;
  isLocked?: InputMaybe<Scalars['Boolean']['input']>;
  isProgramStocktake?: InputMaybe<Scalars['Boolean']['input']>;
  programId?: InputMaybe<EqualFilterStringInput>;
  status?: InputMaybe<EqualFilterStocktakeStatusInput>;
  stocktakeDate?: InputMaybe<DateFilterInput>;
  stocktakeNumber?: InputMaybe<EqualFilterBigNumberInput>;
  userId?: InputMaybe<EqualFilterStringInput>;
};

export type StocktakeIsLocked = UpdateStocktakeErrorInterface & {
  __typename: 'StocktakeIsLocked';
  description: Scalars['String']['output'];
};

export type StocktakeLineConnector = {
  __typename: 'StocktakeLineConnector';
  nodes: Array<StocktakeLineNode>;
  totalCount: Scalars['Int']['output'];
};

export type StocktakeLineFilterInput = {
  batch?: InputMaybe<StringFilterInput>;
  campaignId?: InputMaybe<EqualFilterStringInput>;
  campaignName?: InputMaybe<StringFilterInput>;
  donorId?: InputMaybe<EqualFilterStringInput>;
  expiryDate?: InputMaybe<DateFilterInput>;
  id?: InputMaybe<EqualFilterStringInput>;
  itemCodeOrName?: InputMaybe<StringFilterInput>;
  itemId?: InputMaybe<EqualFilterStringInput>;
  locationId?: InputMaybe<EqualFilterStringInput>;
  manufactureDate?: InputMaybe<DateFilterInput>;
  stockLineId?: InputMaybe<EqualFilterStringInput>;
  stocktakeId?: InputMaybe<EqualFilterStringInput>;
};

export type StocktakeLineNode = {
  __typename: 'StocktakeLineNode';
  batch?: Maybe<Scalars['String']['output']>;
  campaign?: Maybe<CampaignNode>;
  comment?: Maybe<Scalars['String']['output']>;
  costPricePerPack?: Maybe<Scalars['Float']['output']>;
  countedNumberOfPacks?: Maybe<Scalars['Float']['output']>;
  donorId?: Maybe<Scalars['String']['output']>;
  donorName?: Maybe<Scalars['String']['output']>;
  expiryDate?: Maybe<Scalars['NaiveDate']['output']>;
  id: Scalars['String']['output'];
  /** @deprecated Since 2.8.0. Use reason_option instead */
  inventoryAdjustmentReason?: Maybe<InventoryAdjustmentReasonNode>;
  /** @deprecated Since 2.8.0. Use reason_option instead */
  inventoryAdjustmentReasonId?: Maybe<Scalars['String']['output']>;
  item: ItemNode;
  itemId: Scalars['String']['output'];
  itemName: Scalars['String']['output'];
  itemVariant?: Maybe<ItemVariantNode>;
  itemVariantId?: Maybe<Scalars['String']['output']>;
  location?: Maybe<LocationNode>;
  manufactureDate?: Maybe<Scalars['NaiveDate']['output']>;
  manufacturer?: Maybe<NameNode>;
  note?: Maybe<Scalars['String']['output']>;
  packSize?: Maybe<Scalars['Float']['output']>;
  program?: Maybe<ProgramNode>;
  reasonOption?: Maybe<ReasonOptionNode>;
  sellPricePerPack?: Maybe<Scalars['Float']['output']>;
  snapshotNumberOfPacks: Scalars['Float']['output'];
  stockLine?: Maybe<StockLineNode>;
  stocktakeId: Scalars['String']['output'];
  volumePerPack: Scalars['Float']['output'];
  vvmStatus?: Maybe<VvmstatusNode>;
};

export type StocktakeLineNodeManufacturerArgs = {
  storeId: Scalars['String']['input'];
};

export enum StocktakeLineSortFieldInput {
  Batch = 'batch',
  Campaign = 'campaign',
  CountedNumberOfPacks = 'countedNumberOfPacks',
  Donor = 'donor',
  ExpiryDate = 'expiryDate',
  ItemCode = 'itemCode',
  ItemName = 'itemName',
  LocationCode = 'locationCode',
  ManufactureDate = 'manufactureDate',
  PackSize = 'packSize',
  ReasonOption = 'reasonOption',
  SnapshotNumberOfPacks = 'snapshotNumberOfPacks',
}

export type StocktakeLineSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: StocktakeLineSortFieldInput;
};

export type StocktakeNode = {
  __typename: 'StocktakeNode';
  comment?: Maybe<Scalars['String']['output']>;
  countedBy?: Maybe<Scalars['String']['output']>;
  createdDatetime: Scalars['DateTime']['output'];
  description?: Maybe<Scalars['String']['output']>;
  documents: SyncFileReferenceConnector;
  finalisedDatetime?: Maybe<Scalars['DateTime']['output']>;
  id: Scalars['String']['output'];
  inventoryAddition?: Maybe<InvoiceNode>;
  inventoryAdditionId?: Maybe<Scalars['String']['output']>;
  inventoryReduction?: Maybe<InvoiceNode>;
  inventoryReductionId?: Maybe<Scalars['String']['output']>;
  isInitialStocktake: Scalars['Boolean']['output'];
  isLocked: Scalars['Boolean']['output'];
  lines: StocktakeLineConnector;
  program?: Maybe<ProgramNode>;
  status: StocktakeNodeStatus;
  stocktakeDate?: Maybe<Scalars['NaiveDate']['output']>;
  stocktakeNumber: Scalars['Int']['output'];
  storeId: Scalars['String']['output'];
  user?: Maybe<UserNode>;
  verifiedBy?: Maybe<Scalars['String']['output']>;
};

export enum StocktakeNodeStatus {
  Finalised = 'FINALISED',
  New = 'NEW',
}

export type StocktakeResponse = NodeError | StocktakeNode;

export enum StocktakeSortFieldInput {
  Comment = 'comment',
  CreatedDatetime = 'createdDatetime',
  Description = 'description',
  FinalisedDatetime = 'finalisedDatetime',
  Status = 'status',
  StocktakeDate = 'stocktakeDate',
  StocktakeNumber = 'stocktakeNumber',
}

export type StocktakeSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: StocktakeSortFieldInput;
};

export type StocktakesLinesResponse = StocktakeLineConnector;

export type StocktakesResponse = StocktakeConnector;

export type StoreConnector = {
  __typename: 'StoreConnector';
  nodes: Array<StoreNode>;
  totalCount: Scalars['Int']['output'];
};

export type StoreFilterInput = {
  code?: InputMaybe<StringFilterInput>;
  codeOrName?: InputMaybe<StringFilterInput>;
  id?: InputMaybe<EqualFilterStringInput>;
  name?: InputMaybe<StringFilterInput>;
  nameCode?: InputMaybe<StringFilterInput>;
  siteId?: InputMaybe<EqualFilterNumberInput>;
};

export enum StoreModeNodeType {
  Dispensary = 'DISPENSARY',
  Store = 'STORE',
}

export type StoreNameRequired = InitialiseAsCentralServerErrorInterface & {
  __typename: 'StoreNameRequired';
  description: Scalars['String']['output'];
};

export type StoreNode = {
  __typename: 'StoreNode';
  code: Scalars['String']['output'];
  createdDate?: Maybe<Scalars['NaiveDate']['output']>;
  id: Scalars['String']['output'];
  /** Whether the store has been disabled, either by a user or as a result of a store merge. */
  isDisabled: Scalars['Boolean']['output'];
  /**
   * Returns the associated store logo, falling back to the global logo
   * preference when the store has none.
   * The logo is returned as a data URL schema, e.g. "data:image/png;base64,..."
   * Lazy-loaded — the logo is not pulled with the default store row.
   */
  logo?: Maybe<Scalars['String']['output']>;
  name: NameNode;
  siteId: Scalars['Int']['output'];
  storeName: Scalars['String']['output'];
};

export type StoreNodeNameArgs = {
  storeId: Scalars['String']['input'];
};

export type StoreOverrideNode = {
  __typename: 'StoreOverrideNode';
  /**
   * The global value this store follows, or would return to by clearing the
   * override. Same type loss as `value`.
   */
  globalValue: Scalars['JSON']['output'];
  /**
   * Whether this store pins its own value rather than following the global
   * one.
   */
  isOverridden: Scalars['Boolean']['output'];
};

export type StorePreferenceNode = {
  __typename: 'StorePreferenceNode';
  editPrescribedQuantityOnPrescription: Scalars['Boolean']['output'];
  extraFieldsInRequisition: Scalars['Boolean']['output'];
  id: Scalars['String']['output'];
  issueInForeignCurrency: Scalars['Boolean']['output'];
  keepRequisitionLinesWithZeroRequestedQuantityOnFinalised: Scalars['Boolean']['output'];
  manuallyLinkInternalOrderToInboundShipment: Scalars['Boolean']['output'];
  monthlyConsumptionLookBackPeriod: Scalars['Float']['output'];
  monthsItemsExpire: Scalars['Float']['output'];
  monthsLeadTime: Scalars['Float']['output'];
  monthsOverstock: Scalars['Float']['output'];
  monthsUnderstock: Scalars['Float']['output'];
  omProgramModule: Scalars['Boolean']['output'];
  packToOne: Scalars['Boolean']['output'];
  requestRequisitionRequiresAuthorisation: Scalars['Boolean']['output'];
  responseRequisitionRequiresAuthorisation: Scalars['Boolean']['output'];
  stocktakeFrequency: Scalars['Float']['output'];
  useConsumptionAndStockFromCustomersForInternalOrders: Scalars['Boolean']['output'];
  vaccineModule: Scalars['Boolean']['output'];
};

export type StoreResponse = NodeError | StoreNode;

export enum StoreSortFieldInput {
  Code = 'code',
  Name = 'name',
  NameCode = 'nameCode',
}

export type StoreSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: StoreSortFieldInput;
};

export type StoresResponse = StoreConnector;

export type StringFilterInput = {
  /** Search term must be an exact match (case sensitive) */
  equalTo?: InputMaybe<Scalars['String']['input']>;
  /** Search term must be included in search candidate (case insensitive) */
  like?: InputMaybe<Scalars['String']['input']>;
  /** Search candidate must start with the search term (case insensitive) */
  startsWith?: InputMaybe<Scalars['String']['input']>;
};

export type StringStorePrefInput = {
  storeId: Scalars['String']['input'];
  value: Scalars['String']['input'];
};

export type Subscriptions = {
  __typename: 'Subscriptions';
  initialisationStatusUpdated: InitialisationStatusNode;
  /** Simple subscription to verify WebSocket connectivity */
  ping: Scalars['String']['output'];
  syncInfoUpdated: SyncInfoUpdatedNode;
};

export type Success = {
  __typename: 'Success';
  success: Scalars['Boolean']['output'];
};

export type SuggestedNextEncounterNode = {
  __typename: 'SuggestedNextEncounterNode';
  label?: Maybe<Scalars['String']['output']>;
  startDatetime: Scalars['DateTime']['output'];
};

export type SuggestedQuantityCalculationNode = {
  __typename: 'SuggestedQuantityCalculationNode';
  averageMonthlyConsumption: Scalars['Int']['output'];
  maximumStockOnHand: Scalars['Int']['output'];
  minimumStockOnHand: Scalars['Int']['output'];
  stockOnHand: Scalars['Int']['output'];
  suggestedQuantity: Scalars['Int']['output'];
};

export type SupplierAlreadyInvited = InsertTenderSuppliersErrorInterface & {
  __typename: 'SupplierAlreadyInvited';
  description: Scalars['String']['output'];
  /** The supplier's name id */
  nameId: Scalars['String']['output'];
};

export type SupplierIsAStore = InsertTenderSuppliersErrorInterface & {
  __typename: 'SupplierIsAStore';
  description: Scalars['String']['output'];
  /** The supplier's name id */
  nameId: Scalars['String']['output'];
};

export type SupplierIsInactive = DuplicateInboundShipmentErrorInterface & {
  __typename: 'SupplierIsInactive';
  description: Scalars['String']['output'];
};

export type SupplierIsOnHold = InsertTenderSuppliersErrorInterface & {
  __typename: 'SupplierIsOnHold';
  description: Scalars['String']['output'];
  /** The supplier's name id */
  nameId: Scalars['String']['output'];
};

export type SupplierNotValid = InsertProgramRequestRequisitionErrorInterface & {
  __typename: 'SupplierNotValid';
  description: Scalars['String']['output'];
};

export type SupplierProgramRequisitionSettingNode = {
  __typename: 'SupplierProgramRequisitionSettingNode';
  masterList: MasterListNode;
  orderTypes: Array<ProgramRequisitionOrderTypeNode>;
  programId: Scalars['String']['output'];
  programName: Scalars['String']['output'];
  suppliers: Array<NameNode>;
  tagName: Scalars['String']['output'];
};

export type SupplierReturnInput = {
  id: Scalars['String']['input'];
  inboundShipmentId?: InputMaybe<Scalars['String']['input']>;
  supplierId: Scalars['String']['input'];
  supplierReturnLines: Array<SupplierReturnLineInput>;
  theirReference?: InputMaybe<Scalars['String']['input']>;
};

export type SupplierReturnLineConnector = {
  __typename: 'SupplierReturnLineConnector';
  nodes: Array<SupplierReturnLineNode>;
  totalCount: Scalars['Int']['output'];
};

export type SupplierReturnLineInput = {
  id: Scalars['String']['input'];
  note?: InputMaybe<Scalars['String']['input']>;
  numberOfPacksToReturn: Scalars['Float']['input'];
  reasonId?: InputMaybe<Scalars['String']['input']>;
  stockLineId: Scalars['String']['input'];
};

export type SupplierReturnLineNode = {
  __typename: 'SupplierReturnLineNode';
  availableNumberOfPacks: Scalars['Float']['output'];
  batch?: Maybe<Scalars['String']['output']>;
  expiryDate?: Maybe<Scalars['NaiveDate']['output']>;
  id: Scalars['String']['output'];
  item: ItemNode;
  itemCode: Scalars['String']['output'];
  itemName: Scalars['String']['output'];
  note?: Maybe<Scalars['String']['output']>;
  numberOfPacksToReturn: Scalars['Float']['output'];
  onHold: Scalars['Boolean']['output'];
  packSize: Scalars['Float']['output'];
  reasonId?: Maybe<Scalars['String']['output']>;
  reasonOption?: Maybe<ReasonOptionNode>;
  stockLineId: Scalars['String']['output'];
};

export type SupplierTenderQuoteConnector = {
  __typename: 'SupplierTenderQuoteConnector';
  nodes: Array<SupplierTenderQuoteNode>;
  totalCount: Scalars['Int']['output'];
};

export type SupplierTenderQuoteNode = {
  __typename: 'SupplierTenderQuoteNode';
  /** When the supplier responded to the tender */
  dateResponded?: Maybe<Scalars['NaiveDate']['output']>;
  /** The quote, with its line, item, offer and evaluation */
  quote: TenderQuoteNode;
  tenderDescription?: Maybe<Scalars['String']['output']>;
  tenderId: Scalars['String']['output'];
  tenderNumber: Scalars['Int']['output'];
  tenderStatus: TenderNodeStatus;
};

export type SuppliersInvitedOnHsh = InsertTenderSuppliersErrorInterface & {
  __typename: 'SuppliersInvitedOnHsh';
  description: Scalars['String']['output'];
};

export type SupplyIntervalAndBufferNode = {
  __typename: 'SupplyIntervalAndBufferNode';
  /** How long an order takes to arrive: the store preference `monthsLeadTime`, zero when unset */
  deliveryLeadTimeMonths: Scalars['Float']['output'];
  /** Zero when the facility record carries none */
  safetyBufferMonths: Scalars['Float']['output'];
  supplyIntervalMonths: Scalars['Float']['output'];
};

export type SupplyRequestedQuantityError = {
  __typename: 'SupplyRequestedQuantityError';
  error: SupplyRequestedQuantityErrorInterface;
};

export type SupplyRequestedQuantityErrorInterface = {
  description: Scalars['String']['output'];
};

export type SupplyRequestedQuantityInput = {
  responseRequisitionId: Scalars['String']['input'];
};

export type SupplyRequestedQuantityResponse =
  | RequisitionLineConnector
  | SupplyRequestedQuantityError;

/** The rate saved for the item */
export type SupplyWastageRateNode = {
  __typename: 'SupplyWastageRateNode';
  itemId: Scalars['String']['output'];
  wastageRate: Scalars['Float']['output'];
};

export type SupplyWastageRateOutOfRange = SetSupplyWastageRateErrorInterface & {
  __typename: 'SupplyWastageRateOutOfRange';
  description: Scalars['String']['output'];
};

/**
 * State of central's sync API pause. Separate from `SyncPausedNode` (this server's own sync
 * client pause) so the two can grow their own fields.
 */
export type SyncApiPausedNode = {
  __typename: 'SyncApiPausedNode';
  isPaused: Scalars['Boolean']['output'];
};

export type SyncErrorNode = {
  __typename: 'SyncErrorNode';
  fullError: Scalars['String']['output'];
  variant: SyncErrorVariant;
};

export type SyncErrorV7Node = {
  __typename: 'SyncErrorV7Node';
  fullError: Scalars['String']['output'];
  variant: SyncErrorVariantV7;
};

export enum SyncErrorVariant {
  ApiVersionIncompatible = 'API_VERSION_INCOMPATIBLE',
  CentralV6NotConfigured = 'CENTRAL_V6_NOT_CONFIGURED',
  ConnectionError = 'CONNECTION_ERROR',
  HardwareIdMismatch = 'HARDWARE_ID_MISMATCH',
  IncorrectPassword = 'INCORRECT_PASSWORD',
  IntegrationError = 'INTEGRATION_ERROR',
  IntegrationTimeoutReached = 'INTEGRATION_TIMEOUT_REACHED',
  InvalidUrl = 'INVALID_URL',
  SiteAuthTimeout = 'SITE_AUTH_TIMEOUT',
  SiteHasNoStore = 'SITE_HAS_NO_STORE',
  SiteNameNotFound = 'SITE_NAME_NOT_FOUND',
  SiteUuidIsBeingChanged = 'SITE_UUID_IS_BEING_CHANGED',
  SyncApiPaused = 'SYNC_API_PAUSED',
  Unknown = 'UNKNOWN',
  V6ApiVersionIncompatible = 'V6_API_VERSION_INCOMPATIBLE',
  V7UpgradeFailed = 'V7_UPGRADE_FAILED',
}

export enum SyncErrorVariantV7 {
  Authentication = 'AUTHENTICATION',
  ConnectionError = 'CONNECTION_ERROR',
  DatabaseError = 'DATABASE_ERROR',
  FailedToGetHardwareId = 'FAILED_TO_GET_HARDWARE_ID',
  GetCurrentSiteIdError = 'GET_CURRENT_SITE_ID_ERROR',
  HardwareIdMismatch = 'HARDWARE_ID_MISMATCH',
  IntegrationTimeoutReached = 'INTEGRATION_TIMEOUT_REACHED',
  InvalidSiteNameOrPassword = 'INVALID_SITE_NAME_OR_PASSWORD',
  MissingAuthHeader = 'MISSING_AUTH_HEADER',
  NotACentralServer = 'NOT_A_CENTRAL_SERVER',
  Other = 'OTHER',
  ParsingError = 'PARSING_ERROR',
  RecordNotFound = 'RECORD_NOT_FOUND',
  RequestSiteAuthError = 'REQUEST_SITE_AUTH_ERROR',
  SiteIdMismatch = 'SITE_ID_MISMATCH',
  SiteIdNotSet = 'SITE_ID_NOT_SET',
  SiteIsNotV7 = 'SITE_IS_NOT_V7',
  SiteLockError = 'SITE_LOCK_ERROR',
  SyncApiPaused = 'SYNC_API_PAUSED',
  SyncFileNotFound = 'SYNC_FILE_NOT_FOUND',
  SyncRecordSerializeError = 'SYNC_RECORD_SERIALIZE_ERROR',
  SyncVersionMismatch = 'SYNC_VERSION_MISMATCH',
  TokenAlreadyAllocated = 'TOKEN_ALREADY_ALLOCATED',
  TokenNotFound = 'TOKEN_NOT_FOUND',
  WaitingForCentralV7Upgrade = 'WAITING_FOR_CENTRAL_V7_UPGRADE',
}

export type SyncFileReferenceConnector = {
  __typename: 'SyncFileReferenceConnector';
  nodes: Array<SyncFileReferenceNode>;
  totalCount: Scalars['Int']['output'];
};

export type SyncFileReferenceNode = {
  __typename: 'SyncFileReferenceNode';
  createdDatetime: Scalars['DateTime']['output'];
  error?: Maybe<Scalars['String']['output']>;
  fileName: Scalars['String']['output'];
  id: Scalars['String']['output'];
  mimeType?: Maybe<Scalars['String']['output']>;
  recordId: Scalars['String']['output'];
  status: SyncFileReferenceNodeStatus;
  tableName: Scalars['String']['output'];
  totalBytes: Scalars['Int']['output'];
  user?: Maybe<UserNode>;
  userId?: Maybe<Scalars['String']['output']>;
};

export enum SyncFileReferenceNodeStatus {
  Done = 'DONE',
  Error = 'ERROR',
  InProgress = 'IN_PROGRESS',
  New = 'NEW',
  PermanentFailure = 'PERMANENT_FAILURE',
}

export type SyncInfoUpdatedNode = {
  __typename: 'SyncInfoUpdatedNode';
  /**
   * Central maintenance mode (#840): only server admins are signed in, and a manual sync is
   * forced past the sync pause.
   */
  isMaintenanceMode: Scalars['Boolean']['output'];
  /**
   * Central's sync API pause: while true central refuses remote sites' sync. Always false on
   * a remote.
   */
  isSyncApiPaused: Scalars['Boolean']['output'];
  /** Admin pause (Admin > Sync settings): while true no scheduled or manual sync runs. */
  isSyncPaused: Scalars['Boolean']['output'];
  numberOfRecordsInPushQueue: Scalars['Int']['output'];
  syncStatus?: Maybe<FullSyncStatusNode>;
};

export type SyncMessageConnector = {
  __typename: 'SyncMessageConnector';
  nodes: Array<SyncMessageNode>;
  totalCount: Scalars['Int']['output'];
};

export type SyncMessageFilterInput = {
  createdDatetime?: InputMaybe<DatetimeFilterInput>;
  fromStoreId?: InputMaybe<EqualFilterStringInput>;
  id?: InputMaybe<EqualFilterStringInput>;
  status?: InputMaybe<EqualFilterSyncMessageStatusInput>;
  toStoreId?: InputMaybe<EqualFilterStringInput>;
};

export type SyncMessageListResponse = SyncMessageConnector;

export type SyncMessageNode = {
  __typename: 'SyncMessageNode';
  body: Scalars['String']['output'];
  createdDatetime: Scalars['DateTime']['output'];
  errorMessage?: Maybe<Scalars['String']['output']>;
  files?: Maybe<SyncFileReferenceConnector>;
  fromStore?: Maybe<StoreNode>;
  id: Scalars['String']['output'];
  status: SyncMessageNodeStatus;
  toStore?: Maybe<StoreNode>;
  type: SyncMessageNodeType;
};

export enum SyncMessageNodeStatus {
  Error = 'error',
  InProgress = 'inProgress',
  New = 'new',
  Processed = 'processed',
}

export enum SyncMessageNodeType {
  Other = 'other',
  RequestFieldChange = 'requestFieldChange',
  SupportUpload = 'supportUpload',
}

export type SyncMessageQueries = {
  __typename: 'SyncMessageQueries';
  syncMessage: SyncMessageResponse;
  syncMessages: SyncMessageListResponse;
};

export type SyncMessageQueriesSyncMessageArgs = {
  id: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
};

export type SyncMessageQueriesSyncMessagesArgs = {
  filter?: InputMaybe<SyncMessageFilterInput>;
  page?: InputMaybe<PaginationInput>;
  sort?: InputMaybe<Array<SyncMessageSortInput>>;
  storeId: Scalars['String']['input'];
};

export type SyncMessageResponse = RecordNotFound | SyncMessageNode;

export enum SyncMessageRowTypeInput {
  SupportUpload = 'SUPPORT_UPLOAD',
}

export enum SyncMessageSortFieldInput {
  CreatedDatetime = 'createdDatetime',
  Id = 'id',
  Status = 'status',
}

export type SyncMessageSortInput = {
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  key: SyncMessageSortFieldInput;
};

export type SyncPausedNode = {
  __typename: 'SyncPausedNode';
  isPaused: Scalars['Boolean']['output'];
};

export type SyncRequestDescriptionNode =
  | AllStoreDataDescription
  | TableNameDescription;

export type SyncSettingsInput = {
  /**
   * Optional override for the sync batch size. When set, the value is
   * applied uniformly to remote_pull, remote_push and central_pull,
   * letting low-bandwidth sites pick a smaller batch.
   */
  batchSize?: InputMaybe<Scalars['Int']['input']>;
  /** Sync interval */
  intervalSeconds: Scalars['Int']['input'];
  /** Plain text password */
  password: Scalars['String']['input'];
  url: Scalars['String']['input'];
  username: Scalars['String']['input'];
};

export type SyncSettingsNode = {
  __typename: 'SyncSettingsNode';
  /**
   * Configured sync batch size. Returns Some only when all three underlying
   * values are equal and differ from the defaults, so the UI can pre-fill
   * its single input. Non-uniform legacy values are reported as None.
   */
  batchSize?: Maybe<Scalars['Int']['output']>;
  centralServerSiteId: Scalars['Int']['output'];
  /** How frequently central data is synced */
  intervalSeconds: Scalars['Int']['output'];
  /**
   * Admin pause (Admin > Sync settings). While true no scheduled or manual sync runs on an
   * initialised site; set with `setSyncPaused`.
   */
  isPaused: Scalars['Boolean']['output'];
  syncSiteId?: Maybe<Scalars['Int']['output']>;
  /** Central server url */
  url: Scalars['String']['output'];
  /** Central server username */
  username: Scalars['String']['output'];
};

export type SyncStatusNode = {
  __typename: 'SyncStatusNode';
  finished?: Maybe<Scalars['DateTime']['output']>;
  started: Scalars['DateTime']['output'];
};

export type SyncStatusV7Node = {
  __typename: 'SyncStatusV7Node';
  finished?: Maybe<Scalars['DateTime']['output']>;
  started: Scalars['DateTime']['output'];
};

export type SyncStatusWithProgressNode = {
  __typename: 'SyncStatusWithProgressNode';
  done?: Maybe<Scalars['Int']['output']>;
  finished?: Maybe<Scalars['DateTime']['output']>;
  started: Scalars['DateTime']['output'];
  total?: Maybe<Scalars['Int']['output']>;
};

export type SyncStatusWithProgressV7Node = {
  __typename: 'SyncStatusWithProgressV7Node';
  done?: Maybe<Scalars['Int']['output']>;
  finished?: Maybe<Scalars['DateTime']['output']>;
  started: Scalars['DateTime']['output'];
  total?: Maybe<Scalars['Int']['output']>;
};

export enum SyncVersionNode {
  V5V6 = 'V5V6',
  V7 = 'V7',
}

export type TableNameDescription = {
  __typename: 'TableNameDescription';
  tableName: Scalars['String']['output'];
};

export type TaxInput = {
  /** Set or unset the tax value (in percentage) */
  percentage?: InputMaybe<Scalars['Float']['input']>;
};

export type TemperatureBreachConnector = {
  __typename: 'TemperatureBreachConnector';
  nodes: Array<TemperatureBreachNode>;
  totalCount: Scalars['Int']['output'];
};

export type TemperatureBreachFilterInput = {
  endDatetime?: InputMaybe<DatetimeFilterInput>;
  id?: InputMaybe<EqualFilterStringInput>;
  location?: InputMaybe<LocationFilterInput>;
  sensor?: InputMaybe<SensorFilterInput>;
  startDatetime?: InputMaybe<DatetimeFilterInput>;
  type?: InputMaybe<EqualFilterTemperatureBreachRowTypeInput>;
  unacknowledged?: InputMaybe<Scalars['Boolean']['input']>;
};

export type TemperatureBreachNode = {
  __typename: 'TemperatureBreachNode';
  comment?: Maybe<Scalars['String']['output']>;
  durationMilliseconds: Scalars['Int']['output'];
  endDatetime?: Maybe<Scalars['DateTime']['output']>;
  id: Scalars['String']['output'];
  location?: Maybe<LocationNode>;
  maxOrMinTemperature?: Maybe<Scalars['Float']['output']>;
  sensor?: Maybe<SensorNode>;
  sensorId: Scalars['String']['output'];
  startDatetime: Scalars['DateTime']['output'];
  type: TemperatureBreachNodeType;
  unacknowledged: Scalars['Boolean']['output'];
};

export enum TemperatureBreachNodeType {
  ColdConsecutive = 'COLD_CONSECUTIVE',
  ColdCumulative = 'COLD_CUMULATIVE',
  Excursion = 'EXCURSION',
  HotConsecutive = 'HOT_CONSECUTIVE',
  HotCumulative = 'HOT_CUMULATIVE',
}

export enum TemperatureBreachSortFieldInput {
  EndDatetime = 'endDatetime',
  StartDatetime = 'startDatetime',
}

export type TemperatureBreachSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: TemperatureBreachSortFieldInput;
};

export type TemperatureBreachesResponse = TemperatureBreachConnector;

export type TemperatureExcursionConnector = {
  __typename: 'TemperatureExcursionConnector';
  nodes: Array<TemperatureExcursionNode>;
  totalCount: Scalars['Int']['output'];
};

export type TemperatureExcursionNode = {
  __typename: 'TemperatureExcursionNode';
  id: Scalars['String']['output'];
  location?: Maybe<LocationNode>;
  maxOrMinTemperature: Scalars['Float']['output'];
  sensor?: Maybe<SensorNode>;
  sensorId: Scalars['String']['output'];
  startDatetime: Scalars['DateTime']['output'];
};

export type TemperatureLogConnector = {
  __typename: 'TemperatureLogConnector';
  nodes: Array<TemperatureLogNode>;
  totalCount: Scalars['Int']['output'];
};

export type TemperatureLogFilterInput = {
  datetime?: InputMaybe<DatetimeFilterInput>;
  id?: InputMaybe<EqualFilterStringInput>;
  location?: InputMaybe<LocationFilterInput>;
  sensor?: InputMaybe<SensorFilterInput>;
  temperatureBreach?: InputMaybe<TemperatureBreachFilterInput>;
};

export type TemperatureLogNode = {
  __typename: 'TemperatureLogNode';
  datetime: Scalars['DateTime']['output'];
  id: Scalars['String']['output'];
  location?: Maybe<LocationNode>;
  sensor?: Maybe<SensorNode>;
  sensorId: Scalars['String']['output'];
  temperature: Scalars['Float']['output'];
  temperatureBreach?: Maybe<TemperatureBreachNode>;
};

export enum TemperatureLogSortFieldInput {
  Datetime = 'datetime',
  Temperature = 'temperature',
}

export type TemperatureLogSortInput = {
  /**
   * Sort query result is sorted descending or ascending (if not provided the default is
   * ascending)
   */
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: TemperatureLogSortFieldInput;
};

export type TemperatureLogsResponse = TemperatureLogConnector;

export type TemperatureNotificationConnector = {
  __typename: 'TemperatureNotificationConnector';
  breaches: TemperatureBreachConnector;
  excursions: TemperatureExcursionConnector;
};

export type TemperatureNotificationsResponse = TemperatureNotificationConnector;

export type TenderAdvertisedThroughHsh = MarkTenderAsSentErrorInterface & {
  __typename: 'TenderAdvertisedThroughHsh';
  description: Scalars['String']['output'];
};

export enum TenderAdvertisingRoute {
  Hsh = 'HSH',
  Other = 'OTHER',
}

export type TenderAlreadyFinalised = FinaliseTenderErrorInterface & {
  __typename: 'TenderAlreadyFinalised';
  description: Scalars['String']['output'];
};

export type TenderAlreadyUploadedToHsh = UploadTenderToHshErrorInterface & {
  __typename: 'TenderAlreadyUploadedToHsh';
  description: Scalars['String']['output'];
};

export enum TenderAttention {
  /** From 6 months before the supply term ends up to and including the day it ends */
  ApproachingExpiry = 'APPROACHING_EXPIRY',
  /** From the day after the supply term ends */
  DueForFinalising = 'DUE_FOR_FINALISING',
}

/** Why the user can't confirm the tender */
export enum TenderCannotConfirmReason {
  /** The user doesn't have the "confirm tenders" ability in the store */
  NoConfirmAbility = 'NO_CONFIRM_ABILITY',
  /** The user created the tender, and the store's "confirm own tender" preference is off */
  OwnTender = 'OWN_TENDER',
}

/**
 * Something the tender is missing before it can be confirmed: the plan's, in the order its
 * fields are shown, then the Items tab's, then the Source tab's
 */
export enum TenderConfirmGap {
  AdvertisementDate = 'ADVERTISEMENT_DATE',
  ContractEndDate = 'CONTRACT_END_DATE',
  ContractPeriodLength = 'CONTRACT_PERIOD_LENGTH',
  Description = 'DESCRIPTION',
  IncompleteLines = 'INCOMPLETE_LINES',
  Incoterm = 'INCOTERM',
  Method = 'METHOD',
  NoAdvertisingRoute = 'NO_ADVERTISING_ROUTE',
  NoInvitedSupplier = 'NO_INVITED_SUPPLIER',
  NoLines = 'NO_LINES',
  ResponseDeadline = 'RESPONSE_DEADLINE',
  ResponseDeadlineBeforeAdvertisement = 'RESPONSE_DEADLINE_BEFORE_ADVERTISEMENT',
  Term = 'TERM',
}

export type TenderConfirmPermissionNode = {
  __typename: 'TenderConfirmPermissionNode';
  canConfirm: Scalars['Boolean']['output'];
  /** Why not, when the user can't confirm */
  reason?: Maybe<TenderCannotConfirmReason>;
};

export type TenderConfirmPermissionResponse =
  | NodeError
  | TenderConfirmPermissionNode;

export type TenderConnector = {
  __typename: 'TenderConnector';
  nodes: Array<TenderNode>;
  totalCount: Scalars['Int']['output'];
};

/** A plan detail, named by an error when a change to it is rejected */
export enum TenderDetailField {
  ContractEndDate = 'CONTRACT_END_DATE',
  ContractPeriod = 'CONTRACT_PERIOD',
  CustomFields = 'CUSTOM_FIELDS',
  Description = 'DESCRIPTION',
  Incoterm = 'INCOTERM',
  Method = 'METHOD',
  Notes = 'NOTES',
  PlannedAdvertisementDatetime = 'PLANNED_ADVERTISEMENT_DATETIME',
  Reference = 'REFERENCE',
  ResponseDeadlineDatetime = 'RESPONSE_DEADLINE_DATETIME',
  SourcingType = 'SOURCING_TYPE',
  Term = 'TERM',
  Workflow = 'WORKFLOW',
}

export type TenderDocumentConnector = {
  __typename: 'TenderDocumentConnector';
  nodes: Array<TenderDocumentNode>;
  totalCount: Scalars['Int']['output'];
};

export type TenderDocumentFileMissing = UploadTenderToHshErrorInterface & {
  __typename: 'TenderDocumentFileMissing';
  description: Scalars['String']['output'];
  fileName: Scalars['String']['output'];
};

export type TenderDocumentNode = {
  __typename: 'TenderDocumentNode';
  id: Scalars['String']['output'];
  /**
   * Downloaded from Health Supply Hub: its first version, the file HSH sent, can't be
   * removed
   */
  isFromHsh: Scalars['Boolean']['output'];
  purpose: TenderDocumentPurpose;
  /** The contract record the document belongs to, if it belongs to one */
  tenderContractId?: Maybe<Scalars['String']['output']>;
  tenderId: Scalars['String']['output'];
  /** The quote the document belongs to, if it belongs to one */
  tenderQuoteId?: Maybe<Scalars['String']['output']>;
  /** The invited supplier the document belongs to, if it belongs to one */
  tenderSupplierId?: Maybe<Scalars['String']['output']>;
  /**
   * The versions that haven't been removed, oldest first: a version's number is its place
   * in this list, counting from 1. Each is downloaded from
   * `/sync_files/tender_document/{document id}/{version id}`
   */
  versions: Array<TenderDocumentVersionNode>;
};

/**
 * What a document is for. INTERNAL, FOR_SUPPLIERS and APPROVAL belong to the tender itself,
 * FROM_SUPPLIER and RETURNED_QUOTE_TEMPLATE to an invited supplier, ITEM_SPECIFIC to a quote,
 * and NEGOTIATION, SIGNED_AGREEMENT and CONTRACT_REVIEW to a contract record
 */
export enum TenderDocumentPurpose {
  Approval = 'APPROVAL',
  ContractReview = 'CONTRACT_REVIEW',
  ForSuppliers = 'FOR_SUPPLIERS',
  FromSupplier = 'FROM_SUPPLIER',
  Internal = 'INTERNAL',
  ItemSpecific = 'ITEM_SPECIFIC',
  Negotiation = 'NEGOTIATION',
  ReturnedQuoteTemplate = 'RETURNED_QUOTE_TEMPLATE',
  SignedAgreement = 'SIGNED_AGREEMENT',
}

export type TenderDocumentVersionNode = {
  __typename: 'TenderDocumentVersionNode';
  /** When the file was uploaded, or downloaded from Health Supply Hub */
  createdDatetime: Scalars['DateTime']['output'];
  fileName: Scalars['String']['output'];
  id: Scalars['String']['output'];
  mimeType?: Maybe<Scalars['String']['output']>;
  totalBytes: Scalars['Int']['output'];
  /** The user who uploaded the file, or downloaded it from Health Supply Hub */
  user?: Maybe<UserNode>;
};

export enum TenderEstimatedCostBasis {
  AveragePrice = 'AVERAGE_PRICE',
  /** The estimated price per unit entered on each line */
  EstimatedPrice = 'ESTIMATED_PRICE',
  LastPurchase = 'LAST_PURCHASE',
}

export type TenderEstimatedCostsInput = {
  basis: TenderEstimatedCostBasis;
  /** The period of an average price, in months up to now; 12 when not given */
  months?: InputMaybe<Scalars['Int']['input']>;
  tenderId: Scalars['String']['input'];
};

export type TenderEstimatedCostsNode = {
  __typename: 'TenderEstimatedCostsNode';
  /** Whether any line holds an estimated price, so the estimated price basis can be offered */
  hasEstimatedPrices: Scalars['Boolean']['output'];
  /** One per tender line, in line order */
  lines: Array<TenderLineEstimatedCostNode>;
  /** The number of lines with no price on the basis */
  linesWithoutPrice: Scalars['Int']['output'];
  /** The period the average price covers */
  months: Scalars['Int']['output'];
  /** The sum of the lines' predicted costs */
  totalCost: Scalars['Float']['output'];
};

export type TenderEstimatedCostsResponse = NodeError | TenderEstimatedCostsNode;

export type TenderEvaluationLineDetailNode = {
  __typename: 'TenderEvaluationLineDetailNode';
  /** The line, its quotes in the order asked for */
  line: TenderEvaluationLineNode;
  linesWithQuotes: Scalars['Int']['output'];
  /** The line with quotes after it, passing over lines with none */
  nextLineId?: Maybe<Scalars['String']['output']>;
  /**
   * The line's place among the tender's lines with quotes, from 1; empty for a line with
   * no quotes
   */
  position?: Maybe<Scalars['Int']['output']>;
  /** The line with quotes before it, passing over lines with none */
  previousLineId?: Maybe<Scalars['String']['output']>;
};

export type TenderEvaluationLineFilterInput = {
  /** The lines whose item code or name contains it */
  itemCodeOrName?: InputMaybe<Scalars['String']['input']>;
  /** All lines when not given */
  view?: InputMaybe<TenderEvaluationLineView>;
};

export type TenderEvaluationLineNode = {
  __typename: 'TenderEvaluationLineNode';
  acceptableCount: Scalars['Int']['output'];
  disqualifiedCount: Scalars['Int']['output'];
  /** Quotes acceptable or disqualified */
  evaluatedCount: Scalars['Int']['output'];
  evaluationNote?: Maybe<Scalars['String']['output']>;
  id: Scalars['String']['output'];
  internalComment?: Maybe<Scalars['String']['output']>;
  /** Every one of its quotes is acceptable or disqualified; false for a line with no quotes */
  isEvaluated: Scalars['Boolean']['output'];
  isRankedByHand: Scalars['Boolean']['output'];
  item: ItemNode;
  /** The item's name as copied onto the line when the tender was confirmed */
  itemName?: Maybe<Scalars['String']['output']>;
  lineNumber: Scalars['Int']['output'];
  /** The requested number of packs */
  numberOfPacks?: Maybe<Scalars['Int']['output']>;
  /** The requested pack size */
  packSize?: Maybe<Scalars['Float']['output']>;
  /** The preferred quote has a quote beside it, not disqualified, with a lower unit cost */
  preferredIsNotCheapest: Scalars['Boolean']['output'];
  preferredQuote?: Maybe<TenderEvaluationQuoteNode>;
  preferredQuoteState: TenderPreferredQuoteState;
  productSpecifications?: Maybe<Scalars['String']['output']>;
  quoteCount: Scalars['Int']['output'];
  /** The line's quotes: in the supplier-name order, or the order a line read asks for */
  quotes: Array<TenderEvaluationQuoteNode>;
  /**
   * The shelf life the supply conditions ask for, in whole months; empty when they name none
   * that can be read
   */
  requiredShelfLifeMonths?: Maybe<Scalars['Int']['output']>;
  /** How many suppliers quoted */
  supplierCount: Scalars['Int']['output'];
  supplyConditions?: Maybe<Scalars['String']['output']>;
  /** The requested total quantity, in units */
  totalQuantity?: Maybe<Scalars['Float']['output']>;
  unitName?: Maybe<Scalars['String']['output']>;
};

export type TenderEvaluationLineResponse =
  | NodeError
  | TenderEvaluationLineDetailNode;

/** Which of the tender's lines the list shows */
export enum TenderEvaluationLineView {
  AllLines = 'ALL_LINES',
  /**
   * The lines with a preferred quote and another quote, not disqualified, with a lower unit
   * cost
   */
  CheapestQuoteNotPreferred = 'CHEAPEST_QUOTE_NOT_PREFERRED',
  LinesWithNoQuotes = 'LINES_WITH_NO_QUOTES',
  /**
   * The lines with quotes the evaluators aren't done with: no preferred quote, and not every
   * quote disqualified
   */
  NotReviewed = 'NOT_REVIEWED',
  /** The lines with quotes and no preferred quote */
  NoPreferredQuoteYet = 'NO_PREFERRED_QUOTE_YET',
  /** The lines with at least one quote not evaluated */
  QuotesStillToEvaluate = 'QUOTES_STILL_TO_EVALUATE',
}

export type TenderEvaluationLinesNode = {
  __typename: 'TenderEvaluationLinesNode';
  /** In line-number order */
  lines: Array<TenderEvaluationLineNode>;
  /** Over every line of the tender, whatever the view and search */
  summary: TenderEvaluationSummaryNode;
};

export type TenderEvaluationLinesResponse =
  | NodeError
  | TenderEvaluationLinesNode;

export type TenderEvaluationNotStarted = EvaluateTenderQuoteErrorInterface &
  UpdateTenderLineEvaluationErrorInterface & {
    __typename: 'TenderEvaluationNotStarted';
    description: Scalars['String']['output'];
  };

export type TenderEvaluationQuoteNode = {
  __typename: 'TenderEvaluationQuoteNode';
  /** Unit cost × (1 + price adjustment ÷ 100) */
  adjustedUnitCost?: Maybe<Scalars['Float']['output']>;
  currencyCode: Scalars['String']['output'];
  currencyId: Scalars['String']['output'];
  /** SEA, AIR or ROAD, or any other method as the supplier gave it */
  deliveryMethod: Scalars['String']['output'];
  /** How long the goods take to arrive, as the supplier gave it */
  deliveryTime: Scalars['String']['output'];
  /** The quote's own documents: its photos and attachments for this line */
  documentsCount: Scalars['Int']['output'];
  evaluationOutcome: TenderQuoteEvaluationOutcome;
  evaluatorComment?: Maybe<Scalars['String']['output']>;
  id: Scalars['String']['output'];
  /**
   * One of its line's lowest quotes: the lowest unit cost among the quotes not disqualified,
   * on a line with at least two of them. The price adjustment isn't compared
   */
  isLowest: Scalars['Boolean']['output'];
  isPreferred: Scalars['Boolean']['output'];
  /** As the supplier wrote it */
  manufacturer: Scalars['String']['output'];
  /**
   * The manufacturer name the quote's manufacturer links to: the one of that name, ignoring
   * capitals and extra spaces, when there is exactly one
   */
  manufacturerId?: Maybe<Scalars['String']['output']>;
  /**
   * What to show for the manufacturer: the linked manufacturer's name, or as the supplier
   * wrote it when there is no link
   */
  manufacturerName: Scalars['String']['output'];
  offeredNumberOfPacks: Scalars['Float']['output'];
  offeredPackSize: Scalars['Float']['output'];
  /** Offered pack size × offered number of packs, in units of the item */
  offeredQuantity: Scalars['Float']['output'];
  /** A percentage added to, or taken off, the price for comparing */
  priceAdjustmentPercent: Scalars['Float']['output'];
  /** In the quote's currency */
  pricePerPack: Scalars['Float']['output'];
  pricePerPackInStoreCurrency?: Maybe<Scalars['Float']['output']>;
  /** Among the line's acceptable quotes, from 1 */
  rank?: Maybe<Scalars['Int']['output']>;
  /** The rate the quote converts to the store's currency at: 1 in the store's own currency */
  rate?: Maybe<Scalars['Float']['output']>;
  shelfLife: Scalars['String']['output'];
  /**
   * The shelf life in whole months: to the expiry date from today when one is given
   * (negative once it has passed), otherwise the period given. Empty when it can't be read
   */
  shelfLifeMonths?: Maybe<Scalars['Int']['output']>;
  supplierComment?: Maybe<Scalars['String']['output']>;
  /** The supplier's documents, for the whole quote */
  supplierDocumentsCount: Scalars['Int']['output'];
  supplierName: Scalars['String']['output'];
  supplierNameId: Scalars['String']['output'];
  supplierReference?: Maybe<Scalars['String']['output']>;
  tenderLineId: Scalars['String']['output'];
  tenderSupplierId: Scalars['String']['output'];
  /** Price per pack × offered number of packs */
  totalInQuoteCurrency: Scalars['Float']['output'];
  totalInStoreCurrency?: Maybe<Scalars['Float']['output']>;
  /** Price per pack in the store's currency ÷ offered pack size */
  unitCost?: Maybe<Scalars['Float']['output']>;
};

/**
 * The columns of a line's quotes table, each sorting by the first fact its cell shows. Quotes
 * alike in a column follow in the supplier-name order, and a quote with no value in it is last
 */
export enum TenderEvaluationQuoteSortFieldInput {
  AdjustedUnitCost = 'adjustedUnitCost',
  /** Preferred, acceptable, not evaluated, then disqualified */
  Decision = 'decision',
  /** Fastest first: air, road, then sea, then any other method by its text */
  DeliveryMethod = 'deliveryMethod',
  EvaluatorComment = 'evaluatorComment',
  /** Offered pack size */
  PackSize = 'packSize',
  PriceAdjustment = 'priceAdjustment',
  /** Manufacturer, as the supplier wrote it */
  Product = 'product',
  /** Offered quantity */
  Quantity = 'quantity',
  Rank = 'rank',
  /** Shelf life in months, read from the shelf life or expiry */
  ShelfLife = 'shelfLife',
  SupplierComment = 'supplierComment',
  /** By supplier name, then a supplier's own quotes by manufacturer */
  SupplierName = 'supplierName',
  SupplierReference = 'supplierReference',
  /** Total in the store's currency */
  Total = 'total',
  UnitCost = 'unitCost',
}

export type TenderEvaluationQuoteSortInput = {
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: TenderEvaluationQuoteSortFieldInput;
};

export type TenderEvaluationSummaryNode = {
  __typename: 'TenderEvaluationSummaryNode';
  /** The lines with quotes whose every quote is acceptable or disqualified */
  evaluatedLines: Scalars['Int']['output'];
  lineCount: Scalars['Int']['output'];
  /** The lines the CHEAPEST_QUOTE_NOT_PREFERRED view lists */
  linesCheapestNotPreferred: Scalars['Int']['output'];
  /** The lines the NO_PREFERRED_QUOTE_YET view lists */
  linesNoPreferredQuoteYet: Scalars['Int']['output'];
  /** The lines the NOT_REVIEWED view lists */
  linesNotReviewed: Scalars['Int']['output'];
  /** The lines the QUOTES_STILL_TO_EVALUATE view lists */
  linesQuotesStillToEvaluate: Scalars['Int']['output'];
  /**
   * The lines with at least one acceptable quote: a direct-contracting tender's summary
   * counts these in place of the lines with a preferred quote
   */
  linesWithAcceptableQuote: Scalars['Int']['output'];
  linesWithNoQuotes: Scalars['Int']['output'];
  linesWithPreferredQuote: Scalars['Int']['output'];
  linesWithQuotes: Scalars['Int']['output'];
};

export type TenderExchangeRateInput = {
  currencyId: Scalars['String']['input'];
  /** More than 0 */
  rate: Scalars['Float']['input'];
  /** Not later than today */
  rateDate: Scalars['NaiveDate']['input'];
};

export type TenderExchangeRateNode = {
  __typename: 'TenderExchangeRateNode';
  /** The currency, with open mSupply's own current rate and date for it */
  currency: CurrencyNode;
  currencyId: Scalars['String']['output'];
  id: Scalars['String']['output'];
  /** How many of the tender's quotes are in this currency */
  quoteCount: Scalars['Int']['output'];
  /** How much one unit of the currency is worth in the store's currency */
  rate: Scalars['Float']['output'];
  /** The date the rate was set */
  rateDate: Scalars['NaiveDate']['output'];
};

export type TenderExchangeRatesNode = {
  __typename: 'TenderExchangeRatesNode';
  /**
   * When the tender's exchange rates were last confirmed; empty until they are, and again
   * when a quote adds a rate no one has checked
   */
  exchangeRatesConfirmedDatetime?: Maybe<Scalars['DateTime']['output']>;
  /** In currency code order. The home currency has none: a quote in it converts at 1 */
  nodes: Array<TenderExchangeRateNode>;
  tenderId: Scalars['String']['output'];
};

export type TenderExchangeRatesResponse = NodeError | TenderExchangeRatesNode;

export type TenderFieldReadOnly = UpdateTenderErrorInterface & {
  __typename: 'TenderFieldReadOnly';
  description: Scalars['String']['output'];
  field: TenderDetailField;
};

export type TenderFilterInput = {
  /** When the tender reached Advertised; a tender not yet advertised never matches */
  advertisedDatetime?: InputMaybe<DatetimeFilterInput>;
  /** Today is counted in the query's time zone */
  attention?: InputMaybe<TenderAttention>;
  createdDatetime?: InputMaybe<DatetimeFilterInput>;
  /** Matches the description or our reference */
  descriptionOrReference?: InputMaybe<StringFilterInput>;
  id?: InputMaybe<EqualFilterStringInput>;
  status?: InputMaybe<EqualFilterTenderStatusInput>;
};

export enum TenderFinaliseReason {
  DidNotProgress = 'DID_NOT_PROGRESS',
  NoAcceptableQuotesReceived = 'NO_ACCEPTABLE_QUOTES_RECEIVED',
  NoFurtherOrdersToBeMade = 'NO_FURTHER_ORDERS_TO_BE_MADE',
  NoQuotesReceived = 'NO_QUOTES_RECEIVED',
  /** Explained in the finalise comment */
  Other = 'OTHER',
  SupplyTermEnded = 'SUPPLY_TERM_ENDED',
  Withdrawn = 'WITHDRAWN',
}

export type TenderHasBeenConfirmed = DeleteTenderErrorInterface & {
  __typename: 'TenderHasBeenConfirmed';
  description: Scalars['String']['output'];
};

export type TenderHasConfirmGaps = ConfirmTenderErrorInterface & {
  __typename: 'TenderHasConfirmGaps';
  description: Scalars['String']['output'];
  /** Each page with a gap, in page order */
  pages: Array<TenderPageConfirmGaps>;
};

export type TenderHasNoExchangeRates =
  UpdateTenderExchangeRatesErrorInterface & {
    __typename: 'TenderHasNoExchangeRates';
    description: Scalars['String']['output'];
  };

export type TenderHasNoInvitedSupplier = MarkTenderAsSentErrorInterface & {
  __typename: 'TenderHasNoInvitedSupplier';
  description: Scalars['String']['output'];
};

export type TenderHasNotReachedResponsesReceived =
  UpdateTenderExchangeRatesErrorInterface & {
    __typename: 'TenderHasNotReachedResponsesReceived';
    description: Scalars['String']['output'];
  };

/** What a check found. The dates are HSH's, blank when HSH wasn't read. */
export type TenderHshCheckNode = {
  __typename: 'TenderHshCheckNode';
  /** When HSH closes, or closed, quotes */
  closingDatetime?: Maybe<Scalars['DateTime']['output']>;
  /** Why HSH couldn't be read, in HSH's words, when it couldn't */
  failureDescription?: Maybe<Scalars['String']['output']>;
  publishedDatetime?: Maybe<Scalars['DateTime']['output']>;
  /** False for a Governance tender until a governance user releases its quotes on HSH */
  quotesDownloadable: Scalars['Boolean']['output'];
  state: TenderHshState;
  /** The tender after the check, which moves it to Advertised once HSH has published it */
  tender: TenderNode;
  /** The suppliers on HSH linked to no supplier in mSupply */
  unlinkedSuppliers: Array<HshOrganisationNode>;
};

/** What a download loaded, and what it couldn't */
export type TenderHshDownloadNode = {
  __typename: 'TenderHshDownloadNode';
  /** The suppliers this download added to the tender, by name */
  addedSuppliers: Array<Scalars['String']['output']>;
  /** How many of the suppliers' attachments this download added to their documents */
  documentCount: Scalars['Int']['output'];
  notLoaded: Array<HshNotLoadedNode>;
  /** How many quotes this download loaded */
  quoteCount: Scalars['Int']['output'];
  /** How many suppliers submitted a quote on HSH */
  submittedSupplierCount: Scalars['Int']['output'];
  /** How many suppliers had quotes loaded by this download */
  supplierCount: Scalars['Int']['output'];
  /**
   * The tender after the download: the first that loads a quote moves it to Responses
   * Received
   */
  tender: TenderNode;
};

/** Where the tender has got to on Health Supply Hub, or why that isn't known */
export enum TenderHshState {
  Cancelled = 'CANCELLED',
  Closed = 'CLOSED',
  Draft = 'DRAFT',
  /** The central server isn't connected to HSH now, so HSH wasn't asked */
  NotConnected = 'NOT_CONNECTED',
  /** HSH has no tender request for the tender */
  NotFound = 'NOT_FOUND',
  Open = 'OPEN',
  /** A status HSH added after this was written */
  Unknown = 'UNKNOWN',
  /** HSH couldn't be reached, or refused the check */
  Unreachable = 'UNREACHABLE',
  Withdrawn = 'WITHDRAWN',
}

export type TenderInvalidCustomFieldValue = UpdateTenderErrorInterface & {
  __typename: 'TenderInvalidCustomFieldValue';
  description: Scalars['String']['output'];
  /** The value type the field takes */
  expectedType: Scalars['String']['output'];
  key: Scalars['String']['output'];
};

export type TenderInvitableSupplierConnector = {
  __typename: 'TenderInvitableSupplierConnector';
  nodes: Array<NameNode>;
  totalCount: Scalars['Int']['output'];
};

/** Narrows the suppliers that can be invited, as the supplier list narrows suppliers */
export type TenderInvitableSupplierFilterInput = {
  /** Search across name or code */
  codeOrName?: InputMaybe<StringFilterInput>;
  /**
   * Dynamic filter condition AST, on the custom-field keys visible for the "supplier"
   * table scope, as the names query takes it, e.g.
   * `{"And": [{"CustomField": {"key": "k", "filter": {"Text": {"Like": "abc"}}}}]}`
   */
  dynamicFilter?: InputMaybe<Scalars['JSON']['input']>;
};

export type TenderInvitableSuppliersResponse =
  | NodeError
  | TenderInvitableSupplierConnector;

export type TenderIsFinalised = DeleteTenderQuoteErrorInterface &
  DeleteTenderSupplierErrorInterface &
  DownloadTenderQuotesFromHshErrorInterface &
  EvaluateTenderQuoteErrorInterface &
  InsertTenderSuppliersErrorInterface &
  RemoveTenderDocumentVersionErrorInterface &
  UpdateTenderErrorInterface &
  UpdateTenderExchangeRatesErrorInterface &
  UpdateTenderLineErrorInterface &
  UpdateTenderLineEvaluationErrorInterface &
  UpdateTenderQuoteErrorInterface &
  UpdateTenderSupplierErrorInterface & {
    __typename: 'TenderIsFinalised';
    description: Scalars['String']['output'];
  };

export type TenderItemHistoryNode = {
  __typename: 'TenderItemHistoryNode';
  /**
   * Average monthly consumption, as the item's stats give it for the store, consumption
   * estimates included. Null when it is 0 and the store used none of the item in the two
   * 12-month periods
   */
  averageMonthlyConsumption?: Maybe<Scalars['Float']['output']>;
  /** Average price per unit over purchases received in the last 12 months, or null */
  averagePricePerUnit12Months?: Maybe<Scalars['Float']['output']>;
  /**
   * Whole days out of stock in the later period, or null when the store had no stock
   * movement of the item up to its end (it never held the item). 0 when it was in stock
   * every day. Days before the store first held the item aren't counted
   */
  daysOutOfStockLast12Months?: Maybe<Scalars['Float']['output']>;
  /** Whole days out of stock in the earlier period, or null likewise */
  daysOutOfStockPrior12Months?: Maybe<Scalars['Float']['output']>;
  /** First day of the later period, so the window can label it (e.g. Nov 2025 – Oct 2026) */
  last12MonthsStart: Scalars['NaiveDate']['output'];
  /** Pack size of the item's most recent purchase, or null with none */
  lastPackSize?: Maybe<Scalars['Float']['output']>;
  /** Price per unit of the most recent purchase, in the store's currency, or null */
  lastPurchasePricePerUnit?: Maybe<Scalars['Float']['output']>;
  /** First day of the earlier period */
  prior12MonthsStart: Scalars['NaiveDate']['output'];
  /**
   * Units the store used in the 12 whole months to the end of last month: its own issues, not
   * consumption estimates. Null when the store has no record of the item in that period: no
   * use in it and no stock movement of the item up to its end. 0 when the store had held the
   * item and used none
   */
  usedLast12Months?: Maybe<Scalars['Float']['output']>;
  /** Units used in the 12 months before those, or null likewise */
  usedPrior12Months?: Maybe<Scalars['Float']['output']>;
};

export type TenderLineConnector = {
  __typename: 'TenderLineConnector';
  nodes: Array<TenderLineNode>;
  totalCount: Scalars['Int']['output'];
};

export type TenderLineEstimatedCostNode = {
  __typename: 'TenderLineEstimatedCostNode';
  item: ItemNode;
  /** The purchase the price came from, for the last purchase basis */
  lastPurchase?: Maybe<TenderLinePurchaseNode>;
  lineNumber: Scalars['Int']['output'];
  numberOfPacks?: Maybe<Scalars['Int']['output']>;
  /** The line's preferred pack size */
  packSize?: Maybe<Scalars['Float']['output']>;
  /**
   * The predicted price per pack × the number of packs or, for a line with a total and no
   * pack size, the price per unit × the total. Empty when there is no price or quantity to
   * price
   */
  predictedCost?: Maybe<Scalars['Float']['output']>;
  /** The price per unit × the pack size. Empty for a line with no pack size or no price */
  predictedPricePerPack?: Maybe<Scalars['Float']['output']>;
  /** Empty when the item has no price on the basis */
  pricePerUnit?: Maybe<Scalars['Float']['output']>;
  tenderLineId: Scalars['String']['output'];
  /** In the item's unit */
  totalQuantity?: Maybe<Scalars['Float']['output']>;
};

export type TenderLineFilterInput = {
  /** Part of the item's code or name, in any letter case */
  codeOrName?: InputMaybe<Scalars['String']['input']>;
  /** `true` for the lines whose item is on another line, `false` for the rest */
  isDuplicate?: InputMaybe<Scalars['Boolean']['input']>;
  /** `true` for the lines with no total quantity, `false` for those with one */
  isIncomplete?: InputMaybe<Scalars['Boolean']['input']>;
};

export type TenderLineInvalidQuantity = InsertTenderLineErrorInterface &
  UpdateTenderLineErrorInterface & {
    __typename: 'TenderLineInvalidQuantity';
    description: Scalars['String']['output'];
    problem: TenderLineQuantityProblem;
  };

export type TenderLineItemNotVisible = InsertTenderLineErrorInterface & {
  __typename: 'TenderLineItemNotVisible';
  description: Scalars['String']['output'];
};

export type TenderLineNegativeEstimatedPrice = InsertTenderLineErrorInterface &
  UpdateTenderLineErrorInterface & {
    __typename: 'TenderLineNegativeEstimatedPrice';
    description: Scalars['String']['output'];
  };

export type TenderLineNode = {
  __typename: 'TenderLineNode';
  /** The numbers of the tender's other lines for the same item */
  duplicateLineNumbers: Array<Scalars['Int']['output']>;
  /** Per unit, in the store's currency */
  estimatedPricePerUnit?: Maybe<Scalars['Float']['output']>;
  id: Scalars['String']['output'];
  /** For the team only, never shown to suppliers */
  internalComment?: Maybe<Scalars['String']['output']>;
  /** The item is on another line of the tender */
  isDuplicate: Scalars['Boolean']['output'];
  /** The line has no total quantity, so the tender can't be confirmed */
  isIncomplete: Scalars['Boolean']['output'];
  item: ItemNode;
  itemCode: Scalars['String']['output'];
  itemId: Scalars['String']['output'];
  /** The item's current name in Planning, and the name kept at confirmation from then on */
  itemName: Scalars['String']['output'];
  lineNumber: Scalars['Int']['output'];
  numberOfPacks?: Maybe<Scalars['Int']['output']>;
  /** The preferred pack size */
  packSize?: Maybe<Scalars['Float']['output']>;
  /**
   * The item's product specifications kept at confirmation. Empty in Planning: the item
   * record holds none yet
   */
  productSpecifications?: Maybe<Scalars['String']['output']>;
  /** Shown to suppliers */
  supplyConditions?: Maybe<Scalars['String']['output']>;
  tenderId: Scalars['String']['output'];
  /** In the item's unit */
  totalQuantity?: Maybe<Scalars['Float']['output']>;
  /** The item's current unit in Planning, and the unit kept at confirmation from then on */
  unitName?: Maybe<Scalars['String']['output']>;
};

export type TenderLineNotOnTender = MoveTenderLinesErrorInterface & {
  __typename: 'TenderLineNotOnTender';
  description: Scalars['String']['output'];
  id: Scalars['String']['output'];
};

export type TenderLineNumberOutOfRange = MoveTenderLinesErrorInterface & {
  __typename: 'TenderLineNumberOutOfRange';
  description: Scalars['String']['output'];
  /** The highest line number the lines can be moved to */
  max: Scalars['Int']['output'];
};

export type TenderLinePurchaseNode = {
  __typename: 'TenderLinePurchaseNode';
  costPricePerPack: Scalars['Float']['output'];
  packSize: Scalars['Float']['output'];
  receivedDatetime: Scalars['DateTime']['output'];
};

/**
 * A line's quantity as entered. A line is saved with no quantity, a pack size only, a pack
 * size and a whole number of packs (the total is worked out from them), or a total quantity
 * only. Any other combination is rejected.
 */
export type TenderLineQuantityInput = {
  /** A whole number greater than zero */
  numberOfPacks?: InputMaybe<Scalars['Float']['input']>;
  packSize?: InputMaybe<Scalars['Float']['input']>;
  /**
   * In the item's unit. Given with a pack size and number of packs, it must equal their
   * product
   */
  totalQuantity?: InputMaybe<Scalars['Float']['input']>;
};

/** Why a quantity can't be saved */
export enum TenderLineQuantityProblem {
  NumberOfPacksNotPositive = 'NUMBER_OF_PACKS_NOT_POSITIVE',
  NumberOfPacksNotWhole = 'NUMBER_OF_PACKS_NOT_WHOLE',
  NumberOfPacksTooLarge = 'NUMBER_OF_PACKS_TOO_LARGE',
  /** A line with no pack size has no number of packs */
  NumberOfPacksWithoutPackSize = 'NUMBER_OF_PACKS_WITHOUT_PACK_SIZE',
  PackSizeNotPositive = 'PACK_SIZE_NOT_POSITIVE',
  /** The total of a line with packs is the pack size × the number of packs */
  TotalQuantityDoesNotMatchPacks = 'TOTAL_QUANTITY_DOES_NOT_MATCH_PACKS',
  TotalQuantityNotPositive = 'TOTAL_QUANTITY_NOT_POSITIVE',
  /** A line with a pack size and a total has a number of packs too */
  TotalQuantityWithoutNumberOfPacks = 'TOTAL_QUANTITY_WITHOUT_NUMBER_OF_PACKS',
}

export type TenderLinesResponse = NodeError | TenderLineConnector;

/**
 * How a competitive tender asks for quotes. Shared by the tender API and the global
 * preference listing the methods evaluated price blind.
 */
export enum TenderMethod {
  Rfq = 'RFQ',
  Rft = 'RFT',
}

export type TenderMethodRequired = InsertTenderErrorInterface & {
  __typename: 'TenderMethodRequired';
  description: Scalars['String']['output'];
};

export type TenderNode = {
  __typename: 'TenderNode';
  /** When the tender reached Advertised */
  advertisedDatetime?: Maybe<Scalars['DateTime']['output']>;
  /**
   * How the tender reaches suppliers: blank until it is chosen, which only a competitive
   * tender on a central server connected to HSH starts without
   */
  advertisingRoute?: Maybe<TenderAdvertisingRoute>;
  /** Whether the tender needs attention today, in the time zone the query asked for */
  attention?: Maybe<TenderAttention>;
  /** What the tender is missing before it can be confirmed */
  confirmGaps: Array<TenderConfirmGap>;
  confirmedBy?: Maybe<UserNode>;
  /** Cleared when the tender is returned to Planning */
  confirmedDatetime?: Maybe<Scalars['DateTime']['output']>;
  contractEndDate?: Maybe<Scalars['NaiveDate']['output']>;
  contractPeriodDays?: Maybe<Scalars['Int']['output']>;
  contractPeriodMonths?: Maybe<Scalars['Int']['output']>;
  contractPeriodYears?: Maybe<Scalars['Int']['output']>;
  createdBy?: Maybe<UserNode>;
  createdDatetime: Scalars['DateTime']['output'];
  /** Filtered to the keys visible on the tender scope, the category among them */
  customFields?: Maybe<Scalars['JSON']['output']>;
  description?: Maybe<Scalars['String']['output']>;
  /**
   * The documents of the tender and its parts with at least one version that hasn't been
   * removed, in the order they were first uploaded: of the purpose, the invited supplier and
   * the quote, each when given. An invited supplier's and a quote's documents are left out
   * for a user who can't view suppliers' quotes, and contract records' for one who can't see
   * commercially sensitive contracts
   */
  documents: Array<TenderDocumentNode>;
  evaluationDatetime?: Maybe<Scalars['DateTime']['output']>;
  /**
   * Whether the tender has ever been confirmed, even if returned to Planning since. Such a
   * tender can't be deleted
   */
  everConfirmed: Scalars['Boolean']['output'];
  /** When the tender's exchange rates were last confirmed; empty until they are */
  exchangeRatesConfirmedDatetime?: Maybe<Scalars['DateTime']['output']>;
  /** The explanation given with the finalise reason */
  finaliseComment?: Maybe<Scalars['String']['output']>;
  finaliseReason?: Maybe<TenderFinaliseReason>;
  /** The reasons the tender can be finalised with at its status; none once finalised */
  finaliseReasons: Array<TenderFinaliseReason>;
  finalisedDatetime?: Maybe<Scalars['DateTime']['output']>;
  /**
   * What the latest download from Health Supply Hub couldn't load, or loaded without a
   * detail. Each download replaces it, so it lists what is still missing until a later
   * download loads it; empty before the first download
   */
  hshDownloadNotLoaded: Array<HshNotLoadedNode>;
  /**
   * When the tender's upload to Health Supply Hub started; blank until it has. From then on
   * part of it may be on HSH, so the tender is held as it is
   */
  hshUploadStartedDatetime?: Maybe<Scalars['DateTime']['output']>;
  hshUploadedBy?: Maybe<UserNode>;
  /** When the tender's upload to Health Supply Hub completed; blank until it has */
  hshUploadedDatetime?: Maybe<Scalars['DateTime']['output']>;
  /**
   * The tender's page on Health Supply Hub, once it is uploaded and while the server has an
   * HSH address
   */
  hshUrl?: Maybe<Scalars['String']['output']>;
  id: Scalars['String']['output'];
  incoterm?: Maybe<Incoterm>;
  /** Empty for direct contracting, and for a competitive tender until a method is chosen */
  method?: Maybe<TenderMethod>;
  negotiationAndAwardDatetime?: Maybe<Scalars['DateTime']['output']>;
  notes?: Maybe<Scalars['String']['output']>;
  /** Unique within the store, given when the tender is created */
  number: Scalars['Int']['output'];
  /** When the tender is meant to reach suppliers */
  plannedAdvertisementDatetime?: Maybe<Scalars['DateTime']['output']>;
  /** Our reference */
  reference?: Maybe<Scalars['String']['output']>;
  responseDeadlineDatetime?: Maybe<Scalars['DateTime']['output']>;
  responsesReceivedDatetime?: Maybe<Scalars['DateTime']['output']>;
  sourcingType: TenderSourcingType;
  status: TenderNodeStatus;
  /** Each status the tender has reached, in lifecycle order, with when it was reached */
  statusHistory: Array<TenderStatusHistoryNode>;
  storeId: Scalars['String']['output'];
  term?: Maybe<TenderTerm>;
  type: TenderType;
  workflow: TenderWorkflow;
};

export type TenderNodeDocumentsArgs = {
  purpose?: InputMaybe<TenderDocumentPurpose>;
  tenderQuoteId?: InputMaybe<Scalars['String']['input']>;
  tenderSupplierId?: InputMaybe<Scalars['String']['input']>;
};

export enum TenderNodeStatus {
  Advertised = 'ADVERTISED',
  Confirmed = 'CONFIRMED',
  Evaluation = 'EVALUATION',
  Finalised = 'FINALISED',
  NegotiationAndAward = 'NEGOTIATION_AND_AWARD',
  Planning = 'PLANNING',
  ResponsesReceived = 'RESPONSES_RECEIVED',
}

export type TenderNotAdvertisedThroughHsh = UploadTenderToHshErrorInterface & {
  __typename: 'TenderNotAdvertisedThroughHsh';
  description: Scalars['String']['output'];
};

export type TenderNotInPlanning = DeleteTenderErrorInterface &
  DeleteTenderLineErrorInterface &
  ImportTenderLinesErrorInterface &
  InsertTenderLineErrorInterface &
  MoveTenderLinesErrorInterface &
  UpdateTenderLineErrorInterface & {
    __typename: 'TenderNotInPlanning';
    description: Scalars['String']['output'];
  };

export type TenderNotUploadedToHsh = CheckTenderOnHshErrorInterface &
  DownloadTenderQuotesFromHshErrorInterface & {
    __typename: 'TenderNotUploadedToHsh';
    description: Scalars['String']['output'];
  };

/** The page of the tender a gap is fixed on */
export enum TenderPage {
  Items = 'ITEMS',
  Plan = 'PLAN',
  Source = 'SOURCE',
}

/** What holds up confirming, on one page */
export type TenderPageConfirmGaps = {
  __typename: 'TenderPageConfirmGaps';
  gaps: Array<TenderConfirmGap>;
  page: TenderPage;
};

/** What a line's preferred quote reads in the list of lines */
export enum TenderPreferredQuoteState {
  /** The line has quotes and none is acceptable or disqualified */
  NotEvaluated = 'NOT_EVALUATED',
  /** The line has quotes, at least one acceptable or disqualified, and none preferred */
  NoPreferredQuote = 'NO_PREFERRED_QUOTE',
  NoQuotesReceived = 'NO_QUOTES_RECEIVED',
  /** The line has a preferred quote: show its supplier */
  Preferred = 'PREFERRED',
}

export type TenderQuoteChangeReasonRequired = DeleteTenderQuoteErrorInterface &
  UpdateTenderQuoteErrorInterface & {
    __typename: 'TenderQuoteChangeReasonRequired';
    description: Scalars['String']['output'];
  };

export type TenderQuoteConnector = {
  __typename: 'TenderQuoteConnector';
  nodes: Array<TenderQuoteNode>;
  totalCount: Scalars['Int']['output'];
};

export type TenderQuoteCurrencyNotFound = UpdateTenderQuoteErrorInterface & {
  __typename: 'TenderQuoteCurrencyNotFound';
  description: Scalars['String']['output'];
};

/** A detail of a quote a change can be rejected for */
export enum TenderQuoteDetailField {
  DeliveryMethod = 'DELIVERY_METHOD',
  DeliveryTime = 'DELIVERY_TIME',
  Manufacturer = 'MANUFACTURER',
  OfferedNumberOfPacks = 'OFFERED_NUMBER_OF_PACKS',
  OfferedPackSize = 'OFFERED_PACK_SIZE',
  PricePerPack = 'PRICE_PER_PACK',
  ShelfLife = 'SHELF_LIFE',
}

export type TenderQuoteDetailNotMoreThanZero =
  UpdateTenderQuoteErrorInterface & {
    __typename: 'TenderQuoteDetailNotMoreThanZero';
    description: Scalars['String']['output'];
    field: TenderQuoteDetailField;
  };

export type TenderQuoteDetailRequired = UpdateTenderQuoteErrorInterface & {
  __typename: 'TenderQuoteDetailRequired';
  description: Scalars['String']['output'];
  field: TenderQuoteDetailField;
};

export enum TenderQuoteEvaluationOutcome {
  Acceptable = 'ACCEPTABLE',
  Disqualified = 'DISQUALIFIED',
  NotEvaluated = 'NOT_EVALUATED',
}

/** Which of the tender's quotes to read: both given is one supplier's quotes for one line */
export type TenderQuoteFilterInput = {
  tenderLineId?: InputMaybe<Scalars['String']['input']>;
  tenderSupplierId?: InputMaybe<Scalars['String']['input']>;
};

export type TenderQuoteNode = {
  __typename: 'TenderQuoteNode';
  /** The reason given for the quote's latest change */
  changeReason?: Maybe<Scalars['String']['output']>;
  currencyCode: Scalars['String']['output'];
  currencyId: Scalars['String']['output'];
  /** SEA, AIR or ROAD, or any other method as the supplier gave it */
  deliveryMethod: Scalars['String']['output'];
  /** How long the goods take to arrive, as the supplier gave it */
  deliveryTime: Scalars['String']['output'];
  /** The quote's photos and attachments with a version not removed */
  documentCount: Scalars['Int']['output'];
  evaluationOutcome: TenderQuoteEvaluationOutcome;
  id: Scalars['String']['output'];
  /**
   * Downloaded from Health Supply Hub: it can be changed, with a reason, but not deleted or
   * replaced
   */
  isFromHsh: Scalars['Boolean']['output'];
  isPreferred: Scalars['Boolean']['output'];
  itemCode: Scalars['String']['output'];
  itemId: Scalars['String']['output'];
  /**
   * The item name the line shows: the one kept at confirmation, or the item's own before
   * then
   */
  itemName: Scalars['String']['output'];
  lineNumber: Scalars['Int']['output'];
  /** As the supplier wrote it */
  manufacturer: Scalars['String']['output'];
  /**
   * The manufacturer name the quote's manufacturer links to: the one of that name, ignoring
   * capitals and extra spaces, when there is exactly one
   */
  manufacturerId?: Maybe<Scalars['String']['output']>;
  /**
   * What to show for the manufacturer: the linked manufacturer's name, or as the supplier
   * wrote it when there is no link
   */
  manufacturerName: Scalars['String']['output'];
  offeredNumberOfPacks: Scalars['Float']['output'];
  offeredPackSize: Scalars['Float']['output'];
  /** In the quote's currency, on the tender's Incoterm */
  pricePerPack: Scalars['Float']['output'];
  /** Among the line's acceptable quotes, from 1 */
  rank?: Maybe<Scalars['Int']['output']>;
  shelfLife: Scalars['String']['output'];
  supplierCode: Scalars['String']['output'];
  supplierComment?: Maybe<Scalars['String']['output']>;
  supplierName: Scalars['String']['output'];
  supplierNameId: Scalars['String']['output'];
  supplierReference?: Maybe<Scalars['String']['output']>;
  tenderLineId: Scalars['String']['output'];
  tenderSupplierId: Scalars['String']['output'];
};

export type TenderQuoteRankOutOfRange = EvaluateTenderQuoteErrorInterface & {
  __typename: 'TenderQuoteRankOutOfRange';
  /** The highest rank the line's quotes can be given */
  acceptableQuoteCount: Scalars['Int']['output'];
  description: Scalars['String']['output'];
};

export type TenderQuotesNotReceived = DeleteTenderQuoteErrorInterface &
  UpdateTenderQuoteErrorInterface & {
    __typename: 'TenderQuotesNotReceived';
    description: Scalars['String']['output'];
  };

export type TenderQuotesResponse = NodeError | TenderQuoteConnector;

export type TenderResponse = NodeError | TenderNode;

export type TenderResponseDeadlineNotPassed =
  EvaluateTenderQuoteErrorInterface &
    UpdateTenderLineEvaluationErrorInterface & {
      __typename: 'TenderResponseDeadlineNotPassed';
      description: Scalars['String']['output'];
      responseDeadlineDatetime: Scalars['DateTime']['output'];
    };

export type TenderResponseDeadlinePassed = UploadTenderToHshErrorInterface & {
  __typename: 'TenderResponseDeadlinePassed';
  description: Scalars['String']['output'];
};

export type TenderSentToSupplier =
  UpdateTenderAdvertisingRouteErrorInterface & {
    __typename: 'TenderSentToSupplier';
    description: Scalars['String']['output'];
  };

export enum TenderSortFieldInput {
  CreatedDatetime = 'createdDatetime',
  Description = 'description',
  Number = 'number',
  ResponseDeadlineDatetime = 'responseDeadlineDatetime',
  /** In the order of the status lifecycle */
  Status = 'status',
}

export type TenderSortInput = {
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  /** Sort query result by `key` */
  key: TenderSortFieldInput;
};

export enum TenderSourcingType {
  Competitive = 'COMPETITIVE',
  DirectContracting = 'DIRECT_CONTRACTING',
}

export type TenderStatusHistoryNode = {
  __typename: 'TenderStatusHistoryNode';
  datetime: Scalars['DateTime']['output'];
  status: TenderNodeStatus;
  /** The user who confirmed the tender, for Confirmed only */
  user?: Maybe<UserNode>;
};

export enum TenderSupplierAddedBy {
  Hsh = 'HSH',
  User = 'USER',
}

export type TenderSupplierAddedByHsh = DeleteTenderSupplierErrorInterface & {
  __typename: 'TenderSupplierAddedByHsh';
  description: Scalars['String']['output'];
};

export type TenderSupplierConnector = {
  __typename: 'TenderSupplierConnector';
  nodes: Array<TenderSupplierNode>;
  totalCount: Scalars['Int']['output'];
};

/** How an invited supplier responded, worked out from its quotes. Holds no prices. */
export type TenderSupplierCountsNode = {
  __typename: 'TenderSupplierCountsNode';
  /** The supplier's acceptable quotes, preferred ones included */
  acceptable: Scalars['Int']['output'];
  disqualified: Scalars['Int']['output'];
  /** The tender lines with at least one quote from the supplier */
  linesBid: Scalars['Int']['output'];
  /** The tender lines whose preferred quote is one of the supplier's */
  preferred: Scalars['Int']['output'];
  quotes: Scalars['Int']['output'];
};

export type TenderSupplierDatesFromHsh = UpdateTenderSupplierErrorInterface & {
  __typename: 'TenderSupplierDatesFromHsh';
  description: Scalars['String']['output'];
};

export type TenderSupplierDocumentsResponse =
  | NodeError
  | TenderDocumentConnector;

export type TenderSupplierHasQuotes = DeleteTenderSupplierErrorInterface & {
  __typename: 'TenderSupplierHasQuotes';
  description: Scalars['String']['output'];
};

export type TenderSupplierNode = {
  __typename: 'TenderSupplierNode';
  addedBy: TenderSupplierAddedBy;
  /**
   * Whether removing the supplier would be accepted: added by a user, with no quotes, on a
   * tender not yet finalised
   */
  canBeRemoved: Scalars['Boolean']['output'];
  counts: TenderSupplierCountsNode;
  dateResponded?: Maybe<Scalars['NaiveDate']['output']>;
  dateSent?: Maybe<Scalars['NaiveDate']['output']>;
  id: Scalars['String']['output'];
  /** For staff only */
  notes?: Maybe<Scalars['String']['output']>;
  /** The file the supplier's quotes were last loaded from */
  quotesFileName?: Maybe<Scalars['String']['output']>;
  quotesLoadedDatetime?: Maybe<Scalars['DateTime']['output']>;
  /** The supplier's record: its code, name, contact details and currency */
  supplier: NameNode;
  /** What the supplier says about their whole response */
  supplierComment?: Maybe<Scalars['String']['output']>;
  /** The supplier's own reference for their whole response */
  supplierReference?: Maybe<Scalars['String']['output']>;
  tenderId: Scalars['String']['output'];
  /** The date the supplier's quotes are valid until */
  validUntilDate?: Maybe<Scalars['NaiveDate']['output']>;
};

export type TenderSuppliersResponse = NodeError | TenderSupplierConnector;

export enum TenderTerm {
  ContractEndDate = 'CONTRACT_END_DATE',
  ContractPeriod = 'CONTRACT_PERIOD',
  NoTerm = 'NO_TERM',
  OneOff = 'ONE_OFF',
}

/** Every tender is for supplies; equipment comes in a later release */
export enum TenderType {
  Supplies = 'SUPPLIES',
}

export type TenderUnknownCustomFieldKey = UpdateTenderErrorInterface & {
  __typename: 'TenderUnknownCustomFieldKey';
  description: Scalars['String']['output'];
  key: Scalars['String']['output'];
};

export type TenderUnknownCustomFieldOption = UpdateTenderErrorInterface & {
  __typename: 'TenderUnknownCustomFieldOption';
  description: Scalars['String']['output'];
  key: Scalars['String']['output'];
  value: Scalars['String']['output'];
};

export type TenderUploadedToHsh = DeleteTenderSupplierErrorInterface &
  ReturnTenderToPlanningErrorInterface & {
    __typename: 'TenderUploadedToHsh';
    description: Scalars['String']['output'];
  };

export enum TenderWorkflow {
  Governance = 'GOVERNANCE',
  Standard = 'STANDARD',
}

export type TendersResponse = TenderConnector;

export type TestHshConnectionError = {
  __typename: 'TestHshConnectionError';
  error: TestHshConnectionErrorInterface;
};

export type TestHshConnectionErrorInterface = {
  description: Scalars['String']['output'];
};

export type TestHshConnectionResponse =
  | HshConnectionTestNode
  | TestHshConnectionError;

export type TokenExpired = RefreshTokenErrorInterface & {
  __typename: 'TokenExpired';
  description: Scalars['String']['output'];
};

export type TooManySuppliersForDirectContracting =
  InsertTenderSuppliersErrorInterface &
    UpdateTenderErrorInterface & {
      __typename: 'TooManySuppliersForDirectContracting';
      description: Scalars['String']['output'];
    };

export type TransferredRequisition = DeleteResponseRequisitionErrorInterface & {
  __typename: 'TransferredRequisition';
  description: Scalars['String']['output'];
};

export type UnallocatedLineForItemAlreadyExists =
  InsertOutboundShipmentUnallocatedLineErrorInterface & {
    __typename: 'UnallocatedLineForItemAlreadyExists';
    description: Scalars['String']['output'];
  };

export type UnallocatedLinesOnlyEditableInNewInvoice =
  InsertOutboundShipmentUnallocatedLineErrorInterface & {
    __typename: 'UnallocatedLinesOnlyEditableInNewInvoice';
    description: Scalars['String']['output'];
  };

export type UninstallPluginNode = {
  __typename: 'UninstallPluginNode';
  code: Scalars['String']['output'];
  id: Scalars['String']['output'];
  kind: InstalledPluginKindType;
};

export enum UniqueCombinationKey {
  Manufacturer = 'manufacturer',
  Model = 'model',
}

export type UniqueCombinationViolation =
  InsertAssetCatalogueItemErrorInterface & {
    __typename: 'UniqueCombinationViolation';
    description: Scalars['String']['output'];
    fields: Array<UniqueCombinationKey>;
  };

export enum UniqueValueKey {
  Code = 'code',
  Name = 'name',
  Serial = 'serial',
}

export type UniqueValueViolation = CentralCategoryErrorInterface &
  CentralItemErrorInterface &
  CentralWarningErrorInterface &
  InsertAssetCatalogueItemErrorInterface &
  InsertAssetErrorInterface &
  InsertAssetLogErrorInterface &
  InsertAssetLogReasonErrorInterface &
  InsertCentralAbbreviationErrorInterface &
  InsertCentralCurrencyErrorInterface &
  InsertCentralDiagnosisErrorInterface &
  InsertCentralLocationTypeErrorInterface &
  InsertCentralMasterListErrorInterface &
  InsertCentralNameErrorInterface &
  InsertCentralReasonOptionErrorInterface &
  InsertCentralStoreErrorInterface &
  InsertCentralUnitErrorInterface &
  InsertCentralVvmStatusErrorInterface &
  InsertDemographicIndicatorErrorInterface &
  InsertDemographicProjectionErrorInterface &
  InsertLocationErrorInterface &
  SaveCentralUserErrorInterface &
  UpdateAssetErrorInterface &
  UpdateCentralAbbreviationErrorInterface &
  UpdateCentralCurrencyErrorInterface &
  UpdateCentralDiagnosisErrorInterface &
  UpdateCentralLocationTypeErrorInterface &
  UpdateCentralMasterListErrorInterface &
  UpdateCentralNameErrorInterface &
  UpdateCentralReasonOptionErrorInterface &
  UpdateCentralStoreErrorInterface &
  UpdateCentralUnitErrorInterface &
  UpdateCentralVvmStatusErrorInterface &
  UpdateDemographicIndicatorErrorInterface &
  UpdateDemographicProjectionErrorInterface &
  UpdateLocationErrorInterface &
  UpdateSensorErrorInterface &
  UpsertCampaignErrorInterface &
  UpsertItemVariantErrorInterface &
  UpsertSiteErrorInterface & {
    __typename: 'UniqueValueViolation';
    description: Scalars['String']['output'];
    field: UniqueValueKey;
  };

export type UpdateAssetError = {
  __typename: 'UpdateAssetError';
  error: UpdateAssetErrorInterface;
};

export type UpdateAssetErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpdateAssetInput = {
  assetNumber?: InputMaybe<Scalars['String']['input']>;
  catalogueItemId?: InputMaybe<NullableStringUpdate>;
  donorNameId?: InputMaybe<NullableStringUpdate>;
  id: Scalars['String']['input'];
  installationDate?: InputMaybe<NullableDateUpdate>;
  locationIds?: InputMaybe<Array<Scalars['String']['input']>>;
  needsReplacement?: InputMaybe<Scalars['Boolean']['input']>;
  notes?: InputMaybe<Scalars['String']['input']>;
  properties?: InputMaybe<Scalars['String']['input']>;
  replacementDate?: InputMaybe<NullableDateUpdate>;
  serialNumber?: InputMaybe<NullableStringUpdate>;
  storeId?: InputMaybe<NullableStringUpdate>;
  warrantyEnd?: InputMaybe<NullableDateUpdate>;
  warrantyStart?: InputMaybe<NullableDateUpdate>;
};

export type UpdateAssetResponse = AssetNode | UpdateAssetError;

export type UpdateCentralAbbreviationError = {
  __typename: 'UpdateCentralAbbreviationError';
  error: UpdateCentralAbbreviationErrorInterface;
};

export type UpdateCentralAbbreviationErrorInterface = {
  description: Scalars['String']['output'];
};

/** A field left out keeps its saved value. */
export type UpdateCentralAbbreviationInput = {
  expansion?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['String']['input'];
  text?: InputMaybe<Scalars['String']['input']>;
};

export type UpdateCentralAbbreviationResponse =
  | CentralAbbreviationNode
  | UpdateCentralAbbreviationError;

/** A field left out keeps its saved value. */
export type UpdateCentralCategoryInput = {
  description?: InputMaybe<NullableStringUpdate>;
  id: Scalars['String']['input'];
  /** `true` deletes the category (it's kept, marked deleted); `false` brings it back. */
  isDeleted?: InputMaybe<Scalars['Boolean']['input']>;
  name?: InputMaybe<Scalars['String']['input']>;
  parentId?: InputMaybe<NullableStringUpdate>;
};

export type UpdateCentralCurrencyError = {
  __typename: 'UpdateCentralCurrencyError';
  error: UpdateCentralCurrencyErrorInterface;
};

export type UpdateCentralCurrencyErrorInterface = {
  description: Scalars['String']['output'];
};

/** A field left out keeps its saved value. */
export type UpdateCentralCurrencyInput = {
  code?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['String']['input'];
  /** A currency is never deleted, as invoices and orders are valued in it: it's made inactive. */
  isActive?: InputMaybe<Scalars['Boolean']['input']>;
  /**
   * Set, it takes the flag from the currency that had it. Cleared, it's refused: another
   * currency is made the home currency instead.
   */
  isHomeCurrency?: InputMaybe<Scalars['Boolean']['input']>;
  rate?: InputMaybe<Scalars['Float']['input']>;
};

export type UpdateCentralCurrencyResponse =
  | CentralCurrencyNode
  | UpdateCentralCurrencyError;

export type UpdateCentralDiagnosisError = {
  __typename: 'UpdateCentralDiagnosisError';
  error: UpdateCentralDiagnosisErrorInterface;
};

export type UpdateCentralDiagnosisErrorInterface = {
  description: Scalars['String']['output'];
};

/** A field left out keeps its saved value. */
export type UpdateCentralDiagnosisInput = {
  code?: InputMaybe<Scalars['String']['input']>;
  description?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['String']['input'];
  notes?: InputMaybe<NullableStringUpdate>;
  /** A diagnosis is made inactive by giving it a date that has passed. */
  validTill?: InputMaybe<NullableDateUpdate>;
};

export type UpdateCentralDiagnosisResponse =
  | CentralDiagnosisNode
  | UpdateCentralDiagnosisError;

/** A field left out keeps its saved value. The item can't change. */
export type UpdateCentralItemDirectionInput = {
  directions?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['String']['input'];
  priority?: InputMaybe<Scalars['Int']['input']>;
};

/** A field left out keeps its saved value. There's no `type`: it's set when the item is added. */
export type UpdateCentralItemInput = {
  code?: InputMaybe<Scalars['String']['input']>;
  defaultPackSize?: InputMaybe<Scalars['Float']['input']>;
  id: Scalars['String']['input'];
  /** An item is never deleted, as stock and history refer to it: it's made inactive. */
  isActive?: InputMaybe<Scalars['Boolean']['input']>;
  isVaccine?: InputMaybe<Scalars['Boolean']['input']>;
  name?: InputMaybe<Scalars['String']['input']>;
  restrictedLocationTypeId?: InputMaybe<NullableStringUpdate>;
  strength?: InputMaybe<NullableStringUpdate>;
  unitId?: InputMaybe<NullableStringUpdate>;
  universalCode?: InputMaybe<NullableStringUpdate>;
  vaccineDoses?: InputMaybe<Scalars['Int']['input']>;
  venCategory?: InputMaybe<VenCategoryType>;
  volumePerPack?: InputMaybe<Scalars['Float']['input']>;
};

export type UpdateCentralItemResponse = CentralItemError | CentralItemNode;

/** A field left out keeps its saved value. The item and store can't change. */
export type UpdateCentralItemStoreJoinInput = {
  defaultLocationId?: InputMaybe<NullableStringUpdate>;
  defaultSellPricePerPack?: InputMaybe<Scalars['Float']['input']>;
  id: Scalars['String']['input'];
  ignoreForOrders?: InputMaybe<Scalars['Boolean']['input']>;
  margin?: InputMaybe<Scalars['Float']['input']>;
};

/** A field left out keeps its saved value. The item and warning can't change. */
export type UpdateCentralItemWarningJoinInput = {
  id: Scalars['String']['input'];
  priority?: InputMaybe<Scalars['Boolean']['input']>;
};

export type UpdateCentralLocationTypeError = {
  __typename: 'UpdateCentralLocationTypeError';
  error: UpdateCentralLocationTypeErrorInterface;
};

export type UpdateCentralLocationTypeErrorInterface = {
  description: Scalars['String']['output'];
};

/** A field left out keeps its saved value. */
export type UpdateCentralLocationTypeInput = {
  code?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['String']['input'];
  maxTemperature?: InputMaybe<Scalars['Float']['input']>;
  minTemperature?: InputMaybe<Scalars['Float']['input']>;
  name?: InputMaybe<Scalars['String']['input']>;
};

export type UpdateCentralLocationTypeResponse =
  | CentralLocationTypeNode
  | UpdateCentralLocationTypeError;

export type UpdateCentralMasterListError = {
  __typename: 'UpdateCentralMasterListError';
  error: UpdateCentralMasterListErrorInterface;
};

export type UpdateCentralMasterListErrorInterface = {
  description: Scalars['String']['output'];
};

/** A field left out keeps its saved value. A program list's program fields are left as they are. */
export type UpdateCentralMasterListInput = {
  /** Blank for none. */
  code?: InputMaybe<Scalars['String']['input']>;
  description?: InputMaybe<Scalars['String']['input']>;
  discountPercentage?: InputMaybe<NullableFloatUpdate>;
  id: Scalars['String']['input'];
  /**
   * A master list is never deleted, as remote sites can't apply the delete: it's made
   * inactive.
   */
  isActive?: InputMaybe<Scalars['Boolean']['input']>;
  isDefaultPriceList?: InputMaybe<Scalars['Boolean']['input']>;
  name?: InputMaybe<Scalars['String']['input']>;
};

export type UpdateCentralMasterListLineError = {
  __typename: 'UpdateCentralMasterListLineError';
  error: UpdateCentralMasterListLineErrorInterface;
};

export type UpdateCentralMasterListLineErrorInterface = {
  description: Scalars['String']['output'];
};

/**
 * A field left out keeps its saved value. A line never moves to another list or item: it's
 * deleted and another added.
 */
export type UpdateCentralMasterListLineInput = {
  id: Scalars['String']['input'];
  pricePerUnit?: InputMaybe<NullableFloatUpdate>;
};

export type UpdateCentralMasterListLineResponse =
  | CentralMasterListLineNode
  | UpdateCentralMasterListLineError;

export type UpdateCentralMasterListResponse =
  | CentralMasterListNode
  | UpdateCentralMasterListError;

export type UpdateCentralNameError = {
  __typename: 'UpdateCentralNameError';
  error: UpdateCentralNameErrorInterface;
};

export type UpdateCentralNameErrorInterface = {
  description: Scalars['String']['output'];
};

/**
 * A field left out keeps its saved value. A store's name takes its code, name and type from the
 * store; its other fields are changed here.
 */
export type UpdateCentralNameInput = {
  address1?: InputMaybe<NullableStringUpdate>;
  address2?: InputMaybe<NullableStringUpdate>;
  chargeCode?: InputMaybe<NullableStringUpdate>;
  code?: InputMaybe<Scalars['String']['input']>;
  comment?: InputMaybe<NullableStringUpdate>;
  country?: InputMaybe<NullableStringUpdate>;
  currencyId?: InputMaybe<NullableStringUpdate>;
  /** JSON text. */
  customData?: InputMaybe<NullableStringUpdate>;
  email?: InputMaybe<NullableStringUpdate>;
  /** 0.1 or more. */
  freightFactor?: InputMaybe<NullableFloatUpdate>;
  hshCode?: InputMaybe<NullableStringUpdate>;
  hshName?: InputMaybe<NullableStringUpdate>;
  id: Scalars['String']['input'];
  isCustomer?: InputMaybe<Scalars['Boolean']['input']>;
  isDonor?: InputMaybe<Scalars['Boolean']['input']>;
  isManufacturer?: InputMaybe<Scalars['Boolean']['input']>;
  isSupplier?: InputMaybe<Scalars['Boolean']['input']>;
  margin?: InputMaybe<NullableFloatUpdate>;
  name?: InputMaybe<Scalars['String']['input']>;
  onHold?: InputMaybe<Scalars['Boolean']['input']>;
  phone?: InputMaybe<NullableStringUpdate>;
  supplyingStoreId?: InputMaybe<NullableStringUpdate>;
  type?: InputMaybe<CentralNameType>;
  website?: InputMaybe<NullableStringUpdate>;
};

export type UpdateCentralNameResponse =
  | CentralNameNode
  | UpdateCentralNameError;

/** A field left out keeps its saved value. A join's store and name never change. */
export type UpdateCentralNameStoreJoinInput = {
  id: Scalars['String']['input'];
  nameIsCustomer?: InputMaybe<Scalars['Boolean']['input']>;
  nameIsSupplier?: InputMaybe<Scalars['Boolean']['input']>;
};

export type UpdateCentralReasonOptionError = {
  __typename: 'UpdateCentralReasonOptionError';
  error: UpdateCentralReasonOptionErrorInterface;
};

export type UpdateCentralReasonOptionErrorInterface = {
  description: Scalars['String']['output'];
};

/** A field left out keeps its saved value. */
export type UpdateCentralReasonOptionInput = {
  id: Scalars['String']['input'];
  /**
   * A reason is never deleted, as remote sites can't apply a delete and history refers to it:
   * it's made inactive.
   */
  isActive?: InputMaybe<Scalars['Boolean']['input']>;
  reason?: InputMaybe<Scalars['String']['input']>;
  type?: InputMaybe<ReasonOptionNodeType>;
};

export type UpdateCentralReasonOptionResponse =
  | CentralReasonOptionNode
  | UpdateCentralReasonOptionError;

export type UpdateCentralStoreError = {
  __typename: 'UpdateCentralStoreError';
  error: UpdateCentralStoreErrorInterface;
};

export type UpdateCentralStoreErrorInterface = {
  description: Scalars['String']['output'];
};

/** A field left out keeps its saved value. */
export type UpdateCentralStoreInput = {
  /** Changes the store's name's code too. */
  code?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['String']['input'];
  /** A store is never deleted: it's disabled. */
  isDisabled?: InputMaybe<Scalars['Boolean']['input']>;
  name?: InputMaybe<Scalars['String']['input']>;
  /** Moves the store to another site, as `assignStoresToSite` does. */
  siteId?: InputMaybe<Scalars['Int']['input']>;
  storeMode?: InputMaybe<CentralStoreMode>;
  supplyingStoreId?: InputMaybe<NullableStringUpdate>;
};

export type UpdateCentralStorePreferencesError = {
  __typename: 'UpdateCentralStorePreferencesError';
  error: UpdateCentralStorePreferencesErrorInterface;
};

export type UpdateCentralStorePreferencesErrorInterface = {
  description: Scalars['String']['output'];
};

/** A field left out keeps its saved value. */
export type UpdateCentralStorePreferencesInput = {
  editPrescribedQuantityOnPrescription?: InputMaybe<
    Scalars['Boolean']['input']
  >;
  extraFieldsInRequisition?: InputMaybe<Scalars['Boolean']['input']>;
  issueInForeignCurrency?: InputMaybe<Scalars['Boolean']['input']>;
  keepRequisitionLinesWithZeroRequestedQuantityOnFinalised?: InputMaybe<
    Scalars['Boolean']['input']
  >;
  manuallyLinkInternalOrderToInboundShipment?: InputMaybe<
    Scalars['Boolean']['input']
  >;
  /** 1 or more. */
  monthlyConsumptionLookBackPeriod?: InputMaybe<Scalars['Float']['input']>;
  monthsItemsExpire?: InputMaybe<Scalars['Float']['input']>;
  /** Not negative, as each month count below. */
  monthsLeadTime?: InputMaybe<Scalars['Float']['input']>;
  monthsOverstock?: InputMaybe<Scalars['Float']['input']>;
  monthsUnderstock?: InputMaybe<Scalars['Float']['input']>;
  omProgramModule?: InputMaybe<Scalars['Boolean']['input']>;
  packToOne?: InputMaybe<Scalars['Boolean']['input']>;
  requestRequisitionRequiresAuthorisation?: InputMaybe<
    Scalars['Boolean']['input']
  >;
  responseRequisitionRequiresAuthorisation?: InputMaybe<
    Scalars['Boolean']['input']
  >;
  stocktakeFrequency?: InputMaybe<Scalars['Float']['input']>;
  /** The store whose preferences these are. */
  storeId: Scalars['String']['input'];
  useConsumptionAndStockFromCustomersForInternalOrders?: InputMaybe<
    Scalars['Boolean']['input']
  >;
  vaccineModule?: InputMaybe<Scalars['Boolean']['input']>;
};

export type UpdateCentralStorePreferencesResponse =
  | CentralStorePreferenceNode
  | UpdateCentralStorePreferencesError;

export type UpdateCentralStoreResponse =
  | CentralStoreNode
  | UpdateCentralStoreError;

export type UpdateCentralUnitError = {
  __typename: 'UpdateCentralUnitError';
  error: UpdateCentralUnitErrorInterface;
};

export type UpdateCentralUnitErrorInterface = {
  description: Scalars['String']['output'];
};

/** A field left out keeps its saved value. */
export type UpdateCentralUnitInput = {
  description?: InputMaybe<NullableStringUpdate>;
  id: Scalars['String']['input'];
  index?: InputMaybe<Scalars['Int']['input']>;
  /** A unit is never deleted, as items and history refer to it: it's made inactive. */
  isActive?: InputMaybe<Scalars['Boolean']['input']>;
  name?: InputMaybe<Scalars['String']['input']>;
};

export type UpdateCentralUnitResponse =
  | CentralUnitNode
  | UpdateCentralUnitError;

/** A field left out keeps its saved value. The password is set with `setUserPassword`. */
export type UpdateCentralUserInput = {
  email?: InputMaybe<NullableStringUpdate>;
  firstName?: InputMaybe<NullableStringUpdate>;
  id: Scalars['String']['input'];
  /**
   * An inactive user can't log in, and their open sessions end. This is how a user is
   * removed: they stay on what refers to them.
   */
  isActive?: InputMaybe<Scalars['Boolean']['input']>;
  jobTitle?: InputMaybe<NullableStringUpdate>;
  language?: InputMaybe<LanguageTypeNode>;
  lastName?: InputMaybe<NullableStringUpdate>;
  phoneNumber?: InputMaybe<NullableStringUpdate>;
  username?: InputMaybe<Scalars['String']['input']>;
};

export type UpdateCentralVvmStatusError = {
  __typename: 'UpdateCentralVVMStatusError';
  error: UpdateCentralVvmStatusErrorInterface;
};

export type UpdateCentralVvmStatusErrorInterface = {
  description: Scalars['String']['output'];
};

/** A field left out keeps its saved value. */
export type UpdateCentralVvmStatusInput = {
  code?: InputMaybe<Scalars['String']['input']>;
  description?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['String']['input'];
  /** A VVM status is never deleted, as stock and its history refer to it: it's made inactive. */
  isActive?: InputMaybe<Scalars['Boolean']['input']>;
  priority?: InputMaybe<Scalars['Int']['input']>;
  reasonId?: InputMaybe<NullableStringUpdate>;
  unusable?: InputMaybe<Scalars['Boolean']['input']>;
};

export type UpdateCentralVvmStatusResponse =
  | CentralVvmStatusNode
  | UpdateCentralVvmStatusError;

/** A field left out keeps its saved value. */
export type UpdateCentralWarningInput = {
  code?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['String']['input'];
  warningText?: InputMaybe<Scalars['String']['input']>;
};

export type UpdateContactTraceInput = {
  /** Contact trace document data */
  data: Scalars['JSON']['input'];
  /** The document ID of the contact trace document which should be updated */
  parent: Scalars['String']['input'];
  /** The patient ID the contact belongs to */
  patientId: Scalars['String']['input'];
  /** The schema id used for the contact trace data */
  schemaId: Scalars['String']['input'];
  /** The contact trace document type */
  type: Scalars['String']['input'];
};

export type UpdateContactTraceResponse = ContactTraceNode;

export type UpdateCustomFieldScopeInput = {
  customFieldId: Scalars['String']['input'];
  displayMode: CustomFieldNodeDisplayMode;
};

export type UpdateCustomFieldScopesInput = {
  /** The scope being configured, e.g. `"item"` or `"inbound_shipment"`. */
  scope: Scalars['String']['input'];
  updates: Array<UpdateCustomFieldScopeInput>;
};

export type UpdateCustomerReturnError = {
  __typename: 'UpdateCustomerReturnError';
  error: UpdateCustomerReturnErrorInterface;
};

export type UpdateCustomerReturnErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpdateCustomerReturnInput = {
  colour?: InputMaybe<Scalars['String']['input']>;
  comment?: InputMaybe<Scalars['String']['input']>;
  /**
   * Patch of customFields key -> value (JSON object) merged into the
   * invoice's custom properties; a `null` value clears that key, keys absent
   * from the patch are left unchanged.
   */
  customFields?: InputMaybe<Scalars['JSON']['input']>;
  id: Scalars['String']['input'];
  onHold?: InputMaybe<Scalars['Boolean']['input']>;
  otherPartyId?: InputMaybe<Scalars['String']['input']>;
  status?: InputMaybe<UpdateCustomerReturnStatusInput>;
  theirReference?: InputMaybe<Scalars['String']['input']>;
};

export type UpdateCustomerReturnLinesInput = {
  customerReturnId: Scalars['String']['input'];
  customerReturnLines: Array<CustomerReturnLineInput>;
};

export type UpdateCustomerReturnLinesResponse = InvoiceNode;

export type UpdateCustomerReturnResponse =
  | InvoiceNode
  | UpdateCustomerReturnError;

export enum UpdateCustomerReturnStatusInput {
  Received = 'RECEIVED',
  Verified = 'VERIFIED',
}

export type UpdateDemographicIndicatorError = {
  __typename: 'UpdateDemographicIndicatorError';
  error: UpdateDemographicIndicatorErrorInterface;
};

export type UpdateDemographicIndicatorErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpdateDemographicIndicatorInput = {
  basePopulation?: InputMaybe<Scalars['Int']['input']>;
  baseYear?: InputMaybe<Scalars['Int']['input']>;
  id: Scalars['String']['input'];
  name?: InputMaybe<Scalars['String']['input']>;
  populationPercentage?: InputMaybe<Scalars['Float']['input']>;
  year1Projection?: InputMaybe<Scalars['Int']['input']>;
  year2Projection?: InputMaybe<Scalars['Int']['input']>;
  year3Projection?: InputMaybe<Scalars['Int']['input']>;
  year4Projection?: InputMaybe<Scalars['Int']['input']>;
  year5Projection?: InputMaybe<Scalars['Int']['input']>;
};

export type UpdateDemographicIndicatorResponse =
  | DemographicIndicatorNode
  | UpdateDemographicIndicatorError;

export type UpdateDemographicProjectionError = {
  __typename: 'UpdateDemographicProjectionError';
  error: UpdateDemographicProjectionErrorInterface;
};

export type UpdateDemographicProjectionErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpdateDemographicProjectionInput = {
  baseYear?: InputMaybe<Scalars['Int']['input']>;
  id: Scalars['String']['input'];
  year1?: InputMaybe<Scalars['Float']['input']>;
  year2?: InputMaybe<Scalars['Float']['input']>;
  year3?: InputMaybe<Scalars['Float']['input']>;
  year4?: InputMaybe<Scalars['Float']['input']>;
  year5?: InputMaybe<Scalars['Float']['input']>;
};

export type UpdateDemographicProjectionResponse =
  | DemographicProjectionNode
  | UpdateDemographicProjectionError;

export type UpdateDisplaySettingsError = {
  __typename: 'UpdateDisplaySettingsError';
  error: Scalars['String']['output'];
};

export type UpdateDisplaySettingsResponse =
  | UpdateDisplaySettingsError
  | UpdateResult;

export type UpdateDonorInput = {
  applyToLines: ApplyToLinesInput;
  donorId?: InputMaybe<Scalars['String']['input']>;
};

export type UpdateEncounterInput = {
  /** Encounter document data */
  data: Scalars['JSON']['input'];
  /** The document id of the encounter document which should be updated */
  parent: Scalars['String']['input'];
  /** The schema id used for the encounter data */
  schemaId: Scalars['String']['input'];
  /** The encounter type */
  type: Scalars['String']['input'];
};

export type UpdateEncounterResponse = EncounterNode;

export type UpdateErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpdateHshSettingsError = {
  __typename: 'UpdateHshSettingsError';
  error: UpdateHshSettingsErrorInterface;
};

export type UpdateHshSettingsErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpdateHshSettingsResponse =
  | HshSettingsNode
  | UpdateHshSettingsError;

export type UpdateInboundShipmentError = {
  __typename: 'UpdateInboundShipmentError';
  error: UpdateInboundShipmentErrorInterface;
};

export type UpdateInboundShipmentErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpdateInboundShipmentInput = {
  /**
   * The shipment's default campaign (null = none): lines added from a
   * master list or internal order take it, and the line editor prefills
   * new batches with it.
   */
  campaignId?: InputMaybe<NullableStringUpdate>;
  chargesForeignCurrency?: InputMaybe<Scalars['Float']['input']>;
  chargesLocalCurrency?: InputMaybe<Scalars['Float']['input']>;
  colour?: InputMaybe<Scalars['String']['input']>;
  comment?: InputMaybe<Scalars['String']['input']>;
  currencyId?: InputMaybe<Scalars['String']['input']>;
  currencyRate?: InputMaybe<Scalars['Float']['input']>;
  /**
   * Patch of customFields key -> value (JSON object) merged into the
   * invoice's custom properties; a `null` value clears that key, keys absent
   * from the patch are left unchanged.
   */
  customFields?: InputMaybe<Scalars['JSON']['input']>;
  defaultDonor?: InputMaybe<UpdateDonorInput>;
  id: Scalars['String']['input'];
  onHold?: InputMaybe<Scalars['Boolean']['input']>;
  otherPartyId?: InputMaybe<Scalars['String']['input']>;
  receivedDatetime?: InputMaybe<Scalars['DateTime']['input']>;
  status?: InputMaybe<UpdateInboundShipmentStatusInput>;
  tax?: InputMaybe<TaxInput>;
  theirReference?: InputMaybe<Scalars['String']['input']>;
};

export type UpdateInboundShipmentLineError = {
  __typename: 'UpdateInboundShipmentLineError';
  error: UpdateInboundShipmentLineErrorInterface;
};

export type UpdateInboundShipmentLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpdateInboundShipmentLineInput = {
  /**
   * The barcode scanned or typed for the line, as read; recorded on the line
   * and its stock. An empty one clears it. Doesn't propose a barcode (see
   * `proposeBarcode`).
   */
  barcode?: InputMaybe<Scalars['String']['input']>;
  batch?: InputMaybe<Scalars['String']['input']>;
  campaignId?: InputMaybe<NullableStringUpdate>;
  costPricePerPack?: InputMaybe<Scalars['Float']['input']>;
  donorId?: InputMaybe<NullableStringUpdate>;
  expiryDate?: InputMaybe<NullableDateUpdate>;
  id: Scalars['String']['input'];
  itemId?: InputMaybe<Scalars['String']['input']>;
  itemVariantId?: InputMaybe<NullableStringUpdate>;
  location?: InputMaybe<NullableStringUpdate>;
  manufactureDate?: InputMaybe<NullableDateUpdate>;
  manufacturerId?: InputMaybe<NullableStringUpdate>;
  note?: InputMaybe<NullableStringUpdate>;
  numberOfPacks?: InputMaybe<Scalars['Float']['input']>;
  packSize?: InputMaybe<Scalars['Float']['input']>;
  programId?: InputMaybe<NullableStringUpdate>;
  reasonOptionId?: InputMaybe<NullableStringUpdate>;
  sellPricePerPack?: InputMaybe<Scalars['Float']['input']>;
  shippedNumberOfPacks?: InputMaybe<Scalars['Float']['input']>;
  shippedPackSize?: InputMaybe<Scalars['Float']['input']>;
  status?: InputMaybe<InvoiceLineStatusType>;
  tax?: InputMaybe<TaxInput>;
  totalBeforeTax?: InputMaybe<Scalars['Float']['input']>;
  volumePerPack?: InputMaybe<Scalars['Float']['input']>;
  vvmStatusId?: InputMaybe<NullableStringUpdate>;
};

export type UpdateInboundShipmentLineResponse =
  | InvoiceLineNode
  | UpdateInboundShipmentLineError;

export type UpdateInboundShipmentLineResponseWithId = {
  __typename: 'UpdateInboundShipmentLineResponseWithId';
  id: Scalars['String']['output'];
  response: UpdateInboundShipmentLineResponse;
};

export type UpdateInboundShipmentResponse =
  | InvoiceNode
  | UpdateInboundShipmentError;

export type UpdateInboundShipmentResponseWithId = {
  __typename: 'UpdateInboundShipmentResponseWithId';
  id: Scalars['String']['output'];
  response: UpdateInboundShipmentResponse;
};

export type UpdateInboundShipmentServiceLineError = {
  __typename: 'UpdateInboundShipmentServiceLineError';
  error: UpdateInboundShipmentServiceLineErrorInterface;
};

export type UpdateInboundShipmentServiceLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpdateInboundShipmentServiceLineInput = {
  id: Scalars['String']['input'];
  itemId?: InputMaybe<Scalars['String']['input']>;
  name?: InputMaybe<Scalars['String']['input']>;
  note?: InputMaybe<Scalars['String']['input']>;
  tax?: InputMaybe<TaxInput>;
  totalBeforeTax?: InputMaybe<Scalars['Float']['input']>;
};

export type UpdateInboundShipmentServiceLineResponse =
  | InvoiceLineNode
  | UpdateInboundShipmentServiceLineError;

export type UpdateInboundShipmentServiceLineResponseWithId = {
  __typename: 'UpdateInboundShipmentServiceLineResponseWithId';
  id: Scalars['String']['output'];
  response: UpdateInboundShipmentServiceLineResponse;
};

export enum UpdateInboundShipmentStatusInput {
  Delivered = 'DELIVERED',
  Received = 'RECEIVED',
  Shipped = 'SHIPPED',
  Verified = 'VERIFIED',
}

export type UpdateIndicatorValueError = {
  __typename: 'UpdateIndicatorValueError';
  error: UpdateIndicatorValueErrorInterface;
};

export type UpdateIndicatorValueErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpdateIndicatorValueInput = {
  id: Scalars['String']['input'];
  value: Scalars['String']['input'];
};

export type UpdateIndicatorValueResponse =
  | IndicatorValueNode
  | UpdateIndicatorValueError;

export type UpdateInsuranceInput = {
  discountPercentage?: InputMaybe<Scalars['Float']['input']>;
  expiryDate?: InputMaybe<Scalars['NaiveDate']['input']>;
  id: Scalars['String']['input'];
  insuranceProviderId?: InputMaybe<Scalars['String']['input']>;
  isActive?: InputMaybe<Scalars['Boolean']['input']>;
  nameOfInsured?: InputMaybe<Scalars['String']['input']>;
  policyType?: InputMaybe<InsurancePolicyNodeType>;
};

export type UpdateInsuranceResponse = IdResponse;

export type UpdateLabelPrinterSettingsError = {
  __typename: 'UpdateLabelPrinterSettingsError';
  error: Scalars['String']['output'];
};

export type UpdateLabelPrinterSettingsResponse =
  | LabelPrinterUpdateResult
  | UpdateLabelPrinterSettingsError;

export type UpdateLocationError = {
  __typename: 'UpdateLocationError';
  error: UpdateLocationErrorInterface;
};

export type UpdateLocationErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpdateLocationInput = {
  code?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['String']['input'];
  locationTypeId?: InputMaybe<Scalars['String']['input']>;
  name?: InputMaybe<Scalars['String']['input']>;
  onHold?: InputMaybe<Scalars['Boolean']['input']>;
  volume?: InputMaybe<Scalars['Float']['input']>;
};

export type UpdateLocationResponse = LocationNode | UpdateLocationError;

export type UpdateNameErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpdateNamePropertiesError = {
  __typename: 'UpdateNamePropertiesError';
  error: UpdateNamePropertiesErrorInterface;
};

export type UpdateNamePropertiesErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpdateNamePropertiesInput = {
  id: Scalars['String']['input'];
  properties?: InputMaybe<Scalars['String']['input']>;
};

export type UpdateNamePropertiesResponse = NameNode | UpdateNamePropertiesError;

export type UpdateOutboundShipmentError = {
  __typename: 'UpdateOutboundShipmentError';
  error: UpdateErrorInterface;
};

export type UpdateOutboundShipmentInput = {
  backdatedDatetime?: InputMaybe<Scalars['DateTime']['input']>;
  /** The campaign this shipment issues for (null = routine). */
  campaignId?: InputMaybe<NullableStringUpdate>;
  colour?: InputMaybe<Scalars['String']['input']>;
  comment?: InputMaybe<Scalars['String']['input']>;
  currencyId?: InputMaybe<Scalars['String']['input']>;
  currencyRate?: InputMaybe<Scalars['Float']['input']>;
  /**
   * Patch of customFields key -> value (JSON object) merged into the
   * invoice's custom properties; a `null` value clears that key, keys absent
   * from the patch are left unchanged.
   */
  customFields?: InputMaybe<Scalars['JSON']['input']>;
  expectedDeliveryDate?: InputMaybe<NullableDateUpdate>;
  /** The new invoice id provided by the client */
  id: Scalars['String']['input'];
  onHold?: InputMaybe<Scalars['Boolean']['input']>;
  shippingMethodId?: InputMaybe<NullableStringUpdate>;
  /**
   * When changing the status from DRAFT to CONFIRMED or FINALISED the total_number_of_packs for
   * existing invoice items gets updated.
   */
  status?: InputMaybe<UpdateOutboundShipmentStatusInput>;
  tax?: InputMaybe<TaxInput>;
  /** External invoice reference, e.g. purchase or shipment number */
  theirReference?: InputMaybe<Scalars['String']['input']>;
  transportReference?: InputMaybe<Scalars['String']['input']>;
};

export type UpdateOutboundShipmentLineError = {
  __typename: 'UpdateOutboundShipmentLineError';
  error: UpdateOutboundShipmentLineErrorInterface;
};

export type UpdateOutboundShipmentLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpdateOutboundShipmentLineInput = {
  id: Scalars['String']['input'];
  numberOfPacks?: InputMaybe<Scalars['Float']['input']>;
  prescribedQuantity?: InputMaybe<Scalars['Float']['input']>;
  reasonOptionId?: InputMaybe<NullableStringUpdate>;
  stockLineId?: InputMaybe<Scalars['String']['input']>;
  tax?: InputMaybe<TaxInput>;
  vvmStatusId?: InputMaybe<Scalars['String']['input']>;
};

export type UpdateOutboundShipmentLineResponse =
  | InvoiceLineNode
  | UpdateOutboundShipmentLineError;

export type UpdateOutboundShipmentLineResponseWithId = {
  __typename: 'UpdateOutboundShipmentLineResponseWithId';
  id: Scalars['String']['output'];
  response: UpdateOutboundShipmentLineResponse;
};

export type UpdateOutboundShipmentNameError = {
  __typename: 'UpdateOutboundShipmentNameError';
  error: UpdateNameErrorInterface;
};

export type UpdateOutboundShipmentNameInput = {
  id: Scalars['String']['input'];
  otherPartyId?: InputMaybe<Scalars['String']['input']>;
};

export type UpdateOutboundShipmentNameResponse =
  | InvoiceNode
  | UpdateOutboundShipmentNameError;

export type UpdateOutboundShipmentResponse =
  | InvoiceNode
  | NodeError
  | UpdateOutboundShipmentError;

export type UpdateOutboundShipmentResponseWithId = {
  __typename: 'UpdateOutboundShipmentResponseWithId';
  id: Scalars['String']['output'];
  response: UpdateOutboundShipmentResponse;
};

export type UpdateOutboundShipmentServiceLineError = {
  __typename: 'UpdateOutboundShipmentServiceLineError';
  error: UpdateOutboundShipmentServiceLineErrorInterface;
};

export type UpdateOutboundShipmentServiceLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpdateOutboundShipmentServiceLineInput = {
  id: Scalars['String']['input'];
  itemId?: InputMaybe<Scalars['String']['input']>;
  name?: InputMaybe<Scalars['String']['input']>;
  note?: InputMaybe<Scalars['String']['input']>;
  tax?: InputMaybe<TaxInput>;
  totalBeforeTax?: InputMaybe<Scalars['Float']['input']>;
};

export type UpdateOutboundShipmentServiceLineResponse =
  | InvoiceLineNode
  | UpdateOutboundShipmentServiceLineError;

export type UpdateOutboundShipmentServiceLineResponseWithId = {
  __typename: 'UpdateOutboundShipmentServiceLineResponseWithId';
  id: Scalars['String']['output'];
  response: UpdateOutboundShipmentServiceLineResponse;
};

export enum UpdateOutboundShipmentStatusInput {
  Allocated = 'ALLOCATED',
  Picked = 'PICKED',
  Shipped = 'SHIPPED',
}

export type UpdateOutboundShipmentUnallocatedLineError = {
  __typename: 'UpdateOutboundShipmentUnallocatedLineError';
  error: UpdateOutboundShipmentUnallocatedLineErrorInterface;
};

export type UpdateOutboundShipmentUnallocatedLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpdateOutboundShipmentUnallocatedLineInput = {
  id: Scalars['String']['input'];
  quantity: Scalars['Float']['input'];
};

export type UpdateOutboundShipmentUnallocatedLineResponse =
  | InvoiceLineNode
  | UpdateOutboundShipmentUnallocatedLineError;

export type UpdateOutboundShipmentUnallocatedLineResponseWithId = {
  __typename: 'UpdateOutboundShipmentUnallocatedLineResponseWithId';
  id: Scalars['String']['output'];
  response: UpdateOutboundShipmentUnallocatedLineResponse;
};

/**
 * Patch of patient `custom_fields` values. `customFields` must be a JSON object
 * of `key -> value`; a `null` value clears that key. Keys absent from the patch
 * are left unchanged.
 */
export type UpdatePatientCustomFieldsInput = {
  customFields: Scalars['JSON']['input'];
  id: Scalars['String']['input'];
};

export type UpdatePatientCustomFieldsResponse = PatientNode;

/**
 * All fields in the input object will be used to update the patient record.
 * This means that the caller also has to provide the fields that are not going to change.
 * For example, if the last_name is not provided, the last_name in the patient record will be cleared.
 */
export type UpdatePatientInput = {
  address1?: InputMaybe<Scalars['String']['input']>;
  code: Scalars['String']['input'];
  code2?: InputMaybe<Scalars['String']['input']>;
  dateOfBirth?: InputMaybe<Scalars['NaiveDate']['input']>;
  dateOfDeath?: InputMaybe<Scalars['NaiveDate']['input']>;
  firstName?: InputMaybe<Scalars['String']['input']>;
  gender?: InputMaybe<GenderTypeNode>;
  id: Scalars['String']['input'];
  isDeceased?: InputMaybe<Scalars['Boolean']['input']>;
  lastName?: InputMaybe<Scalars['String']['input']>;
  nextOfKinId?: InputMaybe<Scalars['String']['input']>;
  nextOfKinName?: InputMaybe<Scalars['String']['input']>;
  phone?: InputMaybe<Scalars['String']['input']>;
};

export type UpdatePatientResponse = PatientNode;

export type UpdatePluginDataInput = {
  data: Scalars['String']['input'];
  dataIdentifier: Scalars['String']['input'];
  /** Optional plugin-controlled timestamp. */
  datetime?: InputMaybe<Scalars['DateTime']['input']>;
  id: Scalars['String']['input'];
  pluginCode: Scalars['String']['input'];
  relatedRecordId?: InputMaybe<Scalars['String']['input']>;
  storeId?: InputMaybe<Scalars['String']['input']>;
};

export type UpdatePluginDataResponse = PluginDataNode;

export type UpdatePrescriptionError = {
  __typename: 'UpdatePrescriptionError';
  error: UpdatePrescriptionErrorInterface;
};

export type UpdatePrescriptionErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpdatePrescriptionInput = {
  clinicianId?: InputMaybe<NullableStringUpdate>;
  colour?: InputMaybe<Scalars['String']['input']>;
  comment?: InputMaybe<Scalars['String']['input']>;
  /**
   * Patch of customFields key -> value (JSON object) merged into the
   * invoice's custom properties; a `null` value clears that key, keys absent
   * from the patch are left unchanged.
   */
  customFields?: InputMaybe<Scalars['JSON']['input']>;
  diagnosisId?: InputMaybe<NullableStringUpdate>;
  id: Scalars['String']['input'];
  insuranceDiscountAmount?: InputMaybe<Scalars['Float']['input']>;
  insuranceDiscountPercentage?: InputMaybe<Scalars['Float']['input']>;
  nameInsuranceJoinId?: InputMaybe<NullableStringUpdate>;
  patientId?: InputMaybe<Scalars['String']['input']>;
  prescriptionDate?: InputMaybe<Scalars['DateTime']['input']>;
  programId?: InputMaybe<NullableStringUpdate>;
  status?: InputMaybe<UpdatePrescriptionStatusInput>;
  theirReference?: InputMaybe<NullableStringUpdate>;
};

export type UpdatePrescriptionLineError = {
  __typename: 'UpdatePrescriptionLineError';
  error: UpdatePrescriptionLineErrorInterface;
};

export type UpdatePrescriptionLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpdatePrescriptionLineInput = {
  id: Scalars['String']['input'];
  note?: InputMaybe<Scalars['String']['input']>;
  numberOfPacks?: InputMaybe<Scalars['Float']['input']>;
  stockLineId?: InputMaybe<Scalars['String']['input']>;
};

export type UpdatePrescriptionLineResponse =
  | InvoiceLineNode
  | UpdatePrescriptionLineError;

export type UpdatePrescriptionLineResponseWithId = {
  __typename: 'UpdatePrescriptionLineResponseWithId';
  id: Scalars['String']['output'];
  response: UpdatePrescriptionLineResponse;
};

export type UpdatePrescriptionRequestInput = {
  /**
   * The clinician the request names — an ordinary editable field, like the
   * patient beside it, and what fills the generated dispensation's own
   * clinician at the hand-over.
   */
  clinicianId?: InputMaybe<NullableStringUpdate>;
  comment?: InputMaybe<NullableStringUpdate>;
  /**
   * Patch of customFields key -> value; a JSON null deletes that key. Keys
   * must be visible for the "prescription_request" scope.
   */
  customFields?: InputMaybe<Scalars['JSON']['input']>;
  diagnosisId?: InputMaybe<NullableStringUpdate>;
  id: Scalars['String']['input'];
  patientId?: InputMaybe<Scalars['String']['input']>;
  prescriptionDatetime?: InputMaybe<Scalars['DateTime']['input']>;
  status?: InputMaybe<UpdatePrescriptionRequestStatusInput>;
};

export type UpdatePrescriptionRequestResponse = PrescriptionRequestNode;

export enum UpdatePrescriptionRequestStatusInput {
  /** Locks the request and generates the dispensing invoice */
  ReadyToDispense = 'READY_TO_DISPENSE',
}

export type UpdatePrescriptionResponse =
  | InvoiceNode
  | NodeError
  | UpdatePrescriptionError;

export type UpdatePrescriptionResponseWithId = {
  __typename: 'UpdatePrescriptionResponseWithId';
  id: Scalars['String']['output'];
  response: UpdatePrescriptionResponse;
};

export type UpdatePrescriptionServiceLineError = {
  __typename: 'UpdatePrescriptionServiceLineError';
  error: UpdatePrescriptionServiceLineErrorInterface;
};

export type UpdatePrescriptionServiceLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpdatePrescriptionServiceLineInput = {
  id: Scalars['String']['input'];
  itemId?: InputMaybe<Scalars['String']['input']>;
  name?: InputMaybe<Scalars['String']['input']>;
  note?: InputMaybe<Scalars['String']['input']>;
  tax?: InputMaybe<TaxInput>;
  totalBeforeTax?: InputMaybe<Scalars['Float']['input']>;
};

export type UpdatePrescriptionServiceLineResponse =
  | InvoiceLineNode
  | UpdatePrescriptionServiceLineError;

export type UpdatePrescriptionServiceLineResponseWithId = {
  __typename: 'UpdatePrescriptionServiceLineResponseWithId';
  id: Scalars['String']['output'];
  response: UpdatePrescriptionServiceLineResponse;
};

export enum UpdatePrescriptionStatusInput {
  Cancelled = 'CANCELLED',
  Picked = 'PICKED',
  Verified = 'VERIFIED',
}

export type UpdatePrinterInput = {
  address: Scalars['String']['input'];
  description: Scalars['String']['input'];
  id: Scalars['String']['input'];
  labelHeight: Scalars['Int']['input'];
  labelWidth: Scalars['Int']['input'];
  port: Scalars['Int']['input'];
};

export type UpdatePrinterResponse = PrinterNode;

export type UpdateProgramEnrolmentInput = {
  /** Program document data */
  data: Scalars['JSON']['input'];
  parent: Scalars['String']['input'];
  patientId: Scalars['String']['input'];
  /** The schema id used for the program data */
  schemaId: Scalars['String']['input'];
  /** The program type */
  type: Scalars['String']['input'];
};

export type UpdateProgramEnrolmentResponse = ProgramEnrolmentNode;

export type UpdateProgramPatientInput = {
  /** Patient document data */
  data: Scalars['JSON']['input'];
  parent: Scalars['String']['input'];
  /** The schema id used for the patient data */
  schemaId: Scalars['String']['input'];
};

export type UpdateProgramPatientResponse = PatientNode;

export type UpdatePurchaseOrderError = {
  __typename: 'UpdatePurchaseOrderError';
  error: UpdatePurchaseOrderErrorInterface;
};

export type UpdatePurchaseOrderErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpdatePurchaseOrderInput = {
  additionalInstructions?: InputMaybe<Scalars['String']['input']>;
  advancePaidDate?: InputMaybe<NullableDateUpdate>;
  authorisingOfficer1?: InputMaybe<Scalars['String']['input']>;
  authorisingOfficer2?: InputMaybe<Scalars['String']['input']>;
  comment?: InputMaybe<Scalars['String']['input']>;
  confirmedDatetime?: InputMaybe<NullableDatetimeUpdate>;
  contractSignedDate?: InputMaybe<NullableDateUpdate>;
  currencyId?: InputMaybe<Scalars['String']['input']>;
  /** Merged into the order's custom fields; a null value deletes the key */
  customFields?: InputMaybe<Scalars['JSON']['input']>;
  donorId?: InputMaybe<NullableStringUpdate>;
  foreignExchangeRate?: InputMaybe<Scalars['Float']['input']>;
  freightConditions?: InputMaybe<Scalars['String']['input']>;
  headingMessage?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['String']['input'];
  receivedAtPortDate?: InputMaybe<NullableDateUpdate>;
  reference?: InputMaybe<Scalars['String']['input']>;
  requestedDeliveryDate?: InputMaybe<NullableDateUpdate>;
  sentDatetime?: InputMaybe<NullableDatetimeUpdate>;
  shippingMethod?: InputMaybe<Scalars['String']['input']>;
  status?: InputMaybe<PurchaseOrderNodeStatus>;
  supplierAgent?: InputMaybe<Scalars['String']['input']>;
  supplierDiscountAmount?: InputMaybe<Scalars['Float']['input']>;
  supplierDiscountPercentage?: InputMaybe<Scalars['Float']['input']>;
  supplierId?: InputMaybe<Scalars['String']['input']>;
};

export type UpdatePurchaseOrderLineError = {
  __typename: 'UpdatePurchaseOrderLineError';
  error: PurchaseOrderLineError;
};

export type UpdatePurchaseOrderLineInput = {
  comment?: InputMaybe<NullableStringUpdate>;
  expectedDeliveryDate?: InputMaybe<NullableDateUpdate>;
  id: Scalars['String']['input'];
  itemId?: InputMaybe<Scalars['String']['input']>;
  manufacturerId?: InputMaybe<NullableStringUpdate>;
  note?: InputMaybe<NullableStringUpdate>;
  pricePerPackAfterDiscount?: InputMaybe<Scalars['Float']['input']>;
  pricePerPackBeforeDiscount?: InputMaybe<Scalars['Float']['input']>;
  requestedDeliveryDate?: InputMaybe<NullableDateUpdate>;
  requestedNumberOfUnits?: InputMaybe<Scalars['Float']['input']>;
  requestedPackSize?: InputMaybe<Scalars['Float']['input']>;
  status?: InputMaybe<PurchaseOrderLineStatusNode>;
  supplierItemCode?: InputMaybe<NullableStringUpdate>;
  unit?: InputMaybe<Scalars['String']['input']>;
};

export type UpdatePurchaseOrderLineResponse =
  | IdResponse
  | UpdatePurchaseOrderLineError;

export type UpdatePurchaseOrderResponse = IdResponse | UpdatePurchaseOrderError;

export type UpdateReportInput = {
  id: Scalars['String']['input'];
  isActive: Scalars['Boolean']['input'];
  /**
   * The store tags the report is displayed for on the Reports page. Applies
   * to the report's code, so to every version of it. An empty list displays
   * it for every store. Leave out to keep the current tags.
   */
  storeTagIds?: InputMaybe<Array<Scalars['String']['input']>>;
};

export type UpdateReportNode = {
  __typename: 'UpdateReportNode';
  id: Scalars['String']['output'];
  isActive: Scalars['Boolean']['output'];
  storeTagIds: Array<Scalars['String']['output']>;
};

export type UpdateRequestRequisitionError = {
  __typename: 'UpdateRequestRequisitionError';
  error: UpdateRequestRequisitionErrorInterface;
};

export type UpdateRequestRequisitionErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpdateRequestRequisitionInput = {
  colour?: InputMaybe<Scalars['String']['input']>;
  comment?: InputMaybe<Scalars['String']['input']>;
  destinationCustomerId?: InputMaybe<NullableStringUpdate>;
  expectedDeliveryDate?: InputMaybe<Scalars['NaiveDate']['input']>;
  id: Scalars['String']['input'];
  maxMonthsOfStock?: InputMaybe<Scalars['Float']['input']>;
  minMonthsOfStock?: InputMaybe<Scalars['Float']['input']>;
  /** @deprecated Since 2.17.0. Use destination_customer_id */
  originalCustomerId?: InputMaybe<NullableStringUpdate>;
  otherPartyId?: InputMaybe<Scalars['String']['input']>;
  status?: InputMaybe<UpdateRequestRequisitionStatusInput>;
  theirReference?: InputMaybe<Scalars['String']['input']>;
};

export type UpdateRequestRequisitionLineError = {
  __typename: 'UpdateRequestRequisitionLineError';
  error: UpdateRequestRequisitionLineErrorInterface;
};

export type UpdateRequestRequisitionLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpdateRequestRequisitionLineInput = {
  campaignId?: InputMaybe<NullableStringUpdate>;
  comment?: InputMaybe<Scalars['String']['input']>;
  /**
   * Changing the method recomputes the line's monthly demand, breakdown and suggested
   * quantity, and those of the Ancillary-ratio lines it feeds; the requested quantity
   * is untouched
   */
  forecastMethod?: InputMaybe<ForecastMethodNode>;
  id: Scalars['String']['input'];
  optionId?: InputMaybe<Scalars['String']['input']>;
  requestedQuantity?: InputMaybe<Scalars['Float']['input']>;
};

export type UpdateRequestRequisitionLineResponse =
  | RequisitionLineNode
  | UpdateRequestRequisitionLineError;

export type UpdateRequestRequisitionLineResponseWithId = {
  __typename: 'UpdateRequestRequisitionLineResponseWithId';
  id: Scalars['String']['output'];
  response: UpdateRequestRequisitionLineResponse;
};

export type UpdateRequestRequisitionResponse =
  | RequisitionNode
  | UpdateRequestRequisitionError;

export type UpdateRequestRequisitionResponseWithId = {
  __typename: 'UpdateRequestRequisitionResponseWithId';
  id: Scalars['String']['output'];
  response: UpdateRequestRequisitionResponse;
};

export enum UpdateRequestRequisitionStatusInput {
  Sent = 'SENT',
}

export type UpdateResponseRequisitionError = {
  __typename: 'UpdateResponseRequisitionError';
  error: UpdateResponseRequisitionErrorInterface;
};

export type UpdateResponseRequisitionErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpdateResponseRequisitionInput = {
  colour?: InputMaybe<Scalars['String']['input']>;
  comment?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['String']['input'];
  status?: InputMaybe<UpdateResponseRequisitionStatusInput>;
  theirReference?: InputMaybe<Scalars['String']['input']>;
};

export type UpdateResponseRequisitionLineError = {
  __typename: 'UpdateResponseRequisitionLineError';
  error: UpdateResponseRequisitionLineErrorInterface;
};

export type UpdateResponseRequisitionLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpdateResponseRequisitionLineInput = {
  additionInUnits?: InputMaybe<Scalars['Float']['input']>;
  averageMonthlyConsumption?: InputMaybe<Scalars['Float']['input']>;
  comment?: InputMaybe<Scalars['String']['input']>;
  daysOutOfStock?: InputMaybe<Scalars['Float']['input']>;
  expiringUnits?: InputMaybe<Scalars['Float']['input']>;
  id: Scalars['String']['input'];
  incomingUnits?: InputMaybe<Scalars['Float']['input']>;
  initialStockOnHand?: InputMaybe<Scalars['Float']['input']>;
  lossInUnits?: InputMaybe<Scalars['Float']['input']>;
  optionId?: InputMaybe<Scalars['String']['input']>;
  outgoingUnits?: InputMaybe<Scalars['Float']['input']>;
  requestedQuantity?: InputMaybe<Scalars['Float']['input']>;
  stockOnHand?: InputMaybe<Scalars['Float']['input']>;
  supplyQuantity?: InputMaybe<Scalars['Float']['input']>;
};

export type UpdateResponseRequisitionLineResponse =
  | RequisitionLineNode
  | UpdateResponseRequisitionLineError;

export type UpdateResponseRequisitionResponse =
  | RequisitionNode
  | UpdateResponseRequisitionError;

export enum UpdateResponseRequisitionStatusInput {
  Finalised = 'FINALISED',
}

export type UpdateResult = {
  __typename: 'UpdateResult';
  logo?: Maybe<Scalars['String']['output']>;
  theme?: Maybe<Scalars['String']['output']>;
};

export type UpdateReturnOtherPartyErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpdateRnRFormInput = {
  comment?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['String']['input'];
  lines: Array<UpdateRnRFormLineInput>;
  theirReference?: InputMaybe<Scalars['String']['input']>;
};

export type UpdateRnRFormLineInput = {
  adjustedQuantityConsumed: Scalars['Float']['input'];
  adjustments?: InputMaybe<Scalars['Float']['input']>;
  averageMonthlyConsumption: Scalars['Float']['input'];
  calculatedRequestedQuantity: Scalars['Float']['input'];
  comment?: InputMaybe<Scalars['String']['input']>;
  confirmed: Scalars['Boolean']['input'];
  enteredRequestedQuantity?: InputMaybe<Scalars['Float']['input']>;
  expiryDate?: InputMaybe<Scalars['NaiveDate']['input']>;
  finalBalance: Scalars['Float']['input'];
  id: Scalars['String']['input'];
  initialBalance: Scalars['Float']['input'];
  losses?: InputMaybe<Scalars['Float']['input']>;
  lowStock: LowStockStatus;
  maximumQuantity: Scalars['Float']['input'];
  minimumQuantity: Scalars['Float']['input'];
  quantityConsumed?: InputMaybe<Scalars['Float']['input']>;
  quantityReceived?: InputMaybe<Scalars['Float']['input']>;
  stockOutDuration: Scalars['Int']['input'];
};

export type UpdateRnRFormResponse = RnRFormNode;

export type UpdateSensorError = {
  __typename: 'UpdateSensorError';
  error: UpdateSensorErrorInterface;
};

export type UpdateSensorErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpdateSensorInput = {
  id: Scalars['String']['input'];
  isActive?: InputMaybe<Scalars['Boolean']['input']>;
  locationId?: InputMaybe<NullableStringUpdate>;
  name?: InputMaybe<Scalars['String']['input']>;
};

export type UpdateSensorResponse = SensorNode | UpdateSensorError;

export type UpdateStockLineError = {
  __typename: 'UpdateStockLineError';
  error: UpdateStockLineErrorInterface;
};

export type UpdateStockLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpdateStockLineInput = {
  /** Empty barcode will unlink barcode from StockLine */
  barcode?: InputMaybe<Scalars['String']['input']>;
  batch?: InputMaybe<Scalars['String']['input']>;
  campaignId?: InputMaybe<NullableStringUpdate>;
  costPricePerPack?: InputMaybe<Scalars['Float']['input']>;
  donorId?: InputMaybe<NullableStringUpdate>;
  expiryDate?: InputMaybe<NullableDateUpdate>;
  id: Scalars['String']['input'];
  itemVariantId?: InputMaybe<NullableStringUpdate>;
  location?: InputMaybe<NullableStringUpdate>;
  manufactureDate?: InputMaybe<NullableDateUpdate>;
  manufacturerId?: InputMaybe<NullableStringUpdate>;
  onHold?: InputMaybe<Scalars['Boolean']['input']>;
  programId?: InputMaybe<NullableStringUpdate>;
  sellPricePerPack?: InputMaybe<Scalars['Float']['input']>;
  volumePerPack?: InputMaybe<Scalars['Float']['input']>;
  vvmStatusId?: InputMaybe<Scalars['String']['input']>;
};

export type UpdateStockLineLineResponse = StockLineNode | UpdateStockLineError;

export type UpdateStockRelocationError = {
  __typename: 'UpdateStockRelocationError';
  error: UpdateStockRelocationErrorInterface;
};

export type UpdateStockRelocationErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpdateStockRelocationInput = {
  comment?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['String']['input'];
  status?: InputMaybe<StockRelocationNodeStatus>;
};

export type UpdateStockRelocationResponse =
  | StockRelocationNode
  | UpdateStockRelocationError;

export type UpdateStocktakeError = {
  __typename: 'UpdateStocktakeError';
  error: UpdateStocktakeErrorInterface;
};

export type UpdateStocktakeErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpdateStocktakeInput = {
  comment?: InputMaybe<Scalars['String']['input']>;
  countedBy?: InputMaybe<Scalars['String']['input']>;
  description?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['String']['input'];
  isLocked?: InputMaybe<Scalars['Boolean']['input']>;
  status?: InputMaybe<UpdateStocktakeStatusInput>;
  stocktakeDate?: InputMaybe<Scalars['NaiveDate']['input']>;
  verifiedBy?: InputMaybe<Scalars['String']['input']>;
};

export type UpdateStocktakeLineError = {
  __typename: 'UpdateStocktakeLineError';
  error: UpdateStocktakeLineErrorInterface;
};

export type UpdateStocktakeLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpdateStocktakeLineInput = {
  batch?: InputMaybe<Scalars['String']['input']>;
  campaignId?: InputMaybe<NullableStringUpdate>;
  comment?: InputMaybe<Scalars['String']['input']>;
  costPricePerPack?: InputMaybe<Scalars['Float']['input']>;
  countedNumberOfPacks?: InputMaybe<Scalars['Float']['input']>;
  donorId?: InputMaybe<NullableStringUpdate>;
  expiryDate?: InputMaybe<NullableDateUpdate>;
  id: Scalars['String']['input'];
  /** @deprecated Since 2.8.0. Use reason_option_id */
  inventoryAdjustmentReasonId?: InputMaybe<Scalars['String']['input']>;
  itemVariantId?: InputMaybe<NullableStringUpdate>;
  location?: InputMaybe<NullableStringUpdate>;
  manufactureDate?: InputMaybe<NullableDateUpdate>;
  manufacturerId?: InputMaybe<NullableStringUpdate>;
  note?: InputMaybe<Scalars['String']['input']>;
  packSize?: InputMaybe<Scalars['Float']['input']>;
  programId?: InputMaybe<NullableStringUpdate>;
  reasonOptionId?: InputMaybe<Scalars['String']['input']>;
  sellPricePerPack?: InputMaybe<Scalars['Float']['input']>;
  snapshotNumberOfPacks?: InputMaybe<Scalars['Float']['input']>;
  volumePerPack?: InputMaybe<Scalars['Float']['input']>;
  vvmStatusId?: InputMaybe<NullableStringUpdate>;
};

export type UpdateStocktakeLineResponse =
  | StocktakeLineNode
  | UpdateStocktakeLineError;

export type UpdateStocktakeLineResponseWithId = {
  __typename: 'UpdateStocktakeLineResponseWithId';
  id: Scalars['String']['output'];
  response: UpdateStocktakeLineResponse;
};

export type UpdateStocktakeResponse = StocktakeNode | UpdateStocktakeError;

export type UpdateStocktakeResponseWithId = {
  __typename: 'UpdateStocktakeResponseWithId';
  id: Scalars['String']['output'];
  response: UpdateStocktakeResponse;
};

export enum UpdateStocktakeStatusInput {
  Finalised = 'FINALISED',
}

export type UpdateSupplierReturnInput = {
  colour?: InputMaybe<Scalars['String']['input']>;
  comment?: InputMaybe<Scalars['String']['input']>;
  /**
   * Patch of customFields key -> value (JSON object) merged into the
   * invoice's custom properties; a `null` value clears that key, keys absent
   * from the patch are left unchanged.
   */
  customFields?: InputMaybe<Scalars['JSON']['input']>;
  id: Scalars['String']['input'];
  onHold?: InputMaybe<Scalars['Boolean']['input']>;
  status?: InputMaybe<UpdateSupplierReturnStatusInput>;
  theirReference?: InputMaybe<Scalars['String']['input']>;
  transportReference?: InputMaybe<Scalars['String']['input']>;
};

export type UpdateSupplierReturnLinesInput = {
  supplierReturnId: Scalars['String']['input'];
  supplierReturnLines: Array<SupplierReturnLineInput>;
};

export type UpdateSupplierReturnLinesResponse = InvoiceNode;

export type UpdateSupplierReturnOtherPartyError = {
  __typename: 'UpdateSupplierReturnOtherPartyError';
  error: UpdateReturnOtherPartyErrorInterface;
};

export type UpdateSupplierReturnOtherPartyInput = {
  id: Scalars['String']['input'];
  otherPartyId?: InputMaybe<Scalars['String']['input']>;
};

export type UpdateSupplierReturnOtherPartyResponse =
  | InvoiceNode
  | UpdateSupplierReturnOtherPartyError;

export type UpdateSupplierReturnResponse = InvoiceNode;

export enum UpdateSupplierReturnStatusInput {
  Picked = 'PICKED',
  Shipped = 'SHIPPED',
}

export type UpdateSyncSettingsResponse =
  | SyncErrorNode
  | SyncErrorV7Node
  | SyncSettingsNode;

export type UpdateTemperatureBreachInput = {
  comment?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['String']['input'];
  unacknowledged: Scalars['Boolean']['input'];
};

export type UpdateTemperatureBreachResponse = TemperatureBreachNode;

export type UpdateTenderAdvertisingRouteError = {
  __typename: 'UpdateTenderAdvertisingRouteError';
  error: UpdateTenderAdvertisingRouteErrorInterface;
};

export type UpdateTenderAdvertisingRouteErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpdateTenderAdvertisingRouteInput = {
  advertisingRoute: TenderAdvertisingRoute;
  tenderId: Scalars['String']['input'];
};

export type UpdateTenderAdvertisingRouteResponse =
  | TenderNode
  | UpdateTenderAdvertisingRouteError;

export type UpdateTenderError = {
  __typename: 'UpdateTenderError';
  error: UpdateTenderErrorInterface;
};

export type UpdateTenderErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpdateTenderExchangeRatesError = {
  __typename: 'UpdateTenderExchangeRatesError';
  error: UpdateTenderExchangeRatesErrorInterface;
};

export type UpdateTenderExchangeRatesErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpdateTenderExchangeRatesInput = {
  /**
   * The rates to set, at most one for each of the tender's currencies. A currency not listed
   * keeps its rate
   */
  rates: Array<TenderExchangeRateInput>;
  tenderId: Scalars['String']['input'];
};

export type UpdateTenderExchangeRatesResponse =
  | TenderExchangeRatesNode
  | UpdateTenderExchangeRatesError;

/**
 * The plan details. A field left out is not changed; a nullable update with no value clears
 * the field.
 */
export type UpdateTenderInput = {
  contractEndDate?: InputMaybe<NullableDateUpdate>;
  contractPeriodDays?: InputMaybe<NullableIntUpdate>;
  contractPeriodMonths?: InputMaybe<NullableIntUpdate>;
  contractPeriodYears?: InputMaybe<NullableIntUpdate>;
  /**
   * Merged into the tender's custom fields, the category among them; a null value deletes
   * the key
   */
  customFields?: InputMaybe<Scalars['JSON']['input']>;
  description?: InputMaybe<NullableStringUpdate>;
  id: Scalars['String']['input'];
  incoterm?: InputMaybe<NullableIncotermUpdate>;
  method?: InputMaybe<NullableTenderMethodUpdate>;
  notes?: InputMaybe<NullableStringUpdate>;
  plannedAdvertisementDatetime?: InputMaybe<NullableUtcDatetimeUpdate>;
  reference?: InputMaybe<NullableStringUpdate>;
  responseDeadlineDatetime?: InputMaybe<NullableUtcDatetimeUpdate>;
  /** Changing to direct contracting clears the method */
  sourcingType?: InputMaybe<TenderSourcingType>;
  /** Choosing another term clears the contract period and end date */
  term?: InputMaybe<NullableTenderTermUpdate>;
  workflow?: InputMaybe<TenderWorkflow>;
};

export type UpdateTenderLineError = {
  __typename: 'UpdateTenderLineError';
  error: UpdateTenderLineErrorInterface;
};

export type UpdateTenderLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpdateTenderLineEvaluationError = {
  __typename: 'UpdateTenderLineEvaluationError';
  error: UpdateTenderLineEvaluationErrorInterface;
};

export type UpdateTenderLineEvaluationErrorInterface = {
  description: Scalars['String']['output'];
};

/** A change to a tender line's evaluation. A field left out is not changed. */
export type UpdateTenderLineEvaluationInput = {
  /** A missing `value`, or blank text, clears the note */
  evaluationNote?: InputMaybe<NullableStringUpdate>;
  /** The tender line's id */
  id: Scalars['String']['input'];
  /**
   * `true` ranks the line's acceptable quotes by cost again, and the line follows cost from
   * then on
   */
  returnToCostOrder?: InputMaybe<Scalars['Boolean']['input']>;
  tenderId: Scalars['String']['input'];
};

export type UpdateTenderLineEvaluationResponse =
  | TenderEvaluationLineNode
  | UpdateTenderLineEvaluationError;

/**
 * A field left out is not changed; a nullable update with no value clears it. The quantity is
 * replaced as a whole.
 */
export type UpdateTenderLineInput = {
  /** Per unit, in the store's currency */
  estimatedPricePerUnit?: InputMaybe<NullableFloatUpdate>;
  id: Scalars['String']['input'];
  /** Changes until the tender is finalised */
  internalComment?: InputMaybe<NullableStringUpdate>;
  quantity?: InputMaybe<TenderLineQuantityInput>;
  supplyConditions?: InputMaybe<NullableStringUpdate>;
};

export type UpdateTenderLineResponse = TenderLineNode | UpdateTenderLineError;

export type UpdateTenderQuoteError = {
  __typename: 'UpdateTenderQuoteError';
  error: UpdateTenderQuoteErrorInterface;
};

export type UpdateTenderQuoteErrorInterface = {
  description: Scalars['String']['output'];
};

/**
 * A change to one quote's details, with the reason for it. A detail left out is not changed;
 * a nullable update with no value, or blank text, clears an optional detail
 */
export type UpdateTenderQuoteInput = {
  currencyId?: InputMaybe<Scalars['String']['input']>;
  /** Sea, Air or Road, matched ignoring capitals and spaces, or any other method as given */
  deliveryMethod?: InputMaybe<Scalars['String']['input']>;
  /** How long the goods take to arrive, as the supplier gave it */
  deliveryTime?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['String']['input'];
  /** As the supplier wrote it: the quote links to the manufacturer of that name again */
  manufacturer?: InputMaybe<Scalars['String']['input']>;
  offeredNumberOfPacks?: InputMaybe<Scalars['Float']['input']>;
  offeredPackSize?: InputMaybe<Scalars['Float']['input']>;
  /** In the quote's currency */
  pricePerPack?: InputMaybe<Scalars['Float']['input']>;
  /** Why the quote is changed: kept on the quote and in the log */
  reason: Scalars['String']['input'];
  shelfLife?: InputMaybe<Scalars['String']['input']>;
  supplierComment?: InputMaybe<NullableStringUpdate>;
  supplierReference?: InputMaybe<NullableStringUpdate>;
};

export type UpdateTenderQuoteResponse =
  | TenderQuoteNode
  | UpdateTenderQuoteError;

export type UpdateTenderResponse = TenderNode | UpdateTenderError;

export type UpdateTenderSupplierError = {
  __typename: 'UpdateTenderSupplierError';
  error: UpdateTenderSupplierErrorInterface;
};

export type UpdateTenderSupplierErrorInterface = {
  description: Scalars['String']['output'];
};

/**
 * An invited supplier's response details. A field left out is not changed; a nullable update
 * with no value clears it.
 */
export type UpdateTenderSupplierInput = {
  dateResponded?: InputMaybe<NullableDateUpdate>;
  dateSent?: InputMaybe<NullableDateUpdate>;
  id: Scalars['String']['input'];
  /** For staff only */
  notes?: InputMaybe<NullableStringUpdate>;
  supplierComment?: InputMaybe<NullableStringUpdate>;
  supplierReference?: InputMaybe<NullableStringUpdate>;
  validUntilDate?: InputMaybe<NullableDateUpdate>;
};

export type UpdateTenderSupplierResponse =
  | TenderSupplierNode
  | UpdateTenderSupplierError;

export type UpdateVvmStatusLogInput = {
  comment?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['String']['input'];
};

export type UpdateVvmStatusResponse = IdResponse;

export type UpdateVaccinationError = {
  __typename: 'UpdateVaccinationError';
  error: UpdateVaccinationErrorInterface;
};

export type UpdateVaccinationErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpdateVaccinationInput = {
  clinicianId?: InputMaybe<NullableStringUpdate>;
  comment?: InputMaybe<Scalars['String']['input']>;
  facilityFreeText?: InputMaybe<NullableStringUpdate>;
  facilityNameId?: InputMaybe<NullableStringUpdate>;
  given?: InputMaybe<Scalars['Boolean']['input']>;
  id: Scalars['String']['input'];
  itemId?: InputMaybe<NullableStringUpdate>;
  notGivenReason?: InputMaybe<Scalars['String']['input']>;
  stockLineId?: InputMaybe<NullableStringUpdate>;
  updateTransactions?: InputMaybe<Scalars['Boolean']['input']>;
  vaccinationDate?: InputMaybe<Scalars['NaiveDate']['input']>;
};

export type UpdateVaccinationResponse =
  | UpdateVaccinationError
  | VaccinationNode;

export type UpdateVaccineCourseError = {
  __typename: 'UpdateVaccineCourseError';
  error: UpdateVaccineCourseErrorInterface;
};

export type UpdateVaccineCourseErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpdateVaccineCourseInput = {
  /**
   * The average number of doses a person reached gets in a year, for population
   * forecasting. Unchanged when omitted; a null value clears it, counting every dose
   * in the course
   */
  annualDosesPerPerson?: InputMaybe<NullableFloatUpdate>;
  canSkipDose?: InputMaybe<Scalars['Boolean']['input']>;
  coverageRate: Scalars['Float']['input'];
  demographicId?: InputMaybe<Scalars['String']['input']>;
  doses: Array<UpsertVaccineCourseDoseInput>;
  id: Scalars['String']['input'];
  name?: InputMaybe<Scalars['String']['input']>;
  storeConfigs?: InputMaybe<Array<UpsertVaccineCourseStoreConfigInput>>;
  useInGapsCalculations: Scalars['Boolean']['input'];
  vaccineItems: Array<UpsertVaccineCourseItemInput>;
  wastageRate: Scalars['Float']['input'];
};

export type UpdateVaccineCourseResponse =
  | UpdateVaccineCourseError
  | VaccineCourseNode;

export type UpdatedLineDoesNotExist = PurchaseOrderLineError & {
  __typename: 'UpdatedLineDoesNotExist';
  description: Scalars['String']['output'];
};

export type UploadTenderNotConfirmed = UploadTenderToHshErrorInterface & {
  __typename: 'UploadTenderNotConfirmed';
  description: Scalars['String']['output'];
};

export type UploadTenderToHshError = {
  __typename: 'UploadTenderToHshError';
  error: UploadTenderToHshErrorInterface;
};

export type UploadTenderToHshErrorInterface = {
  description: Scalars['String']['output'];
};

export type UploadTenderToHshInput = {
  id: Scalars['String']['input'];
};

export type UploadTenderToHshResponse = TenderNode | UploadTenderToHshError;

export type UploadedPluginError = {
  __typename: 'UploadedPluginError';
  error: UploadedPluginErrorVariant;
};

export enum UploadedPluginErrorVariant {
  CannotParseFile = 'CANNOT_PARSE_FILE',
}

export type UploadedPluginInfoResponse = PluginInfoNode | UploadedPluginError;

export type UpsertAncillaryItemError = {
  __typename: 'UpsertAncillaryItemError';
  error: UpsertAncillaryItemErrorInterface;
};

export type UpsertAncillaryItemErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpsertAncillaryItemInput = {
  ancillaryItemId: Scalars['String']['input'];
  /** Right-hand side of the user-entered `x:y` ratio (ancillary count). */
  ancillaryQuantity: Scalars['Float']['input'];
  excludePrincipalWastage?: InputMaybe<Scalars['Boolean']['input']>;
  id: Scalars['String']['input'];
  itemId: Scalars['String']['input'];
  /** Left-hand side of the user-entered `x:y` ratio (principal count). */
  itemQuantity: Scalars['Float']['input'];
};

export type UpsertAncillaryItemResponse =
  | AncillaryItemNode
  | UpsertAncillaryItemError;

export type UpsertBundledItemError = {
  __typename: 'UpsertBundledItemError';
  error: UpsertBundledItemErrorInterface;
};

export type UpsertBundledItemErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpsertBundledItemInput = {
  bundledItemVariantId: Scalars['String']['input'];
  id: Scalars['String']['input'];
  principalItemVariantId: Scalars['String']['input'];
  ratio: Scalars['Float']['input'];
};

export type UpsertBundledItemResponse =
  | BundledItemNode
  | UpsertBundledItemError;

export type UpsertCampaignError = {
  __typename: 'UpsertCampaignError';
  error: UpsertCampaignErrorInterface;
};

export type UpsertCampaignErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpsertCampaignInput = {
  /** Omit to leave the stored code alone; blank clears it */
  code?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['String']['input'];
  kind?: InputMaybe<CampaignKindNode>;
  name: Scalars['String']['input'];
};

export type UpsertCampaignResponse = CampaignNode | UpsertCampaignError;

export type UpsertItemVariantError = {
  __typename: 'UpsertItemVariantError';
  error: UpsertItemVariantErrorInterface;
};

export type UpsertItemVariantErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpsertItemVariantInput = {
  id: Scalars['String']['input'];
  itemId: Scalars['String']['input'];
  locationTypeId?: InputMaybe<NullableStringUpdate>;
  manufacturerId?: InputMaybe<NullableStringUpdate>;
  name: Scalars['String']['input'];
  packagingVariants: Array<PackagingVariantInput>;
  vvmType?: InputMaybe<NullableStringUpdate>;
};

export type UpsertLogLevelInput = {
  level: LogLevelEnum;
};

export type UpsertLogLevelResponse = {
  __typename: 'UpsertLogLevelResponse';
  level: LogLevelEnum;
};

export type UpsertPackVariantResponse =
  | ItemVariantNode
  | UpsertItemVariantError;

export type UpsertPreferencesInput = {
  adjustForNumberOfDaysOutOfStock?: InputMaybe<Scalars['Boolean']['input']>;
  allowTrackingOfStockByDonor?: InputMaybe<Scalars['Boolean']['input']>;
  askForPatientType?: InputMaybe<Scalars['Boolean']['input']>;
  askForPatientTypeStoreOverride?: InputMaybe<Array<BoolStoreOverrideInput>>;
  authorisePurchaseOrder?: InputMaybe<Scalars['Boolean']['input']>;
  authorisePurchaseOrderStoreOverride?: InputMaybe<
    Array<BoolStoreOverrideInput>
  >;
  backdating?: InputMaybe<BackdatingInput>;
  blindStocktake?: InputMaybe<Array<BoolStorePrefInput>>;
  canChangeTargetMonthsOfStock?: InputMaybe<Array<BoolStorePrefInput>>;
  canConfirmOwnTender?: InputMaybe<Array<BoolStorePrefInput>>;
  canCreateInternalOrderFromARequisition?: InputMaybe<
    Array<BoolStorePrefInput>
  >;
  customTranslations?: InputMaybe<Scalars['JSONObject']['input']>;
  /**
   * v2 custom translations, shape: `language -> namespace -> key -> value`.
   * Passed as a JSON value to avoid nested-map InputObject friction.
   */
  customTranslationsV2?: InputMaybe<Scalars['JSON']['input']>;
  daysInMonth?: InputMaybe<Scalars['Float']['input']>;
  decimalPlacesForNumbers?: InputMaybe<Scalars['Int']['input']>;
  disableManualReturns?: InputMaybe<Array<BoolStorePrefInput>>;
  dispensingScreen?: InputMaybe<DispensingScreenNode>;
  dispensingScreenStoreOverride?: InputMaybe<
    Array<DispensingScreenStoreOverrideInput>
  >;
  displayPopulationBasedForecasting?: InputMaybe<Scalars['Boolean']['input']>;
  doNotPrintPlaceholderLineLabels?: InputMaybe<Array<BoolStorePrefInput>>;
  expiredStockIssueThreshold?: InputMaybe<Scalars['Int']['input']>;
  expiredStockPreventIssue?: InputMaybe<Scalars['Boolean']['input']>;
  externalInboundShipmentLinesMustBeAuthorised?: InputMaybe<
    Array<BoolStorePrefInput>
  >;
  firstThresholdForExpiringItems?: InputMaybe<Array<IntegerStorePrefInput>>;
  genderOptions?: InputMaybe<Array<GenderTypeNode>>;
  globalLogo?: InputMaybe<Scalars['String']['input']>;
  globalTableConfigs?: InputMaybe<Scalars['JSON']['input']>;
  globalTableDefaultConfigs?: InputMaybe<Scalars['JSON']['input']>;
  inboundShipmentAutoVerify?: InputMaybe<Array<BoolStorePrefInput>>;
  invoiceStatusOptions?: InputMaybe<Array<InvoiceStatusOptionsInput>>;
  isGaps?: InputMaybe<Scalars['Boolean']['input']>;
  itemMarginOverridesSupplierMargin?: InputMaybe<Scalars['Boolean']['input']>;
  manageVaccinesInDoses?: InputMaybe<Array<BoolStorePrefInput>>;
  manageVvmStatusForStock?: InputMaybe<Array<BoolStorePrefInput>>;
  numberOfMonthsThresholdToShowLowStockAlertsForProducts?: InputMaybe<
    Array<FloatStorePrefInput>
  >;
  numberOfMonthsThresholdToShowOverStockAlertsForProducts?: InputMaybe<
    Array<FloatStorePrefInput>
  >;
  numberOfMonthsToCheckForConsumptionWhenCalculatingOutOfStockProducts?: InputMaybe<
    Array<IntegerStorePrefInput>
  >;
  orderInPacks?: InputMaybe<Array<BoolStorePrefInput>>;
  preventTransfersMonthsBeforeInitialisation?: InputMaybe<
    Scalars['Int']['input']
  >;
  promptForBatchAndExpiryOnInboundShipments?: InputMaybe<
    Array<BoolStorePrefInput>
  >;
  receivePaymentsFromPrescriptions?: InputMaybe<Scalars['Boolean']['input']>;
  requisitionAutoFinalise?: InputMaybe<Array<BoolStorePrefInput>>;
  secondThresholdForExpiringItems?: InputMaybe<Array<IntegerStorePrefInput>>;
  selectDestinationStoreForAnInternalOrder?: InputMaybe<
    Array<BoolStorePrefInput>
  >;
  showActivityInInternalOrders?: InputMaybe<Array<BoolStorePrefInput>>;
  showContactTracing?: InputMaybe<Scalars['Boolean']['input']>;
  showForecastingInInternalOrders?: InputMaybe<Array<BoolStorePrefInput>>;
  showIndicativePriceInRequisitions?: InputMaybe<Array<BoolStorePrefInput>>;
  sortByVvmStatusThenExpiry?: InputMaybe<Array<BoolStorePrefInput>>;
  startWithUnnamedPatient?: InputMaybe<Scalars['Boolean']['input']>;
  startWithUnnamedPatientStoreOverride?: InputMaybe<
    Array<BoolStoreOverrideInput>
  >;
  storeCustomColour?: InputMaybe<Array<StringStorePrefInput>>;
  syncRecordsDisplayThreshold?: InputMaybe<Scalars['Int']['input']>;
  tenderPriceBlindMethods?: InputMaybe<Array<TenderMethod>>;
  transferStockToInternalCustomersAtCostPrice?: InputMaybe<
    Scalars['Boolean']['input']
  >;
  useSimplifiedMobileUi?: InputMaybe<Array<BoolStorePrefInput>>;
  useUnnamedPatient?: InputMaybe<Scalars['Boolean']['input']>;
  useUnnamedPatientStoreOverride?: InputMaybe<Array<BoolStoreOverrideInput>>;
  warnWhenMissingRecentStocktake?: InputMaybe<
    Array<WarnWhenMissingRecentStocktakeInput>
  >;
  warningForExcessRequest?: InputMaybe<Scalars['Boolean']['input']>;
};

export type UpsertPrescriptionRequestLineInput = {
  id: Scalars['String']['input'];
  itemId: Scalars['String']['input'];
  /** Directions */
  note?: InputMaybe<Scalars['String']['input']>;
  /** Prescribed quantity, in units */
  numberOfUnits: Scalars['Float']['input'];
  prescriptionRequestId: Scalars['String']['input'];
};

export type UpsertPrescriptionRequestLineResponse = PrescriptionRequestLineNode;

export type UpsertSiteError = {
  __typename: 'UpsertSiteError';
  error: UpsertSiteErrorInterface;
};

export type UpsertSiteErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpsertSiteInput = {
  code?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['Int']['input'];
  name: Scalars['String']['input'];
  password?: InputMaybe<Scalars['String']['input']>;
};

export type UpsertSiteResponse = SiteNode | UpsertSiteError;

export type UpsertStockRelocationLineError = {
  __typename: 'UpsertStockRelocationLineError';
  error: UpsertStockRelocationLineErrorInterface;
};

export type UpsertStockRelocationLineErrorInterface = {
  description: Scalars['String']['output'];
};

export type UpsertStockRelocationLineInput = {
  destinationLocationId?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['String']['input'];
  numberOfPacks: Scalars['Float']['input'];
  stockLineId: Scalars['String']['input'];
  stockRelocationId: Scalars['String']['input'];
};

export type UpsertStockRelocationLineResponse =
  | StockRelocationLineNode
  | UpsertStockRelocationLineError;

export type UpsertStockRelocationLineResponseWithId = {
  __typename: 'UpsertStockRelocationLineResponseWithId';
  id: Scalars['String']['output'];
  response: UpsertStockRelocationLineResponse;
};

export type UpsertVaccineCourseDoseInput = {
  customAgeLabel?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['String']['input'];
  label: Scalars['String']['input'];
  maxAge: Scalars['Float']['input'];
  minAge: Scalars['Float']['input'];
  minIntervalDays: Scalars['Int']['input'];
};

export type UpsertVaccineCourseItemInput = {
  id: Scalars['String']['input'];
  itemId: Scalars['String']['input'];
};

export type UpsertVaccineCourseStoreConfigInput = {
  coverageRate?: InputMaybe<NullableFloatUpdate>;
  id: Scalars['String']['input'];
  storeId: Scalars['String']['input'];
  wastageRate?: InputMaybe<NullableFloatUpdate>;
};

export type UseSuggestedQuantityError = {
  __typename: 'UseSuggestedQuantityError';
  error: UseSuggestedQuantityErrorInterface;
};

export type UseSuggestedQuantityErrorInterface = {
  description: Scalars['String']['output'];
};

export type UseSuggestedQuantityInput = {
  requestRequisitionId: Scalars['String']['input'];
};

export type UseSuggestedQuantityResponse =
  | RequisitionLineConnector
  | UseSuggestedQuantityError;

export type UserNode = {
  __typename: 'UserNode';
  defaultStore?: Maybe<UserStoreNode>;
  /** The user's email address */
  email?: Maybe<Scalars['String']['output']>;
  firstName?: Maybe<Scalars['String']['output']>;
  /**
   * How long (in seconds) the user may be inactive before the client should force a re-login.
   * Sourced from server configuration (`server.inactivity_timeout_seconds`); advisory — the
   * server does not enforce it.
   */
  inactivityTimeoutSeconds: Scalars['Int']['output'];
  jobTitle?: Maybe<Scalars['String']['output']>;
  language: LanguageTypeNode;
  lastName?: Maybe<Scalars['String']['output']>;
  permissions: UserStorePermissionConnector;
  phoneNumber?: Maybe<Scalars['String']['output']>;
  stores: UserStoreConnector;
  /**
   * If the user is active but no API call has happened for this long (in seconds), the client
   * should call the refresh endpoint (`refreshToken`) to keep the session alive. Sourced from
   * server configuration (`server.token_refresh_interval_seconds`).
   */
  tokenRefreshIntervalSeconds: Scalars['Int']['output'];
  /** Internal user id */
  userId: Scalars['String']['output'];
  username: Scalars['String']['output'];
};

export type UserNodePermissionsArgs = {
  storeId?: InputMaybe<Scalars['String']['input']>;
};

export enum UserPermission {
  AssetCatalogueItemMutate = 'ASSET_CATALOGUE_ITEM_MUTATE',
  AssetMutate = 'ASSET_MUTATE',
  AssetMutateViaDataMatrix = 'ASSET_MUTATE_VIA_DATA_MATRIX',
  AssetQuery = 'ASSET_QUERY',
  AssetStatusMutate = 'ASSET_STATUS_MUTATE',
  CancelFinalisedInvoices = 'CANCEL_FINALISED_INVOICES',
  ColdChainApi = 'COLD_CHAIN_API',
  CreateRepack = 'CREATE_REPACK',
  CustomerReturnMutate = 'CUSTOMER_RETURN_MUTATE',
  CustomerReturnQuery = 'CUSTOMER_RETURN_QUERY',
  DocumentMutate = 'DOCUMENT_MUTATE',
  DocumentQuery = 'DOCUMENT_QUERY',
  EditCentralData = 'EDIT_CENTRAL_DATA',
  InboundShipmentExternalAuthorise = 'INBOUND_SHIPMENT_EXTERNAL_AUTHORISE',
  InboundShipmentExternalMutate = 'INBOUND_SHIPMENT_EXTERNAL_MUTATE',
  InboundShipmentExternalQuery = 'INBOUND_SHIPMENT_EXTERNAL_QUERY',
  InboundShipmentExternalVerify = 'INBOUND_SHIPMENT_EXTERNAL_VERIFY',
  InboundShipmentMutate = 'INBOUND_SHIPMENT_MUTATE',
  InboundShipmentQuery = 'INBOUND_SHIPMENT_QUERY',
  InboundShipmentVerify = 'INBOUND_SHIPMENT_VERIFY',
  InventoryAdjustmentMutate = 'INVENTORY_ADJUSTMENT_MUTATE',
  ItemMutate = 'ITEM_MUTATE',
  ItemNamesCodesAndUnitsMutate = 'ITEM_NAMES_CODES_AND_UNITS_MUTATE',
  LocationMutate = 'LOCATION_MUTATE',
  LogQuery = 'LOG_QUERY',
  MutateClinician = 'MUTATE_CLINICIAN',
  NamePropertiesMutate = 'NAME_PROPERTIES_MUTATE',
  OutboundShipmentMutate = 'OUTBOUND_SHIPMENT_MUTATE',
  OutboundShipmentQuery = 'OUTBOUND_SHIPMENT_QUERY',
  PatientMutate = 'PATIENT_MUTATE',
  PatientQuery = 'PATIENT_QUERY',
  PrescriptionMutate = 'PRESCRIPTION_MUTATE',
  PrescriptionQuery = 'PRESCRIPTION_QUERY',
  PrescriptionRequestMutate = 'PRESCRIPTION_REQUEST_MUTATE',
  PrescriptionRequestQuery = 'PRESCRIPTION_REQUEST_QUERY',
  PurchaseOrderAuthorise = 'PURCHASE_ORDER_AUTHORISE',
  PurchaseOrderFinalise = 'PURCHASE_ORDER_FINALISE',
  PurchaseOrderMutate = 'PURCHASE_ORDER_MUTATE',
  PurchaseOrderQuery = 'PURCHASE_ORDER_QUERY',
  Report = 'REPORT',
  RequisitionCreateOutboundShipment = 'REQUISITION_CREATE_OUTBOUND_SHIPMENT',
  RequisitionMutate = 'REQUISITION_MUTATE',
  RequisitionQuery = 'REQUISITION_QUERY',
  RequisitionSend = 'REQUISITION_SEND',
  RnrFormMutate = 'RNR_FORM_MUTATE',
  RnrFormQuery = 'RNR_FORM_QUERY',
  SensorMutate = 'SENSOR_MUTATE',
  SensorQuery = 'SENSOR_QUERY',
  ServerAdmin = 'SERVER_ADMIN',
  StocktakeMutate = 'STOCKTAKE_MUTATE',
  StocktakeQuery = 'STOCKTAKE_QUERY',
  StockLineMutate = 'STOCK_LINE_MUTATE',
  StockLineQuery = 'STOCK_LINE_QUERY',
  StoreAccess = 'STORE_ACCESS',
  SupplierReturnMutate = 'SUPPLIER_RETURN_MUTATE',
  SupplierReturnQuery = 'SUPPLIER_RETURN_QUERY',
  TemperatureBreachQuery = 'TEMPERATURE_BREACH_QUERY',
  TemperatureLogQuery = 'TEMPERATURE_LOG_QUERY',
  TenderConfirm = 'TENDER_CONFIRM',
  TenderContractQuery = 'TENDER_CONTRACT_QUERY',
  TenderMutate = 'TENDER_MUTATE',
  TenderQuery = 'TENDER_QUERY',
  TenderQuoteMutate = 'TENDER_QUOTE_MUTATE',
  TenderQuoteQuery = 'TENDER_QUOTE_QUERY',
  ViewAndEditVvmStatus = 'VIEW_AND_EDIT_VVM_STATUS',
}

export type UserResponse = UserNode;

export type UserStoreConnector = {
  __typename: 'UserStoreConnector';
  nodes: Array<UserStoreNode>;
  totalCount: Scalars['Int']['output'];
};

export type UserStoreNode = {
  __typename: 'UserStoreNode';
  code: Scalars['String']['output'];
  createdDate?: Maybe<Scalars['NaiveDate']['output']>;
  homeCurrencyCode?: Maybe<Scalars['String']['output']>;
  id: Scalars['String']['output'];
  isDisabled: Scalars['Boolean']['output'];
  name: Scalars['String']['output'];
  nameId: Scalars['String']['output'];
  preferences: StorePreferenceNode;
  storeMode: StoreModeNodeType;
};

export type UserStorePermissionConnector = {
  __typename: 'UserStorePermissionConnector';
  nodes: Array<UserStorePermissionNode>;
  totalCount: Scalars['Int']['output'];
};

export type UserStorePermissionNode = {
  __typename: 'UserStorePermissionNode';
  context: Array<Scalars['String']['output']>;
  permissions: Array<UserPermission>;
  storeId: Scalars['String']['output'];
};

export type VaccinationCardItemNode = {
  __typename: 'VaccinationCardItemNode';
  batch?: Maybe<Scalars['String']['output']>;
  canSkipDose: Scalars['Boolean']['output'];
  customAgeLabel?: Maybe<Scalars['String']['output']>;
  facilityName?: Maybe<Scalars['String']['output']>;
  given?: Maybe<Scalars['Boolean']['output']>;
  id: Scalars['String']['output'];
  label: Scalars['String']['output'];
  maxAgeMonths: Scalars['Float']['output'];
  minAgeMonths: Scalars['Float']['output'];
  minIntervalDays: Scalars['Int']['output'];
  status?: Maybe<VaccinationCardItemNodeStatus>;
  stockLine?: Maybe<StockLineNode>;
  suggestedDate?: Maybe<Scalars['NaiveDate']['output']>;
  vaccinationDate?: Maybe<Scalars['NaiveDate']['output']>;
  vaccinationId?: Maybe<Scalars['String']['output']>;
  vaccineCourseDoseId: Scalars['String']['output'];
  vaccineCourseId: Scalars['String']['output'];
};

export type VaccinationCardItemNodeFacilityNameArgs = {
  storeId: Scalars['String']['input'];
};

export enum VaccinationCardItemNodeStatus {
  Given = 'GIVEN',
  Late = 'LATE',
  NotGiven = 'NOT_GIVEN',
  Pending = 'PENDING',
}

export type VaccinationCardNode = {
  __typename: 'VaccinationCardNode';
  enrolmentStoreId?: Maybe<Scalars['String']['output']>;
  id: Scalars['String']['output'];
  items: Array<VaccinationCardItemNode>;
  patientFirstName?: Maybe<Scalars['String']['output']>;
  patientLastName?: Maybe<Scalars['String']['output']>;
  programName: Scalars['String']['output'];
};

export type VaccinationCardResponse = NodeError | VaccinationCardNode;

export type VaccinationNode = {
  __typename: 'VaccinationNode';
  clinician?: Maybe<ClinicianNode>;
  clinicianId?: Maybe<Scalars['String']['output']>;
  comment?: Maybe<Scalars['String']['output']>;
  facilityFreeText?: Maybe<Scalars['String']['output']>;
  facilityName?: Maybe<Scalars['String']['output']>;
  facilityNameId?: Maybe<Scalars['String']['output']>;
  given: Scalars['Boolean']['output'];
  givenStoreId?: Maybe<Scalars['String']['output']>;
  id: Scalars['String']['output'];
  invoice?: Maybe<InvoiceNode>;
  invoiceId?: Maybe<Scalars['String']['output']>;
  item?: Maybe<ItemNode>;
  notGivenReason?: Maybe<Scalars['String']['output']>;
  stockLine?: Maybe<StockLineNode>;
  vaccinationDate: Scalars['NaiveDate']['output'];
};

export type VaccineCourseConnector = {
  __typename: 'VaccineCourseConnector';
  nodes: Array<VaccineCourseNode>;
  totalCount: Scalars['Int']['output'];
};

export type VaccineCourseDoseNode = {
  __typename: 'VaccineCourseDoseNode';
  customAgeLabel?: Maybe<Scalars['String']['output']>;
  id: Scalars['String']['output'];
  label: Scalars['String']['output'];
  maxAgeMonths: Scalars['Float']['output'];
  minAgeMonths: Scalars['Float']['output'];
  minIntervalDays: Scalars['Int']['output'];
  /** Will return deleted vaccine courses as well, to support display of existing vaccinations. */
  vaccineCourse: VaccineCourseNode;
};

export type VaccineCourseDoseResponse = NodeError | VaccineCourseDoseNode;

export type VaccineCourseFilterInput = {
  id?: InputMaybe<EqualFilterStringInput>;
  name?: InputMaybe<StringFilterInput>;
  programId?: InputMaybe<EqualFilterStringInput>;
};

export type VaccineCourseInUse = DeleteVaccineCourseErrorInterface & {
  __typename: 'VaccineCourseInUse';
  description: Scalars['String']['output'];
};

export type VaccineCourseItemNode = {
  __typename: 'VaccineCourseItemNode';
  id: Scalars['String']['output'];
  itemId: Scalars['String']['output'];
  name: Scalars['String']['output'];
};

export type VaccineCourseMutations = {
  __typename: 'VaccineCourseMutations';
  deleteVaccineCourse: DeleteVaccineCourseResponse;
  insertVaccineCourse: InsertVaccineCourseResponse;
  updateVaccineCourse: UpdateVaccineCourseResponse;
};

export type VaccineCourseMutationsDeleteVaccineCourseArgs = {
  vaccineCourseId: Scalars['String']['input'];
};

export type VaccineCourseMutationsInsertVaccineCourseArgs = {
  input: InsertVaccineCourseInput;
  storeId: Scalars['String']['input'];
};

export type VaccineCourseMutationsUpdateVaccineCourseArgs = {
  input: UpdateVaccineCourseInput;
  storeId: Scalars['String']['input'];
};

export type VaccineCourseNode = {
  __typename: 'VaccineCourseNode';
  /**
   * The average number of doses a person reached gets in a year, for population
   * forecasting. Null counts every dose in the course
   */
  annualDosesPerPerson?: Maybe<Scalars['Float']['output']>;
  canSkipDose: Scalars['Boolean']['output'];
  coverageRate: Scalars['Float']['output'];
  demographic?: Maybe<DemographicNode>;
  demographicId?: Maybe<Scalars['String']['output']>;
  id: Scalars['String']['output'];
  name: Scalars['String']['output'];
  programId: Scalars['String']['output'];
  storeConfigs?: Maybe<Array<VaccineCourseStoreConfigNode>>;
  useInGapsCalculations: Scalars['Boolean']['output'];
  vaccineCourseDoses?: Maybe<Array<VaccineCourseDoseNode>>;
  vaccineCourseItems?: Maybe<Array<VaccineCourseItemNode>>;
  wastageRate: Scalars['Float']['output'];
};

export type VaccineCourseResponse = NodeError | VaccineCourseNode;

export enum VaccineCourseSortFieldInput {
  Name = 'name',
}

export type VaccineCourseSortInput = {
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  key: VaccineCourseSortFieldInput;
};

export type VaccineCourseStoreConfigNode = {
  __typename: 'VaccineCourseStoreConfigNode';
  coverageRate?: Maybe<Scalars['Float']['output']>;
  id: Scalars['String']['output'];
  storeId: Scalars['String']['output'];
  vaccineCourseId: Scalars['String']['output'];
  wastageRate?: Maybe<Scalars['Float']['output']>;
};

export type VaccineCoursesResponse = VaccineCourseConnector;

export type VaccineDosesInUse = UpdateVaccineCourseErrorInterface & {
  __typename: 'VaccineDosesInUse';
  description: Scalars['String']['output'];
};

export type ValidUntilDateNotAfterResponse =
  UpdateTenderSupplierErrorInterface & {
    __typename: 'ValidUntilDateNotAfterResponse';
    description: Scalars['String']['output'];
  };

export type ValueTypeNotCorrect = UpdateIndicatorValueErrorInterface & {
  __typename: 'ValueTypeNotCorrect';
  description: Scalars['String']['output'];
};

export enum VenCategoryType {
  E = 'E',
  N = 'N',
  NotAssigned = 'NOT_ASSIGNED',
  V = 'V',
}

export type VvmstatusConnector = {
  __typename: 'VvmstatusConnector';
  nodes: Array<VvmstatusNode>;
};

export type VvmstatusLogConnector = {
  __typename: 'VvmstatusLogConnector';
  nodes: Array<VvmstatusLogNode>;
};

export type VvmstatusLogNode = {
  __typename: 'VvmstatusLogNode';
  comment?: Maybe<Scalars['String']['output']>;
  createdDatetime: Scalars['DateTime']['output'];
  id: Scalars['String']['output'];
  invoiceLineId?: Maybe<Scalars['String']['output']>;
  status?: Maybe<VvmstatusNode>;
  stockLine?: Maybe<StockLineNode>;
  user?: Maybe<UserNode>;
};

export type VvmstatusLogResponse = VvmstatusLogConnector;

export type VvmstatusNode = {
  __typename: 'VvmstatusNode';
  code: Scalars['String']['output'];
  description: Scalars['String']['output'];
  id: Scalars['String']['output'];
  isActive: Scalars['Boolean']['output'];
  priority: Scalars['Int']['output'];
  reasonId?: Maybe<Scalars['String']['output']>;
  unusable: Scalars['Boolean']['output'];
};

export type VvmstatusesResponse = VvmstatusConnector;

export type WarnWhenMissingRecentStocktakeDataInput = {
  enabled: Scalars['Boolean']['input'];
  maxAge: Scalars['Int']['input'];
  minItems: Scalars['Int']['input'];
};

export type WarnWhenMissingRecentStocktakeDataNode = {
  __typename: 'WarnWhenMissingRecentStocktakeDataNode';
  enabled: Scalars['Boolean']['output'];
  maxAge: Scalars['Int']['output'];
  minItems: Scalars['Int']['output'];
};

export type WarnWhenMissingRecentStocktakeInput = {
  storeId: Scalars['String']['input'];
  value: WarnWhenMissingRecentStocktakeDataInput;
};

export type WarningNode = {
  __typename: 'WarningNode';
  code: Scalars['String']['output'];
  id: Scalars['String']['output'];
  itemId: Scalars['String']['output'];
  priority: Scalars['Boolean']['output'];
  warningId: Scalars['String']['output'];
  warningText: Scalars['String']['output'];
};
