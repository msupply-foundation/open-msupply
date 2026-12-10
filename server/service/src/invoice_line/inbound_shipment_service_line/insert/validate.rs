use repository::{
    InvoiceRow, InvoiceType, ItemFilter, ItemRepository, ItemRow, ItemType, RepositoryError,
    StorageConnection, StringFilter,
};
use util::constants::DEFAULT_SERVICE_ITEM_CODE;

use crate::{
    invoice::{
        check_invoice_exists, check_invoice_lines_are_editable, check_invoice_store,
        check_invoice_type, inbound_shipment::InboundShipmentType,
    },
    invoice_line::validate::{check_active_item_exists, check_line_exists},
    validate::check_other_party_store_is_disabled,
};

use super::{InsertInboundShipmentServiceLine, InsertInboundShipmentServiceLineError};

type OutError = InsertInboundShipmentServiceLineError;

pub fn validate(
    input: &InsertInboundShipmentServiceLine,
    store_id: &str,
    connection: &StorageConnection,
    inbound_shipment_type: Option<InboundShipmentType>,
) -> Result<(ItemRow, InvoiceRow), OutError> {
    if (check_line_exists(connection, &input.id)?).is_some() {
        return Err(OutError::LineAlreadyExists);
    }

    let item = match &input.item_id {
        None => {
            get_default_service_item(connection)?.ok_or(OutError::CannotFindDefaultServiceItem)?
        }
        Some(item_id) => {
            let item =
                check_active_item_exists(connection, item_id)?.ok_or(OutError::ItemNotFound)?;
            if item.r#type != ItemType::Service {
                return Err(OutError::NotAServiceItem);
            }
            item
        }
    };

    let invoice = check_invoice_exists(&input.invoice_id, connection)?
        .ok_or(OutError::InvoiceDoesNotExist)?;
    if !check_invoice_store(&invoice, store_id) {
        return Err(OutError::NotThisStoreInvoice);
    }
    if !check_invoice_type(&invoice, InvoiceType::InboundShipment) {
        return Err(OutError::NotAnInboundShipment);
    }
    if let Some(inbound_type) = inbound_shipment_type
        && !inbound_type.matches_input(invoice.purchase_order_id.is_some())
    {
        return Err(OutError::WrongInboundShipmentType);
    }
    if !check_invoice_lines_are_editable(&invoice) {
        return Err(OutError::CannotEditInvoice);
    }
    if check_other_party_store_is_disabled(connection, store_id, &invoice.name_id)? {
        return Err(OutError::CannotEditInvoice);
    }

    Ok((item, invoice))
}

fn get_default_service_item(
    connection: &StorageConnection,
) -> Result<Option<ItemRow>, RepositoryError> {
    let item_row = ItemRepository::new(connection)
        .query_one(
            None,
            ItemFilter::new()
                .code(StringFilter::equal_to(DEFAULT_SERVICE_ITEM_CODE))
                .is_active(true),
        )?
        .map(|item| item.item_row);

    Ok(item_row)
}
