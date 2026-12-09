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
    InvoiceLineSortField, InvoiceLineType, InvoiceRowRepository, InvoiceStatus, InvoiceType,
    PaginationOption, StringFilter,
};
use service::{
    auth::{
        AuthError, Resource, ResourceAccessRequest, invoice_lines_resources, invoice_view_resource,
        stock_out_edit_resource,
    },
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

    // Store access first: working out the permissions below looks invoices up, and the refusal
    // names the permission it wanted, so it would tell someone without access whether an ID
    // exists in the store and what kind of record it is.
    validate_auth(
        ctx,
        &ResourceAccessRequest {
            resource: Resource::StoreAccess,
            store_id: Some(store_id.to_string()),
            require_central_standalone: false,
        },
    )?;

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

pub fn draft_outbound_lines(
    ctx: &Context<'_>,
    store_id: &str,
    item_id: &str,
    invoice_id: &str,
) -> Result<DraftStockOutItemData> {
    // Store access first: the permission below is worked out by looking the invoice up, and
    // the refusal names it, so it would tell someone without access what kind of record an ID
    // is (see `store_invoice_view_resources`).
    validate_auth(
        ctx,
        &ResourceAccessRequest {
            resource: Resource::StoreAccess,
            store_id: Some(store_id.to_string()),
            require_central_standalone: false,
        },
    )?;

    // Only reads the line's batches, so it needs the permission to view the invoice, by the
    // invoice's own kind, not to edit it: a view-only user opens a line read-only (#2454).
    // Saving checks the edit permission. An ID that isn't an invoice in this store falls back
    // to the outbound permission, and the service then returns not found.
    let invoice = {
        let connection = ctx.service_provider().connection()?;
        InvoiceRowRepository::new(&connection).find_one_by_id(invoice_id)?
    }
    .filter(|invoice| invoice.store_id == store_id);
    let resource = invoice
        .as_ref()
        .map(invoice_view_resource)
        .unwrap_or(Resource::QueryOutboundShipment);

    let user = validate_auth(
        ctx,
        &ResourceAccessRequest {
            resource,
            store_id: Some(store_id.to_string()),
            require_central_standalone: false,
        },
    )?;

    // The store's other batches, with their stock and prices, are there to pick from, so only
    // a user who can change the lines gets them. One who can only view gets the batches the
    // invoice issued, which is all the read-only view shows (#2454).
    let include_available_stock = match invoice
        .as_ref()
        .and_then(|invoice| stock_out_edit_resource(&invoice.r#type))
    {
        Some(edit_resource) => has_access(ctx, edit_resource, store_id)?,
        None => false,
    };

    let service_provider = ctx.service_provider();
    let service_ctx = service_provider.context(store_id.to_string(), user.user_id)?;
    let service = &service_provider.invoice_line_service;

    let result = service.get_draft_stock_out_lines(
        &service_ctx,
        store_id,
        item_id,
        invoice_id,
        include_available_stock,
    );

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

/// Whether the user may use `resource` in the store, without refusing the request when they
/// can't.
fn has_access(ctx: &Context<'_>, resource: Resource, store_id: &str) -> Result<bool> {
    let service_provider = ctx.service_provider();
    let service_ctx = service_provider.basic_context()?;
    match service_provider.validation_service.validate(
        &service_ctx,
        ctx.get_auth_data(),
        &ctx.get_auth_token(),
        &ctx.get_override_user_id(),
        &ResourceAccessRequest {
            resource,
            store_id: Some(store_id.to_string()),
            require_central_standalone: false,
        },
    ) {
        Ok(_) => Ok(true),
        Err(AuthError::Denied(_)) => Ok(false),
        Err(AuthError::InternalError(err)) => {
            Err(StandardGraphqlError::InternalError(err).extend())
        }
    }
}
