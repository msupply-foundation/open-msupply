use async_graphql::*;
use graphql_core::{
    ContextExt,
    generic_filters::{
        DateFilterInput, DatetimeFilterInput, EqualFilterBigFloatingNumberInput,
        EqualFilterStringInput, StringFilterInput,
    },
    generic_inputs::{PrintReportSortInput, report_sort_to_typed_sort},
    map_filter,
    pagination::PaginationInput,
    standard_graphql_error::{StandardGraphqlError, list_error_to_gql_err, validate_auth},
};
use graphql_types::types::{
    DraftStockOutItemData, EqualFilterInvoiceStatusInput, EqualFilterInvoiceTypeInput,
    InvoiceLineConnector, InvoiceLineNodeType,
};
use repository::{
    DateFilter, DatetimeFilter, EqualFilter, InvoiceLineFilter, InvoiceLineSort,
    InvoiceLineSortField, InvoiceLineType, InvoiceRow, InvoiceRowRepository, InvoiceStatus,
    InvoiceType, PaginationOption, RepositoryError, StorageConnection, StringFilter,
};
use service::{
    auth::{Resource, ResourceAccessRequest},
    invoice_line::query::GetInvoiceLinesError,
};

#[derive(InputObject, Clone)]
pub struct EqualFilterInvoiceLineTypeInput {
    pub equal_to: Option<InvoiceLineNodeType>,
    pub equal_any: Option<Vec<InvoiceLineNodeType>>,
    pub not_equal_to: Option<InvoiceLineNodeType>,
    pub not_equal_all: Option<Vec<InvoiceLineNodeType>>,
}

#[derive(InputObject, Clone)]
pub struct InvoiceLineFilterInput {
    pub id: Option<EqualFilterStringInput>,
    pub store_id: Option<EqualFilterStringInput>,
    pub invoice_id: Option<EqualFilterStringInput>,
    pub location_id: Option<EqualFilterStringInput>,
    pub item_id: Option<EqualFilterStringInput>,
    /// Matches on item code OR item name
    pub item_code_or_name: Option<StringFilterInput>,
    pub r#type: Option<EqualFilterInvoiceLineTypeInput>,
    pub requisition_id: Option<EqualFilterStringInput>,
    pub number_of_packs: Option<EqualFilterBigFloatingNumberInput>,
    pub invoice_type: Option<EqualFilterInvoiceTypeInput>,
    pub invoice_status: Option<EqualFilterInvoiceStatusInput>,
    pub stock_line_id: Option<EqualFilterStringInput>,
    pub reason_option: Option<EqualFilterStringInput>,
    #[graphql(deprecation = "Since 2.8.0. Use reason_option")]
    pub inventory_adjustment_reason: Option<EqualFilterStringInput>,
    pub verified_datetime: Option<DatetimeFilterInput>,
    pub program_id: Option<EqualFilterStringInput>,
    pub is_program_invoice: Option<bool>,
    pub batch: Option<StringFilterInput>,
    pub expiry_date: Option<DateFilterInput>,
    pub location_code: Option<StringFilterInput>,
    pub manufacture_date: Option<DateFilterInput>,
}

