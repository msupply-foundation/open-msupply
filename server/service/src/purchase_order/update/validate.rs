use repository::{
    EqualFilter, InvoiceFilter, InvoiceRepository, InvoiceStatus, InvoiceType,
    ItemStoreJoinRowRepository, ItemStoreJoinRowRepositoryTrait, PurchaseOrder,
    PurchaseOrderFilter, PurchaseOrderLine, PurchaseOrderLineFilter, PurchaseOrderLineRepository,
    PurchaseOrderRepository, PurchaseOrderStatus, RepositoryError, StorageConnection,
};

use crate::{
    NullableUpdate,
    custom_field::check_custom_fields_patch,
    preference::{AuthorisePurchaseOrder, Preference},
    purchase_order::update::{
        PURCHASE_ORDER_CUSTOM_FIELD_SCOPE, UpdatePurchaseOrderError, UpdatePurchaseOrderInput,
    },
    validate::{CheckOtherPartyType, OtherPartyErrors, check_other_party},
};

pub fn validate(
    input: &UpdatePurchaseOrderInput,
    store_id: &str,
    connection: &StorageConnection,
) -> Result<(PurchaseOrder, Option<PurchaseOrderStatus>), UpdatePurchaseOrderError> {
    let purchase_order = PurchaseOrderRepository::new(connection)
        .query_by_filter(
            PurchaseOrderFilter::new().id(EqualFilter::equal_to(input.id.to_string())),
        )?
        .pop()
        .ok_or(UpdatePurchaseOrderError::PurchaseOrderDoesNotExist)?;

    if purchase_order.purchase_order_row.store_id != store_id {
        return Err(UpdatePurchaseOrderError::NotThisStorePurchaseOrder);
    }

    let current_status = &purchase_order.purchase_order_row.status;
    if matches!(
        current_status,
        PurchaseOrderStatus::Sent | PurchaseOrderStatus::Finalised | PurchaseOrderStatus::Cancelled
    ) && !input.is_allowed_on_closed_order(current_status)
    {
        return Err(UpdatePurchaseOrderError::CannotEditSentPurchaseOrder);
    }

    if let Some(patch) = &input.custom_fields
        && let Some(problem) =
            check_custom_fields_patch(connection, PURCHASE_ORDER_CUSTOM_FIELD_SCOPE, patch)?
    {
        return Err(problem.into());
    }

    // Cancelling is final: a cancelled order never changes state again, nor is cancelled twice
    if *current_status == PurchaseOrderStatus::Cancelled && input.status.is_some() {
        return Err(UpdatePurchaseOrderError::CannotReopenCancelledPurchaseOrder);
    }

    // Only a SENT order can be cancelled, and only while nothing has shipped against it
    if input.status == Some(PurchaseOrderStatus::Cancelled) {
        if *current_status != PurchaseOrderStatus::Sent {
            return Err(UpdatePurchaseOrderError::CannotCancelPurchaseOrder);
        }
        check_no_inbound_shipments_in_progress(connection, &purchase_order.purchase_order_row.id)?;
    }

    // If RequestApproval is asked for but the store doesn't require authorisation,
    // skip straight to Confirmed.
    if input.status == Some(PurchaseOrderStatus::RequestApproval) {
        let requires_auth = check_requires_auth(connection, store_id)?;
        if !requires_auth {
            return Ok((purchase_order, Some(PurchaseOrderStatus::Confirmed)));
        }
    }

    if let Some(supplier_id) = &input.supplier_id {
        check_other_party(
            connection,
            store_id,
            supplier_id,
            CheckOtherPartyType::Supplier,
        )
        .map_err(|error| match error {
            OtherPartyErrors::TypeMismatched => UpdatePurchaseOrderError::NotASupplier,
            OtherPartyErrors::OtherPartyDoesNotExist | OtherPartyErrors::OtherPartyNotVisible => {
                UpdatePurchaseOrderError::SupplierDoesNotExist
            }
            OtherPartyErrors::DatabaseError(e) => UpdatePurchaseOrderError::DatabaseError(e),
        })?;
    }

    if let Some(NullableUpdate {
        value: Some(donor_id),
    }) = &input.donor_id
    {
        check_other_party(connection, store_id, donor_id, CheckOtherPartyType::Donor)
            .map_err(|_| UpdatePurchaseOrderError::DonorDoesNotExist)?;
    }

    let purchase_order_lines = PurchaseOrderLineRepository::new(connection).query_by_filter(
        PurchaseOrderLineFilter::new().purchase_order_id(EqualFilter::equal_to(
            purchase_order.purchase_order_row.id.to_string(),
        )),
    )?;

    // Check for open inbound shipments when finalising
    if input.status == Some(PurchaseOrderStatus::Finalised) {
        check_no_open_inbound_shipments(connection, &purchase_order.purchase_order_row.id)?;
    }

    // Only wanna check if status has been updated
    if input.status.is_some()
        && let Some(non_orderable_items) =
            check_items_orderable(connection, store_id, purchase_order_lines)?
    {
        return Err(UpdatePurchaseOrderError::ItemsCannotBeOrdered(
            non_orderable_items,
        ));
    }

    Ok((purchase_order, None))
}

