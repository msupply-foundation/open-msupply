use super::{
    InvoiceStatus, InvoiceType, PurchaseOrderStatus, RepositoryError, StorageConnection,
    invoice_line_row::invoice_line,
    invoice_row::invoice,
    purchase_order_line_row::purchase_order_line,
    purchase_order_row::purchase_order,
    requisition::requisition_row::{RequisitionStatus, RequisitionType, requisition},
    requisition_line::requisition_line_row::requisition_line,
    store_row::store,
};
use diesel::prelude::*;

/// An open document that would bring the item's stock in, with its store's code.
#[derive(Debug, Clone, PartialEq)]
pub enum OpenStockIn {
    InboundShipment { store_code: String, number: i64 },
    PurchaseOrder { store_code: String, number: i64 },
    InternalOrder { store_code: String, number: i64 },
}

pub struct OpenStockInRepository<'a> {
    connection: &'a StorageConnection,
}

impl<'a> OpenStockInRepository<'a> {
    pub fn new(connection: &'a StorageConnection) -> Self {
        OpenStockInRepository { connection }
    }

    pub fn first_for_item(&self, item_id: &str) -> Result<Option<OpenStockIn>, RepositoryError> {
        let mut guard = self.connection.lock();
        let connection = guard.connection();

        if let Some((store_code, number)) = invoice_line::table
            .inner_join(invoice::table)
            .inner_join(store::table.on(store::id.eq(invoice::store_id)))
            .filter(invoice_line::item_id.eq(item_id))
            .filter(invoice::type_.eq(InvoiceType::InboundShipment))
            .filter(invoice::status.ne_all([InvoiceStatus::Verified, InvoiceStatus::Cancelled]))
            .select((store::code, invoice::invoice_number))
            .first::<(String, i64)>(connection)
            .optional()?
        {
            return Ok(Some(OpenStockIn::InboundShipment { store_code, number }));
        }

        if let Some((store_code, number)) = purchase_order_line::table
            .inner_join(purchase_order::table)
            .inner_join(store::table.on(store::id.eq(purchase_order::store_id)))
            .filter(purchase_order_line::item_id.eq(item_id))
            .filter(purchase_order::status.ne_all([
                PurchaseOrderStatus::Finalised,
                PurchaseOrderStatus::Cancelled,
            ]))
            .select((store::code, purchase_order::purchase_order_number))
            .first::<(String, i64)>(connection)
            .optional()?
        {
            return Ok(Some(OpenStockIn::PurchaseOrder { store_code, number }));
        }

        Ok(requisition_line::table
            .inner_join(requisition::table)
            .inner_join(store::table.on(store::id.eq(requisition::store_id)))
            .filter(requisition_line::item_id.eq(item_id))
            .filter(requisition::type_.eq(RequisitionType::Request))
            .filter(requisition::status.eq(RequisitionStatus::Draft))
            .select((store::code, requisition::requisition_number))
            .first::<(String, i64)>(connection)
            .optional()?
            .map(|(store_code, number)| OpenStockIn::InternalOrder { store_code, number }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        InvoiceLineRow, InvoiceLineRowRepository, InvoiceRow, InvoiceRowRepository,
        PurchaseOrderLineRow, PurchaseOrderLineRowRepository, PurchaseOrderRow,
        PurchaseOrderRowRepository, RequisitionLineRow, RequisitionLineRowRepository,
        RequisitionRow, RequisitionRowRepository, StockLineRow, StockLineRowRepository,
        mock::{MockDataInserts, mock_item_a, mock_name_a, mock_store_a},
        test_db::setup_all,
    };

    #[actix_rt::test]
    async fn an_open_document_bringing_the_item_in_counts_until_it_is_finished() {
        let (_, connection, _, _) = setup_all(
            "open_stock_in_first_for_item",
            MockDataInserts::none().names().stores().units().items(),
        )
        .await;
        let item_id = mock_item_a().id;
        let store_id = mock_store_a().id;
        let open_stock_ins = OpenStockInRepository::new(&connection);
        let first = || open_stock_ins.first_for_item(&item_id).unwrap();

        // Stock on hand doesn't count.
        StockLineRowRepository::new(&connection)
            .upsert_one(&StockLineRow {
                id: "stock".to_string(),
                item_id: item_id.clone(),
                store_id: store_id.clone(),
                pack_size: 1.0,
                total_number_of_packs: 5.0,
                ..Default::default()
            })
            .unwrap();
        assert_eq!(first(), None);

        // A shipment out doesn't count.
        let mut invoice = InvoiceRow {
            id: "invoice".to_string(),
            name_id: mock_name_a().id,
            store_id: store_id.clone(),
            invoice_number: 3,
            r#type: InvoiceType::OutboundShipment,
            status: InvoiceStatus::New,
            ..Default::default()
        };
        let invoices = InvoiceRowRepository::new(&connection);
        invoices.upsert_one(&invoice).unwrap();
        InvoiceLineRowRepository::new(&connection)
            .upsert_one(&InvoiceLineRow {
                id: "invoice_line".to_string(),
                invoice_id: invoice.id.clone(),
                item_id: item_id.clone(),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(first(), None);
        invoice.r#type = InvoiceType::InboundShipment;
        invoice.status = InvoiceStatus::Delivered;
        invoices.upsert_one(&invoice).unwrap();
        assert_eq!(
            first(),
            Some(OpenStockIn::InboundShipment {
                store_code: mock_store_a().code,
                number: 3,
            })
        );
        invoice.status = InvoiceStatus::Verified;
        invoices.upsert_one(&invoice).unwrap();
        assert_eq!(first(), None);

        let mut order = PurchaseOrderRow {
            id: "order".to_string(),
            store_id: store_id.clone(),
            supplier_name_id: mock_name_a().id,
            purchase_order_number: 7,
            status: PurchaseOrderStatus::Sent,
            ..Default::default()
        };
        let orders = PurchaseOrderRowRepository::new(&connection);
        orders.upsert_one(&order).unwrap();
        PurchaseOrderLineRowRepository::new(&connection)
            .upsert_one(&PurchaseOrderLineRow {
                id: "order_line".to_string(),
                purchase_order_id: order.id.clone(),
                store_id: store_id.clone(),
                item_id: item_id.clone(),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(
            first(),
            Some(OpenStockIn::PurchaseOrder {
                store_code: mock_store_a().code,
                number: 7,
            })
        );
        order.status = PurchaseOrderStatus::Cancelled;
        orders.upsert_one(&order).unwrap();
        assert_eq!(first(), None);

        // A customer requisition doesn't count.
        let mut requisition = RequisitionRow {
            id: "requisition".to_string(),
            name_id: mock_name_a().id,
            store_id: store_id.clone(),
            requisition_number: 5,
            r#type: RequisitionType::Response,
            status: RequisitionStatus::New,
            ..Default::default()
        };
        let requisitions = RequisitionRowRepository::new(&connection);
        requisitions.upsert_one(&requisition).unwrap();
        RequisitionLineRowRepository::new(&connection)
            .upsert_one(&RequisitionLineRow {
                id: "requisition_line".to_string(),
                requisition_id: requisition.id.clone(),
                item_id: item_id.clone(),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(first(), None);
        // An internal order counts until it's sent.
        requisition.r#type = RequisitionType::Request;
        requisition.status = RequisitionStatus::Draft;
        requisitions.upsert_one(&requisition).unwrap();
        assert_eq!(
            first(),
            Some(OpenStockIn::InternalOrder {
                store_code: mock_store_a().code,
                number: 5,
            })
        );
        requisition.status = RequisitionStatus::Sent;
        requisitions.upsert_one(&requisition).unwrap();
        assert_eq!(first(), None);
    }
}