impl From<InvoiceLineFilterInput> for InvoiceLineFilter {
    fn from(f: InvoiceLineFilterInput) -> Self {
        InvoiceLineFilter {
            id: f.id.map(EqualFilter::from),
            store_id: f.store_id.map(EqualFilter::from),
            invoice_id: f.invoice_id.map(EqualFilter::from),
            location_id: f.location_id.map(EqualFilter::from),
            item_id: f.item_id.map(EqualFilter::from),
            item_code_or_name: f.item_code_or_name.map(StringFilter::from),
            r#type: f.r#type.map(|t| map_filter!(t, InvoiceLineType::from)),
            requisition_id: f.requisition_id.map(EqualFilter::from),
            number_of_packs: f.number_of_packs.map(|t| map_filter!(t, f64::from)),
            invoice_type: f.invoice_type.map(|t| map_filter!(t, InvoiceType::from)),
            invoice_status: f
                .invoice_status
                .map(|t| map_filter!(t, InvoiceStatus::from)),
            stock_line_id: f.stock_line_id.map(EqualFilter::from),
            verified_datetime: f.verified_datetime.map(DatetimeFilter::from),
            reason_option: f
                .reason_option
                .map(EqualFilter::from)
                .or(f.inventory_adjustment_reason.map(EqualFilter::from)),
            program_id: f.program_id.map(EqualFilter::from),
            is_program_invoice: f.is_program_invoice,
            purchase_order_line_id: None,
            picked_datetime: None,
            delivered_datetime: None,
            has_prescribed_quantity: None,
            has_note: None,
            batch: f.batch.map(StringFilterInput::into),
            expiry_date: f.expiry_date.map(DateFilter::from),
            location_code: f.location_code.map(StringFilterInput::into),
            manufacture_date: f.manufacture_date.map(DateFilter::from),
        }
    }
}

#[derive(Enum, Copy, Clone, PartialEq, Eq, serde::Serialize, strum::EnumIter)]
#[serde(rename_all = "lowercase")]
#[graphql(rename_items = "camelCase")]
#[graphql(remote = "repository::db_diesel::invoice_line::InvoiceLineSortField")]
pub enum InvoiceLineSortFieldInput {
    ItemCode,
    ItemName,
    /// Invoice line batch
    Batch,
    /// Invoice line expiry date
    ExpiryDate,
    /// Invoice line pack size
    PackSize,
    /// Invoice line item stock location name
    LocationName,
    /// Invoice line manufacture date
    ManufactureDate,
    /// Units requested for the line's item on the invoice's linked requisition
    RequestedQuantity,
}

#[derive(InputObject)]
pub struct InvoiceLineSortInput {
    /// Sort query result by `key`
    pub key: InvoiceLineSortFieldInput,
    /// Sort query result is sorted descending or ascending (if not provided the default is
    /// ascending)
    pub desc: Option<bool>,
}

impl InvoiceLineSortInput {
    pub fn to_domain(self) -> InvoiceLineSort {
        InvoiceLineSort {
            key: InvoiceLineSortField::from(self.key),
            desc: self.desc,
        }
    }
}

#[derive(Union)]
pub enum InvoiceLinesResponse {
    Response(InvoiceLineConnector),
}

pub fn invoice_lines(
    ctx: &Context<'_>,
    store_id: &str,
    page: Option<PaginationInput>,
    filter: Option<InvoiceLineFilterInput>,
    sort: Option<Vec<InvoiceLineSortInput>>,
    report_sort: Option<PrintReportSortInput>,
) -> Result<InvoiceLinesResponse> {
    let filter = filter.map(InvoiceLineFilter::from);

    // The view permission for each kind of invoice whose lines the filter can return (#2603)
    let mut resources = {
        let connection = ctx.service_provider().connection()?;
        invoice_lines_resources(&connection, store_id, filter.as_ref())?
    }
    .into_iter();
    let check = |resource| {
        validate_auth(
            ctx,
            &ResourceAccessRequest {
                resource,
                store_id: Some(store_id.to_string()),
                require_central_standalone: false,
            },
        )
    };
    let user = check(resources.next().unwrap_or(Resource::QueryInvoice))?;
    for resource in resources {
        check(resource)?;
    }

    let service_provider = ctx.service_provider();
    let service_ctx = service_provider.context(store_id.to_string(), user.user_id)?;
    let service = &service_provider.invoice_line_service;

    let sort = report_sort_to_typed_sort(report_sort)
        .map(|(key, desc)| InvoiceLineSortInput { key, desc })
        .or_else(|| sort.and_then(|mut sort_list| sort_list.pop()));

    let invoice_lines = service.get_invoice_lines(
        &service_ctx,
        store_id,
        page.map(PaginationOption::from),
        filter,
        sort.map(|s| s.to_domain()),
    );

    if let Ok(invoice_lines) = invoice_lines {
        Ok(InvoiceLinesResponse::Response(
            InvoiceLineConnector::from_domain(invoice_lines),
        ))
    } else {
        let err = invoice_lines.unwrap_err();
        let formatted_error = format!("{err:#?}");
        let graphql_error = match err {
            GetInvoiceLinesError::DatabaseError(err) => err.into(),
            GetInvoiceLinesError::InvalidStore => {
                StandardGraphqlError::BadUserInput(formatted_error)
            }
            GetInvoiceLinesError::InvalidInvoice => {
                StandardGraphqlError::BadUserInput(formatted_error)
            }
            GetInvoiceLinesError::ListError(err) => return Err(list_error_to_gql_err(err)),
        };
        Err(graphql_error.extend())
    }
}