fn check_no_open_inbound_shipments(
    connection: &StorageConnection,
    purchase_order_id: &str,
) -> Result<(), UpdatePurchaseOrderError> {
    let invoices = InvoiceRepository::new(connection).query_by_filter(
        InvoiceFilter::new()
            .purchase_order_id(EqualFilter::equal_to(purchase_order_id.to_string()))
            .r#type(EqualFilter::equal_to(InvoiceType::InboundShipment)),
    )?;

    let has_open_shipments = invoices
        .iter()
        .any(|invoice| !matches!(invoice.invoice_row.status, InvoiceStatus::Verified));

    if has_open_shipments {
        return Err(UpdatePurchaseOrderError::InboundShipmentsNotVerified);
    }

    Ok(())
}

fn check_no_inbound_shipments_in_progress(
    connection: &StorageConnection,
    purchase_order_id: &str,
) -> Result<(), UpdatePurchaseOrderError> {
    let invoices = InvoiceRepository::new(connection).query_by_filter(
        InvoiceFilter::new()
            .purchase_order_id(EqualFilter::equal_to(purchase_order_id.to_string()))
            .r#type(EqualFilter::equal_to(InvoiceType::InboundShipment)),
    )?;

    let in_progress = invoices.iter().any(|invoice| {
        !matches!(
            invoice.invoice_row.status,
            InvoiceStatus::New | InvoiceStatus::Cancelled
        )
    });

    if in_progress {
        return Err(UpdatePurchaseOrderError::InboundShipmentsInProgress);
    }

    Ok(())
}

fn check_items_orderable(
    connection: &StorageConnection,
    store_id: &str,
    purchase_order_lines: Vec<PurchaseOrderLine>,
) -> Result<Option<Vec<PurchaseOrderLine>>, RepositoryError> {
    let mut non_orderable_items = Vec::new();
    let item_store_join_repo = ItemStoreJoinRowRepository::new(connection);

    for line in purchase_order_lines {
        let item_id = &line.item_row.id;
        let item_store_join =
            item_store_join_repo.find_one_by_item_and_store_id(item_id, store_id)?;

        if let Some(item_store_join) = item_store_join
            && item_store_join.ignore_for_orders
        {
            non_orderable_items.push(line.clone());
        }
    }

    if !non_orderable_items.is_empty() {
        return Ok(Some(non_orderable_items));
    }
    Ok(None)
}

fn check_requires_auth(
    connection: &StorageConnection,
    store_id: &str,
) -> Result<bool, RepositoryError> {
    AuthorisePurchaseOrder
        .load(connection, Some(store_id.to_string()))
        .map_err(|_| RepositoryError::NotFound)
}
