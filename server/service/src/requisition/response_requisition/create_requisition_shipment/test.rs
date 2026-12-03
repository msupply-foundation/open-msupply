#[cfg(test)]
mod test_update {
    use crate::{
        invoice_line::outbound_shipment_unallocated_line::{
            DeleteOutboundShipmentUnallocatedLine, InsertOutboundShipmentUnallocatedLine,
            InsertOutboundShipmentUnallocatedLineError,
        },
        requisition::response_requisition::{
            CreateRequisitionShipment, CreateRequisitionShipmentError as ServiceError,
        },
        requisition_line::response_requisition_line::UpdateResponseRequisitionLine,
        service_provider::ServiceProvider,
    };
    use repository::mock::{mock_item_a, mock_item_b};
    use repository::mock::{mock_new_response_program_requisition, mock_store_a, mock_store_b};
    use repository::{EqualFilter, ItemRow, ItemRowRepository};
    use repository::{
        InvoiceLineFilter, InvoiceLineRepository, InvoiceRowRepository,
        mock::{
            MockDataInserts, mock_finalised_response_requisition,
            mock_new_response_requisition_for_update_test, mock_new_response_requisition_test,
            mock_sent_request_requisition,
        },
        test_db::setup_all,
    };

    #[actix_rt::test]
    async fn create_requisition_shipment_errors() {
        let (_, _, connection_manager, _) =
            setup_all("create_requisition_shipment_errors", MockDataInserts::all()).await;

        let service_provider = ServiceProvider::new(connection_manager);
        let mut context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.requisition_service;

        // RequisitionDoesNotExist
        assert_eq!(
            service.create_requisition_shipment(
                &context,
                CreateRequisitionShipment {
                    response_requisition_id: "invalid".to_string(),
                },
            ),
            Err(ServiceError::RequisitionDoesNotExist)
        );

        // CannotEditRequisition
        assert_eq!(
            service.create_requisition_shipment(
                &context,
                CreateRequisitionShipment {
                    response_requisition_id: mock_finalised_response_requisition().id,
                },
            ),
            Err(ServiceError::CannotEditRequisition)
        );

        // NotAResponseRequisition
        assert_eq!(
            service.create_requisition_shipment(
                &context,
                CreateRequisitionShipment {
                    response_requisition_id: mock_sent_request_requisition().id,
                },
            ),
            Err(ServiceError::NotAResponseRequisition)
        );

        // NotThisStoreRequisition
        context.store_id = mock_store_b().id;
        assert_eq!(
            service.create_requisition_shipment(
                &context,
                CreateRequisitionShipment {
                    response_requisition_id: mock_new_response_requisition_for_update_test().id,
                },
            ),
            Err(ServiceError::NotThisStoreRequisition)
        );
    }

    // covers: OMS-REG-DIST-06.49, OMS-REG-DIST-03.49
    #[actix_rt::test]
    async fn an_inactive_item_left_to_supply_gets_its_placeholder() {
        let (_, connection, connection_manager, _) = setup_all(
            "create_requisition_shipment_inactive_item",
            MockDataInserts::all(),
        )
        .await;
        let items = ItemRowRepository::new(&connection);
        items
            .upsert_one(&ItemRow {
                is_active: false,
                ..items.find_one_by_id(&mock_item_a().id).unwrap().unwrap()
            })
            .unwrap();
        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();

        let invoice = service_provider
            .requisition_service
            .create_requisition_shipment(
                &context,
                CreateRequisitionShipment {
                    response_requisition_id: mock_new_response_requisition_test().requisition.id,
                },
            )
            .unwrap();

        let mut item_ids: Vec<String> = InvoiceLineRepository::new(&connection)
            .query_by_filter(
                InvoiceLineFilter::new()
                    .invoice_id(EqualFilter::equal_to(invoice.invoice_row.id.clone())),
            )
            .unwrap()
            .into_iter()
            .map(|line| line.invoice_line_row.item_id)
            .collect();
        item_ids.sort();
        assert_eq!(item_ids, vec![mock_item_a().id, mock_item_b().id]);

        // Allocating it fully deletes the placeholder; reducing the allocation adds it back.
        let lines = &service_provider.invoice_line_service;
        let placeholder = InvoiceLineRepository::new(&connection)
            .query_by_filter(
                InvoiceLineFilter::new()
                    .invoice_id(EqualFilter::equal_to(invoice.invoice_row.id.clone()))
                    .item_id(EqualFilter::equal_to(mock_item_a().id)),
            )
            .unwrap()
            .pop()
            .unwrap();
        lines
            .delete_outbound_shipment_unallocated_line(
                &context,
                DeleteOutboundShipmentUnallocatedLine {
                    id: placeholder.invoice_line_row.id,
                },
            )
            .unwrap();
        lines
            .insert_outbound_shipment_unallocated_line(
                &context,
                InsertOutboundShipmentUnallocatedLine {
                    id: "readded_placeholder".to_string(),
                    invoice_id: invoice.invoice_row.id.clone(),
                    item_id: mock_item_a().id,
                    quantity: 1,
                },
            )
            .unwrap();

        // An inactive item the requisition didn't ask for still can't be added.
        let not_requested = ItemRow {
            id: "not_requested".to_string(),
            code: "not_requested".to_string(),
            is_active: false,
            ..mock_item_a()
        };
        items.upsert_one(&not_requested).unwrap();
        assert_eq!(
            lines.insert_outbound_shipment_unallocated_line(
                &context,
                InsertOutboundShipmentUnallocatedLine {
                    id: "not_requested_placeholder".to_string(),
                    invoice_id: invoice.invoice_row.id.clone(),
                    item_id: not_requested.id,
                    quantity: 1,
                },
            ),
            Err(InsertOutboundShipmentUnallocatedLineError::ItemNotFound)
        );
    }