/// The view permission for one invoice. An inbound shipment from a purchase order is an
/// external inbound shipment, as the `invoice` query's `INBOUND_SHIPMENT_EXTERNAL` type is.
/// Inventory adjustments and repacks are viewed with the stock line they change.
pub fn invoice_view_resource(invoice: &InvoiceRow) -> Resource {
    match invoice.r#type {
        InvoiceType::InboundShipment if invoice.purchase_order_id.is_some() => {
            Resource::QueryInboundShipmentExternal
        }
        InvoiceType::InboundShipment => Resource::QueryInboundShipment,
        InvoiceType::OutboundShipment => Resource::QueryOutboundShipment,
        InvoiceType::Prescription => Resource::QueryPrescription,
        InvoiceType::SupplierReturn => Resource::QuerySupplierReturn,
        InvoiceType::CustomerReturn => Resource::QueryCustomerReturn,
        InvoiceType::InventoryAddition | InvoiceType::InventoryReduction | InvoiceType::Repack => {
            Resource::QueryStockLine
        }
    }
}

/// The view permission for every invoice of a type. An inbound shipment type covers
/// external ones too, so it needs both inbound permissions.
fn invoice_type_view_resources(invoice_type: &InvoiceType) -> Vec<Resource> {
    match invoice_type {
        InvoiceType::InboundShipment => vec![
            Resource::QueryInboundShipment,
            Resource::QueryInboundShipmentExternal,
        ],
        InvoiceType::OutboundShipment => vec![Resource::QueryOutboundShipment],
        InvoiceType::Prescription => vec![Resource::QueryPrescription],
        InvoiceType::SupplierReturn => vec![Resource::QuerySupplierReturn],
        InvoiceType::CustomerReturn => vec![Resource::QueryCustomerReturn],
        InvoiceType::InventoryAddition | InvoiceType::InventoryReduction | InvoiceType::Repack => {
            vec![Resource::QueryStockLine]
        }
    }
}

/// The values an equal filter limits a field to, or None when it doesn't limit it to a set.
fn equal_values<T: Clone>(filter: Option<&EqualFilter<T>>) -> Option<Vec<T>> {
    let filter = filter?;
    let mut values: Vec<T> = filter.equal_to.iter().cloned().collect();
    values.extend(filter.equal_any.iter().flatten().cloned());
    (filter.equal_to.is_some() || filter.equal_any.is_some()).then_some(values)
}

