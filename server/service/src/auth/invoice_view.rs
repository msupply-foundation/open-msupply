//! Which view permission reading an invoice, or its lines, needs (#2603). One place for the
//! rule, so `invoice`, `invoices` and `invoiceLines` can't disagree about what a record needs.
//! Also the edit permission for a stock-out invoice's lines, which decides whether reading a
//! line's batches includes the store's other batches to pick from (#2454).

use std::collections::HashMap;

use repository::{
    EqualFilter, InvoiceFilter, InvoiceLineFilter, InvoiceRepository, InvoiceRow, InvoiceType,
    RepositoryError, StorageConnection,
};

use super::Resource;

/// The view permission for one kind of invoice. `from_purchase_order` matters only for an
/// inbound shipment: one raised from a purchase order is an external inbound shipment.
/// Inventory adjustments and repacks are viewed with the stock line they change.
pub fn invoice_kind_view_resource(
    invoice_type: &InvoiceType,
    from_purchase_order: bool,
) -> Resource {
    match invoice_type {
        InvoiceType::InboundShipment if from_purchase_order => {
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

/// The permission to change the stock-out lines of one kind of invoice: the one saving them
/// checks. `None` for a kind that doesn't issue stock from a store's batches.
pub fn stock_out_edit_resource(invoice_type: &InvoiceType) -> Option<Resource> {
    match invoice_type {
        InvoiceType::OutboundShipment => Some(Resource::MutateOutboundShipment),
        InvoiceType::Prescription => Some(Resource::MutatePrescription),
        InvoiceType::SupplierReturn => Some(Resource::MutateSupplierReturn),
        InvoiceType::InboundShipment
        | InvoiceType::CustomerReturn
        | InvoiceType::InventoryAddition
        | InvoiceType::InventoryReduction
        | InvoiceType::Repack => None,
    }
}

/// The view permission for one invoice.
pub fn invoice_view_resource(invoice: &InvoiceRow) -> Resource {
    invoice_kind_view_resource(&invoice.r#type, invoice.purchase_order_id.is_some())
}

/// The invoice `id` if it's in `store_id`. Another store's invoice reads as missing, the same
/// as an ID that doesn't exist, since the store is part of the query.
///
/// Like [`store_invoice_view_resources`], this reads before any permission check, so callers
/// check store access first.
pub fn store_invoice(
    connection: &StorageConnection,
    store_id: &str,
    id: &str,
) -> Result<Option<InvoiceRow>, RepositoryError> {
    Ok(InvoiceRepository::new(connection)
        .query_one(
            InvoiceFilter::new()
                .id(EqualFilter::equal_to(id.to_string()))
                .store_id(EqualFilter::equal_to(store_id.to_string())),
        )?
        .map(|invoice| invoice.invoice_row))
}

/// The view permissions for every invoice of a type. The inbound type covers shipments from a
/// purchase order too, so it needs both inbound permissions.
pub fn invoice_type_view_resources(invoice_type: &InvoiceType) -> Vec<Resource> {
    let resource = invoice_kind_view_resource(invoice_type, false);
    let external = invoice_kind_view_resource(invoice_type, true);
    if resource == external {
        vec![resource]
    } else {
        vec![resource, external]
    }
}

/// The view permission for each of `ids` that is an invoice in `store_id`, in the order of
/// `ids`, without repeats. An ID from another store, or one that doesn't exist, adds nothing:
/// it isn't returned to the user, and checking its own permission would show what kind of
/// record it is. An empty result means no named invoice is in the store, and the caller falls
/// back to `Resource::QueryInvoice`.
///
/// This reads invoices before any permission check, so callers check store access first:
/// otherwise the refusal would tell someone without access whether an ID exists in the store.
pub fn store_invoice_view_resources(
    connection: &StorageConnection,
    store_id: &str,
    ids: &[String],
) -> Result<Vec<Resource>, RepositoryError> {
    let invoices: HashMap<String, InvoiceRow> = InvoiceRepository::new(connection)
        .query_by_filter(
            InvoiceFilter::new()
                .id(EqualFilter::equal_any(ids.to_vec()))
                .store_id(EqualFilter::equal_to(store_id.to_string())),
        )?
        .into_iter()
        .map(|invoice| (invoice.invoice_row.id.clone(), invoice.invoice_row))
        .collect();
    let mut resources = Vec::new();
    // The database returns the invoices in no set order (SQLite and Postgres differ), so follow
    // the order of `ids`: the same call then always checks, and refuses on, the same permission
    // first.
    for resource in ids
        .iter()
        .filter_map(|id| invoices.get(id))
        .map(invoice_view_resource)
    {
        if !resources.contains(&resource) {
            resources.push(resource);
        }
    }
    Ok(resources)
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
/// every invoice view permission. Only invoices in `store_id` count (see
/// `store_invoice_view_resources`, which also says why store access is checked first).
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
        // An ID that matches no invoice in this store has no lines to show, but an empty set
        // would check nothing, so it falls through to the broadest check below.
        store_invoice_view_resources(connection, store_id, &ids)?
            .into_iter()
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

#[cfg(test)]
mod test {
    use super::{Resource, invoice_lines_resources};
    use repository::{
        EqualFilter, InvoiceLineFilter, InvoiceRow, InvoiceType,
        mock::{
            MockData, MockDataInserts, mock_customer_return_a, mock_inbound_shipment_a,
            mock_outbound_shipment_a, mock_prescription_a, mock_purchase_order_a,
            mock_supplier_return_a,
        },
        test_db::setup_all_with_data,
    };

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

    // The type filter behind reports such as Ivory Coast's unusable-items: inventory
    // adjustments and repacks are viewed with View stock.
    #[actix_rt::test]
    async fn invoice_lines_of_stock_types_need_view_stock() {
        let (_, connection, _, _) = setup_all_with_data(
            "invoice_lines_of_stock_types_need_view_stock",
            MockDataInserts::none(),
            MockData::default(),
        )
        .await;
        for invoice_type in [
            InvoiceType::InventoryReduction,
            InvoiceType::InventoryAddition,
            InvoiceType::Repack,
        ] {
            let filter = InvoiceLineFilter::new().invoice_type(invoice_type.equal_to());
            assert_eq!(
                invoice_lines_resources(&connection, "store_a", Some(&filter)).unwrap(),
                vec![Resource::QueryStockLine],
                "{invoice_type:?}"
            );
        }
    }

    // An invoice ID filter that doesn't name the invoices exactly could return any line.
    #[actix_rt::test]
    async fn invoice_lines_by_inexact_invoice_id_need_every_permission() {
        let (_, connection, _, _) = setup_all_with_data(
            "invoice_lines_by_inexact_invoice_id_need_every_permission",
            MockDataInserts::all(),
            MockData::default(),
        )
        .await;
        let id = mock_inbound_shipment_a().id;
        for invoice_id in [
            EqualFilter {
                not_equal_to: Some(id.clone()),
                ..Default::default()
            },
            EqualFilter {
                equal_any_or_null: Some(vec![id.clone()]),
                ..Default::default()
            },
        ] {
            let filter = InvoiceLineFilter::new().invoice_id(invoice_id.clone());
            assert_eq!(
                invoice_lines_resources(&connection, "store_a", Some(&filter)).unwrap(),
                vec![Resource::QueryInvoice],
                "{invoice_id:?}"
            );
        }
    }
}