    #[actix_rt::test]
    async fn create_requisition_shipment_success() {
        let (_, connection, connection_manager, _) = setup_all(
            "create_requisition_shipment_success",
            MockDataInserts::all(),
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.requisition_service;

        // Check existing invoice is accounted for
        let invoice = service
            .create_requisition_shipment(
                &context,
                CreateRequisitionShipment {
                    response_requisition_id: mock_new_response_requisition_test().requisition.id,
                },
            )
            .unwrap();

        let invoice = InvoiceRowRepository::new(&connection)
            .find_one_by_id(&invoice.invoice_row.id)
            .unwrap()
            .unwrap();

        assert_eq!(
            invoice.requisition_id,
            Some(mock_new_response_requisition_test().requisition.id)
        );

        let mut invoice_lines = InvoiceLineRepository::new(&connection)
            .query_by_filter(
                InvoiceLineFilter::new().invoice_id(EqualFilter::equal_to(invoice.id.to_string())),
            )
            .unwrap();

        invoice_lines.sort_by(|a, b| a.invoice_line_row.item_id.cmp(&b.invoice_line_row.item_id));

        assert_eq!(invoice_lines.len(), 2);

        assert_eq!(invoice_lines[0].invoice_line_row.number_of_packs, 44.0);
        assert_eq!(invoice_lines[1].invoice_line_row.number_of_packs, 100.0);

        // NothingRemainingToSupply
        assert_eq!(
            service.create_requisition_shipment(
                &context,
                CreateRequisitionShipment {
                    response_requisition_id: mock_new_response_requisition_test().requisition.id,
                },
            ),
            Err(ServiceError::NothingRemainingToSupply)
        );

        // Supply some more
        service_provider
            .requisition_line_service
            .update_response_requisition_line(
                &context,
                UpdateResponseRequisitionLine {
                    id: mock_new_response_requisition_test().lines[0].id.clone(),
                    supply_quantity: Some(100.0),
                    ..Default::default()
                },
            )
            .unwrap();

        let invoice = service
            .create_requisition_shipment(
                &context,
                CreateRequisitionShipment {
                    response_requisition_id: mock_new_response_requisition_test().requisition.id,
                },
            )
            .unwrap();

        let invoice = InvoiceRowRepository::new(&connection)
            .find_one_by_id(&invoice.invoice_row.id)
            .unwrap()
            .unwrap();

        assert_eq!(
            invoice.requisition_id,
            Some(mock_new_response_requisition_test().requisition.id)
        );

        let mut invoice_lines = InvoiceLineRepository::new(&connection)
            .query_by_filter(
                InvoiceLineFilter::new().invoice_id(EqualFilter::equal_to(invoice.id.to_string())),
            )
            .unwrap();

        invoice_lines.sort_by(|a, b| a.invoice_line_row.item_id.cmp(&b.invoice_line_row.item_id));

        assert_eq!(invoice_lines.len(), 1);

        assert_eq!(invoice_lines[0].invoice_line_row.number_of_packs, 50.0);

        // Program requisitions map program ID onto resulting outbound shipment
        let created_outbound = service
            .create_requisition_shipment(
                &context,
                CreateRequisitionShipment {
                    response_requisition_id: mock_new_response_program_requisition().requisition.id,
                },
            )
            .unwrap();

        assert_eq!(
            created_outbound.invoice_row.program_id,
            mock_new_response_program_requisition()
                .requisition
                .program_id
        );
    }
}