/// The permissions `invoiceLines` needs: the view permission for each kind of invoice whose
/// lines the filter can return. A filter naming invoices needs each one's permission; one
/// naming invoice types needs each type's; anything else could return any line, so it needs
/// every invoice view permission. Only invoices in `store_id` count: an ID from another store
/// has no lines here, and checking its own permission would show what kind of record it is.
pub fn invoice_lines_resources(
    connection: &StorageConnection,
    store_id: &str,
    filter: Option<&InvoiceLineFilter>,
) -> Result<Vec<Resource>, RepositoryError> {
    let mut resources: Vec<Resource> = Vec::new();
    let mut add = |resource: Resource| {
        if !resources.contains(&resource) {
            resources.push(resource);
        }
    };

    if let Some(ids) = equal_values(filter.and_then(|f| f.invoice_id.as_ref())) {
        let invoices = InvoiceRowRepository::new(connection).find_many_by_id(&ids)?;
        // The database returns the invoices in no set order (SQLite and Postgres differ), so
        // follow the filter's order: the same call then always checks, and refuses on, the
        // same permission first. An ID that matches no invoice in this store has no lines to
        // show, but an empty set would check nothing, so fall through to the broadest check.
        ids.iter()
            .filter_map(|id| {
                invoices
                    .iter()
                    .find(|invoice| &invoice.id == id && invoice.store_id == store_id)
            })
            .map(invoice_view_resource)
            .for_each(&mut add);
    } else if let Some(types) = equal_values(filter.and_then(|f| f.invoice_type.as_ref())) {
        types
            .iter()
            .flat_map(invoice_type_view_resources)
            .for_each(&mut add);
    }

    if resources.is_empty() {
        resources.push(Resource::QueryInvoice);
    }
    Ok(resources)
}

pub fn draft_outbound_lines(
    ctx: &Context<'_>,
    store_id: &str,
    item_id: &str,
    invoice_id: &str,
) -> Result<DraftStockOutItemData> {
    let user = validate_auth(
        ctx,
        &ResourceAccessRequest {
            resource: Resource::MutateOutboundShipment,
            store_id: Some(store_id.to_string()),
            require_central_standalone: false,
        },
    )?;

    let service_provider = ctx.service_provider();
    let service_ctx = service_provider.context(store_id.to_string(), user.user_id)?;
    let service = &service_provider.invoice_line_service;

    let result = service.get_draft_stock_out_lines(&service_ctx, store_id, item_id, invoice_id);

    if let Ok((draft_lines, item_data)) = result {
        Ok(DraftStockOutItemData {
            lines: draft_lines,
            placeholder_quantity: item_data.placeholder_quantity,
            prescribed_quantity: item_data.prescribed_quantity,
            note: item_data.note,
        })
    } else {
        let err = result.unwrap_err();
        let formatted_error = format!("{err:#?}");
        log::error!("Draft outbound lines generation error: {formatted_error}");
        Err(list_error_to_gql_err(err))
    }
}

#[cfg(test)]
mod test {
    use repository::{
        EqualFilter, InvoiceLineFilter, InvoiceRow, InvoiceType,
        mock::{
            MockData, MockDataInserts, mock_customer_return_a, mock_inbound_shipment_a,
            mock_outbound_shipment_a, mock_prescription_a, mock_purchase_order_a,
            mock_supplier_return_a,
        },
        test_db::setup_all_with_data,
    };
    use service::auth::Resource;

    use super::invoice_lines_resources;

    fn po_inbound() -> InvoiceRow {
        InvoiceRow {
            id: "po_inbound".to_string(),
            purchase_order_id: Some(mock_purchase_order_a().id),
            ..mock_inbound_shipment_a()
        }
    }

    fn repack() -> InvoiceRow {
        InvoiceRow {
            id: "repack".to_string(),
            invoice_number: 9001,
            r#type: InvoiceType::Repack,
            ..mock_outbound_shipment_a()
        }
    }

    fn by_invoice(ids: &[&str]) -> InvoiceLineFilter {
        InvoiceLineFilter::new().invoice_id(EqualFilter::equal_any(
            ids.iter().map(|id| id.to_string()).collect(),
        ))
    }

    // #2603: a record's lines need only the view permission for that kind of record.
    #[actix_rt::test]
    async fn invoice_lines_need_the_view_permission_for_their_invoice() {
        let (_, connection, _, _) = setup_all_with_data(
            "invoice_lines_need_the_view_permission_for_their_invoice",
            MockDataInserts::all(),
            MockData {
                invoices: vec![po_inbound(), repack()],
                ..Default::default()
            },
        )
        .await;
        let resources = |store_id: &str, filter: InvoiceLineFilter| {
            invoice_lines_resources(&connection, store_id, Some(&filter)).unwrap()
        };

        let one_invoice = [
            (mock_inbound_shipment_a(), Resource::QueryInboundShipment),
            (po_inbound(), Resource::QueryInboundShipmentExternal),
            (mock_outbound_shipment_a(), Resource::QueryOutboundShipment),
            (mock_prescription_a(), Resource::QueryPrescription),
            (mock_customer_return_a(), Resource::QueryCustomerReturn),
            (mock_supplier_return_a(), Resource::QuerySupplierReturn),
            (repack(), Resource::QueryStockLine),
        ];
        for (invoice, expected) in one_invoice {
            let filter =
                InvoiceLineFilter::new().invoice_id(EqualFilter::equal_to(invoice.id.clone()));
            assert_eq!(
                resources(&invoice.store_id, filter),
                vec![expected],
                "invoice {}",
                invoice.id
            );
        }

        // Several invoices need each one's permission
        assert_eq!(
            resources(
                "store_a",
                by_invoice(&[
                    &mock_inbound_shipment_a().id,
                    &mock_prescription_a().id,
                    &mock_inbound_shipment_a().id,
                ])
            ),
            vec![Resource::QueryInboundShipment, Resource::QueryPrescription]
        );
        // ...in the order the filter names them, whatever order the database returns
        assert_eq!(
            resources(
                "store_a",
                by_invoice(&[&mock_prescription_a().id, &mock_inbound_shipment_a().id])
            ),
            vec![Resource::QueryPrescription, Resource::QueryInboundShipment]
        );

        // An invoice that doesn't exist falls back to every invoice view permission
        assert_eq!(
            resources("store_a", by_invoice(&["no_such_invoice"])),
            vec![Resource::QueryInvoice]
        );
        // So does another store's invoice, so the check doesn't show what kind of record it is
        assert_eq!(mock_outbound_shipment_a().store_id, "store_b");
        assert_eq!(
            resources("store_a", by_invoice(&[&mock_outbound_shipment_a().id])),
            vec![Resource::QueryInvoice]
        );
    }

    #[actix_rt::test]
    async fn invoice_lines_by_type_or_unfiltered() {
        let (_, connection, _, _) = setup_all_with_data(
            "invoice_lines_by_type_or_unfiltered",
            MockDataInserts::none(),
            MockData::default(),
        )
        .await;
        let resources = |filter: Option<InvoiceLineFilter>| {
            invoice_lines_resources(&connection, "store_a", filter.as_ref()).unwrap()
        };

        assert_eq!(
            resources(Some(
                InvoiceLineFilter::new().invoice_type(InvoiceType::CustomerReturn.equal_to())
            )),
            vec![Resource::QueryCustomerReturn]
        );
        // The inbound type covers external inbound shipments too
        assert_eq!(
            resources(Some(InvoiceLineFilter::new().invoice_type(
                EqualFilter::equal_any(vec![
                    InvoiceType::InboundShipment,
                    InvoiceType::OutboundShipment
                ])
            ))),
            vec![
                Resource::QueryInboundShipment,
                Resource::QueryInboundShipmentExternal,
                Resource::QueryOutboundShipment
            ]
        );

        // No filter, or one that doesn't limit invoices or types, could return any line
        assert_eq!(resources(None), vec![Resource::QueryInvoice]);
        assert_eq!(
            resources(Some(
                InvoiceLineFilter::new().item_id(EqualFilter::equal_to("item_a".to_string()))
            )),
            vec![Resource::QueryInvoice]
        );
        assert_eq!(
            resources(Some(InvoiceLineFilter::new().invoice_type(EqualFilter {
                not_equal_to: Some(InvoiceType::Prescription),
                ..Default::default()
            }))),
            vec![Resource::QueryInvoice]
        );
    }
}
